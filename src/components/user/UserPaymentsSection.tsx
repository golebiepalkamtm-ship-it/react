import {
  CreditCard,
  CheckCircle2,
  Clock,
  XCircle,
  AlertCircle,
  Banknote,
  TrendingUp,
  RefreshCw,
  Receipt,
  ArrowUpRight,
  PackageCheck,
} from "lucide-react";
import { motion } from "framer-motion";
import { useState } from "react";
import { usePaymentHistory } from "@/hooks/usePaymentHistory";
import { useAuth } from "@/contexts/AuthContext";
import { paymentService, type PaymentHistoryItem } from "@/services/paymentService";
import { SellerPayoutsSection } from "@/components/user/SellerPayoutsSection";

// Statusy zwracane przez API (PaymentStatus): INITIATED, PENDING, SUCCEEDED, FAILED, CANCELLED, REFUNDED
const PAID_STATUSES = ["SUCCEEDED", "PAID", "COMPLETED"];

const STATUS_CONFIG: Record<
  string,
  { label: string; color: string; bg: string; icon: React.ReactNode }
> = {
  SUCCEEDED: {
    label: "Zapłacono",
    color: "text-green-400",
    bg: "bg-green-500/10 border border-green-500/25",
    icon: <CheckCircle2 className="w-3.5 h-3.5" />,
  },
  INITIATED: {
    label: "Rozpoczęto",
    color: "text-amber-400",
    bg: "bg-amber-500/10 border border-amber-500/25",
    icon: <Clock className="w-3.5 h-3.5" />,
  },
  COMPLETED: {
    label: "Zapłacono",
    color: "text-green-400",
    bg: "bg-green-500/10 border border-green-500/25",
    icon: <CheckCircle2 className="w-3.5 h-3.5" />,
  },
  PAID: {
    label: "Zapłacono",
    color: "text-green-400",
    bg: "bg-green-500/10 border border-green-500/25",
    icon: <CheckCircle2 className="w-3.5 h-3.5" />,
  },
  PENDING: {
    label: "Oczekuje",
    color: "text-amber-400",
    bg: "bg-amber-500/10 border border-amber-500/25",
    icon: <Clock className="w-3.5 h-3.5" />,
  },
  FAILED: {
    label: "Błąd",
    color: "text-red-400",
    bg: "bg-red-500/10 border border-red-500/25",
    icon: <XCircle className="w-3.5 h-3.5" />,
  },
  CANCELLED: {
    label: "Anulowano",
    color: "text-white/40",
    bg: "bg-white/5 border border-white/10",
    icon: <AlertCircle className="w-3.5 h-3.5" />,
  },
  REFUNDED: {
    label: "Zwrócono",
    color: "text-purple-300",
    bg: "bg-purple-500/10 border border-purple-500/25",
    icon: <RefreshCw className="w-3.5 h-3.5" />,
  },
};

/** Zakup, przy którym kupujący może potwierdzić odbiór ptaka. */
const awaitsReceipt = (p: PaymentHistoryItem) =>
  (p.type === "BUY_NOW" || p.type === "WON_AUCTION") &&
  p.status === "SUCCEEDED" &&
  !p.receiptConfirmedAt &&
  (p.payoutStatus === "HELD" || p.payoutStatus === "ON_HOLD");

const TYPE_LABELS: Record<string, { label: string; icon: React.ReactNode }> = {
  BUY_NOW: { label: "Kup teraz", icon: <CreditCard className="w-3.5 h-3.5" /> },
  WON_AUCTION: { label: "Wygrana aukcja", icon: <CreditCard className="w-3.5 h-3.5" /> },
  LISTING_FEE: { label: "Opłata wystawienia", icon: <Receipt className="w-3.5 h-3.5" /> },
  COMMISSION: { label: "Prowizja", icon: <Banknote className="w-3.5 h-3.5" /> },
  DEPOSIT: { label: "Kaucja", icon: <ArrowUpRight className="w-3.5 h-3.5" /> },
  REFUND: { label: "Zwrot", icon: <RefreshCw className="w-3.5 h-3.5" /> },
};

const formatPln = (amount: number) =>
  `${amount.toLocaleString("pl-PL", { minimumFractionDigits: 2 })} PLN`;

