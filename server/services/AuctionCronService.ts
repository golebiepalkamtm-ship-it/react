import { prisma } from '../lib/db.js';
import NotificationManager from './NotificationManager.js';
import logger from '../lib/logger.js';
import { AuctionStatus } from '@prisma/client';
import redisClient, { getRedisReady } from '../lib/redis.js';
import { BUY_NOW_HOLD_MS, isReserveMet } from '../utils/auctionRules.js';
import { getCommissionRate } from '../lib/platformSettings.js';
import { releaseDuePayouts } from './PaymentSettlementService.js';

/** Wypłaty dla sprzedających sprawdzamy co 5 minut, nie przy każdym przebiegu. */
const PAYOUT_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Cron job responsible for closing ended auctions.
 * Implements critical business logic for auction expiration and settlement.
 */
export class AuctionCronService {
  private static instance: AuctionCronService;
  private interval: NodeJS.Timeout | null = null;
  private isRunning: boolean = false;
  private lastPayoutRun = 0;

  private constructor() {}

  public static getInstance(): AuctionCronService {
    if (!AuctionCronService.instance) {
      AuctionCronService.instance = new AuctionCronService();
    }
    return AuctionCronService.instance;
  }

  /**
   * Starts the cron job
   */
  public start(): void {
    const disableCron = ['1', 'true', 'yes'].includes(String(process.env.DISABLE_AUCTION_CRON || '').toLowerCase());
    if (disableCron) {
      logger.warn('Auction cron job disabled via DISABLE_AUCTION_CRON env flag');
      return;
    }
    if (this.interval) {
      logger.warn('Auction cron job already running');
      return;
    }

    // Run every 10 seconds for more responsive closing (sniping)
    this.interval = setInterval(async () => {
      // Prevent local re-entry
      if (this.isRunning) return;
      this.isRunning = true;

      // Distributed Lock with Redis (Set if Not Exists with 15s expiry)
      // This prevents multiple server instances from running the job simultaneously
      let lockAcquired = false;
      const LOCK_KEY = 'auction:cron:lock';
      
      try {
        // Use getRedisReady() to perform lock only if connection is active
        // This avoids throwing errors if Redis is configured but unreachable
        if (redisClient && getRedisReady()) {
          const set = await redisClient.set(LOCK_KEY, 'locked', { NX: true, EX: 15 });
          if (!set) {
            // Lock exists, another instance is processing
            return; 
          }
          lockAcquired = true;
        }

        await this.checkEndingAuctions();
        await NotificationManager.checkEndingAuctions();
        await this.releasePayouts();
      } catch (error) {
        logger.error('Error in auction cron job:', error);
      } finally {
        // Release lock
        if (lockAcquired && redisClient && redisClient.isOpen) {
          await redisClient.del(LOCK_KEY).catch((err: any) => 
            logger.error('Failed to release cron lock', err)
          );
        }
        this.isRunning = false;
      }
    }, 10 * 1000);

    logger.info('Auction cron job started (runs every 10 seconds with Redis lock)');

    // Run immediately on start
    this.checkEndingAuctions().catch(e => logger.error('Initial check failed', e));
  }

