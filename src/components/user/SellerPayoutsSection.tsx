import { useCallback, useEffect, useState } from "react";
import { Landmark, RefreshCw } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import {
  paymentService,
  type PayoutStatus,
  type SellerSaleItem,
} from "@/services/paymentService";

const PAYOUT_LABELS: Record<PayoutStatus, { label: string; className: string }> = {
  HELD: { label: "Czeka na odbiór", className: "text-amber-300" },
  RELEASING: { label: "Wysyłanie", className: "text-amber-300" },
  RELEASED: { label: "Wypłacono", className: "text-emerald-300" },
  ON_HOLD: { label: "Wstrzymana (spór)", className: "text-red-300" },
  CANCELLED: { label: "Anulowana (zwrot)", className: "text-white/40" },
  NOT_APPLICABLE: { label: "—", className: "text-white/40" },
};

const formatPln = (amount: number | null) =>
  amount == null
    ? "—"
    : `${amount.toLocaleString("pl-PL", { minimumFractionDigits: 2 })} PLN`;

/** Sprzedaże sprzedającego: cena, prowizja serwisu, wypłata i jej stan. */
export function SellerPayoutsSection() {
  const { session } = useAuth();
  const [sales, setSales] = useState<SellerSaleItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session?.access_token) return;
    setLoading(true);
    setError(null);
    try {
      const data = await paymentService.getSales(session.access_token);
      setSales(data.sales);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się pobrać sprzedaży");
    } finally {
      setLoading(false);
    }
  }, [session?.access_token]);

  useEffect(() => {
    void load();
  }, [load]);

  // Kto nic nie sprzedał, nie widzi pustej sekcji
  if (!loading && !error && sales.length === 0) return null;

  return (
    <div className="rounded-2xl border border-[#A68E4E]/20 bg-[#0A0F1C]/40 backdrop-blur-xl overflow-hidden">
      <div className="flex items-center justify-between px-5 py-4 border-b border-[#A68E4E]/10">
        <h3 className="font-semibold text-white flex items-center gap-2 text-sm">
          <Landmark className="w-4 h-4 text-[#A68E4E]" />
          Twoje sprzedaże i wypłaty
        </h3>
        <button
          onClick={() => void load()}
          className="p-1.5 rounded-lg hover:bg-white/5 text-white/40 hover:text-white/70 transition-colors"
          aria-label="Odśwież sprzedaże"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {error && <p className="p-5 text-sm text-red-400">{error}</p>}

      {loading && sales.length === 0 ? (
        <div className="p-4">
          <div className="h-14 rounded-xl bg-[#A68E4E]/5 animate-pulse" />
        </div>
      ) : (
        <ul className="divide-y divide-[#A68E4E]/8 max-h-[360px] overflow-y-auto">
          {sales.map((s) => {
            const payout = s.payoutStatus ? PAYOUT_LABELS[s.payoutStatus] : null;
            return (
              <li key={s.id} className="px-5 py-3.5 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-white text-sm font-medium truncate">
                    {s.auctionTitle ?? "Aukcja"}
                  </p>
                  <p className="text-white/40 text-xs mt-0.5">
                    Cena {formatPln(s.amount)} · prowizja {formatPln(s.commissionAmount)} ·{" "}
                    {new Date(s.createdAt).toLocaleDateString("pl-PL")}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-0.5 flex-shrink-0">
                  <span className="text-white font-semibold text-sm">
                    {formatPln(s.sellerPayout)}
                  </span>
                  {payout && (
                    <span className={`text-[11px] ${payout.className}`}>
                      {payout.label}
                      {s.payoutStatus === "HELD" && s.payoutReleaseAt
                        ? ` · najpóźniej ${new Date(s.payoutReleaseAt).toLocaleDateString("pl-PL")}`
                        : ""}
                      {s.payoutStatus === "RELEASED" && s.payoutReleasedAt
                        ? ` · ${new Date(s.payoutReleasedAt).toLocaleDateString("pl-PL")}`
                        : ""}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default SellerPayoutsSection;