export function UserPaymentsSection() {
  const { payments, loading, error, refresh } = usePaymentHistory();
  const { session } = useAuth();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);

  const confirmReceipt = async (p: PaymentHistoryItem) => {
    if (!session?.access_token) return;
    if (
      !window.confirm(
        "Potwierdzasz, że gołąb dotarł i wszystko się zgadza? Sprzedający od razu dostanie wypłatę – potem zwrot przez portal nie będzie już automatyczny.",
      )
    ) {
      return;
    }
    setConfirming(p.id);
    setReceiptError(null);
    try {
      await paymentService.confirmReceipt(p.auctionId, session.access_token);
      await refresh();
    } catch (err) {
      setReceiptError(err instanceof Error ? err.message : "Nie udało się potwierdzić odbioru.");
    } finally {
      setConfirming(null);
    }
  };

  const totalPaid = payments
    .filter((p) => PAID_STATUSES.includes(p.status))
    .reduce((s, p) => s + p.amount, 0);

  const lastPayment = payments
    .filter((p) => PAID_STATUSES.includes(p.status))
    .sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    )[0];

  return (
    <div className="space-y-5 pb-4">

      {/* ── Summary cards ── */}
      {!loading && payments.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {[
            {
              label: "Łączne wydatki",
              value: formatPln(totalPaid),
              icon: <TrendingUp className="w-4 h-4" />,
              color: "text-[#A68E4E]",
            },
            {
              label: "Transakcji",
              value: String(payments.length),
              icon: <CreditCard className="w-4 h-4" />,
              color: "text-blue-400",
            },
            {
              label: "Ostatnia płatność",
              value: lastPayment
                ? new Date(lastPayment.createdAt).toLocaleDateString("pl-PL")
                : "—",
              icon: <Clock className="w-4 h-4" />,
              color: "text-green-400",
            },
          ].map((card) => (
            <div
              key={card.label}
              className="p-3 rounded-xl bg-[#0A0F1C]/60 border border-[#A68E4E]/15 flex flex-col gap-1"
            >
              <div className={`flex items-center gap-1.5 ${card.color} text-xs`}>
                {card.icon}
                <span className="truncate">{card.label}</span>
              </div>
              <p className="text-white font-semibold text-sm truncate">
                {card.value}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* ── History ── */}
      <div className="rounded-2xl border border-[#A68E4E]/20 bg-[#0A0F1C]/40 backdrop-blur-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#A68E4E]/10">
          <h3 className="font-semibold text-white flex items-center gap-2 text-sm">
            <CreditCard className="w-4 h-4 text-[#A68E4E]" />
            Historia płatności
          </h3>
          <button
            onClick={() => refresh()}
            className="p-1.5 rounded-lg hover:bg-white/5 text-white/40 hover:text-white/70 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Loading skeleton */}
        {loading && (
          <div className="p-4 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-14 rounded-xl bg-[#A68E4E]/5 animate-pulse"
                style={{ opacity: 1 - i * 0.2 }}
              />
            ))}
          </div>
        )}

        {error && (
          <div className="p-5 flex items-center gap-2 text-red-400 text-sm">
            <XCircle className="w-4 h-4 flex-shrink-0" />
            {error}
          </div>
        )}

        {!loading && !error && payments.length === 0 && (
          <div className="flex flex-col items-center justify-center py-14 text-white/25">
            <CreditCard className="w-10 h-10 mb-3 opacity-40" />
            <p className="text-sm">Brak płatności</p>
          </div>
        )}

        {!loading && !error && payments.length > 0 && (
          <ul className="divide-y divide-[#A68E4E]/8 max-h-[400px] overflow-y-auto">
            {payments.map((p, i) => {
              const sc = STATUS_CONFIG[p.status] ?? {
                label: p.status,
                color: "text-white/40",
                bg: "bg-white/5 border border-white/10",
                icon: null,
              };
              const tc = TYPE_LABELS[p.type] ?? { label: p.type, icon: <Receipt className="w-3.5 h-3.5" /> };

              return (
                <motion.li
                  key={p.id}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: i * 0.03 }}
                  className="flex items-center gap-3 px-5 py-3.5 hover:bg-[#A68E4E]/5 transition-colors"
                >
                  {/* Type icon dot */}
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-[#A68E4E]/10 flex items-center justify-center text-[#A68E4E]">
                    {tc.icon}
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <p className="text-white text-sm font-medium truncate">
                      {p.auctionTitle ?? tc.label}
                    </p>
                    <p className="text-white/40 text-xs mt-0.5">
                      {tc.label} · {new Date(p.createdAt).toLocaleDateString("pl-PL")}
                    </p>
                    {awaitsReceipt(p) && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => confirmReceipt(p)}
                          disabled={confirming === p.id}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#A68E4E] text-black text-[11px] font-bold hover:bg-[#b89e5c] disabled:opacity-60"
                        >
                          <PackageCheck className="w-3.5 h-3.5" />
                          {confirming === p.id ? "Potwierdzam…" : "Potwierdź odbiór"}
                        </button>
                        {p.payoutReleaseAt && (
                          <span className="text-[11px] text-white/40">
                            albo automatycznie{" "}
                            {new Date(p.payoutReleaseAt).toLocaleDateString("pl-PL")}
                          </span>
                        )}
                      </div>
                    )}
                    {p.receiptConfirmedAt && (
                      <p className="text-[11px] text-emerald-300/80 mt-1">Odbiór potwierdzony</p>
                    )}
                  </div>

                  {/* Status + amount */}
                  <div className="flex flex-col items-end gap-1 flex-shrink-0">
                    <span className="text-white font-semibold text-sm">
                      {formatPln(p.amount)}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium ${sc.color} ${sc.bg}`}
                    >
                      {sc.icon}
                      {sc.label}
                    </span>
                  </div>
                </motion.li>
              );
            })}
          </ul>
        )}
        {receiptError && (
          <p className="px-5 py-3 text-xs text-red-400 border-t border-[#A68E4E]/10">
            {receiptError}
          </p>
        )}
      </div>

      <SellerPayoutsSection />
    </div>
  );
}
