import React, { useRef, useCallback } from "react";
import { Award, Target, Feather, Crown } from "lucide-react";
import { motion, useMotionValue, useSpring, useTransform } from "framer-motion";
import { gsap } from "@/lib/gsapConfig";
import { useGSAP } from "@gsap/react";
import { scrubReveal } from "@/lib/scrollReveal";

const FeatureCard = React.memo(
  ({
    feature,
  }: {
    feature: { icon: any; title: string; description: string };
    index: number;
  }) => {
    const cardRef = useRef<HTMLDivElement>(null);
    const mouseX = useMotionValue(0);
    const mouseY = useMotionValue(0);

    const rotateX = useSpring(useTransform(mouseY, [-0.5, 0.5], [10, -10]), {
      stiffness: 180,
      damping: 22,
    });
    const rotateY = useSpring(useTransform(mouseX, [-0.5, 0.5], [-10, 10]), {
      stiffness: 180,
      damping: 22,
    });

    const rafRef = useRef<number | null>(null);
    const handleMouseMove = useCallback(
      (e: React.MouseEvent<HTMLDivElement>) => {
        if (rafRef.current !== null || !cardRef.current) return;
        const clientX = e.clientX;
        const clientY = e.clientY;
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          if (!cardRef.current) return;
          const rect = cardRef.current.getBoundingClientRect();
          const x = (clientX - rect.left) / rect.width - 0.5;
          const y = (clientY - rect.top) / rect.height - 0.5;

          cardRef.current.style.setProperty("--mouse-x", `${(x + 0.5) * 100}%`);
          cardRef.current.style.setProperty("--mouse-y", `${(y + 0.5) * 100}%`);

          mouseX.set(x);
          mouseY.set(y);
        });
      },
      [mouseX, mouseY],
    );

    const handleMouseLeave = useCallback(() => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      mouseX.set(0);
      mouseY.set(0);
    }, [mouseX, mouseY]);

    return (
      <motion.div
        ref={cardRef}
        className="relative group h-full"
        style={{ perspective: "1400px", transformStyle: "preserve-3d" }}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
      >
        <motion.div
          className="relative overflow-hidden rounded-2xl bg-champion-teal h-full p-6"
          style={{
            transformStyle: "preserve-3d",
            rotateX,
            rotateY,
            border: "2px solid rgba(166,142,78,0.7)",
            boxShadow:
              "0 0 12px rgba(166,142,78,0.25), 0 0 30px rgba(166,142,78,0.1), inset 0 0 0 1px rgba(166,142,78,0.08), 0 24px 60px rgba(0,0,0,0.6)",
          }}
        >
          <div
            className="absolute inset-0 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-2xl z-0"
            style={{
              background: `radial-gradient(400px circle at var(--mouse-x, 50%) var(--mouse-y, 50%), rgba(166, 142, 78, 0.2), transparent 60%)`,
            }}
          />
          <div
            className="w-10 h-10 rounded-xl mb-3 flex items-center justify-center relative z-10"
            style={{
              background: "#A68E4E",
              boxShadow: "0 2px 12px rgba(166,142,78,0.5)",
              border: "1px solid rgba(166,142,78,0.8)",
            }}
          >
            <feature.icon className="w-5 h-5 text-black" />
          </div>
          <h3 className="font-display text-base text-[#C8AE68] font-semibold mb-2 relative z-10">
            {feature.title}
          </h3>
          <p className="text-zinc-300 text-xs leading-relaxed relative z-10">
            {feature.description}
          </p>
        </motion.div>
      </motion.div>
    );
  },
);

FeatureCard.displayName = "FeatureCard";

