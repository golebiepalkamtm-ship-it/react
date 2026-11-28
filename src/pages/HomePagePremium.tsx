/**
 * ============================================================================
 * HOMEPAGE PREMIUM - Elite Version by Senior Creative Developer
 * ============================================================================
 *
 * Zoptymalizowana wersja z wykorzystaniem hooka useGSAP,
 * synchronizacją Ticker Handshake (Lenis) oraz płynną choreografią ScrollTrigger.
 */

import React, {
  useRef,
  useEffect,
  memo,
  useCallback,
} from "react";
import { Link } from "react-router-dom";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { registerCustomEasings } from "@/lib/customEasings";
import { scrubReveal } from "@/lib/scrollReveal";
import { ArrowRight, Trophy, Zap, Users } from "lucide-react";
import Header from "@/components/Header";
import { FooterReveal } from "@/components/experience";
import HeroFlight from "@/components/home/HeroFlight";

// Importy statyczne: cała strona (a więc pełna wysokość dokumentu) jest dostępna
// od pierwszej klatki. React.lazy + Suspense doładowywały sekcje w trakcie
// przewijania, co zmieniało wysokość strony i powodowało przeskoki.
import Carousel3D from "@/components/gallery/Carousel3D";
import AboutSection from "@/components/AboutSection";
import PressSection from "@/components/PressSection";
import ContactSection from "@/components/ContactSection";

gsap.registerPlugin(ScrollTrigger);
registerCustomEasings();
ScrollTrigger.config({ ignoreMobileResize: true });

// ============================================================================
// FEATURES SECTION - Clean & Balanced
// ============================================================================

interface FeatureData {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
}

const EliteFeatureCard = memo(
  ({
    feature,
    className,
  }: {
    feature: FeatureData;
    index: number;
    className?: string;
  }) => {
    // Spokojna karta: bez przechyłu 3D za kursorem i bez złotych poświat –
    // na hover zmienia się tylko ton tła i kolor tytułu.
    return (
      <div
        className={`h-full flex flex-col p-8 rounded-2xl bg-champion-teal transition-colors duration-300 relative group overflow-hidden hover:bg-[#0f2a33] ${className || ""}`}
        style={{ border: "2px solid rgba(166, 142, 78, 0.55)" }}
      >
        <div className="w-14 h-14 rounded-xl flex items-center justify-center mb-6 relative z-10 bg-[#A68E4E]">
          <feature.icon className="w-7 h-7 text-black" />
        </div>
        <h3 className="text-2xl font-bold font-display text-white mb-4 relative z-10 group-hover:text-gold transition-colors duration-300">
          {feature.title}
        </h3>
        <p className="text-white/60 text-base leading-relaxed relative z-10 font-medium group-hover:text-white/85 transition-colors duration-300">
          {feature.description}
        </p>
      </div>
    );
  },
);

EliteFeatureCard.displayName = "EliteFeatureCard";

const CTAFeaturesSection = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const badgeRef = useRef<HTMLSpanElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const descRef = useRef<HTMLParagraphElement>(null);
  const ctaBtnRef = useRef<HTMLAnchorElement>(null);
  const cardsWrapRef = useRef<(HTMLDivElement | null)[]>([]);

  const features: FeatureData[] = [
    {
      icon: Trophy,
      title: "Elitarne Rodowody",
      description:
        "Każdy gołąb pochodzi z linii wielokrotnych mistrzów i championów.",
    },
    {
      icon: Zap,
      title: "Prędkość & Wytrzymałość",
      description:
        "Rekordy prędkości i dystansu potwierdzone w najważniejszych zawodach.",
    },
    {
      icon: Users,
      title: "Otwarta Platforma",
      description:
        "Pierwsza w Polsce giełda, gdzie możesz samodzielnie wystawiać swoje gołębie i zarządzać aukcjami.",
    },
  ];

  useGSAP(
    () => {
      const cards = cardsWrapRef.current.filter(
        (c): c is HTMLDivElement => c !== null,
      );

      // Ciągłe odsłanianie sprzężone ze scrollem – bez progów i przeskoków
      scrubReveal([badgeRef.current, titleRef.current, descRef.current, ctaBtnRef.current], {
        y: 50,
      });
      scrubReveal(cards, { y: 80, scale: 0.97, end: "top 65%" });
    },
    { scope: sectionRef },
  );

  return (
    <section
      ref={sectionRef}
      className="flex flex-col items-center justify-center py-24 md:py-32 px-4 bg-transparent relative overflow-hidden"
    >
      <div className="max-w-6xl mx-auto w-full">
        <div className="text-center mb-16">
          <span
            ref={badgeRef}
            className="inline-block px-6 py-2 rounded-full bg-[#A68E4E] text-zinc-900 text-[10px] font-bold uppercase tracking-[0.2em] mb-6 shadow-lg shadow-gold/20"
          >
            Dlaczego my
          </span>
          <h2
            ref={titleRef}
            className="text-2xl md:text-3xl lg:text-4xl font-bold mb-8 uppercase font-display"
          >
            <span className="text-zinc-100">Zostań Właścicielem</span> <br />
            <span className="text-[#A68E4E]">Wybitnego Championa</span>
          </h2>
          <p
            ref={descRef}
            className="text-lg md:text-xl text-white mb-10 max-w-4xl mx-auto font-light leading-relaxed"
          >
            Dołącz do elitarnego grona hodowców. Nasze aukcje to jedyna okazja,
            aby zdobyć gołębie o tak wybitnym potencjale genetycznym.
          </p>
          <Link
            ref={ctaBtnRef}
            to="/auctions"
            className="inline-flex items-center justify-center gap-3 px-8 py-3.5 bg-[#A68E4E] text-zinc-900 rounded-full font-bold text-[10px] md:text-xs uppercase tracking-[0.2em] hover:scale-105 active:scale-95 transition-all shadow-lg shadow-gold/20 mb-20"
          >
            Przejdź do Champions Pigeon Auction
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div
          className="grid grid-cols-1 md:grid-cols-3 gap-8"
          style={{ perspective: "1200px" }}
        >
          {features.map((feature, index) => (
            <div
              key={feature.title}
              ref={(el) => {
                cardsWrapRef.current[index] = el;
              }}
              className="h-full will-change-transform"
            >
              <EliteFeatureCard feature={feature} index={index} />
            </div>
          ))}
        </div>
      </div>

      <div className="absolute bottom-0 left-0 w-full h-[1px] bg-gradient-to-r from-transparent via-white/20 to-transparent z-20" />
    </section>
  );
};

