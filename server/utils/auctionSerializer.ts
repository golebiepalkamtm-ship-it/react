import type { Prisma } from "@prisma/client";

const toLowerEnum = (value: string | null | undefined) =>
  value ? value.toLowerCase() : value;

const toNumber = (value: Prisma.Decimal | number | null | undefined) => {
  if (value === null || value === undefined) return undefined;
  return Number(value);
};

// Optymalizacja: SELECT tylko potrzebnych pól zamiast całych obiektów
export const baseAuctionInclude = {
  pigeon: {
    select: {
      ringNumber: true,
      eyeColor: true,
      featherColor: true,
      construction: true,
      vitality: true,
      length: true,
      endurance: true,
      forkStrength: true,
      forkAlignment: true,
      muscles: true,
      balance: true,
      back: true,
      purpose: true,
      gender: true,
      traits: true,
    },
  } as any,
  seller: {
    select: {
      id: true,
      username: true,
      first_name: true,
      last_name: true,
      email: true,
      phone: true,
      avatarUrl: true,
      role: true,
      trustScore: true,
      _count: {
        select: {
          auctions: { where: { status: "COMPLETED" } },
        },
      },
    },
  } as any,
  _count: {
    select: {
      bids: true,
      watchlist: true,
    },
  },
} satisfies Prisma.AuctionInclude;

