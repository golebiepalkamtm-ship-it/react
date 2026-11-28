import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { paymentService, type ConnectStatus } from "@/services/paymentService";

/**
 * Stan konta Stripe sprzedającego (wypłaty automatyczne).
 * `ready` = konto może przyjmować wypłaty, czyli można wystawiać aukcje.
 */
export function useConnectStatus(enabled = true) {
  const { session } = useAuth();
  const [status, setStatus] = useState<ConnectStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled || !session?.access_token) {
      setStatus(null);
      return null;
    }
    setLoading(true);
    setError(null);
    try {
      const next = await paymentService.getConnectStatus(session.access_token);
      setStatus(next);
      return next;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nie udało się sprawdzić konta Stripe");
      return null;
    } finally {
      setLoading(false);
    }
  }, [enabled, session?.access_token]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { status, loading, error, refresh };
}
