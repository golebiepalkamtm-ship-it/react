import { useState } from "react";
import { AlertCircle, CheckCircle2, ExternalLink, Landmark, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { paymentService } from "@/services/paymentService";
import { useConnectStatus } from "@/hooks/useConnectStatus";

/**
 * Konto Stripe do wypłat. Sprzedający podłącza je raz (weryfikacja
 * tożsamości i rachunek bankowy w Stripe), a potem pieniądze ze sprzedaży
 * przychodzą same – bez wpisywania IBAN-u u nas.
 */
export function StripeConnectCard() {
  const { session } = useAuth();
  const { status, loading, error, refresh } = useConnectStatus();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const go = async (action: "onboard" | "dashboard") => {
    if (!session?.access_token) return;
    setBusy(true);
    setActionError(null);
    try {
      const { url } =
        action === "onboard"
          ? await paymentService.startConnectOnboarding(session.access_token)
          : await paymentService.openConnectDashboard(session.access_token);
      window.location.assign(url);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Nie udało się połączyć ze Stripe.");
      setBusy(false);
    }
  };

  const ready = Boolean(status?.ready);
  const started = Boolean(status?.connected);

  return (
    <div
      className="rounded-2xl border border-[#A68E4E]/30 bg-black/40 p-6 flex flex-col justify-between gap-4"
      data-tutorial="up-payments-info"
    >
      <div>
        <h3 className="font-display text-xl font-semibold text-white mb-2 flex items-center gap-2">
          <Landmark className="w-5 h-5 text-[#A68E4E]" />
          Wypłaty za sprzedane ptaki
        </h3>
        <p className="text-sm text-white/70">
          Pieniądze ze sprzedaży trafiają automatycznie na Twoje konto bankowe przez Stripe –
          po potwierdzeniu odbioru przez kupującego albo po 14 dniach. Prowizja serwisu
          jest potrącana sama.
        </p>
      </div>

      {loading && !status ? (
        <div className="flex items-center gap-2 text-sm text-white/50">
          <Loader2 className="w-4 h-4 animate-spin" /> Sprawdzam konto Stripe…
        </div>
      ) : status?.isPlatformAccount ? (
        <p className="text-sm text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" /> Konto platformy – wpływy zostają na koncie Stripe serwisu.
        </p>
      ) : ready ? (
        <p className="text-sm text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" /> Konto Stripe podłączone – wypłaty są automatyczne.
        </p>
      ) : (
        <p className="text-sm text-amber-300 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          {started
            ? "Stripe czeka jeszcze na dane (tożsamość albo rachunek). Dokończ weryfikację, żeby wystawiać aukcje."
            : "Podłącz konto Stripe, żeby wystawiać aukcje i dostawać wypłaty."}
        </p>
      )}

      {(error || actionError) && (
        <p className="text-xs text-red-400">{actionError || error}</p>
      )}

      {!status?.isPlatformAccount && (
        <div className="flex flex-wrap gap-3">
          {!ready && (
            <Button
              onClick={() => go("onboard")}
              disabled={busy}
              className="bg-[#A68E4E] text-zinc-950 hover:bg-[#b89e5c] font-bold w-fit"
            >
              {busy ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Landmark className="w-4 h-4 mr-2" />}
              {started ? "Dokończ w Stripe" : "Podłącz konto Stripe"}
            </Button>
          )}
          {started && (
            <Button
              variant="outline"
              onClick={() => go("dashboard")}
              disabled={busy}
              className="border-[#A68E4E]/40 text-white hover:bg-[#A68E4E]/10 w-fit"
            >
              <ExternalLink className="w-4 h-4 mr-2" />
              Wypłaty w Stripe
            </Button>
          )}
          <button
            type="button"
            onClick={() => void refresh()}
            className="text-xs text-white/40 hover:text-white/70 underline-offset-2 hover:underline"
          >
            Odśwież stan
          </button>
        </div>
      )}
    </div>
  );
}

export default StripeConnectCard;
