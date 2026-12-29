// The room registry. Doorways, the Worlds menu and the rail all derive from this file.
export type Kind = 'gaussian' | 'immersive';

export interface Theme {
  bg: string; panel: string; ink: string; dim: string; accent: string; line: string;
  rail: string;      // font stack for the rail and chrome
  display: string;   // font stack for the room title
  upper?: boolean;   // rail in capitals
}

export interface RoomDef {
  id: string;            // URL value: ?room=<id>
  world: string;         // working name shown in doorways
  film: string;          // reference film
  kind: Kind;
  ratio: number;         // frame ratio for the opening mattes
  stock: string;         // shown in the status line
  emblem: string;        // SVG path, 20x20 box
  current: string;       // the rail action this room features
  grade: string;         // CSS filter applied to the canvas
  theme: Theme;
  doorway: string;       // host style for its doorway object
  doorwayTitle: string;
}

const E = {
  pills: 'M3 11 L8 8.5 A2.2 2.2 0 0 1 10 12.4 L5 14.9 A2.2 2.2 0 0 1 3 11 Z M10.5 7.6 L15.5 9.8 A2.2 2.2 0 0 1 13.8 13.8 L8.8 11.6',
  origami: 'M2 14 L8 7 L10.5 11 L18 4 L13.5 14 Z M8 7 L10 14',
  plane: 'M10 2.5 V17 M2.5 9 L10 7.4 L17.5 9 V10.6 L10 9.8 L2.5 10.6 Z M6.8 16.6 L10 15.2 L13.2 16.6 M4.3 6.6 H6.9 M13.1 6.6 H15.7',
  tin: 'M5 8 H15 V16 H5 Z M5 10.7 H15 M5 13.4 H15 M7 8 C7 3.5 13 3.5 13 8',
  saucer: 'M2 12.5 C2 10.5 18 10.5 18 12.5 C18 14.5 2 14.5 2 12.5 Z M6.5 11 C6.5 6.5 13.5 6.5 13.5 11',
  pie: 'M3 15.5 L17 15.5 L10 4.5 Z M6.5 10.5 H13.5 M10 4.5 V15.5',
  orbit: 'M13.4 10 A3.4 3.4 0 1 1 6.6 10 A3.4 3.4 0 1 1 13.4 10 Z M3 13.6 C0.6 11 16 4.4 17.6 6.8 C19.2 9.4 4.6 16 3 13.6 Z',
  phone: 'M3 8.5 C3 5 17 5 17 8.5 L14.5 10 L13 8.5 H7 L5.5 10 Z M5.5 11.5 H14.5 L16 16 H4 Z',
};

const MONO = "'IBM Plex Mono', ui-monospace, monospace";
const matrixTheme: Theme = { bg: '#080D0F', panel: 'rgba(8,13,15,.88)', ink: '#E4FFF6', dim: '#9FB8B0', accent: '#89CBFF', line: '#1B2A2E', rail: MONO, display: MONO };

