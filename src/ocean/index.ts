import { Ocean, saveSeed, visitSeed } from "./engine";
import { currentTheme, onThemeChange } from "../theme/theme";

let ocean: Ocean | null = null;

export const getOcean = () => ocean;

export const canDive = () => matchMedia("(min-width: 940px)").matches;

export function bootOcean() {
  if (ocean) return ocean;
  const canvas = document.querySelector<HTMLCanvasElement>("[data-ocean]");
  if (!canvas) return null;
  ocean = new Ocean(canvas);
  ocean.start(visitSeed(), currentTheme());
  if (import.meta.env.DEV) (window as unknown as { __ocean: Ocean }).__ocean = ocean; // debugging / tests only
  onThemeChange((t) => ocean?.setTheme(t));
  ocean.onStatus((s) => {
    if (s.mode === "ambient") saveSeed(s.seed);
    document.dispatchEvent(new CustomEvent("ocean:status", { detail: s }));
  });

  document.addEventListener("ocean:reroll", () => ocean?.mode === "ambient" && ocean.reroll());
  document.addEventListener("ocean:spawn", (e) => ocean?.spawnById((e as CustomEvent<string>).detail));
  document.addEventListener("ocean:dive", () => void startDive());
  return ocean;
}

export async function startDive() {
  if (!ocean || ocean.mode === "game" || !canDive()) return false;
  const { startGame } = await import("./game/game");
  startGame(ocean);
  return true;
}