// ============================================================================
// MAIN PAGE - ELITE PERFORMANCE FLOW
// ============================================================================

export const HomePagePremium = () => {
  const containerRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      // Każda sekcja wypływa z dołu, gdy wjeżdża w kadr: najpierw cała
      // sekcja (miękko, z lekkim powiększeniem), potem jej nagłówki i karty
      // z własnymi animacjami. Raz – po wejściu zostaje na miejscu.
      gsap.utils.toArray<HTMLElement>(".home-section").forEach((section) => {
        gsap.fromTo(
          section,
          { autoAlpha: 0, y: 90, scale: 0.97 },
          {
            autoAlpha: 1,
            y: 0,
            scale: 1,
            duration: 1.6,
            ease: "expo.out",
            clearProps: "transform",
            scrollTrigger: {
              trigger: section,
              start: "top 90%",
              once: true,
            },
          },
        );
      });

      // Separatory sekcji rozciągają się płynnie razem ze scrollem
      const dividers = gsap.utils.toArray<HTMLElement>(".section-divider");
      dividers.forEach((div) => {
        gsap.fromTo(
          div,
          { scaleX: 0, opacity: 0 },
          {
            scaleX: 1,
            opacity: 1,
            ease: "none",
            scrollTrigger: {
              trigger: div,
              start: "top bottom",
              end: "top 60%",
              scrub: true,
            },
          },
        );
      });
    },
    { scope: containerRef },
  );

  // Clean up any potential global ScrollTriggers on unmount
  useEffect(() => {
    window.scrollTo(0, 0);

    return () => {
      ScrollTrigger.getAll().forEach((st) => st.kill());
    };
  }, []);

  return (
    <div ref={containerRef} className="min-h-screen bg-transparent">
      <Header />

      <main>
        <HeroFlight />

        <div className="section-divider h-[1px] bg-gradient-to-r from-transparent via-gold to-transparent" />

        <div className="home-section smooth-content [contain:layout_style]">
          <AboutSection />
        </div>

        <div className="section-divider h-[1px] bg-gradient-to-r from-transparent via-gold/40 to-transparent" />

        <div className="home-section smooth-content [contain:layout_style]">
          <Carousel3D />
        </div>

        <div className="section-divider h-[1px] bg-gradient-to-r from-transparent via-gold/40 to-transparent" />

        <div className="home-section reveal-cards smooth-content [contain:layout_style]">
          <CTAFeaturesSection />
        </div>

        <div className="section-divider h-[1px] bg-gradient-to-r from-transparent via-gold/40 to-transparent" />

        <div className="home-section smooth-content [contain:layout_style]">
          <PressSection />
        </div>

        <div className="section-divider h-[1px] bg-gradient-to-r from-transparent via-gold/40 to-transparent" />

        <div className="home-section smooth-content [contain:layout_style]">
          <ContactSection />
        </div>

        <FooterReveal />
      </main>
    </div>
  );
};

export default HomePagePremium;
