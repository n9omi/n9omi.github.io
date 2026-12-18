// Scene contract for the window room. "Frame" coordinates are pixels of the
// desk picture (1672 × 941) seen from the rest camera; the room picture sits
// behind it, scaled by S. Numbers come from tech-art/window/build.py.

export const FRAME = { W: 1672, H: 941, F: 1447.9945, CX: 836, CY: 470.5 };
export const ROOM_IMG = { W: 1920, H: 1080, S: 1.05, RX0: 860, RY0: 145, FX0: 836, FY0: 50 };
export const DESK_Z: [number, number] = [0.35, 1.7];
export const ROOM_Z: [number, number] = [2.6, 6.5];
export const GLASS_Z = 4.6;

/** CRT glass corners in frame px: TL, TR, BR, BL. */
export const SCREEN: [number, number][] = [[452, 146], [855, 138], [853, 440], [454, 447]];
/** Glass panes' outer box in room px (for the rain/code overlay). */
export const PANES = { x: 405, y: 145, w: 935, h: 765 };

export type Rect = { x: number; y: number; w: number; h: number };

/** Where the rest camera looks, in frame px (cropped so parallax never shows an edge). */
export const VIEW = {
  rest: { x: 60, y: 8, w: 1552, h: 873 },
  restPhone: { x: 300, y: 90, w: 820, h: 740 },
  wall: { x: -70, y: 20, w: 820, h: 461 },
};

export type WinHotspot = {
  id: string;
  label: string;
  name: string;
  rect: Rect; // frame px
  kind: "button" | "link";
  href?: string;
  /** room: on the room layer behind the desk; desk: on the desk layer. */
  layer: "desk" | "room";
};

export const WIN_HOTSPOTS: WinHotspot[] = [
  { id: "wall", label: "Photo wall", name: "Photo wall", rect: { x: 150, y: 60, w: 170, h: 300 }, kind: "button", layer: "room" },
  { id: "radio", label: "Radio", name: "Radio (the modem’s level meter)", rect: { x: 895, y: 590, w: 360, h: 130 }, kind: "button", layer: "desk" },
  { id: "phone", label: "Workers Hotline Bling", name: "Telephone: Workers Hotline Bling", rect: { x: 1240, y: 610, w: 420, h: 260 }, kind: "link", href: "/workersHLB/", layer: "desk" },
  { id: "book", label: "Notes", name: "Notebook: notes on The Ecstasy of Communication", rect: { x: 20, y: 735, w: 630, h: 190 }, kind: "button", layer: "desk" },
];

/** Capsules on the desk, frame px of where each one lies. */
export const PILLS = {
  red: { at: [705, 790] as [number, number], yaw: 0.35 },
  blue: { at: [775, 795] as [number, number], yaw: -0.25 },
};

/** Warm desk lamp bulb, frame px + depth. */
export const LAMP = { at: [120, 352] as [number, number], z: 0.78 };
