import { useEffect, useRef, type RefObject } from "react";
import gsap from "gsap";
import { DistortionRenderer, type DistortionOptions } from "./DistortionRenderer";

/** Efekt tylko z myszą i bez ograniczenia ruchu – na dotyku zostaje <img>. */
const canUseDistortion = () =>
  window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
  !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Podpina DistortionRenderer pod jedno zdjęcie: fala, wybrzuszenie
 * i przechył 3D pod kursorem, płynne przenikanie przy zmianie `src`.
 *
 * `host` to ramka zdjęcia (dostaje `data-gl="ready"`, gdy WebGL rysuje),
 * `canvas` leży w niej pod treścią. Gdy WebGL zawiedzie, nic się nie zmienia.
 */
export const useDistortion = (
  hostRef: RefObject<HTMLElement | null>,
  canvasRef: RefObject<HTMLCanvasElement | null>,
  src: string | undefined,
  options?: DistortionOptions,
) => {
  const rendererRef = useRef<DistortionRenderer | null>(null);
  const srcRef = useRef(src);
  srcRef.current = src;
  const optionsRef = useRef(options);
  const hasSource = Boolean(src);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas || !hasSource || !canUseDistortion()) return;

    let renderer: DistortionRenderer | null = null;
    let onScreen = false;
    let destroyed = false;

    const velocityOf = () =>
      gsap.utils.clamp(-1, 1, ((window as any).lenis?.velocity ?? 0) / 40);

    const tick = (_time: number, deltaTime: number) => {
      if (onScreen && renderer) {
        renderer.render(velocityOf(), deltaTime / (1000 / 60));
      }
    };

    const initRenderer = () => {
      if (destroyed || renderer) return;
      const initialSrc = srcRef.current;
      if (!initialSrc) return;
      try {
        renderer = new DistortionRenderer(canvas, optionsRef.current);
        renderer.add(host, initialSrc);
        rendererRef.current = renderer;
        gsap.ticker.add(tick);
      } catch (err) {
        console.warn("WebGL wyłączony, zostaje zwykłe zdjęcie:", err);
      }
    };

    // Inicjalizuj WebGL dopiero gdy sekcja zbliża się do ekranu (oszczędza GPU na starcie).
    const observer = new IntersectionObserver(
      ([entry]) => {
        const isNear = entry?.isIntersecting ?? false;
        onScreen = isNear;
        if (isNear && !renderer) {
          initRenderer();
        }
      },
      { rootMargin: "300px 0px" },
    );
    observer.observe(host);

    return () => {
      destroyed = true;
      gsap.ticker.remove(tick);
      observer.disconnect();
      if (renderer) {
        renderer.destroy();
        rendererRef.current = null;
      }
    };
  }, [hostRef, canvasRef, hasSource]);

  useEffect(() => {
    const host = hostRef.current;
    if (host && src) rendererRef.current?.setSource(host, src);
  }, [hostRef, src]);
};
