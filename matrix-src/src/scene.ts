// Scene contract for the 2.5D slice. All rects are in source pixels of the
// renders: the desk plate is 1440 × 810, the wall plate is 1440 × 900.
// When the Blender master lands (M1), these come from its named empties
// (CAM_*, SCREEN_*, HIT_*, PRINT_*) instead of being measured off the stills.

export type Rect = { x: number; y: number; w: number; h: number };
export type Pose = Rect & { fit?: "contain" | "cover" };

export const DESK = { w: 1440, h: 810 };
export const WALL = { w: 1440, h: 900 };

/** CRT glass, SCREEN_TL … SCREEN_BR. */
export const SCREEN: Rect = { x: 165, y: 105, w: 544, h: 394 };
/** Window inset, WINDOW_INSET. The red state draws only inside its mask. */
export const WINDOW: Rect = { x: 817, y: 40, w: 586, h: 417 };

export const POSES = {
  desk: { x: 0, y: 0, w: 1440, h: 810, fit: "contain" } as Pose,
  /** Phones: a landscape strip around the window, capsules and phone. */
  deskPhone: { x: 560, y: 250, w: 680, h: 510, fit: "cover" } as Pose,
  crt: { ...SCREEN, fit: "contain" } as Pose,
  /** Desk → Wall: pan left, then push in toward the taped prints. */
  wallPan: { x: 0, y: 40, w: 1000, h: 563, fit: "cover" } as Pose,
  wallPush: { x: 0, y: 60, w: 240, h: 135, fit: "cover" } as Pose,
  wall: { x: 0, y: 0, w: 1440, h: 900, fit: "contain" } as Pose,
  /** Desk → Book: down first, then in over the cover. */
  bookDown: { x: 380, y: 300, w: 1060, h: 506, fit: "cover" } as Pose,
  book: { x: 1010, y: 575, w: 440, h: 235, fit: "cover" } as Pose,
};

export type Hotspot = {
  id: string;
  rect: Rect;
  label: string;
  /** "link" hotspots are ordinary anchors; the rest are buttons. */
  kind: "button" | "link";
  href?: string;
};

export const HOTSPOTS: Hotspot[] = [
  { id: "wall", rect: { x: 0, y: 16, w: 94, h: 336 }, label: "Photo wall", kind: "button" },
  { id: "speaker", rect: { x: 768, y: 430, w: 84, h: 146 }, label: "Radio", kind: "button" },
  { id: "headphones", rect: { x: 872, y: 508, w: 176, h: 92 }, label: "Radio", kind: "button" },
  { id: "phone", rect: { x: 1050, y: 426, w: 290, h: 172 }, label: "Workers Hotline Bling", kind: "link", href: "/workersHLB/" },
  { id: "book", rect: { x: 1042, y: 598, w: 390, h: 206 }, label: "Notes", kind: "button" },
  { id: "red", rect: { x: 789, y: 687, w: 48, h: 44 }, label: "Code rain", kind: "button" },
  { id: "blue", rect: { x: 913, y: 687, w: 48, h: 44 }, label: "Original site", kind: "link", href: "https://n9omi.github.io/" },
];

/** Prints on the wall plate: centre, size and tilt of each sheet of paper. */
export const PRINT_SLOTS = [
  { cx: 296.5, cy: 221.9, w: 333.4, h: 232.3, rot: -4.0 },
  { cx: 698.5, cy: 221.9, w: 333.8, h: 232.8, rot: 1.0 },
  { cx: 1100.4, cy: 222.0, w: 195.6, h: 296.3, rot: 4.0 },
  { cx: 296.5, cy: 605.0, w: 333.3, h: 232.2, rot: 2.0 },
  { cx: 698.5, cy: 605.0, w: 333.5, h: 232.1, rot: -3.0 },
  { cx: 1100.5, cy: 605.0, w: 195.2, h: 296.2, rot: 1.0 },
];
/** Rough light falloff from the lamp above the wall, sampled off the render. */
export const PRINT_LIGHT = [0.74, 0.97, 0.93, 0.75, 0.83, 0.84];

export type Section = {
  id: string;
  label: string;
  /** Original page (no-JS link and "Original ↗"). */
  href: string;
  /** app: opens in the themed reader. link: ordinary navigation away. */
  kind: "app" | "link";
  external?: boolean;
};

// Same order as the homepage menu, minus Radio (the speaker plays it here).
export const SECTIONS: Section[] = [
  { id: "cv", label: "CV", href: "/cv/", kind: "app" },
  { id: "publications", label: "Publications", href: "/publications/", kind: "app" },
  { id: "econometrics", label: "Econometrics", href: "/econometrics/", kind: "app" },
  { id: "maps", label: "Maps", href: "/maps/", kind: "app" },
  { id: "labor", label: "Labor", href: "/labor/", kind: "app" },
  { id: "law", label: "Law", href: "/law/", kind: "app" },
  { id: "commodities", label: "Commodities", href: "/commodities/", kind: "app" },
  { id: "energy", label: "Energy", href: "/energy/", kind: "app" },
  { id: "geoinformatics", label: "Geoinformatics", href: "/geoinformatics/", kind: "app" },
  { id: "means-of-prediction", label: "Means of Prediction", href: "/means-of-prediction/", kind: "app" },
  { id: "ml", label: "ML", href: "/ml/", kind: "app" },
  { id: "workers", label: "Workers Hotline Bling", href: "/workersHLB/", kind: "link" },
  { id: "math-notes", label: "Math Notes", href: "/math-notes/", kind: "app" },
  { id: "35mm", label: "35mm", href: "https://www.flickr.com/photos/kuruntang/albums/72177720323354601", kind: "app" },
  { id: "contact", label: "Contact", href: "/#contact", kind: "app" },
  { id: "smile", label: ":)", href: "/img/smile.jpg", kind: "app" },
];

export const FLICKR_ALBUM = "https://www.flickr.com/photos/kuruntang/albums/72177720323354601";
export const PLAYLIST_ID = "0TKUS1V4Awm7Hsk1J2kLBo";
export const ORIGINAL_SITE = "https://n9omi.github.io/";
