import { useRef } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowRight } from "lucide-react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { KineticText } from "@/components/experience/KineticText";
import { whenPreloaderDone } from "@/lib/preloaderSignal";
import {
  markHeroGone,
  markHeroLanded,
  markHeroRunning,
} from "@/lib/heroSignal";
import "./hero-flight.css";

/**
 * Sekwencja klatek: gołąb nadlatuje z głębi, ląduje i składa skrzydła.
 * Klatki to WebP z kanałem alfa (wycięte z czarnego tła nagrania), więc ptak
 * przelatuje PRZED literami tytułu.
 */
// 30 klatek na sekundę nagrania (0–10 s): przylot, lądowanie i chwila
// stania; grane ok. 1,4× szybciej, żeby lot nie dłużył się na stronie.
const FRAME_COUNT = 301;
/** 1229.mp4 zaczyna się od czarnych klatek – startujemy chwilę później. */
const VIDEO_START = 0.3;
const LAST_FRAME = FRAME_COUNT - 1;

type FrameSize = "lg" | "sm";

const FRAME_SIDE: Record<FrameSize, number> = { lg: 960, sm: 600 };

const frameSrc = (size: FrameSize, index: number) =>
  `/hero-seq/${size}/${String(index).padStart(3, "0")}.webp`;

const range = (from: number, to: number) =>
  Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);

