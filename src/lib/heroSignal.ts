/**
 * Sygnał lądowania gołębia w hero strony głównej.
 *
 * Hero ustawia stan "running" przy montowaniu, a "landed" po lądowaniu
 * (albo przy odmontowaniu, żeby nikt nie czekał w nieskończoność).
 * Samouczek czeka na ten sygnał, żeby nie zasłaniać lotu. Na innych
 * podstronach stan to "idle" i callback wykonuje się od razu.
 */

type HeroState = "idle" | "running" | "gone" | "landed";

const LANDED_EVENT = "hero:landed";

let state: HeroState = "idle";

export const markHeroRunning = () => {
  state = "running";
};

/**
 * Hero się odmontował. React (StrictMode, ponowne zamontowanie strony)
 * potrafi od razu zamontować go znowu – wtedy lot trwa dalej i nic nie
 * ogłaszamy. Dopiero gdy hero naprawdę zniknął, puszczamy czekających.
 */
export const markHeroGone = () => {
  if (state !== "running") return;
  state = "gone";
  window.setTimeout(() => {
    if (state === "gone") markHeroLanded();
  }, 500);
};

export const markHeroLanded = () => {
  if (state === "landed") return;
  state = "landed";
  window.dispatchEvent(new Event(LANDED_EVENT));
};

/** Wywołuje `callback`, gdy gołąb wyląduje; zwraca funkcję sprzątającą. */
export const whenHeroLanded = (callback: () => void): (() => void) => {
  if (state !== "running") {
    callback();
    return () => {};
  }

  const handler = () => callback();
  window.addEventListener(LANDED_EVENT, handler, { once: true });
  return () => window.removeEventListener(LANDED_EVENT, handler);
};
