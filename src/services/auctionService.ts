import apiClient from "./api";
import type {
  Auction,
  AuctionsResponse,
  AuctionFilters,
  BidRequest,
  BidResponse,
  CreateAuctionRequest,
} from "@/types/auction";

export const auctionService = {
  async adminUpdateAuction(
    auctionId: string,
    data: { currentPrice?: number; buyNowPrice?: number; endTime?: string },
    token: string | null,
  ): Promise<Auction> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.put<Auction>(`/auctions/${auctionId}/admin`, data, token);
  },

  async adminCancelAuction(
    auctionId: string,
    token: string | null,
  ): Promise<Auction> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.delete<Auction>(`/auctions/${auctionId}/admin`, token);
  },
  /**
   * Pobierz listę aukcji z filtrami
   */
  async getAuctions(filters: AuctionFilters = {}): Promise<Auction[]> {
    const params: Record<string, string | number | undefined> = {};

    if (filters.status) params.status = filters.status.toLowerCase();
    if (filters.sortBy) params.sortBy = filters.sortBy;
    if (filters.limit) params.limit = filters.limit;
    if (filters.search) params.search = filters.search;
    if (filters.category) params.category = filters.category;
    if (filters.gender) params.gender = filters.gender;
    if (filters.priceMin) params.priceMin = filters.priceMin;
    if (filters.priceMax) params.priceMax = filters.priceMax;
    if (filters.sellerId) params.sellerId = filters.sellerId;

    const response = await apiClient.get<AuctionsResponse>("/auctions", params);
    return response.auctions;
  },

  /**
   * Pobierz pojedynczą aukcję po ID.
   * Endpoint jest publiczny; z tokenem właściciel widzi dodatkowo cenę minimalną
   * i własną nieopłaconą aukcję, a strony sprzedaży — swoje dane kontaktowe.
   */
  async getAuctionById(id: string, token?: string | null): Promise<Auction> {
    return apiClient.getWithToken<Auction>(
      `/auctions/${id}`,
      undefined,
      token ?? undefined,
    );
  },

  /**
   * Złóż ofertę na aukcji
   */
  async placeBid(
    auctionId: string,
    bidData: BidRequest,
    token: string | null,
  ): Promise<BidResponse> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.post<BidResponse>(
      `/auctions/${auctionId}/bids`,
      bidData,
      token,
    );
  },

  async buyNow(
    auctionId: string,
    token: string | null,
  ): Promise<{ success: boolean; finalPrice: number; auctionId: string }> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.post<{
      success: boolean;
      finalPrice: number;
      auctionId: string;
    }>(`/auctions/${auctionId}/buy-now`, undefined, token);
  },

  /**
   * Utwórz nową aukcję
   */
  async createAuction(
    data: CreateAuctionRequest,
    token: string | null,
  ): Promise<Auction> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.post<Auction>("/auctions", data, token);
  },

  /**
   * Pobierz aukcje użytkownika
   */
  async getUserAuctions(token: string | null): Promise<Auction[]> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.getWithToken<Auction[]>("/auctions/my", undefined, token);
  },

  async getWonAuctions(token: string | null): Promise<Auction[]> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.getWithToken<Auction[]>("/auctions/won", undefined, token);
  },

  /**
   * Pobierz aukcje z listy życzeń użytkownika
   */
  async getWatchlist(token: string | null): Promise<Auction[]> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.getWithToken<Auction[]>(
      "/auctions/watchlist",
      undefined,
      token,
    );
  },

  /**
   * Pobierz aukcje, w których użytkownik licytuje
   */
  async getBiddingAuctions(token: string | null): Promise<Auction[]> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.getWithToken<Auction[]>(
      "/auctions/bidding",
      undefined,
      token,
    );
  },

  /**
   * Usuń aukcję
   */
  async deleteAuction(id: string, token: string | null): Promise<void> {
    if (!token) throw new Error("Wymagane logowanie");
    await apiClient.delete(`/auctions/${id}`, token);
  },

  async isWatched(
    auctionId: string,
    token: string | null,
  ): Promise<{ watched: boolean }> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.getWithToken<{ watched: boolean }>(
      `/auctions/${auctionId}/watchlist`,
      undefined,
      token,
    );
  },
  async addToWatchlist(
    auctionId: string,
    token: string | null,
  ): Promise<{ watched: boolean }> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.post<{ watched: boolean }>(
      `/auctions/${auctionId}/watchlist`,
      undefined,
      token,
    );
  },
  async removeFromWatchlist(
    auctionId: string,
    token: string | null,
  ): Promise<{ watched: boolean }> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.delete<{ watched: boolean }>(
      `/auctions/${auctionId}/watchlist`,
      token,
    );
  },

  /**
   * Sprawdź czy aukcja jest aktywna
   */
  isAuctionActive(auction: Auction): boolean {
    if (auction.status !== "active") return false;
    return new Date(auction.endTime).getTime() > Date.now();
  },

  /**
   * Oblicz minimalną następną ofertę
   */
  getMinimumBid(auction: Auction): number {
    const increment = auction.minBidIncrement || 100;
    return auction.currentPrice + increment;
  },

  /**
   * Wyodrębnij liczbę wygranych z achievements
   */
  extractWins(achievements?: string): number | undefined {
    if (!achievements) return undefined;
    const match = achievements.match(/(\d+)\s*(wygranych|wins)/i);
    return match?.[1] ? parseInt(match[1], 10) : undefined;
  },

  /**
   * Sprawdź czy jest blisko końca (snipe protection)
   */
  isNearEnd(auction: Auction): boolean {
    const threshold = (auction.snipeThresholdMinutes || 5) * 60 * 1000;
    const timeLeft = new Date(auction.endTime).getTime() - Date.now();
    return timeLeft > 0 && timeLeft <= threshold;
  },
};

export default auctionService;