export const ROOMS: RoomDef[] = [
  { id: 'blue-pill', world: 'Matrix', film: 'The Matrix', kind: 'gaussian', ratio: 2.39, stock: '2.39 : 1 colour', emblem: E.pills, current: 'GitHub',
    grade: 'contrast(1.06) saturate(.92)', theme: matrixTheme, doorway: 'vhs', doorwayTitle: 'Top shelf · other worlds' },
  { id: 'red-pill', world: 'Matrix', film: 'The Matrix', kind: 'immersive', ratio: 2.39, stock: '2.39 : 1 colour', emblem: E.pills, current: 'Maps',
    grade: 'contrast(1.08)', theme: { ...matrixTheme, accent: '#79FF99' }, doorway: 'ls', doorwayTitle: 'ls ~/cinema' },
  { id: 'night-harbor', world: 'Night Harbor', film: 'Blade Runner (1982)', kind: 'immersive', ratio: 2.39, stock: '2.39 : 1 colour', emblem: E.origami, current: 'Commodities',
    grade: 'contrast(1.1) saturate(1.1)', theme: { bg: '#101C20', panel: 'rgba(16,28,32,.9)', ink: '#FFE8C7', dim: '#D9B98A', accent: '#FFC16B', line: '#2C3A36', rail: "'IBM Plex Sans', system-ui, sans-serif", display: "'Saira Stencil One', 'IBM Plex Sans', sans-serif" },
    doorway: 'containers', doorwayTitle: 'Containers on the quay' },
  { id: 'departures', world: 'Departures', film: 'Casablanca', kind: 'immersive', ratio: 1.37, stock: 'B&W 1.37 : 1', emblem: E.plane, current: 'Labor',
    grade: 'grayscale(1) contrast(1.12)', theme: { bg: '#0F0F0F', panel: 'rgba(15,15,15,.92)', ink: '#EDEAE2', dim: '#A29E95', accent: '#EDEAE2', line: '#2A2A2A', rail: "'Josefin Sans', system-ui, sans-serif", display: "'Josefin Sans', sans-serif", upper: true },
    doorway: 'slate', doorwayTitle: 'Departures · tonight' },
  { id: 'harbor-hours', world: 'Harbor Hours', film: 'In the Mood for Love', kind: 'immersive', ratio: 1.66, stock: '1.66 : 1 colour', emblem: E.tin, current: 'Commodities',
    grade: 'contrast(1.08) saturate(1.12)', theme: { bg: '#4A0712', panel: 'rgba(42,6,12,.92)', ink: '#F5E8D0', dim: '#E2C9A6', accent: '#C18B39', line: '#6A2A1C', rail: "'EB Garamond', Georgia, serif", display: "'EB Garamond', Georgia, serif" },
    doorway: 'keys', doorwayTitle: 'Room keys · other worlds' },
  { id: 'case-files', world: 'Case Files', film: 'The X-Files', kind: 'gaussian', ratio: 1.33, stock: '1.33 : 1 colour', emblem: E.saucer, current: 'Radio',
    grade: 'contrast(1.06) saturate(.95)', theme: { bg: '#EDE5D3', panel: 'rgba(237,229,211,.96)', ink: '#201E1A', dim: '#4A453C', accent: '#A3241B', line: '#C9BFA8', rail: "'Courier Prime', ui-monospace, monospace", display: "'Courier Prime', monospace" },
    doorway: 'cards', doorwayTitle: 'Case cards' },
  { id: 'contact-sheets', world: 'Contact Sheets', film: 'Twin Peaks', kind: 'gaussian', ratio: 1.33, stock: '1.33 : 1 colour', emblem: E.pie, current: '35mm',
    grade: 'contrast(1.05) saturate(1.08)', theme: { bg: '#FFF2D6', panel: 'rgba(255,242,214,.97)', ink: '#3A0712', dim: '#5C3A3F', accent: '#610D20', line: '#E2C9A6', rail: "'EB Garamond', Georgia, serif", display: "'EB Garamond', Georgia, serif" },
    doorway: 'menu', doorwayTitle: 'Tonight' },
  { id: 'long-orbit', world: 'Long Orbit', film: '2001: A Space Odyssey', kind: 'immersive', ratio: 2.2, stock: '2.20 : 1 colour', emblem: E.orbit, current: 'CV',
    grade: 'contrast(1.04) saturate(1.05)', theme: { bg: '#F2F2EF', panel: 'rgba(246,246,243,.95)', ink: '#161616', dim: '#6B6B66', accent: '#D9442A', line: '#DCDCD7', rail: "'Jost', system-ui, sans-serif", display: "'Jost', sans-serif" },
    doorway: 'keys-orbit', doorwayTitle: 'Transit · select destination' },
  { id: 'war-room', world: 'War Room', film: 'Dr. Strangelove', kind: 'immersive', ratio: 1.66, stock: 'B&W 1.66 : 1', emblem: E.phone, current: 'Maps',
    grade: 'contrast(1.12)', theme: { bg: '#0B0B0B', panel: 'rgba(11,11,11,.92)', ink: '#E6E6E6', dim: '#9A9A9A', accent: '#C21A12', line: '#262626', rail: "'Oswald', system-ui, sans-serif", display: "'Oswald', sans-serif", upper: true },
    doorway: 'dial', doorwayTitle: 'Hotline · speed dial' },
];

declare const __ALL_ROOMS__: boolean;
// Rooms ship one release at a time; unreleased rooms get no links, no menu entry and no code in the build.
export const RELEASED = __ALL_ROOMS__ ? ROOMS.map((r) => r.id) : ['blue-pill', 'red-pill', 'case-files'];
export const byId = (id: string) => ROOMS.find((r) => r.id === id && RELEASED.includes(id));
// The eight worlds, in doorway order. Matrix doorways always open the Blue room.
export const WORLDS = ['blue-pill', 'night-harbor', 'departures', 'harbor-hours', 'case-files', 'contact-sheets', 'long-orbit', 'war-room'].map((id) => byId(id)).filter((r): r is RoomDef => !!r);
export const otherWorlds = (id: string) => WORLDS.filter((w) => w.world !== byId(id)!.world);

export function emblem(path: string, color = 'currentColor', size = 15) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 20 20" fill="none" stroke="${color}" stroke-width="1.6" aria-hidden="true"><path d="${path}"/></svg>`;
}
