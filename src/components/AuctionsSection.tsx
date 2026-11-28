import React, { useRef, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { UnifiedAuctionCard } from "@/components/auction/UnifiedAuctionCard";
import { useAuctions } from "@/hooks/useAuctions";
import { useAuth } from "@/contexts/AuthContext";
import { auctionService } from "@/services/auctionService";
import { motion } from "framer-motion";
import { buttonMicro } from "@/components/motion";
import { gsap, ScrollTrigger } from "@/lib/gsapConfig";
import { resolveAuctionImage } from "@/utils/image";

const AuctionsSection = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const cardsContainerRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const ctaRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => Date.now());

  const { session } = useAuth();
  const [watchedIds, setWatchedIds] = useState<Set<string>>(() => new Set());
  const { auctions, isLoading } = useAuctions({
    status: "ACTIVE",
    sortBy: "newest",
  });

  useEffect(() => {
    const token = session?.access_token;
    if (!token) {
      setWatchedIds(new Set());
      return;
    }
    let cancelled = false;
    auctionService
      .getWatchlist(token)
      .then((list) => {
        if (!cancelled) setWatchedIds(new Set(list.map((a) => a.id)));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [session?.access_token]);

  const [shouldShowSkeletons, setShouldShowSkeletons] = useState(false);

  useEffect(() => {
    let timer: any;
    if (isLoading) {
      timer = setTimeout(() => {
        setShouldShowSkeletons(true);
      }, 400);
    } else {
      timer = setTimeout(() => {
        setShouldShowSkeletons(false);
      }, 0);
    }
    return () => clearTimeout(timer);
  }, [isLoading]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    // We now use global initAllAnimations for a unified cinema entrance
    console.log("✨ [AuctionsSection] Integration ready for global GSAP");
  }, [isLoading]);

  return (
    <section
      ref={sectionRef}
      id="auctions"
      className="pt-0 pb-24 section-surface-alt relative overflow-hidden"
      style={{ perspective: "2000px" }}
      data-section-reveal
    >
      <div className="container mx-auto px-4" data-stagger-container>
        {/* Header */}
        <div
          ref={headerRef}
          className="flex flex-col md:flex-row md:items-end justify-between mb-12"
        >
          <div>
            <span className="inline-block px-4 py-1.5 rounded-full bg-gold/10 text-gold text-sm font-medium tracking-wide mb-4">
              Aukcje Na Żywo
            </span>
            <h2 className="font-display text-2xl md:text-3xl text-gold font-bold leading-tight">
              <span className="text-white"> Champions Pigeon Auction</span>
            </h2>
          </div>
          <motion.div
            variants={buttonMicro}
            initial="rest"
            whileHover="hover"
            whileTap="tap"
          >
            <Link to="/auctions">
              <Button
                variant="outline"
                className="mt-6 md:mt-0 group border-gold/50 hover:bg-gold hover:text-navy"
              >
                Wejdź na aukcje
                <ArrowRight className="w-4 h-4 ml-2 group-hover:translate-x-1 transition-transform" />
              </Button>
            </Link>
          </motion.div>
        </div>

        {/* Auction Grid */}
        {isLoading ? (
          shouldShowSkeletons && (
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
              {[1, 2, 3].map((i) => (
                <div
                  key={`auction-skeleton-${i}`}
                  className="rounded-2xl bg-black/70 backdrop-blur-xl border border-white/25 shadow-[0_0_0_1px_rgba(255,255,255,0.08)] h-96 animate-pulse"
                />
              ))}
            </div>
          )
        ) : auctions.length > 0 ? (
          <div
            ref={cardsContainerRef}
            className="grid gap-8 items-stretch md:grid-cols-2 lg:grid-cols-3"
          >
            {auctions.slice(0, 3).map((auction, index) => (
              <UnifiedAuctionCard
                key={auction.id || `auction-${index}`}
                id={auction.id}
                title={auction.title}
                image={resolveAuctionImage(auction.images?.[0])}
                currentBid={auction.currentPrice}
                startingPrice={auction.startingPrice}
                buyNowPrice={auction.buyNowPrice}
                endTime={auction.endTime}
                ringNumber={auction.pigeon?.ringNumber || "Brak numeru"}
                gender={auction.pigeon?.gender}
                color={auction.pigeon?.pigeonColor}
                category={auction.category}
                location={auction.location}
                watchCount={auction._count?.watchlist ?? 0}
                viewsCount={auction.views ?? 0}
                bidsCount={auction._count?.bids ?? auction.bids?.length ?? 0}
                featured={index === 1}
                isWatched={watchedIds.has(auction.id)}
                nowMs={now}
              />
            ))}
          </div>
        ) : (
          <div className="text-center py-16">
            <p className="text-muted-foreground">
              Obecnie brak aktywnych aukcji
            </p>
          </div>
        )}

        {/* Bottom CTA */}
        <div ref={ctaRef} className="mt-16 text-center">
          <p className="text-muted-foreground mb-6">
            Gotowy na zdobycie swojego mistrza?
          </p>
          <motion.div
            variants={buttonMicro}
            initial="rest"
            whileHover="hover"
            whileTap="tap"
          >
            <Link to="/auctions">
              <Button variant="gold" size="lg" className="whitespace-nowrap">
                Przejdź do Champions Pigeon Auction
              </Button>
            </Link>
          </motion.div>
        </div>
      </div>
    </section>
  );
};

export default React.memo(AuctionsSection);
