import { apiClient } from "./api";

export interface PaymentHistoryItem {
  id: string;
  amount: number;
  type: string;
  status: string;
  provider: string | null;
  createdAt: string;
  auctionId: string;
  auctionTitle: string | null;
  /** Wypłata dla sprzedającego z tej sprzedaży (tylko zakupy) */
  payoutStatus?: PayoutStatus | null;
  payoutReleaseAt?: string | null;
  receiptConfirmedAt?: string | null;
  refundedAmount?: number | null;
}

/** HELD – czeka na odbiór / termin; RELEASED – przelane sprzedającemu. */
export type PayoutStatus =
  | "HELD"
  | "RELEASING"
  | "RELEASED"
  | "ON_HOLD"
  | "CANCELLED"
  | "NOT_APPLICABLE";

export interface SellerSaleItem {
  id: string;
  auctionId: string;
  auctionTitle: string | null;
  createdAt: string;
  status: string;
  amount: number;
  commissionAmount: number | null;
  sellerPayout: number | null;
  payoutStatus: PayoutStatus | null;
  payoutReleaseAt: string | null;
  payoutReleasedAt: string | null;
}

export interface ConnectStatus {
  accountId: string | null;
  connected: boolean;
  detailsSubmitted: boolean;
  payoutsEnabled: boolean;
  transfersActive: boolean;
  ready: boolean;
  requirementsDue: string[];
  isPlatformAccount?: boolean;
}

export interface PaymentSessionInfo {
  type: string;
  status: string;
  amount: number;
  auctionId: string;
  auctionTitle: string;
  sessionStatus: string | null;
  /** "paid" albo "unpaid", gdy BLIK jeszcze się potwierdza */
  paymentStatus?: string | null;
}

export const paymentService = {
  async createStripeCheckout(
    auctionId: string,
    token: string | null,
    successUrl?: string,
    cancelUrl?: string,
  ): Promise<{ url: string; paymentId: string }> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.post<{ url: string; paymentId: string }>(
      "/payments/stripe/checkout",
      { auctionId, successUrl, cancelUrl },
      token,
    );
  },

  async createListingFeeCheckout(
    auctionId: string,
    token: string | null,
    successUrl?: string,
    cancelUrl?: string,
  ): Promise<{ url: string; paymentId: string } | { free: true }> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.post<{ url: string; paymentId: string } | { free: true }>(
      "/payments/stripe/listing-fee",
      { auctionId, successUrl, cancelUrl },
      token,
    );
  },

  async getPaymentHistory(
    token: string | null,
    page = 1,
    limit = 20,
  ): Promise<{ payments: PaymentHistoryItem[]; total: number; page: number; pages: number }> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.getWithToken(
      "/payments/history",
      { page: String(page), limit: String(limit) },
      token,
    );
  },

  async getSessionInfo(
    sessionId: string,
    token: string | null,
  ): Promise<PaymentSessionInfo> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.getWithToken<PaymentSessionInfo>(
      `/payments/session/${sessionId}`,
      undefined,
      token,
    );
  },

  async getSales(token: string | null): Promise<{ sales: SellerSaleItem[] }> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.getWithToken("/payments/sales", undefined, token);
  },

  async confirmReceipt(
    auctionId: string,
    token: string | null,
  ): Promise<{ success: boolean; payoutReleased: boolean }> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.post(`/payments/receipt/${auctionId}`, {}, token);
  },

  async getConnectStatus(token: string | null): Promise<ConnectStatus> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.getWithToken<ConnectStatus>("/payments/connect/status", undefined, token);
  },

  async startConnectOnboarding(token: string | null): Promise<{ url: string }> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.post<{ url: string }>("/payments/connect/onboard", {}, token);
  },

  async openConnectDashboard(token: string | null): Promise<{ url: string }> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.post<{ url: string }>("/payments/connect/dashboard", {}, token);
  },

  async createSetupSession(token: string | null): Promise<{ url: string }> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.post<{ url: string }>("/payments/stripe/setup-session", {}, token);
  },

  async verifySetupSession(
    sessionId: string,
    token: string | null,
  ): Promise<{ completed: boolean; hasCard: boolean }> {
    if (!token) throw new Error("Wymagane logowanie");
    return apiClient.post<{ completed: boolean; hasCard: boolean }>(
      "/payments/stripe/verify-setup-session",
      { sessionId },
      token,
    );
  },
};

export default paymentService;