  /**
   * Stops the cron job
   */
  public stop(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
      logger.info('Auction cron job stopped');
    }
  }

  public isActive(): boolean {
    return this.interval !== null;
  }

  /**
   * Automatyczne wypłaty: sprzedaże, którym minął termin albo kupujący
   * potwierdził odbiór, idą na konto Stripe sprzedającego.
   */
  private async releasePayouts() {
    if (Date.now() - this.lastPayoutRun < PAYOUT_INTERVAL_MS) return;
    this.lastPayoutRun = Date.now();
    try {
      const { released } = await releaseDuePayouts();
      if (released) logger.info(`Released ${released} seller payout(s)`);
    } catch (err) {
      logger.error('Seller payout run failed', err);
    }
  }

  /**
   * Core logic: Transactional check and update of ending auctions
   */
  private async checkEndingAuctions() {
    if (!prisma) {
      logger.error('Database connection (Prisma) not available');
      return;
    }

    const now = new Date();

    try {
      // Pobierz kandydatów poza transakcją (krótsza blokada)
      let endingAuctions = [] as any[];
      try {
        endingAuctions = await prisma.auction.findMany({
          where: {
            status: AuctionStatus.ACTIVE,
            endTime: {
              lte: now
            },
            // Ktoś płaci za „Kup teraz” – aukcję zamykamy dopiero, gdy płatność
            // się zakończy albo sesja Stripe wygaśnie.
            payments: {
              none: {
                type: 'BUY_NOW',
                status: { in: ['INITIATED', 'PENDING'] },
                createdAt: { gt: new Date(now.getTime() - BUY_NOW_HOLD_MS) },
              },
            },
          },
          include: { seller: true },
          orderBy: { endTime: 'asc' },
          take: 25, // batch to avoid long transactions
        });
      } catch (dbErr: any) {
        // Fail-safe: don't let cron DB issues bubble up to request handlers/tests
        if (dbErr?.message?.includes('ENOTFOUND') || dbErr?.message?.includes('tenant/user')) {
          logger.error('Auction cron: Supabase DB connection error — project paused or DATABASE_URL invalid (skipping run).');
        } else {
          logger.error('Auction cron: DB query failed (skipping run)', dbErr);
        }
        return;
      }

      if (!endingAuctions.length) return;
      logger.info(`Processing ${endingAuctions.length} ending auctions...`);

      // Process ended auctions concurrently in chunks of 5 to protect pool limit
      const CHUNK_SIZE = 5;
      for (let i = 0; i < endingAuctions.length; i += CHUNK_SIZE) {
        const chunk = endingAuctions.slice(i, i + CHUNK_SIZE);
        await Promise.allSettled(chunk.map(async (auction) => {
          try {
            await prisma.$transaction(async (tx) => {
              const highestBid = await tx.bid.findFirst({
                where: { auctionId: auction.id },
                orderBy: { amount: 'desc' },
              });

              // The seller's reserve price decides whether the highest bid wins at all
              const reserveMet = isReserveMet(
                auction.reservePrice,
                highestBid?.amount,
              );

              if (highestBid?.bidderId && reserveMet) {
                const winnerId = highestBid.bidderId;
                const finalPrice = Number(highestBid.amount);
                const commissionRate = getCommissionRate();
                const commissionAmount = Number((finalPrice * commissionRate).toFixed(2));

                await tx.auction.update({
                  where: { id: auction.id },
                  data: {
                    status: AuctionStatus.ENDED_WAITING_PAYMENT,
                    winnerId,
                    currentPrice: finalPrice
                  }
                });

                // No commission charge is created for the seller: the commission
                // is taken out of the payout when the winner pays.
                logger.info(`Auction ${auction.id} sold to ${winnerId} for ${finalPrice}`);
                this.notifyAuctionSold(auction, winnerId, finalPrice, commissionAmount);
              } else {
                await tx.auction.update({
                  where: { id: auction.id },
                  data: {
                    status: AuctionStatus.ENDED,
                    winnerId: null
                  }
                });

                if (highestBid?.bidderId) {
                  logger.info(`Auction ${auction.id} ended below its reserve price (highest bid ${highestBid.amount})`);
                  this.notifyReserveNotMet(auction, highestBid.bidderId);
                } else {
                  logger.info(`Auction ${auction.id} expired without bids`);
                  this.notifyAuctionExpired(auction);
                }
              }
            }, { timeout: 15000 }); // allow up to 15s for slow DB
          } catch (err) {
            logger.error(`Failed to close auction ${auction.id}:`, err);
          }
        }));
      }

    } catch (error) {
      logger.error('CRITICAL: Transaction failed in checkEndingAuctions', error);
    }
  }

  private async notifyAuctionSold(auction: any, winnerId: string, finalPrice: number, commissionAmount: number) {
    try {
      // Notify Winner
      await NotificationManager.notifyAuctionWon(
        winnerId,
        auction.id,
        auction.title,
        finalPrice
      );

      // Notify Seller about success and commission due
      if (auction.sellerId) {
        await NotificationManager.createNotification({
          userId: auction.sellerId,
          auctionId: auction.id,
          type: 'AUCTION_WON' as any,
          title: 'Aukcja zakończona sukcesem',
          message: `Twoja aukcja "${auction.title}" została wylicytowana za ${finalPrice} zł. Gdy kupujący opłaci aukcję, otrzymasz jego dane kontaktowe oraz wypłatę pomniejszoną o prowizję serwisu (${commissionAmount} zł).`
        });
      }
    } catch (e) {
      logger.error('Notification error', e);
    }
  }

  private async notifyReserveNotMet(auction: any, highestBidderId: string) {
    try {
      if (auction.sellerId) {
        await NotificationManager.createNotification({
          userId: auction.sellerId,
          auctionId: auction.id,
          type: 'AUCTION_ENDING' as any,
          title: 'Aukcja zakończona bez sprzedaży',
          message: `Twoja aukcja "${auction.title}" zakończyła się bez sprzedaży — najwyższa oferta nie osiągnęła ceny minimalnej.`
        });
      }
      await NotificationManager.createNotification({
        userId: highestBidderId,
        auctionId: auction.id,
        type: 'AUCTION_ENDING' as any,
        title: 'Aukcja zakończona bez sprzedaży',
        message: `Aukcja "${auction.title}" zakończyła się bez sprzedaży — Twoja oferta nie osiągnęła ceny minimalnej sprzedawcy.`
      });
    } catch (e) {
      logger.error('Notification error', e);
    }
  }

  private async notifyAuctionExpired(auction: any) {
    try {
      if (auction.sellerId) {
        await NotificationManager.createNotification({
          userId: auction.sellerId,
          auctionId: auction.id,
          type: 'AUCTION_ENDING' as any,
          title: 'Aukcja zakończona bez ofert',
          message: `Twoja aukcja "${auction.title}" zakończyła się bez sprzedaży.`
        });
      }
    } catch (e) {
      logger.error('Notification error', e);
    }
  }
}

export default AuctionCronService;