/** Odtwarzacz klatek na canvasie – rysuje najbliższą już wczytaną klatkę. */
const createFlightPlayer = (canvas: HTMLCanvasElement, size: FrameSize) => {
  const ctx = canvas.getContext("2d");
  const side = FRAME_SIDE[size];
  canvas.width = side;
  canvas.height = side;

  const frames: Array<HTMLImageElement | null> = new Array(FRAME_COUNT).fill(
    null,
  );
  let wanted = 0;
  let shown = -1;
  let releasedUntil = 0;
  let destroyed = false;

  const nearestLoaded = (index: number) => {
    for (let distance = 0; distance < FRAME_COUNT; distance++) {
      const below = index - distance;
      if (below >= 0 && frames[below]) return below;
      const above = index + distance;
      if (above < FRAME_COUNT && frames[above]) return above;
    }
    return -1;
  };

  const paint = () => {
    const index = nearestLoaded(wanted);
    const frame = index >= 0 ? frames[index] : null;
    if (!ctx || !frame || index === shown) return;
    ctx.clearRect(0, 0, side, side);
    ctx.drawImage(frame, 0, 0, side, side);
    shown = index;

    // Zwolnij już wyświetlone klatki z pamięci RAM/GPU, bo lot odtwarza się tylko do przodu.
    const releaseTo = index - 6;
    while (releasedUntil < releaseTo) {
      const old = frames[releasedUntil];
      if (old) {
        old.onload = null;
        old.onerror = null;
        old.src = "";
        frames[releasedUntil] = null;
      }
      releasedUntil++;
    }
  };

  const load = (index: number) =>
    new Promise<void>((resolve) => {
      if (frames[index]) {
        resolve();
        return;
      }
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        if (!destroyed) {
          frames[index] = img;
          paint();
        }
        resolve();
      };
      img.onerror = () => resolve();
      img.src = frameSrc(size, index);
    });

  const loadMany = async (indices: number[], concurrency: number) => {
    let cursor = 0;
    const worker = async () => {
      while (cursor < indices.length && !destroyed) {
        const index = indices[cursor++];
        if (index !== undefined) await load(index);
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
  };

  return {
    show(index: number) {
      wanted = Math.max(0, Math.min(LAST_FRAME, Math.round(index)));
      paint();
    },
    load,
    loadMany,
    destroy() {
      destroyed = true;
    },
  };
};

/**
 * Hero strony głównej.
 *
 * Po wejściu na stronę cały lot odtwarza się sam: gołąb nadlatuje, ląduje
 * i składa skrzydła, a dopiero wtedy wysuwa się napis „Pałka MTM”. Nie trzeba
 * przewijać – wcześniejsza wersja sterowana scrollem dla kogoś, kto nie
 * przewijał, wyglądała na pustą. Na szerokim ekranie ptak przy lądowaniu
 * schodzi w prawo, a napis, tekst i przyciski stoją w lewej kolumnie.
 */
export const HeroFlight = () => {
  const heroRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  useGSAP(
    () => {
      const hero = heroRef.current;
      const canvas = canvasRef.current;
      if (!hero || !canvas) return;

      const size: FrameSize = window.matchMedia("(min-width: 768px)").matches
        ? "lg"
        : "sm";

      const player = createFlightPlayer(canvas, size);
      // Samouczek czeka, aż gołąb wyląduje (patrz koniec timeline'u).
      markHeroRunning();
      const cleanups: Array<() => void> = [
        () => player.destroy(),
        markHeroGone,
      ];
      const cleanup = () => cleanups.forEach((fn) => fn());

      const flight = { frame: 0 };
      const render = () => player.show(flight.frame);
      render();

      // Litery startują pod maskami; odsłaniamy nagłówek dopiero po tym secie.
      const titleUnits = gsap.utils.toArray<HTMLElement>(
        ".hf__title .kinetic-unit",
        hero,
      );
      gsap.set(titleUnits, { yPercent: 112 });
      gsap.set(".hf__title", { visibility: "visible" });
      gsap.set(".hf__bird", { autoAlpha: 0 });

      const prefersReducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;

      // Cały lot gra sam, chyba że użytkownik ograniczył ruch — wtedy pokazujemy
      // finalny kadr, napis i przyciski bez animacji lotu/wideo.
      const intro = gsap.timeline({ paused: true });
      intro
        .to(".hf__bird", { autoAlpha: 1, duration: 0.4, ease: "power1.out" }, 0)
        .to(
          flight,
          {
            frame: LAST_FRAME,
            duration: 7,
            ease: "none",
            onUpdate: render,
          },
          0,
        )
        .fromTo(
          ".hf__reveal",
          { autoAlpha: 0, y: 18 },
          { autoAlpha: 1, y: 0, duration: 0.8, stagger: 0.08, ease: "expo.out" },
          0.6,
        )
        .to(
          titleUnits,
          { yPercent: 0, duration: 0.9, stagger: 0.05, ease: "expo.out" },
          5.6,
        )
        // Po lądowaniu i przejściu w wideo może wejść samouczek.
        .call(markHeroLanded, undefined, 7.6);

      // Po lądowaniu: płynne przejście z klatek w wideo 1229.mp4 (pętla).
      const video = videoRef.current;
      let videoActive = false;
      let heroVisible = true;
      if (video && !prefersReducedMotion) {
        intro
          // Wideo ładujemy dopiero w połowie lotu, żeby nie konkurowało z pierwszymi klatkami.
          .call(
            () => {
              if (video.preload !== "auto") {
                video.preload = "auto";
                video.load();
              }
            },
            undefined,
            3.5,
          )
          .call(
            () => {
              videoActive = true;
              if (!heroVisible) return;
              video.currentTime = VIDEO_START;
              void video.play().catch(() => {
                // Autoplay zablokowany – zostaje ostatnia klatka lotu.
              });
            },
            undefined,
            6.85,
          )
          .fromTo(
            video,
            { autoAlpha: 0 },
            { autoAlpha: 1, duration: 0.3, ease: "power1.inOut" },
            7,
          )
          .to(canvas, { autoAlpha: 0, duration: 0.3, ease: "power1.inOut" }, 7);
        // Pętla z pominięciem czarnych klatek na początku filmu.
        const loop = () => {
          if (!heroVisible) return;
          video.currentTime = VIDEO_START;
          void video.play().catch(() => {});
        };
        video.addEventListener("ended", loop);

        // Pauzuj wideo (i kosztowny filtr SVG #hf-black-key), gdy hero jest poza ekranem.
        const observer = new IntersectionObserver(
          ([entry]) => {
            heroVisible = entry?.isIntersecting ?? true;
            if (!videoActive) return;
            if (heroVisible) {
              void video.play().catch(() => {});
            } else {
              video.pause();
            }
          },
          { threshold: 0.05 },
        );
        observer.observe(hero);

        cleanups.push(() => {
          observer.disconnect();
          video.removeEventListener("ended", loop);
          video.pause();
        });
      }


      // Start, gdy kurtyna preloadera zejdzie i bufor pierwszych klatek jest gotowy
      // (reszta 301 klatek strumieniuje się w tle w trakcie lotu).
      let started = false;
      const start = () => {
        if (started) return;
        started = true;
        if (prefersReducedMotion) {
          gsap.set(".hf__bird", { autoAlpha: 1 });
          gsap.set(".hf__reveal", { autoAlpha: 1, y: 0 });
          gsap.set(titleUnits, { yPercent: 0 });
          markHeroLanded();
          return;
        }
        intro.play();
      };
      const framesReady = prefersReducedMotion
        ? Promise.race([
            player.load(LAST_FRAME).then(() => {
              flight.frame = LAST_FRAME;
              render();
            }),
            new Promise<void>((resolve) => {
              const id = window.setTimeout(resolve, 1500);
              cleanups.push(() => window.clearTimeout(id));
            }),
          ])
        : new Promise<void>((resolve) => {
            const INITIAL_BUFFER = 24;
            void player
              .load(0)
              .then(() => player.loadMany(range(1, INITIAL_BUFFER), 6))
              .then(() => {
                resolve();
                void player.loadMany(range(INITIAL_BUFFER, FRAME_COUNT), 6);
              });
            const id = window.setTimeout(resolve, 2500);
            cleanups.push(() => window.clearTimeout(id));
          });
      cleanups.push(
        whenPreloaderDone(() => {
          void framesReady.then(start);
        }),
      );
      cleanups.push(() => intro.kill());

      return cleanup;
    },
    { scope: heroRef },
  );

  return (
    <section
      ref={heroRef}
      className="hf"
      aria-label="Pałka MTM – hodowla i aukcje gołębi pocztowych"
    >
      <div className="hf__stage">
        <div className="hf__glow" aria-hidden="true" />

        {/* Wycina czarne tło z 1229.mp4: jasność piksela staje się alfą,
            dziury zamyka dilate+erode, krawędź lekko wygładzona. */}
        <svg width="0" height="0" className="hf__defs" aria-hidden="true" focusable="false">
          <filter id="hf-black-key" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
            <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  9 9 9 0 -0.3" result="matte" />
            <feMorphology in="matte" operator="dilate" radius="5" result="grown" />
            <feMorphology in="grown" operator="erode" radius="6" result="closed" />
            <feGaussianBlur in="closed" stdDeviation="0.8" result="soft" />
            <feComposite in="SourceGraphic" in2="soft" operator="in" />
          </filter>
        </svg>

        <div className="hf__slot">
          <div className="hf__bird">
            <canvas
              ref={canvasRef}
              className="hf__canvas"
              role="img"
              aria-label="Gołąb pocztowy z hodowli Pałka MTM nadlatuje i ląduje"
            />
            <video
              ref={videoRef}
              className="hf__video"
              src="/1229.mp4"
              muted
              playsInline
              preload="none"
              aria-hidden="true"
            />
          </div>
        </div>

        {/* Na telefonie kolumna znika (display: contents), a jej dzieci
            układa siatka sceny: napis nad ptakiem, tekst i przyciski pod nim. */}
        <div className="hf__col">
          <div className="hf__title-wrap">
            <h1 className="hf__title">
              <span className="hf__word">
                <KineticText>Pałka</KineticText>
              </span>{" "}
              <span className="hf__word">
                <KineticText>MTM</KineticText>
              </span>
            </h1>
          </div>

          <div className="hf__foot">
            <div className="hf__copy">
              <p className="hf__lead hf__reveal">
                Trzy pokolenia pasji od 1979 roku. Setki mistrzostw. Elitarne
                gołębie pocztowe z Dolnego Śląska.
              </p>
              <p className="hf__pitch hf__reveal">
                Pierwsza w Polsce otwarta platforma aukcyjna. Wystawiaj swoje
                Championy samodzielnie i przejmij pełną kontrolę nad aukcją.
              </p>
            </div>

            <div className="hf__actions hf__reveal">
              <Link
                to="/auctions?create=true"
                data-tutorial="hero-sell-btn"
                data-magnetic
                className="hf__cta hf__cta--primary group"
              >
                <span>Zacznij Sprzedawać</span>
                <ArrowRight
                  className="w-4 h-4 transition-transform duration-300 group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </Link>
              <Link
                to="/champions"
                data-magnetic
                className="hf__cta hf__cta--ghost group"
              >
                <span>Eksploruj Championy</span>
                <ArrowRight
                  className="w-4 h-4 transition-transform duration-300 group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </div>
        </div>

        <a href="#about" className="hf__hint hf__reveal">
          <span className="hf__hint-inner">
            Przewiń
            <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
        </a>
      </div>
    </section>
  );
};

export default HeroFlight;
