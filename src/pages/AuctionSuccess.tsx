import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { CheckCircle, Clock, Loader2, XCircle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { paymentService, type PaymentSessionInfo } from "@/services/paymentService";

const typeLabels: Record<string, string> = {
  BUY_NOW: "Zakup zakończony!",
  WON_AUCTION: "Aukcja opłacona!",
  LISTING_FEE: "Opłata za wystawienie!",
  COMMISSION: "Prowizja opłacona!",
};

const statusLabels: Record<string, string> = {
  SUCCEEDED: "Opłacono",
  PENDING: "Czeka na potwierdzenie",
  INITIATED: "Rozpoczęto",
  FAILED: "Nieudana",
  CANCELLED: "Anulowana",
  REFUNDED: "Zwrócona",
};

/** Ile razy pytamy o wynik płatności BLIK (co 3 s, razem ok. 1,5 min). */
const MAX_POLLS = 30;

const typeDescriptions: Record<string, string> = {
  BUY_NOW: "Pomyślnie zakupiłeś przedmiot z aukcji. Po odebraniu ptaka potwierdź odbiór w panelu (Płatności).",
  WON_AUCTION: "Wygrana aukcja jest opłacona. Po odebraniu ptaka potwierdź odbiór w panelu (Płatności).",
  LISTING_FEE: "Aukcja jest teraz widoczna publicznie.",
  COMMISSION: "Prowizja serwisu została opłacona.",
};

const AuctionSuccess = () => {
  const [searchParams] = useSearchParams();
  const { session } = useAuth();
  const sessionId = searchParams.get("session_id");
  const [data, setData] = useState<PaymentSessionInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(sessionId));

  useEffect(() => {
    if (!sessionId || !session?.access_token) {
      if (sessionId && !session?.access_token) {
        setError("Zaloguj się, aby zobaczyć potwierdzenie płatności.");
      }
      setLoading(false);
      return;
    }

    // BLIK potwierdza się kilka sekund po powrocie ze Stripe – dopytujemy,
    // aż płatność będzie opłacona albo odrzucona.
    let cancelled = false;
    let timer: number | undefined;
    let polls = 0;
    const token = session.access_token;
    const load = () => {
      paymentService
        .getSessionInfo(sessionId, token)
        .then((info) => {
          if (cancelled) return;
          setData(info);
          setLoading(false);
          const settled = ["SUCCEEDED", "FAILED", "CANCELLED", "REFUNDED"].includes(info.status);
          if (!settled && polls++ < MAX_POLLS) {
            timer = window.setTimeout(load, 3000);
          }
        })
        .catch((err) => {
          if (cancelled) return;
          setError(err instanceof Error ? err.message : "Nie udało się pobrać danych");
          setLoading(false);
        });
    };
    load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [sessionId, session?.access_token]);

  const formatPrice = (value: number) =>
    `${value.toLocaleString("pl-PL", { minimumFractionDigits: 2 })} PLN`;

  if (loading) {
    return (
      <div className="min-h-screen">
        <Header />
        <div className="min-h-screen flex items-center justify-center pt-20">
          <p className="text-muted-foreground">Ładowanie potwierdzenia...</p>
        </div>
        <Footer />
      </div>
    );
  }

  if (!sessionId || error || !data) {
    return (
      <div className="min-h-screen">
        <Header />
        <div className="min-h-screen flex items-center justify-center pt-20 px-4 text-center">
          <div>
            <h1 className="font-display text-3xl text-foreground font-bold mb-4">
              Brak danych transakcji
            </h1>
            <p className="text-muted-foreground mb-6">
              {error ||
                "Otwórz tę stronę po powrocie ze Stripe (parametr session_id)."}
            </p>
            <Link
              to="/auctions"
              className="inline-block px-6 py-3 rounded-md border border-white/25 text-foreground hover:border-gold/30"
            >
              Powrót do aukcji
            </Link>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  const isPaid = data.status === "SUCCEEDED";
  const isFailed = ["FAILED", "CANCELLED"].includes(data.status);
  const title = isPaid
    ? typeLabels[data.type] ?? "Płatność zakończona"
    : isFailed
      ? "Płatność nie doszła do skutku"
      : data.status === "REFUNDED"
        ? "Płatność została zwrócona"
        : "Czekamy na potwierdzenie płatności";
  const description = isPaid
    ? typeDescriptions[data.type] ?? "Dziękujemy za płatność."
    : isFailed
      ? "Pieniądze nie zostały pobrane. Możesz spróbować ponownie ze strony aukcji."
      : data.status === "REFUNDED"
        ? "Aukcja została sprzedana, zanim płatność się zakończyła – pieniądze wracają na Twoje konto."
        : "Potwierdź płatność w aplikacji banku (BLIK). Ta strona odświeży się sama.";

  return (
    <div className="min-h-screen">
      <Header />
      <div className="min-h-screen py-12 pt-32">
        <div className="max-w-2xl mx-auto px-4">
          <div className="rounded-2xl border border-white/25 bg-black/70 backdrop-blur-xl p-8">
            <div className="text-center mb-8">
              {isPaid ? (
                <CheckCircle className="w-16 h-16 text-green-400 mx-auto mb-4" />
              ) : isFailed || data.status === "REFUNDED" ? (
                <XCircle className="w-16 h-16 text-amber-400 mx-auto mb-4" />
              ) : (
                <Loader2 className="w-16 h-16 text-amber-300 mx-auto mb-4 animate-spin" />
              )}
              <h1 className="font-display text-3xl text-foreground font-bold mb-2">
                {title}
              </h1>
              <p className="text-muted-foreground">{description}</p>
            </div>

            <div className="space-y-4 border-t border-white/15 pt-6">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Kwota</span>
                <span className="font-semibold">{formatPrice(data.amount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Aukcja</span>
                <span className="font-semibold">{data.auctionTitle}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground flex items-center gap-2">
                  <Clock className="w-4 h-4" /> Status
                </span>
                <span className="font-semibold">{statusLabels[data.status] ?? data.status}</span>
              </div>
            </div>

            <div className="mt-8 flex flex-col sm:flex-row gap-4">
              <Link
                to={`/auctions/${data.auctionId}`}
                className="flex-1 text-center py-3 px-6 rounded-md border border-white/25 hover:border-gold/30"
              >
                Zobacz aukcję
              </Link>
              <Link
                to="/auctions"
                className="flex-1 text-center py-3 px-6 rounded-md bg-gold text-navy font-medium"
              >
                Lista aukcji
              </Link>
            </div>
          </div>
        </div>
      </div>
      <Footer />
    </div>
  );
};

export default AuctionSuccess;
