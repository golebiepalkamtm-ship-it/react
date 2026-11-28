import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
  useSearchParams,
} from "react-router-dom";
import React, { Suspense, useEffect } from "react";
import { ThemeProvider } from "@/components/theme-provider";
import { LocaleProvider } from "@/contexts/LocaleContext";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { paymentService } from "@/services/paymentService";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import LoadingSpinner from "@/components/ui/loading-spinner";
import { GSAPPageTransition } from "@/components/motion";
import { UIProviders } from "@/components/ui/UIProviders";
import { TutorialProvider } from "@/components/tutorial/TutorialProvider";
import TutorialOverlay from "@/components/tutorial/TutorialOverlay";

import { trackMetric } from "@/services/metricsService";
import { useOptimizedToast } from "@/hooks/use-optimized-toast";

import HomePagePremium from "@/pages/HomePagePremium";
import {
  LazyFlightResults,
  LazyAuctions,
  LazyAuctionDetail,
  LazyAuctionSuccess,
  LazyAuctionCancel,
  LazyBreederMeetings,
  LazyContact,
  LazyReferences,
  LazyPress,
  LazyPressArticle,
  LazyVerifyEmail,
  LazyNotFound,
  LazyAdmin,
  LazyChampionsGallery,
  LazyAuth,
  LazyHomePage,
  LazyTerms,
  LazyPrivacy,
} from "@/utils/lazyImports";
import ProtectedRoute from "@/components/ProtectedRoute";

import VolumetricBackground from "@/components/VolumetricBackground";
import { ListingFeePaymentHost } from "@/components/ListingFeePaymentHost";

const queryClient = new QueryClient();

const BackgroundWrapper = React.memo(() => {
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        width: "100%",
        height: "100%",
        zIndex: -9999,
        pointerEvents: "none",
        overflow: "hidden",
      }}
    >
      <VolumetricBackground />
    </div>
  );
});

import { SmoothScrollProvider } from "@/components/animations/SmoothScrollProvider";
import { Preloader } from "@/components/experience";

const AnalyticsTracker = () => {
  const location = useLocation();
  useEffect(() => {
    trackMetric("SITE").catch(() => {});
  }, [location.pathname]);
  return null;
};

const StripeReturnHandler = () => {
  const { showSuccess, showWarning, showError, success, warning, error } = useOptimizedToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const { session, loading: authLoading, refreshSession } = useAuth();

  useEffect(() => {
    const paymentSetup = searchParams.get("payment_setup");
    const setupSessionId = searchParams.get("setup_session_id");
    const stripeConnect = searchParams.get("stripe_connect");

    if (!paymentSetup && !stripeConnect) return;
    if (authLoading) return;

    let cancelled = false;
    const clearParams = (...keys: string[]) => {
      setSearchParams(
        (params) => {
          keys.forEach((k) => params.delete(k));
          return params;
        },
        { replace: true },
      );
    };

    if (paymentSetup === "success") {
      if (setupSessionId && !session?.access_token) {
        clearParams("payment_setup", "setup_session_id");
        return;
      }

      const finalize = async () => {
        try {
          if (setupSessionId && session?.access_token) {
            const res = await paymentService.verifySetupSession(
              setupSessionId,
              session.access_token,
            );
            if (!res.completed) {
              const warnFn = showWarning || warning;
              if (typeof warnFn === "function") {
                warnFn({
                  message: "Konfiguracja karty w Stripe nie została jeszcze zakończona.",
                });
              }
              return;
            }
          }
          await refreshSession();
          if (!cancelled) {
            const fn = showSuccess || success;
            if (typeof fn === "function") {
              fn({
                message: "Karta została pomyślnie podpięta. Masz teraz pełen dostęp do platformy!",
              });
            }
          }
        } catch {
          if (!cancelled) {
            const errFn = showError || error;
            if (typeof errFn === "function") {
              errFn({
                message: "Nie udało się potwierdzić zapisania karty w Stripe. Odśwież panel za chwilę.",
              });
            }
          }
        } finally {
          if (!cancelled) {
            clearParams("payment_setup", "setup_session_id");
          }
        }
      };

      void finalize();
      return () => {
        cancelled = true;
      };
    } else if (paymentSetup === "cancel") {
      const fn = showWarning || warning;
      if (typeof fn === "function") {
        fn({
          message: "Podpinanie karty zostało anulowane.",
        });
      }
      clearParams("payment_setup", "setup_session_id");
    }

    if (stripeConnect === "return") {
      const fn = showSuccess || success;
      if (typeof fn === "function") {
        fn({
          message: "Powrócono z konfiguracji wypłat Stripe. Status konta został zaktualizowany.",
        });
      }
      void refreshSession();
      clearParams("stripe_connect");
    } else if (stripeConnect === "refresh") {
      const fn = showWarning || warning;
      if (typeof fn === "function") {
        fn({
          message: "Dokończ konfigurację konta Stripe do wypłat w panelu użytkownika.",
        });
      }
      clearParams("stripe_connect");
    }

    return () => {
      cancelled = true;
    };
  }, [
    authLoading,
    error,
    refreshSession,
    searchParams,
    session?.access_token,
    setSearchParams,
    showError,
    showSuccess,
    showWarning,
    success,
    warning,
  ]);

  return null;
};

