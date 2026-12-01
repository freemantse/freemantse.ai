export type ConditionId = "reef" | "kelp" | "blue" | "twilight" | "abyss" | "storm";

export interface Condition {
  id: ConditionId;
  name: string;
  /** one-line flavour for the footer / palette */
  blurb: string;
  /** chance weight when rolling a new sea */
  weight: number;
  /** depth window (metres) the ambient viewport represents: top edge .. bottom edge */
  depth: [number, number];
  /** dive mode: depth of the seabed (seas with a floor), or of the main animal zone (open water, which is bottomless) */
  diveDepth: number;
  /** show the water surface at the top of the ambient view */
  surface: boolean;
  seabed: "sand" | "rock" | "none";
  kelp: number; // stalks per 1000px of width
  coral: number; // coral pieces per 1000px of width
  seagrass: number;
  current: number; // px/s base drift
  turbulence: number; // 0..1, surface chop + wobble
  snow: number; // marine snow per megapixel
  plankton: number; // bioluminescent plankton per megapixel (night)
  light: number; // god-ray + caustic strength 0..1
  creatureDensity: number; // multiplier on the creature budget
}

export const CONDITIONS: Condition[] = [
  {
    id: "reef",
    name: "coral reef",
    blurb: "warm, clear and crowded",
    weight: 1.2,
    depth: [3, 18],
    diveDepth: 32,
    surface: false,
    seabed: "sand",
    kelp: 0,
    coral: 9,
    seagrass: 4,
    current: 6,
    turbulence: 0.15,
    snow: 25,
    plankton: 140,
    light: 1,
    creatureDensity: 1.1,
  },
  {
    id: "kelp",
    name: "kelp forest",
    blurb: "cold water and tall swaying kelp",
    weight: 1,
    depth: [4, 22],
    diveDepth: 30,
    surface: false,
    seabed: "rock",
    kelp: 7,
    coral: 1,
    seagrass: 2,
    current: 10,
    turbulence: 0.25,
    snow: 45,
    plankton: 160,
    light: 0.8,
    creatureDensity: 0.95,
  },
  {
    id: "blue",
    name: "open blue",
    blurb: "endless blue water and big animals passing through",
    weight: 1.1,
    depth: [8, 45],
    diveDepth: 60,
    surface: false,
    seabed: "none",
    kelp: 0,
    coral: 0,
    seagrass: 0,
    current: 14,
    turbulence: 0.1,
    snow: 35,
    plankton: 200,
    light: 0.75,
    creatureDensity: 0.9,
  },
  {
    id: "storm",
    name: "choppy surface",
    blurb: "a storm overhead, bubbles and swell",
    weight: 0.7,
    depth: [0, 14],
    diveDepth: 35,
    surface: true,
    seabed: "none",
    kelp: 0,
    coral: 0,
    seagrass: 0,
    current: 26,
    turbulence: 1,
    snow: 70,
    plankton: 120,
    light: 0.45,
    creatureDensity: 0.85,
  },
  {
    id: "twilight",
    name: "twilight zone",
    blurb: "200 m down, where sunlight gives out",
    weight: 0.7,
    depth: [200, 600],
    diveDepth: 120,
    surface: false,
    seabed: "none",
    kelp: 0,
    coral: 0,
    seagrass: 0,
    current: 5,
    turbulence: 0,
    snow: 90,
    plankton: 320,
    light: 0.08,
    creatureDensity: 0.8,
  },
  {
    id: "abyss",
    name: "abyss",
    blurb: "pitch black, lit only by things that glow",
    weight: 0.45,
    depth: [1000, 4000],
    diveDepth: 260,
    surface: false,
    seabed: "sand",
    kelp: 0,
    coral: 0,
    seagrass: 0,
    current: 2,
    turbulence: 0,
    snow: 120,
    plankton: 380,
    light: 0,
    creatureDensity: 0.65,
  },
];

export const conditionById = (id: string) => CONDITIONS.find((c) => c.id === id);
