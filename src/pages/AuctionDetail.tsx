import {
  useParams,
  useNavigate,
  Link,
  useSearchParams,
  useLocation,
} from "react-router-dom";
import { useEffect, useState, useMemo, useCallback, memo, lazy, Suspense, useRef } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  AlertCircle,
  Heart,
  Tag,
  Gavel,
  Sparkles,
  Eye,
  Clock,
  TrendingUp,
  Maximize2,
  ShieldCheck,
  MapPin,
  Zap,
  Award,
  FileText,
  CheckCircle2,
  ChevronRight,
  Layers,
  Activity,
  Target,
  Trophy,
  Crown,
  CreditCard,
  Mail,
  Phone,
  User,
} from "lucide-react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { PedigreeModal } from "@/components/gallery/PedigreeModal";
import { Button } from "@/components/ui/button";
import { FullscreenImageModal } from "@/components/ui/FullscreenImageModal";
import { useAuction, useBid } from "@/hooks/useAuctions";
import { AuctionCountDown } from "@/components/auction/AuctionCountDown";
import { useAuth } from "@/contexts/AuthContext";
import { auctionService } from "@/services/auctionService";
import { paymentService } from "@/services/paymentService";
import { reviewService } from "@/services/reviewService";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import ReviewForm from "@/components/ReviewForm";
import SellerReviews from "@/components/SellerReviews";
import { PremiumButton } from "@/components/ui/PremiumButton";
import { UnifiedModal } from "@/components/ui/UnifiedModal";
const UserPanel = lazy(() => import("@/components/UserPanel"));
import EditAuctionModal from "@/components/auction/EditAuctionModal";
import { trackMetric } from "@/services/metricsService";
import { toast } from "@/hooks/use-toast";
import type { Auction } from "@/types/auction";
import { formatCategory } from "@/utils/auction";
import { useSEO } from "@/hooks/useSEO";

const CONTENT_BACKGROUND =
  "radial-gradient(circle at top, rgba(66, 192, 206, 0.18), transparent 55%), linear-gradient(185deg, rgba(2, 10, 19, 0.96) 0%, rgba(6, 35, 46, 0.93) 45%, rgba(9, 61, 77, 0.9) 100%)";

const GOLD_LINE_BASE_STYLE: React.CSSProperties = {
  height: "4px",
  width: "100%",
  borderRadius: "999px",
  background:
    "linear-gradient(90deg, transparent 0%, rgba(166,142,78,0.2) 8%, rgba(166,142,78,0.95) 50%, rgba(166,142,78,0.2) 92%, transparent 100%)",
  clipPath: "polygon(0% 50%, 7% 0%, 93% 0%, 100% 50%, 93% 100%, 7% 100%)",
  boxShadow: "0 0 22px rgba(166, 142, 78, 0.35)",
  pointerEvents: "none",
};

const AuctionImage = memo(
  ({
    src,
    alt,
    className,
    onError,
    loading = "lazy",
  }: {
    src: string;
    alt: string;
    className: string;
    onError?: (e: React.SyntheticEvent<HTMLImageElement, Event>) => void;
    loading?: "eager" | "lazy";
  }) => (
    <img
      src={src}
      alt={alt}
      className={className}
      loading={loading}
      onError={onError}
    />
  ),
);
AuctionImage.displayName = "AuctionImage";

const AuctionDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { session, user, profile } = useAuth();
  const {
    auction,
    isLoading: loading,
    error,
    refetch: refetchAuction,
    viewersCount,
    isConnected,
  } = useAuction({ auctionId: id || "" });
  const isEnded = useMemo(() => {
    const statusUpper = String(auction?.status || "").toUpperCase();
    if (["ENDED", "ENDED_WAITING_PAYMENT", "COMPLETED", "CANCELLED"].includes(statusUpper)) {
      return true;
    }
    if (!auction?.endTime) return false;
    return new Date(auction.endTime).getTime() <= Date.now();
  }, [auction?.endTime, auction?.status]);

  // Re-check isEnded once when the auction is about to end
  const [, forceUpdate] = useState(0);
  useEffect(() => {
    if (!auction?.endTime || isEnded) return;
    const msLeft = new Date(auction.endTime).getTime() - Date.now();
    if (msLeft <= 0) return;
    const timer = setTimeout(() => forceUpdate((n) => n + 1), msLeft + 100);
    return () => clearTimeout(timer);
  }, [auction?.endTime, isEnded]);
  const [bidAmount, setBidAmount] = useState<string>("");
  const [isWatched, setIsWatched] = useState<boolean>(false);
  const [canReview, setCanReview] = useState(false);
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [isCheckoutLoading, setIsCheckoutLoading] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isPedigreeOpen, setIsPedigreeOpen] = useState(false);
  const [isImageModalOpen, setIsImageModalOpen] = useState(false);
  const [imageModalIndex, setImageModalIndex] = useState(0);
  const [activeImageIndex, setActiveImageIndex] = useState(0);

  // Verification modal state
  const [showVerificationModal, setShowVerificationModal] = useState(false);
  const [accountModalTab, setAccountModalTab] = useState<"overview" | "payments" | "profile">("overview");
  const [verificationMessage, setVerificationMessage] = useState({
    title: "",
    message: "",
  });
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [activeDetailTab, setActiveDetailTab] = useState<
    "details" | "history" | "documents"
  >("details");

  const token = session?.access_token ?? null;
  const {
    placeBid,
    isLoading: bidLoading,
    error: bidError,
    success: bidSuccess,
  } = useBid(id || "", auction?.endTime);

  // Demo preview for layout stress test (?demo=full)
  const isDemo = searchParams.get("demo") === "full";
  const demoAuction = useMemo<Auction | null>(() => {
    if (!isDemo) return null;
    return {
      id: "demo-auction",
      title:
        "SUPER DŁUGI TYTUŁ AUKCJI • GOŁĄB SUPER CHAMPION Z RODOWODEM – NAJLEPSZA LINIA LOTNIKÓW W EUROPIE • WIELOKROTNY LAUREAT • NIESAMOWITA GENETYKA • ODPORNOŚĆ • SZYBKOŚĆ • WYTRZYMAŁOŚĆ • PRECYZJA • WYGRANE MARATONY • LEGENDARNE DNA",
      description:
        "Ta aukcja prezentuje wyjątkowego gołębia pocztowego z linii mistrzów. Pełny opis zawiera historię lotów, genealogiczne informacje, wyniki w maratonach, a także szczegółowy opis kondycji, budowy, mięśni, skrzydeł i temperamentu. " +
        "W komplecie dokumenty i zdjęcia w wysokiej rozdzielczości. Dodatkowo szczegółowy rodowód oraz wyniki badań zdrowotnych. " +
        "Opis celowo jest ekstremalnie długi, aby zweryfikować zachowanie layoutu przy skrajnych przypadkach, sprawdzić line-height, zawijanie tekstu, marginesy, efekt glass i gradienty. " +
        "Sekcja uwzględnia: historię lotów (500 km, 700 km, 1000 km), kondycję (VO2 max, tętno spoczynkowe), mięśnie (sprężystość, siła), skrzydła (długość, elastyczność), " +
        "temperament (spokój w klatce, agresja w locie), inteligencję nawigacyjną (powroty w trudnych warunkach), odporność (wilgoć, niskie temperatury), " +
        "genetykę (linie Janssen, Koopman, Van Loon), oraz pełną listę badań weterynaryjnych. " +
        "Ta część tekstu powinna wypełnić kilka linii, aby sprawdzić czy kontener z glassmorphismem utrzymuje czytelność i nie generuje overflow na urządzeniach mobilnych i desktopowych.",
      startingPrice: 1000,
      currentPrice: 12500,
      buyNowPrice: 18000,
      reservePrice: 15000,
      endTime: new Date(Date.now() + 7 * 24 * 60 * 1000).toISOString(),
      snipeThresholdMinutes: 5,
      snipeExtensionMinutes: 5,
      minBidIncrement: 5,
      status: "active",
      reserveMet: false,
      category: "PIGEONS",
      pigeon: {
        ringNumber: "PL-2024-CHAMP-999999",
        eyeColor: "Bursztynowe",
        pigeonColor: "Niebieski nakrapiany",
        construction: "Mocna, kompaktowa",
        pedigreeUrl: "https://example.com/pedigree.pdf",
        vitality: "Wysoka",
        length: "Średnia",
        endurance: "Bardzo wysoka",
        forkStrength: "Mocna",
        forkAlignment: "Idealna",
        muscles: "Sprężyste",
        shoulders: "Szerokie",
        balance: "Perfekcyjny",
        back: "Stabilny",
        feathers: "Jedwabiste",
        purpose: "Maraton / długie dystanse",
        gender: "MALE",
        dnaCertificate: true,
        colorTraits: ["Deep blue", "Iridescent"],
        eyeTraits: ["Rich iris", "Clear circle"],
        bodyStructureTraits: ["Compact", "Aerodynamic"],
        breastboneTraits: ["Strong"],
        forkTraits: ["Tight"],
        musculatureTraits: ["Elastic"],
        backTraits: ["Straight"],
        wingTraits: ["Long primary"],
        wingBehaviorTraits: ["Fast return"],
        breedingValueTraits: ["High"],
        distanceTraits: ["800+ km"],
      },
      sex: "MALE",
      location: "Lubań, Polska",
      seller: {
        id: "seller-demo",
        username: "super-seller",
        firstName: "Jan",
        lastName: "Kowalski",
        email: "demo@example.com",
        phoneNumber: "+48 600 600 600",
        image: null,
        rating: 5,
        salesCount: 123,
      },
      images: [
        "/images/auth-hero.jpg",
        "/hero-pigeon.jpg",
        "/placeholder.svg",
        "/images/auth-hero.jpg",
      ],
      videos: [],
      documents: ["/placeholder.svg", "/images/auth-hero.jpg"],
      bids: [
        {
          id: "b1",
          amount: 12000,
          createdAt: new Date().toISOString(),
          bidder: { id: "u1", username: "anna-n" },
        },
        {
          id: "b2",
          amount: 11000,
          createdAt: new Date(Date.now() - 3600 * 1000).toISOString(),
          bidder: { id: "u2", username: "piotr-z" },
        },
      ],
      _count: { bids: 12, watchlist: 34 },
      views: 0,
    };
  }, [isDemo]);

  const displayAuction = isDemo && demoAuction ? demoAuction : auction;
  const dAuction = displayAuction;
  const isLoadingCurrent = loading && !isDemo;

  useSEO({
    title: dAuction?.title ? `${dAuction.title} - Aukcja` : "Aukcja Gołębia",
    description: dAuction?.description?.slice(0, 160) || "Licytuj elitarnego gołębia pocztowego na portalu Pałka MTM.",
    image: dAuction?.images?.[0],
  });

  const isOwner = useMemo(() => {
    if (!dAuction || !user) return false;
    return user.id === dAuction.seller?.id;
  }, [user, dAuction]);

  const minimumBidValue = useMemo(() => {
    if (!displayAuction) return 0;
    const hasBids = (displayAuction._count?.bids || 0) > 0;
    if (!hasBids && displayAuction.startingPrice != null) {
      return displayAuction.startingPrice;
    }
    return (
      (displayAuction.currentPrice || 0) + (displayAuction.minBidIncrement || 5)
    );
  }, [displayAuction]);

  const isPigeon = useMemo(() => {
    const cat = (displayAuction?.category || "").toUpperCase();
    return !cat.includes("SUPPLEMENT") && !cat.includes("ACCESSOR");
  }, [displayAuction?.category]);

  const isDocPdf = useCallback((u?: string | null) => {
    if (!u) return false;
    const clean = ((u.split("?")[0] ?? "").split("#")[0] ?? "").toLowerCase();
    return clean.endsWith(".pdf") || clean.includes("pdf");
  }, []);

  const isDocImage = useCallback((u?: string | null) => {
    if (!u) return false;
    const clean = ((u.split("?")[0] ?? "").split("#")[0] ?? "").toLowerCase();
    return (
      /\.(jpg|jpeg|png|gif|webp|bmp|tiff|svg)$/i.test(clean) ||
      (!clean.endsWith(".pdf") && !clean.includes("pdf"))
    );
  }, []);

  const pedigreeUrl = useMemo(() => {
    if (!isPigeon) return null;
    const fromPigeon = displayAuction?.pigeon?.pedigreeUrl || null;
    if (fromPigeon) return fromPigeon;
    const docs = Array.isArray(displayAuction?.documents)
      ? displayAuction!.documents
      : [];
    const doc =
      docs.find((d: string) => isDocPdf(d)) ||
      docs.find((d: string) => isDocImage(d)) ||
      docs[0] ||
      null;
    return doc || null;
  }, [displayAuction, isPigeon, isDocPdf, isDocImage]);

  const pedigreeImages = useMemo(() => {
    const imgs: string[] = [];
    if (
      displayAuction?.pigeon?.pedigreeUrl &&
      isDocImage(displayAuction.pigeon.pedigreeUrl)
    ) {
      imgs.push(displayAuction.pigeon.pedigreeUrl);
    }
    if (Array.isArray(displayAuction?.documents)) {
      imgs.push(...displayAuction!.documents.filter(isDocImage));
    }
    return Array.from(new Set(imgs));
  }, [displayAuction, isDocImage]);

  const openedPedigreeFromRoute = useRef(false);
  useEffect(() => {
    const wantsPedigree =
      location.hash === "#pedigree" || location.pathname.endsWith("/pedigree");
    if (!wantsPedigree) {
      openedPedigreeFromRoute.current = false;
      return;
    }
    if (
      !openedPedigreeFromRoute.current &&
      dAuction &&
      (pedigreeUrl || pedigreeImages.length > 0)
    ) {
      openedPedigreeFromRoute.current = true;
      setIsPedigreeOpen(true);
    }
  }, [location.hash, location.pathname, dAuction, pedigreeUrl, pedigreeImages.length]);

  const roleActions = useMemo(
    () => ({
      USER_REGISTERED: () => {
        setVerificationMessage({
          title: "Wymagana weryfikacja emaila",
          message:
            "Aby licytować, musisz najpierw zweryfikować swój adres email.\n\nSprawdź swoją skrzynkę odbiorczą i kliknij link weryfikacyjny.",
        });
        setShowVerificationModal(true);
        return false;
      },
      USER_EMAIL_VERIFIED: () => {
        setVerificationMessage({
          title: "Wymagana pełna weryfikacja",
          message:
            'Aby licytować, musisz uzupełnić swój profil i zweryfikować numer telefonu.\n\nKliknij "Uzupełnij profil" aby kontynuować.',
        });
        setShowVerificationModal(true);
        return false;
      },
      USER_FULL_VERIFIED: () => true,
      ADMIN: () => true,
    }),
    [],
  );

  const checkAccess = useCallback(() => {
    if (!user) {
      navigate(
        "/auth?mode=login&callbackUrl=" +
          encodeURIComponent(window.location.pathname),
      );
      return false;
    }
    if (!profile) return false;

    const action = roleActions[profile.role as keyof typeof roleActions];
    if (action) {
      return action();
    }
    return false;
  }, [navigate, profile, roleActions, user]);

  const [isAutoBid, setIsAutoBid] = useState<boolean>(false);
  const [maxBidAmount, setMaxBidAmount] = useState<string>("");
  const [isCardModalOpen, setIsCardModalOpen] = useState(false);
  const [isAttachCardLoading, setIsAttachCardLoading] = useState(false);

  const handleAttachCardRedirect = useCallback(async () => {
    if (!token) return;
    setIsAttachCardLoading(true);
    try {
      const res = await paymentService.createSetupSession(token);
      if (res.url) {
        window.location.assign(res.url);
      }
    } catch (e: any) {
      toast({
        title: "Błąd płatności",
        description: e.message || "Nie udało się otworzyć sesji Stripe.",
        variant: "destructive",
      });
    } finally {
      setIsAttachCardLoading(false);
    }
  }, [token]);

  const handleBid = useCallback(async () => {
    if (isOwner) return;
    if (!checkAccess()) return;
    if (!token || !dAuction) return;

    if (profile?.role !== "ADMIN" && !profile?.stripeCustomerId) {
      setIsCardModalOpen(true);
      return;
    }

    const amount = parseFloat(bidAmount);
    if (isNaN(amount)) return;

    if (isAutoBid) {
      const maxVal = parseFloat(maxBidAmount);
      if (isNaN(maxVal) || maxVal <= amount) {
        toast({
          title: "Błąd stawki",
          description: "Stawka maksymalna musi być większa niż oferta początkowa.",
          variant: "destructive",
        });
        return;
      }
      await placeBid({ amount, maxBid: maxVal, isProxy: true } as any);
    } else {
      await placeBid(amount as any);
    }

    if (!bidError) {
      setBidAmount("");
      setMaxBidAmount("");
    }
  }, [checkAccess, token, dAuction, placeBid, bidAmount, maxBidAmount, isAutoBid, bidError, isOwner, profile]);

  const handleQuickIncrement = useCallback(
    (inc: number) => {
      const min = minimumBidValue || 0;
      const current = Number(bidAmount);
      if (!Number.isFinite(current) || current < min) {
        setBidAmount(String(min + inc));
      } else {
        setBidAmount(String(current + inc));
      }
    },
    [bidAmount, minimumBidValue],
  );

  const handleAdminUpdate = async (data: {
    currentPrice?: number;
    buyNowPrice?: number;
    endTime?: string;
  }) => {
    if (!token || !id) return;
    try {
      await auctionService.adminUpdateAuction(id, data, token);
      refetchAuction();
      setIsEditModalOpen(false);
    } catch (error) {
      console.error("Failed to update auction:", error);
    }
  };

  const handleAdminCancel = async () => {
    if (!token || !id) return;
    try {
      await auctionService.adminCancelAuction(id, token);
      refetchAuction();
      setIsEditModalOpen(false);
    } catch (error) {
      console.error("Failed to cancel auction:", error);
    }
  };

  const startStripeCheckout = useCallback(async () => {
    if (isOwner) return;
    if (!checkAccess()) return;
    if (!token || !dAuction) return;
    setIsCheckoutLoading(true);
    try {
      const clientUrl = window.location.origin;
      const successUrl = `${clientUrl}/auctions/success?session_id={CHECKOUT_SESSION_ID}`;
      const cancelUrl = `${clientUrl}/auctions/cancel`;
      const res = await paymentService.createStripeCheckout(
        id!,
        token,
        successUrl,
        cancelUrl,
      );
      if (res.url) {
        try {
          const url = new URL(res.url);
          const isStripeHost =
            url.hostname === "checkout.stripe.com" ||
            (url.hostname.endsWith(".stripe.com") &&
              !url.hostname.includes("@"));

          if (url.protocol === "https:" && isStripeHost) {
            window.location.assign(url.href);
            return;
          }
          console.error("Blocked unsafe checkout URL:", res.url);
        } catch (e) {
          console.error("Malformed checkout URL:", res.url);
        }
      }
      toast({
        title: "Płatność niedostępna",
        description:
          "Nie udało się uruchomić płatności Stripe. Spróbuj ponownie lub skontaktuj się z obsługą.",
        variant: "destructive",
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Nie udało się przejść do płatności.";
      toast({
        title: "Błąd płatności",
        description: message,
        variant: "destructive",
      });
    } finally {
      setIsCheckoutLoading(false);
    }
  }, [checkAccess, token, dAuction, id, isOwner]);

  const handleBuyNow = useCallback(async () => {
    if (!dAuction?.buyNowPrice) return;
    await startStripeCheckout();
  }, [dAuction?.buyNowPrice, startStripeCheckout]);

  const toggleWatch = useCallback(async () => {
    if (!token || !id) return;
    try {
      if (isWatched) {
        const r = await auctionService.removeFromWatchlist(id, token);
        setIsWatched(!!r.watched);
      } else {
        const r = await auctionService.addToWatchlist(id, token);
        setIsWatched(!!r.watched);
      }
    } catch {
      console.warn("Failed to toggle watchlist");
    }
  }, [token, id, isWatched]);

  useEffect(() => {
    if (id) {
      trackMetric("AUCTION", id).catch(() => {});
    }
  }, [id]);

  useEffect(() => {
    const run = async () => {
      if (!token || !id) return;
      try {
        const r = await auctionService.isWatched(id, token);
        setIsWatched(!!r.watched);
      } catch {
        console.warn("Failed to load watch status");
      }
    };
    run();
  }, [token, id]);

  useEffect(() => {
    if (!token || !id || !isEnded || !auction) return;

    const checkReviewEligibility = async () => {
      try {
        const eligibility = await reviewService.canReview(id, token);
        setCanReview(eligibility.canReview);
        if (eligibility.canReview) {
          setShowReviewForm(true);
        }
      } catch (error) {
        console.error("Error checking review eligibility:", error);
      }
    };

    checkReviewEligibility();
  }, [token, id, isEnded, auction]);

  if (loading) {
    if (isLoadingCurrent && !displayAuction)
      return <div className="container mx-auto py-12">Ładowanie...</div>;
    if (!displayAuction)
      return (
        <div className="container mx-auto py-12 text-red-500">
          Nie znaleziono aukcji.
        </div>
      );
    return (
      <div className="min-h-screen">
        <Header />
        <main className="pt-24 pb-12">
          <div className="container mx-auto px-4">
            <div className="animate-pulse space-y-8">
              <div className="h-8 w-48 bg-muted rounded" />
              <div className="grid lg:grid-cols-2 gap-8">
                <div className="h-96 bg-muted rounded-2xl" />
                <div className="space-y-4">
                  <div className="h-12 bg-muted rounded" />
                  <div className="h-24 bg-muted rounded" />
                  <div className="h-32 bg-muted rounded" />
                </div>
              </div>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (error || !auction) {
    return (
      <div className="min-h-screen">
        <Header />
        <main className="pt-24 pb-12">
          <div className="container mx-auto px-4 text-center">
            <AlertCircle className="w-16 h-16 text-destructive mx-auto mb-4" />
            <h1 className="font-display text-3xl md:text-4xl lg:text-5xl text-foreground font-bold leading-tight mb-4">
              Nie znaleziono aukcji
            </h1>
            <p className="text-muted-foreground mb-6">
              {error?.message || "Aukcja o podanym ID nie istnieje."}
            </p>
            <Link to="/auctions">
              <Button variant="outline">
                <ArrowLeft className="w-4 h-4 mr-2" />
                Powrót do aukcji
              </Button>
            </Link>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  const handleReviewSubmitted = () => {
    setReviewSubmitted(true);
    setShowReviewForm(false);
  };

  return (
    <div className="min-h-screen">
      <Header />
      <main className="pt-24 pb-12">
        {dAuction ? (
          <div className="container mx-auto px-4">
            {/* Navigation & Breadcrumb */}
            <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-6">
                <Link
                  to="/auctions"
                  className="group flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-white/70 hover:text-white transition-all duration-300"
                >
                  <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
                  <span className="text-[11px] font-black uppercase tracking-widest">
                    Powrót do listy
                  </span>
                </Link>

                <div className="h-4 w-px bg-white/10 hidden sm:block" />

                <div className="hidden sm:flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-white/30">
                  <Link
                    to="/auctions"
                    className="hover:text-primary transition-colors"
                  >
                    Champions Pigeon Auction
                  </Link>
                  <span className="opacity-40">/</span>
                  <span className="text-white/70 line-clamp-1 max-w-[200px]">
                    {dAuction.title}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {/* Live WebSocket Status Indicator */}
                <div
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-2xl border backdrop-blur-md text-[10px] font-bold uppercase tracking-wider transition-all ${
                    isConnected
                      ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.15)]"
                      : "bg-rose-950/50 border-rose-500/50 text-rose-300 shadow-[0_0_12px_rgba(244,63,94,0.2)] animate-pulse"
                  }`}
                  title={
                    isConnected
                      ? "Połączenie WebSocket aktywne (aktualizacje na żywo)"
                      : "Utracono połączenie na żywo z serwerem aukcji"
                  }
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isConnected
                        ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]"
                        : "bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.9)]"
                    }`}
                  />
                  <span>{isConnected ? "Na żywo" : "Rozłączono"}</span>
                </div>

                {/* Verified Trust Tag */}
                <div className="flex items-center gap-3 px-4 py-2 rounded-2xl bg-black/40 border border-[#A68E4E]/50 backdrop-blur-md shadow-[0_0_15px_rgba(166,142,78,0.2)]">
                  <ShieldCheck className="w-4 h-4 text-amber-400" />
                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                    Aukcja Zweryfikowana • MTM Pałka Loft
                  </span>
                </div>
              </div>
            </div>

            {/* Offline Alert Bar if disconnected during active auction */}
            {!isConnected && !isEnded && (
              <div className="mb-6 p-3.5 rounded-2xl bg-rose-950/70 border border-rose-500/50 text-rose-200 text-xs flex flex-wrap items-center justify-between gap-4 backdrop-blur-md shadow-xl">
                <div className="flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
                  <span>
                    <strong>Uwaga:</strong> Utracono bezpośrednie połączenie na żywo z serwerem aukcji. Nowe oferty mogą nie pojawiać się automatycznie.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => refetchAuction()}
                  className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl text-[11px] uppercase tracking-wider transition-colors shadow-md"
                >
                  Odśwież teraz
                </button>
              </div>
            )}

            <div className="grid lg:grid-cols-2 gap-12 items-start relative">
              {/* Background Ambient Orbs */}
              <div className="pointer-events-none absolute -top-32 -left-32 w-[30rem] h-[30rem] bg-[#A68E4E]/15 rounded-full blur-[120px] animate-pulse" />
              <div className="pointer-events-none absolute -bottom-32 -right-32 w-[30rem] h-[30rem] bg-[#A68E4E]/30 rounded-full blur-[120px] animate-pulse" />

              {/* Column 1: Gallery & Seller Trust */}
              <div className="space-y-6 relative z-10">
                {/* Main Glass Gallery Card */}
                <div
                  className="aspect-square rounded-[2.5rem] overflow-hidden relative cursor-pointer backdrop-blur-md"
                  style={{
                    background: "transparent",
                    border: "2px solid rgba(166,142,78,0.7)",
                    boxShadow:
                      "0 0 12px rgba(166,142,78,0.25), 0 0 30px rgba(166,142,78,0.1), inset 0 0 0 1px rgba(166,142,78,0.08), 0 24px 60px rgba(0,0,0,0.6)",
                  }}
                  onClick={() => {
                    setImageModalIndex(activeImageIndex);
                    setIsImageModalOpen(true);
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  {/* Transparent Protection Overlay */}
                  <div
                    className="absolute inset-0 z-20 bg-transparent select-none"
                    onContextMenu={(e) => e.preventDefault()}
                    onDragStart={(e) => e.preventDefault()}
                  />
                  {/* Top Accent Line like Footer */}
                  <div className="absolute top-0 left-0 w-full h-[15px] bg-gradient-to-b from-[#A68E4E]/40 via-[#A68E4E]/20 to-transparent pointer-events-none opacity-90 z-20" />
                  <div className="absolute top-0 left-0 w-full h-[1.5px] bg-gradient-to-r from-[#A68E4E] via-[#C5A95D] to-[#A68E4E] shadow-[0_0_20px_rgba(166,142,78,0.8)] z-20" />
                  <AuctionImage
                    src={dAuction.images?.[activeImageIndex] || dAuction.images?.[0] || "/placeholder.svg"}
                    alt=""
                    className="absolute inset-0 w-full h-full object-cover blur-3xl opacity-30 scale-110 select-none pointer-events-none"
                    loading="lazy"
                  />
                  <AuctionImage
                    src={dAuction.images?.[activeImageIndex] || dAuction.images?.[0] || "/placeholder.svg"}
                    alt={dAuction.title || "Zdjęcie aukcji"}
                    className="relative z-10 w-full h-full object-contain object-center filter brightness-[1.08] contrast-[1.05] drop-shadow-[0_15px_30px_rgba(0,0,0,0.8)] select-none pointer-events-none"
                    loading="eager"
                  />
                  <div className="absolute inset-0 z-20 pointer-events-none bg-gradient-to-tr from-[#070e1e]/20 via-transparent to-white/5" />

                  {/* Top Badge Overlay */}
                  <div className="absolute top-4 left-4 right-4 z-30 flex items-center justify-between pointer-events-none">
                    <div className="flex items-center gap-2">
                      {isPigeon && (
                        <span className="px-3.5 py-1.5 rounded-full bg-[#070e1e]/90 backdrop-blur-md border border-[#A68E4E]/50 text-[#A68E4E] text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5 shadow-lg">
                          <Award className="w-3.5 h-3.5 text-[#A68E4E]" />
                          Certyfikat Genetyczny
                        </span>
                      )}
                    </div>
                    {dAuction.images && dAuction.images.length > 0 && (
                      <span className="px-3 py-1.5 rounded-full bg-[#070e1e]/90 backdrop-blur-md border border-[#A68E4E]/40 text-[#A68E4E] text-[11px] font-bold tracking-wider flex items-center gap-1.5 shadow-md">
                        <Maximize2 className="w-3.5 h-3.5 text-[#A68E4E]" />
                        {activeImageIndex + 1} / {dAuction.images.length}
                      </span>
                    )}
                  </div>
                </div>

                {/* Thumbnails Row */}
                {dAuction.images && dAuction.images.length > 1 && (
                  <div className="grid grid-cols-5 gap-3">
                    {dAuction.images.map((img, idx) => (
                      <button
                        key={idx}
                        type="button"
                        aria-label={`Pokaż zdjęcie ${idx + 1}`}
                        onClick={() => setActiveImageIndex(idx)}
                        className={`aspect-square rounded-2xl overflow-hidden glass-vault border-2 ${activeImageIndex === idx ? "border-[#A68E4E] ring-4 ring-[#A68E4E]/30" : "border-[#A68E4E]/30 opacity-80"}`}
                      >
                        <AuctionImage
                          src={img}
                          alt={`${dAuction.title || "Gołąb"} - miniatura ${idx + 1}`}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}

                {/* Pedigree Images Section */}
                {isPigeon && (pedigreeImages.length > 0 || Boolean(pedigreeUrl)) && (
                  <div
                    className="p-5 rounded-3xl space-y-3"
                    style={{
                      backgroundImage: CONTENT_BACKGROUND,
                      backgroundColor: "#010509",
                      border: "2px solid rgba(166,142,78,0.7)",
                      boxShadow:
                        "0 0 12px rgba(166,142,78,0.25), 0 0 30px rgba(166,142,78,0.1), inset 0 0 0 1px rgba(166,142,78,0.08), 0 24px 60px rgba(0,0,0,0.6)",
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-[#A68E4E]" />
                        <h3 className="text-white text-xs font-black uppercase tracking-wider">
                          Dokumenty Rodowodu
                        </h3>
                      </div>
                      <button
                        onClick={() => setIsPedigreeOpen(true)}
                        className="text-[#A68E4E] hover:text-white text-xs font-black uppercase tracking-wider transition-colors flex items-center gap-1"
                      >
                        Zobacz rodowód <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {pedigreeImages.length > 0 ? (
                      <div className="grid grid-cols-3 gap-3">
                        {pedigreeImages.slice(0, 3).map((img, idx) => (
                          <button
                            key={idx}
                            onClick={() => setIsPedigreeOpen(true)}
                            className="aspect-square rounded-xl overflow-hidden glass-vault border border-[#A68E4E]/30 hover:border-[#A68E4E] transition-all duration-300 hover:scale-105 group/ped"
                          >
                            <AuctionImage
                              src={img || "/placeholder.svg"}
                              alt={`Rodowód ${dAuction.title || "gołębia"} - strona ${idx + 1}`}
                              className="w-full h-full object-cover transition-transform duration-500 group-hover/ped:scale-110"
                              onError={(e: React.SyntheticEvent<HTMLImageElement, Event>) => {
                                (e.target as HTMLImageElement).src = "/placeholder.svg";
                              }}
                            />
                          </button>
                        ))}
                      </div>
                    ) : (
                      <button
                        onClick={() => setIsPedigreeOpen(true)}
                        className="w-full py-4 px-4 rounded-xl border border-[#A68E4E]/40 hover:border-[#A68E4E] bg-[#A68E4E]/10 hover:bg-[#A68E4E]/20 transition-all flex items-center justify-center gap-3 text-[#A68E4E] group/pedbtn"
                      >
                        <FileText className="w-6 h-6 text-[#A68E4E] group-hover/pedbtn:scale-110 transition-transform" />
                        <span className="text-xs font-bold uppercase tracking-wider text-white">
                          Otwórz oficjalny rodowód (PDF)
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {/* Seller Trust Card */}
                {dAuction.seller && (
                  <div
                    className="p-6 rounded-3xl flex items-center justify-between gap-4"
                    style={{
                      backgroundImage: CONTENT_BACKGROUND,
                      backgroundColor: "#010509",
                      border: "2px solid rgba(166,142,78,0.7)",
                      boxShadow:
                        "0 0 12px rgba(166,142,78,0.25), 0 0 30px rgba(166,142,78,0.1), inset 0 0 0 1px rgba(166,142,78,0.08), 0 24px 60px rgba(0,0,0,0.6)",
                    }}
                  >
                    <div className="flex items-center gap-4">
                      <div className="relative">
                        <div className="w-14 h-14 rounded-2xl bg-[#A68E4E]/20 border-2 border-[#A68E4E] flex items-center justify-center font-black text-xl text-[#A68E4E] overflow-hidden shadow-lg">
                          {dAuction.seller.image ? (
                            <img
                              src={dAuction.seller.image}
                              alt={`Avatar hodowcy ${dAuction.seller.username || dAuction.seller.firstName || ""}`}
                              className="w-full h-full object-cover"
                              loading="lazy"
                            />
                          ) : (
                            (dAuction.seller.username || dAuction.seller.firstName || "S").charAt(0).toUpperCase()
                          )}
                        </div>
                        <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-emerald-400 border-2 border-[#0c1427] flex items-center justify-center">
                          <CheckCircle2 className="w-3.5 h-3.5 text-black" />
                        </div>
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-white font-black text-base tracking-tight">
                            {dAuction.seller.username || `${dAuction.seller.firstName || ""} ${dAuction.seller.lastName || ""}`.trim() || "Hodowca Pałka MTM"}
                          </h4>
                          <span className="px-2 py-0.5 rounded-md bg-[#A68E4E]/20 text-[#A68E4E] text-[9px] font-black uppercase tracking-wider border border-[#A68E4E]/40">
                            Weryfikowany
                          </span>
                        </div>
                        <p className="text-xs text-white/60 flex items-center gap-2 mt-1">
                          <MapPin className="w-3.5 h-3.5 text-[#A68E4E]" />
                          {dAuction.location || "Lubań, Polska"}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="flex items-center justify-end gap-1 text-[#A68E4E]">
                        {dAuction.seller.rating > 0 ? (
                          <>
                            <span>★</span>
                            <span className="text-xs font-bold text-white ml-0.5">
                              {dAuction.seller.rating.toFixed(1)}
                            </span>
                          </>
                        ) : (
                          <span className="text-xs font-bold text-white/60">Brak ocen</span>
                        )}
                      </div>
                      <p className="text-[10px] text-white/50 uppercase tracking-widest font-black mt-1">
                        {dAuction.seller.salesCount > 0
                          ? `${dAuction.seller.salesCount} ukończ. sprzedaży`
                          : "Nowy sprzedawca"}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Column 2: Info Dashboard */}
              <div className="flex flex-col h-full relative z-10">
                {/* Single Unified Auction Dashboard Container */}
                <div
                  className="rounded-[2.5rem] overflow-hidden relative group h-full flex flex-col"
                  style={{
                    backgroundImage: CONTENT_BACKGROUND,
                    backgroundColor: "#010509",
                    border: "2px solid rgba(166,142,78,0.7)",
                    boxShadow:
                      "0 0 12px rgba(166,142,78,0.25), 0 0 30px rgba(166,142,78,0.1), inset 0 0 0 1px rgba(166,142,78,0.08), 0 24px 60px rgba(0,0,0,0.6)",
                  }}
                >
                  {/* Top Accent Line like Footer */}
                  <div className="absolute top-0 left-0 w-full h-[15px] bg-gradient-to-b from-[#A68E4E]/40 via-[#A68E4E]/20 to-transparent pointer-events-none opacity-90 z-20" />
                  <div className="absolute top-0 left-0 w-full h-[1.5px] bg-gradient-to-r from-[#A68E4E] via-[#C5A95D] to-[#A68E4E] shadow-[0_0_20px_rgba(166,142,78,0.8)] z-20" />

                  {/* Section 0: Enhanced Header (Category, Status, Bids, Views, Watch) */}
                  <div className="p-8 relative">
                    <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="px-4 py-1.5 rounded-full bg-[#A68E4E]/20 text-[#A68E4E] border border-[#A68E4E]/40 text-[10px] font-black uppercase tracking-[0.2em]">
                          {formatCategory(dAuction.category)}
                        </span>
                        {isEnded ? (
                          <span className="px-4 py-1.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-black uppercase tracking-[0.2em]">
                            Zakończona
                          </span>
                        ) : (
                          <div className="flex items-center gap-2 px-4 py-1.5 rounded-full bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 text-[10px] font-black uppercase tracking-[0.2em]">
                            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
                            Aktywna
                          </div>
                        )}

                        <div className="h-4 w-px bg-white/20 mx-1 hidden sm:block" />

                        <div className="flex items-center gap-4">
                          {dAuction.startingPrice != null && (
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] text-[#A68E4E]/70 uppercase tracking-widest font-black">
                                Ofert:
                              </span>
                              <span className="text-[12px] font-bold text-[#A68E4E]">
                                {dAuction._count?.bids || 0}
                              </span>
                            </div>
                          )}
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] text-[#A68E4E]/70 uppercase tracking-widest font-black">
                              Obserwują:
                            </span>
                            <span className="text-[12px] font-bold text-[#A68E4E]">
                              {dAuction._count?.watchlist || 0}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] text-emerald-300 uppercase tracking-widest font-black">
                              Przegląda:
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                              <span className="text-[12px] font-bold text-emerald-300">
                                {viewersCount > 0 ? viewersCount : 1}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <button
                        onClick={toggleWatch}
                        className={`flex items-center gap-2 px-4 py-1.5 rounded-full border transition-all ${isWatched ? "bg-rose-500/30 border-rose-400/60 text-rose-200" : "bg-white/10 border-white/20 text-slate-100 hover:text-white hover:bg-white/20"}`}
                      >
                        <Heart
                          className={`w-3.5 h-3.5 ${isWatched ? "fill-current" : ""}`}
                        />
                        <span className="text-[10px] font-black uppercase tracking-wider">
                          {isWatched ? "Obserwujesz" : "Obserwuj"}
                        </span>
                      </button>
                    </div>
                    <h1 className="font-display text-3xl md:text-5xl font-extrabold text-white leading-tight tracking-tight drop-shadow-lg">
                      {dAuction.title}
                    </h1>
                  </div>

                  {/* Gold Separator Line like ChampionCard */}
                  <div className="px-8"><div style={GOLD_LINE_BASE_STYLE} /></div>

                  {/* Section 1: Bidding & Price (The "Hot" Zone) */}
                  <div className="p-8 relative">
                    <div className="flex flex-wrap items-center justify-between gap-6 mb-10">
                      <div className="min-w-fit">
                        <p className="text-[11px] text-[#A68E4E]/80 uppercase tracking-[0.2em] font-black mb-1">
                          {dAuction.startingPrice != null
                            ? "Aktualna cena"
                            : "Cena"}
                        </p>
                        <div className="flex items-baseline gap-2">
                          <span className="text-4xl md:text-5xl font-black text-[#A68E4E] tracking-tighter drop-shadow-[0_0_25px_rgba(166,142,78,0.4)]">
                            {dAuction.currentPrice
                              ? dAuction.currentPrice.toLocaleString("pl-PL")
                              : "0"}
                          </span>
                          <span className="text-base font-black text-[#A68E4E] uppercase tracking-widest mb-1">
                            PLN
                          </span>
                        </div>
                      </div>
                      {!isEnded && (
                        <div className="min-w-fit flex flex-col items-end gap-2">
                          <div className="bg-[#020a13]/90 border-2 border-[rgba(166,142,78,0.7)] px-6 py-4 rounded-2xl flex flex-col items-start gap-1.5 backdrop-blur-md shadow-[0_0_25px_rgba(166,142,78,0.3)]">
                            <p className="text-[10px] text-[#A68E4E] uppercase tracking-[0.2em] font-black leading-none">
                              Koniec za
                            </p>
                            <div className="text-2xl font-black text-white tabular-nums tracking-tight leading-none">
                              <AuctionCountDown endTime={dAuction.endTime} />
                            </div>
                          </div>
                          {dAuction.isExtended && (
                            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#A68E4E]/20 border border-[#A68E4E]/40 text-[#A68E4E] text-[10px] font-bold tracking-wide animate-pulse">
                              <Sparkles className="w-3 h-3 text-[#A68E4E]" />
                              <span>Aukcja przedłużona o +5 min (Anti-Sniping)</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {String(dAuction.status).toUpperCase() === "WAITING_FOR_FEE" && isOwner && (
                      <div className="flex flex-col gap-3">
                        <div className="w-full flex items-center justify-center gap-3 p-6 bg-amber-500/10 border border-amber-500/50 rounded-2xl text-amber-400 text-sm font-medium backdrop-blur-sm">
                          <AlertCircle className="w-5 h-5 text-amber-400" />
                          Ta aukcja oczekuje na opłacenie opłaty wystawieniowej.
                        </div>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                onClick={async () => {
                                  try {
                                    const res = await paymentService.createListingFeeCheckout(dAuction.id, session?.access_token ?? null);
                                    if ('url' in res && res.url) {
                                      window.location.href = res.url;
                                    }
                                  } catch (err) {
                                    toast({ title: "Błąd", description: "Nie udało się utworzyć płatności", variant: "destructive" });
                                  }
                                }}
                                className="w-full px-4 py-4 rounded-2xl font-black uppercase tracking-wider transition-all text-[12px] whitespace-nowrap bg-gradient-to-r from-[#A68E4E] via-amber-500 to-yellow-400 text-zinc-950 shadow-lg shadow-amber-500/30 hover:scale-[1.02] border-0"
                              >
                                Opłać opłatę wystawieniową
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              Opłata jest wymagana, aby Twoja aukcja stała się widoczna dla kupujących na platformie.
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
                    )}

                    {String(dAuction.status).toUpperCase() === "ENDED_WAITING_PAYMENT" && isOwner && (
                      <div className="w-full flex items-center justify-center gap-3 p-6 bg-emerald-500/10 border border-emerald-500/50 rounded-2xl text-emerald-400 text-sm font-medium backdrop-blur-sm">
                        <AlertCircle className="w-5 h-5 shrink-0 text-emerald-400" />
                        Aukcja zakończona sukcesem! Czekamy na płatność kupującego. Po jej zaksięgowaniu zobaczysz jego dane kontaktowe i otrzymasz wypłatę pomniejszoną o prowizję serwisu.
                      </div>
                    )}

                    {String(dAuction.status).toUpperCase() === "ENDED_WAITING_PAYMENT" && !isOwner && dAuction.isWinner && (
                      <div className="flex flex-col gap-3">
                        <div className="w-full flex items-center justify-center gap-3 p-5 bg-amber-500/10 border border-amber-500/40 rounded-2xl text-amber-200 text-sm font-medium backdrop-blur-sm">
                          <Trophy className="w-5 h-5 shrink-0 text-[#A68E4E]" />
                          Gratulacje! Wygrałeś tę aukcję. Opłać zakup, aby odblokować dane kontaktowe sprzedającego.
                        </div>
                        <Button
                          onClick={startStripeCheckout}
                          disabled={isCheckoutLoading}
                          className="w-full py-4 rounded-2xl font-black uppercase tracking-wider text-xs bg-gradient-to-r from-[#A68E4E] via-amber-500 to-yellow-400 text-zinc-950 shadow-lg hover:scale-[1.01] border-0"
                        >
                          <CreditCard className="w-4 h-4 mr-2" />
                          {isCheckoutLoading ? "Przetwarzanie..." : "Opłać wygraną aukcję (Stripe)"}
                        </Button>
                      </div>
                    )}

                    {String(dAuction.status).toUpperCase() === "ENDED_WAITING_PAYMENT" && !isOwner && !dAuction.isWinner && (
                      <div className="w-full flex items-center justify-center gap-3 p-6 bg-black/30 border border-[#A68E4E]/30 rounded-2xl text-white/60 text-sm font-medium backdrop-blur-sm">
                        <AlertCircle className="w-5 h-5 shrink-0 text-amber-400" />
                        Aukcja zakończona — oczekuje na płatność zwycięzcy.
                      </div>
                    )}

                    {String(dAuction.status).toUpperCase() === "COMPLETED" && (
                      <div className="w-full flex items-center justify-center gap-3 p-5 bg-emerald-500/10 border border-emerald-500/40 rounded-2xl text-emerald-300 text-sm font-medium backdrop-blur-sm">
                        <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400" />
                        Aukcja została zakończona i opłacona.
                      </div>
                    )}

                    {dAuction.canViewContact && (() => {
                      const counterparty = isOwner
                        ? dAuction.winner ??
                          (dAuction.bids?.find((b) => b.bidder?.email || (b.bidder as any)?.phoneNumber)
                            ?.bidder as any)
                        : dAuction.seller;
                      const roleLabel = isOwner ? "Dane kontaktowe kupującego" : "Dane kontaktowe sprzedającego";
                      if (!counterparty) return null;
                      const fullName = [counterparty.firstName, counterparty.lastName]
                        .filter(Boolean)
                        .join(" ")
                        .trim();
                      return (
                        <div className="mt-4 p-5 rounded-2xl bg-black/40 border border-[#A68E4E]/45 space-y-2.5">
                          <h4 className="text-xs font-black uppercase tracking-[0.18em] text-[#A68E4E] flex items-center gap-2">
                            <User className="w-4 h-4" />
                            {roleLabel}
                          </h4>
                          <div className="text-sm text-white/90 font-semibold">
                            {fullName || counterparty.username || "Użytkownik"}
                          </div>
                          {counterparty.email && (
                            <div className="flex items-center gap-2 text-xs text-white/80">
                              <Mail className="w-3.5 h-3.5 text-[#A68E4E]" />
                              <a href={`mailto:${counterparty.email}`} className="hover:text-[#A68E4E] underline-offset-2 hover:underline">
                                {counterparty.email}
                              </a>
                            </div>
                          )}
                          {counterparty.phoneNumber && (
                            <div className="flex items-center gap-2 text-xs text-white/80">
                              <Phone className="w-3.5 h-3.5 text-[#A68E4E]" />
                              <a href={`tel:${counterparty.phoneNumber}`} className="hover:text-[#A68E4E] underline-offset-2 hover:underline">
                                {counterparty.phoneNumber}
                              </a>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {((dAuction.status as string) === "ACTIVE" || dAuction.status === "active") && !isEnded && (
                      <div className="flex flex-col gap-3">
                        {isOwner ? (
                          <div className="w-full flex items-center justify-center gap-3 p-6 bg-black/30 border border-[#A68E4E]/30 rounded-2xl text-white/60 text-sm font-medium backdrop-blur-sm">
                            <AlertCircle className="w-5 h-5 text-amber-400" />
                            {dAuction.startingPrice != null &&
                            dAuction.buyNowPrice
                              ? "To jest Twoja aukcja. Nie możesz licytować ani kupować własnych przedmiotów."
                              : dAuction.startingPrice != null
                                ? "To jest Twoja aukcja. Nie możesz licytować własnych przedmiotów."
                                : "To jest Twoja aukcja. Nie możesz kupować własnych przedmiotów."}
                          </div>
                        ) : (
                          <>
                            {dAuction.startingPrice != null && (
                              <div className="w-full flex flex-col gap-2 p-3.5 rounded-2xl bg-black/30 border border-[#A68E4E]/40 backdrop-blur-sm">
                                <div className="flex items-center justify-between">
                                  <label className="flex items-center gap-2 cursor-pointer select-none">
                                    <input
                                      type="checkbox"
                                      checked={isAutoBid}
                                      onChange={(e) => setIsAutoBid(e.target.checked)}
                                      className="w-4 h-4 rounded border-[#A68E4E]/50 accent-[#A68E4E]"
                                    />
                                    <span className="text-xs font-bold text-[#A68E4E] uppercase tracking-wider">
                                      Auto-Bid (Stawka Maksymalna)
                                    </span>
                                  </label>
                                  <span className="text-[10px] text-white/50">
                                    System sam przelicytuje rywali do limitu
                                  </span>
                                </div>
                                {isAutoBid && (
                                  <div className="flex items-center gap-2 mt-1">
                                    <input
                                      type="number"
                                      value={maxBidAmount}
                                      onChange={(e) => setMaxBidAmount(e.target.value)}
                                      placeholder={`Kwota maksymalna (np. ${((minimumBidValue || 0) + 500).toLocaleString("pl-PL")})`}
                                      className="flex-1 bg-black/40 border border-[#A68E4E]/60 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#A68E4E] font-bold"
                                    />
                                    <span className="text-xs font-bold text-[#A68E4E]">PLN MAX</span>
                                  </div>
                                )}
                              </div>
                            )}

                            <div className="flex flex-wrap lg:flex-nowrap items-stretch gap-2">
                              {dAuction.startingPrice != null && (
                                <div className="space-y-2 flex-1">
                                  <div className="flex flex-wrap lg:flex-nowrap items-stretch gap-2">
                                    <div className="relative flex-[1.2] min-w-[110px] group/input">
                                      <input
                                        type="number"
                                        value={bidAmount}
                                        onChange={(e) =>
                                          setBidAmount(e.target.value)
                                        }
                                        placeholder={`${minimumBidValue ? minimumBidValue.toLocaleString("pl-PL") : "0"}+`}
                                        className="w-full h-full bg-black/40 border-2 border-[rgba(166,142,78,0.7)] rounded-2xl px-4 py-4 text-white focus:outline-none focus:ring-2 focus:ring-[#A68E4E] transition-all font-bold group-hover/input:border-[#A68E4E] text-sm placeholder:text-white/30"
                                      />
                                    </div>
                                    <TooltipProvider>
                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <PremiumButton
                                            onClick={handleBid}
                                            disabled={bidLoading}
                                            wrapperClassName="flex-1"
                                            className="w-full px-4 py-4 h-auto rounded-2xl font-black uppercase tracking-wider transition-all text-[12px] whitespace-nowrap gold-button text-zinc-950 border-0 shadow-lg"
                                            style={{
                                              backgroundImage:
                                                "linear-gradient(135deg, rgba(166,142,78,0.9), rgba(166,142,78,0.8))",
                                              color: "#0f0f0f",
                                            }}
                                            magneticStrength={0.15}
                                          >
                                            <Gavel className="w-3.5 h-3.5 mr-1.5" />
                                            {isAutoBid ? "Ustaw Auto-Bid" : "Licytuj"}
                                          </PremiumButton>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                          {isAutoBid 
                                            ? "Ustaw maksymalną kwotę, do której system będzie automatycznie przebijał rywali." 
                                            : "Złóż ofertę na podaną kwotę."}
                                        </TooltipContent>
                                      </Tooltip>
                                    </TooltipProvider>
                                  </div>
                                   <div className="flex flex-wrap items-center gap-1.5 pt-1.5">
                                     <span className="text-[9px] text-[#A68E4E] uppercase font-black tracking-widest mr-1">
                                       Szybkie stawki:
                                     </span>
                                     {minimumBidValue > 0 && (
                                       <button
                                         type="button"
                                         onClick={() => setBidAmount(String(minimumBidValue))}
                                         className="px-2.5 py-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/50 text-emerald-300 text-[10px] font-black tracking-wider transition-all duration-300 hover:scale-105 active:scale-95"
                                         title={`Ustaw minimalną stawkę: ${minimumBidValue.toLocaleString("pl-PL")} zł`}
                                       >
                                         Min: {minimumBidValue.toLocaleString("pl-PL")} zł
                                       </button>
                                     )}
                                     {[50, 100, 250, 500].map((inc) => (
                                       <button
                                         key={inc}
                                         type="button"
                                         onClick={() => handleQuickIncrement(inc)}
                                         className="px-2.5 py-1 rounded-xl bg-[#A68E4E]/10 hover:bg-[#A68E4E]/25 border border-[rgba(166,142,78,0.5)] text-[#A68E4E] text-[10px] font-black tracking-wider transition-all duration-300 hover:scale-105 active:scale-95"
                                       >
                                         +{inc} zł
                                       </button>
                                     ))}
                                     {Boolean(bidAmount) && (
                                       <button
                                         type="button"
                                         onClick={() => setBidAmount("")}
                                         className="px-2 py-1 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white/50 hover:text-white text-[10px] font-bold tracking-wider transition-all"
                                         title="Wyczyść kwotę"
                                       >
                                         ✕
                                       </button>
                                     )}
                                   </div>
                                </div>
                              )}
                              {dAuction.buyNowPrice && (
                                <div className="relative group/buynow flex-1">
                                  <TooltipProvider>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <PremiumButton
                                          onClick={handleBuyNow}
                                          wrapperClassName="w-full h-full"
                                          className="relative w-full h-full px-4 py-4 rounded-2xl font-black uppercase tracking-wider transition-all text-[12px] whitespace-nowrap gold-button text-zinc-950 border-0 shadow-lg"
                                          style={{
                                            backgroundImage:
                                              "linear-gradient(135deg, rgba(166,142,78,0.9), rgba(166,142,78,0.8))",
                                            color: "#0f0f0f",
                                          }}
                                          disabled={isCheckoutLoading}
                                          magneticStrength={0.15}
                                        >
                                          {isCheckoutLoading
                                            ? "Przetwarzanie..."
                                            : "Kup teraz"}
                                        </PremiumButton>
                                      </TooltipTrigger>
                                      <TooltipContent>
                                        Natychmiastowe zakończenie aukcji i zakup za z góry ustaloną kwotę (Kup Teraz).
                                      </TooltipContent>
                                    </Tooltip>
                                  </TooltipProvider>
                                </div>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Gold Separator Line like ChampionCard */}
                  <div className="px-8"><div style={GOLD_LINE_BASE_STYLE} /></div>

                  {/* Section 3: Deep Details (Tabbed View) */}
                  <div className="p-8">
                    {/* Navigation Buttons (The "Separate Buttons") */}
                    <div className="flex flex-wrap gap-2 mb-8 p-1.5 bg-[#03131c]/60 rounded-2xl border-2 border-[rgba(166,142,78,0.7)] shadow-lg">
                      <button
                        onClick={() => setActiveDetailTab("details")}
                        className={`flex-1 min-w-[120px] px-6 py-3.5 rounded-xl text-[11px] font-black uppercase tracking-widest transition-all duration-300 ${activeDetailTab === "details" ? "gold-button text-zinc-950 font-extrabold shadow-lg scale-[1.02] border-0" : "text-[#A68E4E]/70 hover:text-white hover:bg-white/10"}`}
                        style={
                          activeDetailTab === "details"
                            ? {
                                backgroundImage:
                                  "linear-gradient(135deg, rgba(166,142,78,0.9), rgba(166,142,78,0.8))",
                                color: "#0f0f0f",
                              }
                            : {}
                        }
                      >
                        Informacje
                      </button>
                      <button
                        onClick={() => setActiveDetailTab("history")}
                        className={`flex-1 min-w-[120px] px-6 py-3.5 rounded-xl text-[11px] font-black uppercase tracking-widest transition-all duration-300 ${activeDetailTab === "history" ? "gold-button text-zinc-950 font-extrabold shadow-lg scale-[1.02] border-0" : "text-[#A68E4E]/70 hover:text-white hover:bg-white/10"}`}
                        style={
                          activeDetailTab === "history"
                            ? {
                                backgroundImage:
                                  "linear-gradient(135deg, rgba(166,142,78,0.9), rgba(166,142,78,0.8))",
                                color: "#0f0f0f",
                              }
                            : {}
                        }
                      >
                        Historia ({dAuction.bids?.length || 0})
                      </button>
                      {dAuction.documents && dAuction.documents.length > 0 && (
                        <button
                          onClick={() => setActiveDetailTab("documents")}
                          className={`flex-1 min-w-[120px] px-6 py-3.5 rounded-xl text-[11px] font-black uppercase tracking-widest transition-all duration-300 ${activeDetailTab === "documents" ? "gold-button text-zinc-950 font-extrabold shadow-lg scale-[1.02] border-0" : "text-[#A68E4E]/70 hover:text-white hover:bg-white/10"}`}
                          style={
                            activeDetailTab === "documents"
                              ? {
                                  backgroundImage:
                                    "linear-gradient(135deg, rgba(166,142,78,0.9), rgba(166,142,78,0.8))",
                                  color: "#0f0f0f",
                                }
                              : {}
                          }
                        >
                          Dokumenty ({dAuction.documents.length})
                        </button>
                      )}
                    </div>

                    {/* Content Section */}
                    <div className="relative min-h-[400px]">
                      {activeDetailTab === "details" && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.98 }}
                          animate={{ opacity: 1, scale: 1 }}
                          className="space-y-6"
                        >
                          <div className="border-2 border-[rgba(166,142,78,0.7)] rounded-[2.5rem] overflow-hidden bg-black/40 backdrop-blur-md shadow-2xl">
                            <div className="grid grid-cols-2 md:grid-cols-3 gap-px bg-[rgba(166,142,78,0.3)]">
                              {isPigeon ? (
                                [
                                  {
                                    label: "Numer obrączki",
                                    value: dAuction.pigeon?.ringNumber,
                                    badge: "DNA",
                                    icon: ShieldCheck,
                                  },
                                  {
                                    label: "Płeć",
                                    value:
                                      dAuction.pigeon?.gender === "MALE"
                                        ? "Samiec ♂"
                                        : dAuction.pigeon?.gender === "FEMALE"
                                          ? "Samica ♀"
                                          : "Młody",
                                    icon: Award,
                                  },
                                  {
                                    label: "Ubarwienie",
                                    value: dAuction.pigeon?.pigeonColor,
                                    icon: Sparkles,
                                  },
                                  {
                                    label: "Oko",
                                    value: dAuction.pigeon?.eyeColor,
                                    icon: Eye,
                                  },
                                  {
                                    label: "Budowa",
                                    value: dAuction.pigeon?.construction,
                                    icon: Layers,
                                  },
                                  {
                                    label: "Witalność",
                                    value: dAuction.pigeon?.vitality,
                                    icon: Activity,
                                  },
                                  {
                                    label: "Przeznaczenie",
                                    value: dAuction.pigeon?.purpose,
                                    icon: Target,
                                  },
                                  {
                                    label: "Wytrzymałość",
                                    value: dAuction.pigeon?.endurance,
                                    icon: Zap,
                                  },
                                  {
                                    label: "Mięśnie",
                                    value: dAuction.pigeon?.muscles,
                                    icon: Trophy,
                                  },
                                ].map((spec, i) =>
                                  spec.value ? (
                                    <div key={i} className="p-6 bg-black/40 hover:bg-[#A68E4E]/10 transition-all duration-300 group/spec">
                                      <div className="flex items-center justify-between mb-2">
                                        <div className="flex items-center gap-1.5">
                                          <spec.icon className="w-3.5 h-3.5 text-[#A68E4E] opacity-80 group-hover/spec:opacity-100 group-hover/spec:scale-110 transition-all" />
                                          <p className="text-[10px] text-[#A68E4E] uppercase tracking-[0.2em] font-black">
                                            {spec.label}
                                          </p>
                                        </div>
                                        {spec.badge && (
                                          <span className="text-[8px] font-black px-1.5 py-0.5 rounded bg-[#A68E4E]/20 text-[#A68E4E] border border-[#A68E4E]/40 shadow-[0_0_10px_rgba(166,142,78,0.3)]">
                                            {spec.badge}
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-sm text-white font-black tracking-wide group-hover/spec:text-[#A68E4E] transition-colors">
                                        {spec.value}
                                      </p>
                                    </div>
                                  ) : null,
                                )
                              ) : (
                                <div className="p-6 col-span-full bg-black/40">
                                  <p className="text-[10px] text-[#A68E4E] uppercase tracking-[0.2em] font-black mb-1.5">
                                    Kategoria
                                  </p>
                                  <p className="text-base text-white font-bold">
                                    {formatCategory(dAuction.category)}
                                  </p>
                                </div>
                              )}
                            </div>

                            {/* Extra Pigeon Anatomical Traits (real DB fields only) */}
                            {isPigeon && (() => {
                              const extraSpecs = [
                                { label: "Równowaga", value: dAuction.pigeon?.balance },
                                { label: "Plecy", value: dAuction.pigeon?.back },
                                { label: "Siła widełek", value: dAuction.pigeon?.forkStrength },
                                { label: "Ułożenie widełek", value: dAuction.pigeon?.forkAlignment },
                                { label: "Skrzydła / Barki", value: dAuction.pigeon?.shoulders },
                                { label: "Upierzenie", value: dAuction.pigeon?.feathers },
                                { label: "Długość", value: dAuction.pigeon?.length },
                              ].filter((s) => Boolean(s.value));
                              if (extraSpecs.length === 0) return null;
                              return (
                                <div className="p-8 border-t-2 border-[#A68E4E]/40 bg-black/40 backdrop-blur-md space-y-4">
                                  <h4 className="text-[#A68E4E] text-xs font-black uppercase tracking-[0.2em] flex items-center gap-2">
                                    <Zap className="w-4 h-4 text-[#A68E4E]" />
                                    Szczegółowa charakterystyka hodowlana
                                  </h4>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                                    {extraSpecs.map((spec) => (
                                      <div
                                        key={spec.label}
                                        className="p-3 rounded-xl bg-black/40 border border-[#A68E4E]/25"
                                      >
                                        <p className="text-[10px] text-[#A68E4E] uppercase tracking-widest font-bold mb-1">
                                          {spec.label}
                                        </p>
                                        <p className="text-xs text-white font-semibold">{spec.value}</p>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              );
                            })()}

                            {/* PIPA-Style DNA Certificate & Lineage Guarantee Showcase */}
                            {isPigeon && (
                              <div className="p-6 border-t-2 border-[#A68E4E]/40 bg-black/40 backdrop-blur-md flex flex-wrap items-center justify-between gap-4">
                                <div className="flex items-center gap-3">
                                  <div className="p-3 rounded-2xl bg-[#A68E4E]/20 border border-[#A68E4E]/40 shadow-inner">
                                    <ShieldCheck className="w-6 h-6 text-[#A68E4E]" />
                                  </div>
                                  <div>
                                    <h5 className="text-sm font-black text-[#A68E4E] uppercase tracking-wider">
                                      Certyfikat Genetyczny ISAG & DNA PIPA Standard
                                    </h5>
                                    <p className="text-xs text-white/60 font-medium">
                                      100% potwierdzone pochodzenie rodzicielskie z oficjalnym rodowodem hodowli MTM Pałka
                                    </p>
                                  </div>
                                </div>
                                {pedigreeUrl && (
                                  <button
                                    onClick={() => setIsPedigreeOpen(true)}
                                    className="px-4 py-2.5 rounded-xl bg-[#A68E4E] hover:bg-[#8e7a42] text-zinc-950 text-xs font-black uppercase tracking-wider shadow-lg hover:scale-105 transition-all flex items-center gap-2"
                                  >
                                    <FileText className="w-4 h-4 text-zinc-950" />
                                    {isDocPdf(pedigreeUrl)
                                      ? "Otwórz Rodowód PDF"
                                      : "Zobacz Rodowód"}
                                  </button>
                                )}
                              </div>
                            )}

                            {dAuction.description && (
                              <div className="p-8 border-t-2 border-[#A68E4E]/40 bg-black/30 backdrop-blur-md">
                                <div className="text-white/80 leading-relaxed whitespace-pre-wrap font-sans text-base">
                                  {dAuction.description}
                                </div>
                              </div>
                            )}
                          </div>
                        </motion.div>
                      )}

                      {activeDetailTab === "history" && (
                        <motion.div
                          initial={{ opacity: 0, y: 20 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="space-y-3"
                        >
                          {dAuction.bids && dAuction.bids.length > 0 ? (
                            dAuction.bids.map((bid, bidx) => (
                              <div
                                key={bid.id}
                                className={`flex items-center justify-between p-5 rounded-2xl transition-all duration-500 border-2 ${bidx === 0 ? "bg-[#A68E4E]/15 border-[#A68E4E] shadow-[0_0_25px_rgba(166,142,78,0.35)]" : "bg-black/30 border-[#A68E4E]/30 hover:border-[#A68E4E]"}`}
                              >
                                <div className="flex items-center gap-5">
                                  <div
                                    className={`w-12 h-12 rounded-full flex items-center justify-center border ${bidx === 0 ? "border-[#A68E4E] bg-[#A68E4E]/20 shadow-[0_0_15px_rgba(166,142,78,0.5)]" : "border-white/10 bg-white/10"}`}
                                  >
                                    {bidx === 0 ? (
                                      <Crown className="w-5 h-5 text-[#A68E4E]" />
                                    ) : (
                                      <span className="text-xs font-black text-white/30">
                                        #{dAuction.bids.length - bidx}
                                      </span>
                                    )}
                                  </div>
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <p
                                        className={`text-base font-black ${bidx === 0 ? "text-[#A68E4E]" : "text-white/80"}`}
                                      >
                                        {bid?.bidder?.username || "Anonimowy"}
                                      </p>
                                      {bidx === 0 && (
                                        <span className="px-2 py-0.5 rounded-full bg-[#A68E4E]/20 border border-[#A68E4E]/40 text-[#A68E4E] text-[9px] font-black uppercase tracking-wider flex items-center gap-1 shadow-sm">
                                          <span className="w-1.5 h-1.5 rounded-full bg-[#A68E4E] animate-pulse" />
                                          Lider Aukcji
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[10px] text-white/50 uppercase tracking-widest font-bold mt-0.5">
                                      {new Date(
                                        bid.createdAt,
                                      ).toLocaleDateString("pl-PL")}{" "}
                                      •{" "}
                                      {new Date(
                                        bid.createdAt,
                                      ).toLocaleTimeString("pl-PL", {
                                        hour: "2-digit",
                                        minute: "2-digit",
                                      })}
                                    </p>
                                  </div>
                                </div>
                                <div className="text-right">
                                  <p
                                    className={`text-xl font-black ${bidx === 0 ? "text-[#A68E4E]" : "text-white"}`}
                                  >
                                    {bid.amount
                                      ? bid.amount.toLocaleString("pl-PL")
                                      : "0"}
                                    <span className="text-[10px] ml-1.5 opacity-60 font-bold tracking-tighter text-[#A68E4E]">
                                      PLN
                                    </span>
                                  </p>
                                </div>
                              </div>
                            ))
                          ) : (
                            <div className="py-24 text-center bg-black/30 rounded-[3rem] border border-dashed border-[#A68E4E]/30">
                              <Gavel className="w-16 h-16 text-[#A68E4E]/30 mx-auto mb-6" />
                              <p className="text-white/60 text-base font-bold">
                                Brak ofert. Rozpocznij licytację!
                              </p>
                            </div>
                          )}
                        </motion.div>
                      )}

                      {activeDetailTab === "documents" && (
                        <motion.div
                          initial={{ opacity: 0, x: 20 }}
                          animate={{ opacity: 1, x: 0 }}
                          className="grid grid-cols-1 gap-3"
                        >
                          {dAuction.documents?.map((doc, idx) => (
                            <div
                              key={idx}
                              className="group flex items-center justify-between p-5 bg-black/40 border border-[#A68E4E]/30 rounded-2xl hover:border-[#A68E4E] transition-all duration-300"
                            >
                              <div className="flex items-center gap-4">
                                <div className="w-11 h-11 rounded-xl bg-[#A68E4E]/10 flex items-center justify-center border border-[#A68E4E]/20 group-hover:bg-[#A68E4E]/25 group-hover:border-[#A68E4E] transition-all duration-300">
                                  <FileText className="w-5 h-5 text-[#A68E4E]" />
                                </div>
                                <div>
                                  <p className="text-xs text-white font-black uppercase tracking-widest mb-0.5">
                                    Dokument / Rodowód #{idx + 1}
                                  </p>
                                  <p className="text-[10px] text-white/50 truncate max-w-[200px]">
                                    {doc.split("/").pop()}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setIsPedigreeOpen(true)}
                                  className="text-[10px] font-black text-zinc-950 uppercase tracking-widest px-4 py-2 bg-[#A68E4E] hover:bg-[#8e7a42] rounded-xl transition-all shadow-md hover:scale-105 active:scale-95 cursor-pointer"
                                >
                                  Podgląd
                                </button>
                                <a
                                  href={doc}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[10px] font-black text-white/70 hover:text-white uppercase tracking-widest px-3 py-2 border border-white/20 hover:border-white/40 rounded-xl transition-all"
                                >
                                  Pobierz
                                </a>
                              </div>
                            </div>
                          ))}
                        </motion.div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Reviews Section */}
            {isEnded && dAuction.seller?.id ? (
              <div className="mt-24 pt-12 border-t border-white/10">
                <div className="grid lg:grid-cols-2 gap-12">
                  {showReviewForm && !reviewSubmitted ? (
                    <ReviewForm
                      auctionId={dAuction.id}
                      sellerId={dAuction.seller.id}
                      auctionTitle={dAuction.title}
                      onReviewSubmitted={handleReviewSubmitted}
                    />
                  ) : null}
                  <SellerReviews
                    sellerId={dAuction.seller.id}
                    sellerName={dAuction.seller?.firstName || "Sprzedawca"}
                  />
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="container mx-auto px-4 py-20 text-center">
            <AlertCircle className="w-16 h-16 text-primary/40 mx-auto mb-6" />
            <h2 className="text-2xl font-bold text-white mb-2">
              Aukcja niedostępna
            </h2>
            <p className="text-white/40 mb-8">
              Przepraszamy, nie udało się załadować danych aukcji.
            </p>
            <Link to="/auctions">
              <Button
                variant="outline"
                className="rounded-xl border-white/10 text-white/60 hover:text-white"
              >
                Powrót do listy aukcji
              </Button>
            </Link>
          </div>
        )}
      </main>

      {isAccountOpen && (
        <Suspense fallback={null}>
          <UserPanel onClose={() => setIsAccountOpen(false)} defaultTab={accountModalTab} />
        </Suspense>
      )}

      <UnifiedModal
        isOpen={showVerificationModal}
        onClose={() => setShowVerificationModal(false)}
        type="warning"
        title={verificationMessage.title}
        message={verificationMessage.message}
        confirmButton={{
          text:
            profile?.role === "USER_REGISTERED"
              ? "Zweryfikuj email"
              : "Uzupełnij profil",
          onClick: () => {
            setShowVerificationModal(false);
            if (profile?.role === "USER_REGISTERED") {
              navigate("/verify-email");
            } else {
              setAccountModalTab("profile");
              setIsAccountOpen(true);
            }
          },
        }}
        cancelButton={{
          text: "Anuluj",
          onClick: () => setShowVerificationModal(false),
        }}
      />

      <PedigreeModal
        isOpen={isPedigreeOpen}
        onClose={() => setIsPedigreeOpen(false)}
        pedigreeUrl={pedigreeUrl}
        images={pedigreeImages}
        startIndex={0}
      />
      <FullscreenImageModal
        isOpen={isImageModalOpen}
        onClose={() => setIsImageModalOpen(false)}
        images={displayAuction?.images || []}
        currentIndex={imageModalIndex}
        title={displayAuction?.title || ""}
      />

      {dAuction && (
        <EditAuctionModal
          isOpen={isEditModalOpen}
          onClose={() => setIsEditModalOpen(false)}
          auction={dAuction}
          onSave={handleAdminUpdate}
          onCancel={handleAdminCancel}
        />
      )}
      <UnifiedModal
        isOpen={isCardModalOpen}
        onClose={() => setIsCardModalOpen(false)}
        type="warning"
        title="💳 Wymagana karta płatnicza"
        message="Aby składać oferty w licytacjach Pałka MTM (zabezpieczenie wiarygodności transakcji), musisz najpierw podpiąć kartę płatniczą w bezpiecznym systemie Stripe."
        confirmButton={{
          text: isAttachCardLoading ? "Łączenie ze Stripe..." : "💳 Podepnij kartę (Stripe)",
          onClick: handleAttachCardRedirect,
        }}
        cancelButton={{
          text: "Anuluj",
          onClick: () => setIsCardModalOpen(false),
        }}
      />

      <Footer />
    </div>
  );
};

export default AuctionDetail;