const AboutSection = () => {
  const features = [
    {
      icon: Crown,
      title: "Linie mistrzowskie",
      description:
        "Nasze gołębie pochodzą z pokoleń sprawdzonych mistrzów, starannie selekcjonowanych pod kątem prędkości, wytrzymałości i instynktu nawigacyjnego.",
    },
    {
      icon: Target,
      title: "Specjaliści od sprintów",
      description:
        "Dominujemy w kategorii sprinterskiej z ptakami wyhodowanymi specjalnie do eksplozywnej prędkości na krótkich dystansach.",
    },
    {
      icon: Feather,
      title: "Elitarna genetyka",
      description:
        "Każdy ptak nosi w sobie genetykę udoskonalaną przez dziesięciolecia strategicznej hodowli i skrupulatnej selekcji.",
    },
    {
      icon: Award,
      title: "Udowodnione wyniki",
      description:
        "Konsekwentnie zajmujemy czołowe miejsca w krajowych zawodach, rok po roku, budując pełne zaufanie hodowców.",
    },
  ];

  const sectionRef = useRef<HTMLElement>(null);
  const badgeRef = useRef<HTMLSpanElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const paragraph1Ref = useRef<HTMLParagraphElement>(null);
  const paragraph2Ref = useRef<HTMLParagraphElement>(null);
  const signatureRef = useRef<HTMLDivElement>(null);
  const cardsGridRef = useRef<HTMLDivElement>(null);
  const cardsRef = useRef<(HTMLDivElement | null)[]>([]);

  useGSAP(
    () => {
      const textElements = [
        badgeRef.current,
        titleRef.current,
        paragraph1Ref.current,
        paragraph2Ref.current,
        signatureRef.current,
      ].filter(Boolean);

      const cards = cardsRef.current.filter(
        (card): card is HTMLDivElement => !!card,
      );

      // Ciągłe odsłanianie sprzężone ze scrollem (bez progów „once” = bez przeskoków)
      scrubReveal(textElements, { y: 50 });
      scrubReveal(cards, { y: 70, scale: 0.97, end: "top 65%" });

      // Subtelny parallax na osobnym kontenerze siatki (brak konfliktu z tweenem wejścia kart)
      if (cardsGridRef.current) {
        gsap.fromTo(
          cardsGridRef.current,
          { y: 18 },
          {
            y: -18,
            ease: "none",
            scrollTrigger: {
              trigger: sectionRef.current,
              start: "top bottom",
              end: "bottom top",
              scrub: true,
            },
          },
        );
      }
    },
    { scope: sectionRef },
  );

  return (
    <section
      ref={sectionRef}
      id="about"
      className="py-24 md:py-32 flex items-center relative z-30 bg-transparent"
    >
      <div className="container mx-auto px-4 relative z-10">
        <div className="grid lg:grid-cols-2 gap-16 items-center">
          <div>
            <span
              ref={badgeRef}
              className="inline-block px-6 py-2 rounded-full bg-[#A68E4E] text-zinc-900 text-[10px] font-bold uppercase tracking-[0.2em] mb-6 shadow-lg shadow-gold/20"
            >
              O Hodowli
            </span>

            <h2
              ref={titleRef}
              className="font-display text-2xl md:text-3xl lg:text-4xl font-bold leading-tight uppercase tracking-[0.18em] mb-7"
            >
              <span className="text-zinc-100">Zrodzona z charakteru,</span>{" "}
              <span className="text-[#A68E4E]">prowadzona z pasją.</span>
            </h2>

            <p
              ref={paragraph1Ref}
              className="text-white mb-8 max-w-xl leading-relaxed text-lg md:text-xl font-light"
            >
              Siła tej hodowli to coś więcej niż same wyniki – to niespotykany
              hart ducha i żywa historia, która hartowała się przez dekady. Jej
              fundamentem jest wielopokoleniowa pasja i rodzinna więź, która
              przetrwała najtrudniejsze życiowe próby, zamieniając ból w żelazną
              determinację. Tutaj każde wypuszczenie gołębi w niebo to hołd dla
              tradycji i dowód na to, że prawdziwe mistrzostwo rodzi się z
              charakteru hodowcy.
            </p>

            <p
              ref={paragraph2Ref}
              className="text-white mb-8 leading-relaxed text-lg md:text-xl font-light"
            >
              Dzięki chirurgicznej selekcji i dekadom doświadczenia stado
              prezentuje dziś elitarny poziom. To hodowla z duszą, gdzie gen
              zwycięstwa idzie w parze z wielką rodzinną opowieścią o wierności
              pasji.
            </p>

            <div
              ref={signatureRef}
              className="flex items-center gap-4 pt-6 border-t border-zinc-900/10"
            >
              <div className="w-14 h-14 rounded-full bg-[#A68E4E] flex items-center justify-center shadow-[0_0_30px_rgba(166,142,78,0.4)]">
                <span className="font-display text-zinc-900 font-bold text-lg tracking-tighter">
                  MTM
                </span>
              </div>
              <div>
                <p className="font-display text-white font-semibold">
                  Mariusz, Tadeusz i Marcin Pałka
                </p>
                <p className="text-zinc-400 text-sm font-semibold">
                  Trzy pokolenia hodowców
                </p>
              </div>
            </div>
          </div>

          <div
            ref={cardsGridRef}
            className="grid sm:grid-cols-2 gap-4 will-change-transform"
          >
            {features.map((feature, index) => (
              <div
                key={feature.title}
                ref={(el) => {
                  cardsRef.current[index] = el;
                }}
                className="h-full will-change-transform"
              >
                <FeatureCard feature={feature} index={index} />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="absolute bottom-0 left-0 w-full h-[1px] bg-gradient-to-r from-transparent via-zinc-900/20 to-transparent z-20" />
    </section>
  );
};

export default React.memo(AboutSection);