const App = () => {
  useEffect(() => {
    // Remove FOUC guard
    document.documentElement.classList.remove("js-loading");
  }, []);

  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider defaultTheme="light" storageKey="champion-pigeon-theme">
          <LocaleProvider>
            <AuthProvider>
              <BrowserRouter>
                <TutorialProvider>
                  <StripeReturnHandler />
                  <TutorialOverlay />
                <TooltipProvider>
                  <AnalyticsTracker />
                  <Toaster />
                  <BackgroundWrapper />
                  <Preloader />
                  <ListingFeePaymentHost />
                  <UIProviders>
                    <GSAPPageTransition duration={0.7} primaryColor="#09090b">
                      <SmoothScrollProvider>
                        <Suspense fallback={<LoadingSpinner />}>
                          <Routes>
                            <Route path="/" element={<HomePagePremium />} />
                            <Route
                              path="/wyniki-lotowe"
                              element={<LazyFlightResults />}
                            />
                            <Route
                              path="/flight-results"
                              element={<Navigate to="/wyniki-lotowe" replace />}
                            />
                            <Route
                              path="/auctions"
                              element={<LazyAuctions />}
                            />
                            <Route
                              path="/auctions/:id"
                              element={<LazyAuctionDetail />}
                            />
                            <Route
                              path="/auctions/:id/pedigree"
                              element={<LazyAuctionDetail />}
                            />
                            <Route
                              path="/auctions/success"
                              element={<LazyAuctionSuccess />}
                            />
                            <Route
                              path="/auctions/cancel"
                              element={<LazyAuctionCancel />}
                            />
                            <Route
                              path="/breeder-meetings"
                              element={<LazyBreederMeetings />}
                            />
                            <Route path="/contact" element={<LazyContact />} />
                            <Route
                              path="/references"
                              element={<LazyReferences />}
                            />
                            <Route path="/press" element={<LazyPress />} />
                            <Route
                              path="/press/:id"
                              element={<LazyPressArticle />}
                            />
                            <Route
                              path="/verify-email"
                              element={
                                <ProtectedRoute allowUnverified>
                                  <LazyVerifyEmail />
                                </ProtectedRoute>
                              }
                            />
                            <Route path="/auth" element={<LazyAuth />} />
                            <Route
                              path="/admin"
                              element={
                                <ProtectedRoute requiredRole="ADMIN">
                                  <LazyAdmin />
                                </ProtectedRoute>
                              }
                            />
                            <Route
                              path="/homepage"
                              element={<LazyHomePage />}
                            />
                            <Route
                              path="/homepage-premium"
                              element={<HomePagePremium />}
                            />
                            <Route
                              path="/login"
                              element={
                                <Navigate to="/auth?mode=login" replace />
                              }
                            />
                            <Route
                              path="/register"
                              element={
                                <Navigate to="/auth?mode=register" replace />
                              }
                            />
                            <Route
                              path="/champions"
                              element={<LazyChampionsGallery />}
                            />
                            <Route path="/terms" element={<LazyTerms />} />
                            <Route path="/sales-terms" element={<LazyTerms mode="sales" />} />
                            <Route path="/privacy" element={<LazyPrivacy />} />
                            <Route path="*" element={<LazyNotFound />} />
                          </Routes>
                        </Suspense>
                      </SmoothScrollProvider>
                    </GSAPPageTransition>
                  </UIProviders>
                </TooltipProvider>
                </TutorialProvider>
              </BrowserRouter>
            </AuthProvider>
          </LocaleProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
};

export default App;