export const listAuctionInclude = {
  ...baseAuctionInclude,
  images: {
    select: {
      url: true,
      ordering: true,
      createdAt: true,
    },
    orderBy: [{ ordering: "asc" as const }, { createdAt: "asc" as const }],
  } as any,
  documents: {
    select: {
      url: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" as const },
  } as any,
  bids: {
    select: {
      id: true,
      amount: true,
      createdAt: true,
      bidder: {
        select: {
          id: true,
          username: true,
          first_name: true,
          last_name: true,
          email: true,
          phone: true,
          avatarUrl: true,
          role: true,
        },
      } as any,
    },
    orderBy: {
      createdAt: "desc" as const,
    },
    take: 5,
  },
} satisfies Prisma.AuctionInclude;

export const detailAuctionInclude = {
  ...baseAuctionInclude,
  winner: {
    select: {
      id: true,
      username: true,
      first_name: true,
      last_name: true,
      email: true,
      phone: true,
      avatarUrl: true,
      role: true,
      trustScore: true,
    },
  } as any,
  images: {
    select: {
      url: true,
      ordering: true,
      createdAt: true,
    },
    orderBy: [{ ordering: "asc" as const }, { createdAt: "asc" as const }],
  } as any,
  videos: {
    select: {
      url: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" as const },
  } as any,
  documents: {
    select: {
      url: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" as const },
  } as any,
  bids: {
    select: {
      id: true,
      amount: true,
      createdAt: true,
      bidder: {
        select: {
          id: true,
          username: true,
          first_name: true,
          last_name: true,
          email: true,
          phone: true,
          avatarUrl: true,
          role: true,
        },
      } as any,
    },
    orderBy: {
      createdAt: "desc" as const,
    },
  },
} satisfies Prisma.AuctionInclude;

export type AuctionEntity = Prisma.AuctionGetPayload<{
  include: typeof detailAuctionInclude;
}>;

export type AuctionListEntity = Prisma.AuctionGetPayload<{
  include: typeof listAuctionInclude;
}>;

export const bidInclude = {
  bidder: true,
} satisfies Prisma.BidInclude;

export type BidEntity = Prisma.BidGetPayload<{
  include: { bidder: true };
}>;

export function serializePigeon(
  pigeon: Record<string, unknown> | null | undefined,
  documents?: { url: string }[] | string[],
) {
  if (!pigeon) return undefined;
  const firstDocUrl =
    Array.isArray(documents) && documents.length > 0
      ? typeof documents[0] === "string"
        ? documents[0]
        : (documents[0] as any)?.url
      : undefined;

  return {
    ringNumber: (pigeon.ringNumber as string) ?? "",
    eyeColor: (pigeon.eyeColor as string) ?? "",
    pigeonColor: (pigeon.featherColor as string) ?? "",
    construction: (pigeon.construction as string) ?? "",
    vitality: (pigeon.vitality as string) ?? "",
    length: (pigeon.length as string) ?? "",
    endurance: (pigeon.endurance as string) ?? "",
    forkStrength: (pigeon.forkStrength as string) ?? "",
    forkAlignment: (pigeon.forkAlignment as string) ?? "",
    muscles: (pigeon.muscles as string) ?? "",
    balance: (pigeon.balance as string) ?? "",
    back: (pigeon.back as string) ?? "",
    purpose: (pigeon.purpose as string) ?? "",
    gender: toLowerEnum(pigeon.gender as string) as
      | "male"
      | "female"
      | undefined,
    pedigreeUrl: (pigeon.pedigreeUrl as string) || firstDocUrl || undefined,
    traits: (pigeon.traits as any) ?? {},
    achievements: "", // legacy field
  };
}

function maskPhone(phone?: string | null): string | undefined {
  if (!phone) return undefined;
  // Zamaskuj numer telefonu: +48******789
  if (phone.length >= 9) {
    return phone.substring(0, 3) + "******" + phone.substring(phone.length - 3);
  }
  return "***";
}

function canViewCounterpartyContact(
  auction: AuctionEntity | AuctionListEntity,
  userId?: string,
): boolean {
  if (!userId) return false;
  const paid =
    auction.status === "COMPLETED" ||
    (auction.status === "ENDED" && Boolean(auction.winnerId));
  if (!paid) return false;
  return auction.sellerId === userId || auction.winnerId === userId;
}

export function serializePublicUser(
  user: Record<string, unknown> | null,
  showContact = false,
) {
  if (!user) return null;
  const username = (user.username as string | undefined)?.trim();
  const displayName = username && username.length > 0 ? username : "";

  const rawTrust = user.trustScore ?? user.trust_score;
  const parsedRating = rawTrust != null ? Number(rawTrust) : 0;
  const completedSales =
    typeof (user._count as any)?.auctions === "number"
      ? (user._count as any).auctions
      : typeof user.salesCount === "number"
        ? user.salesCount
        : 0;

  return {
    id: String(user.id),
    username: displayName,
    firstName: showContact
      ? ((user.first_name as string | undefined) ??
        (user.firstName as string | undefined) ??
        "Użytkownik")
      : undefined,
    lastName: showContact
      ? ((user.last_name as string | undefined) ??
        (user.lastName as string | undefined) ??
        "")
      : undefined,
    email: showContact
      ? ((user.email as string | undefined) ?? "")
      : undefined,
    phoneNumber: showContact
      ? ((user.phone as string | undefined) ?? "")
      : undefined,
    image:
      (user.avatarUrl as string | undefined) ??
      (user.avatar_url as string | undefined) ??
      null,
    rating: Number.isFinite(parsedRating) && parsedRating > 0 ? Number(parsedRating.toFixed(1)) : 0,
    salesCount: completedSales,
  };
}

export function serializeBid(bid: BidEntity, showContact = false) {
  const bidderAny = bid.bidder as Record<string, unknown> | null;
  return {
    id: bid.id,
    amount: Number(bid.amount),
    bidder: serializePublicUser(bidderAny, showContact),
    createdAt:
      bid.createdAt instanceof Date
        ? bid.createdAt.toISOString()
        : (bid.createdAt as unknown as string),
  };
}

export function serializeAuction<T extends AuctionEntity | AuctionListEntity>(
  auction: T,
  options: { isOwner?: boolean; userId?: string } = {},
) {
  const { isOwner = false, userId } = options;
  const sellerAny = auction.seller as Record<string, unknown> | null;
  const canViewCounterparty = canViewCounterpartyContact(auction, userId);
  const showSellerContact = isOwner || canViewCounterparty;
  const showBidderContact = canViewCounterparty;
  const isWinner = Boolean(userId && auction.winnerId === userId);
  const winnerAny = (auction as any).winner as Record<string, unknown> | null | undefined;

  return {
    id: auction.id,
    title: auction.title,
    description: auction.description ?? "",
    startingPrice: toNumber(auction.startingPrice),
    currentPrice: Number(auction.currentPrice || 0),
    buyNowPrice: toNumber(auction.buyNowPrice),
    reservePrice: isOwner ? toNumber(auction.reservePrice) : undefined, // Hide reserve price from public
    endTime:
      auction.endTime instanceof Date
        ? auction.endTime.toISOString()
        : (auction.endTime as unknown as string),
    status: toLowerEnum(auction.status) as
      | "active"
      | "ended"
      | "ended_waiting_payment"
      | "completed"
      | "waiting_for_fee"
      | "draft"
      | "cancelled"
      | undefined,
    reserveMet: !!auction.reserveMet,
    category: toLowerEnum(auction.category) ?? "ogólna",
    pigeon: serializePigeon((auction as any).pigeon, (auction as any).documents),
    gender: toLowerEnum((auction as any).gender) as
      | "male"
      | "female"
      | "young"
      | undefined,
    location: auction.location ?? "",
    views: (auction as any).views || 0,
    seller: serializePublicUser(sellerAny, showSellerContact),
    winnerId: isOwner || isWinner ? (auction.winnerId ?? null) : undefined,
    isWinner,
    winner:
      showBidderContact && winnerAny
        ? serializePublicUser(winnerAny, true)
        : undefined,
    images: Array.isArray((auction as any).images)
      ? (auction as any).images.map((i: any) => i.url)
      : [],
    videos: Array.isArray((auction as any).videos)
      ? (auction as any).videos.map((v: any) => v.url)
      : [],
    documents: Array.isArray((auction as any).documents)
      ? (auction as any).documents.map((d: any) => (typeof d === "string" ? d : d.url))
      : [],
    bids: Array.isArray(auction.bids)
      ? (auction.bids as any[]).map((b) =>
          serializeBid(b as BidEntity, showBidderContact),
        )
      : [],
    _count: auction._count ?? { bids: 0, watchlist: 0 },
    canViewContact: canViewCounterparty,
  };
}

// Public serializer - tylko username, bez email/phone
export function serializePublicAuction<
  T extends AuctionEntity | AuctionListEntity,
>(auction: T, userId?: string) {
  return serializeAuction(auction, { isOwner: false, userId });
}

// Private serializer - pełne dane tylko dla owner/admin
export function serializePrivateAuction<
  T extends AuctionEntity | AuctionListEntity,
>(auction: T, userId?: string) {
  const isOwner = auction.sellerId === userId;
  return serializeAuction(auction, { isOwner, userId });
}

export type AuctionDTO = ReturnType<typeof serializeAuction>;
export type BidDTO = ReturnType<typeof serializeBid>;
