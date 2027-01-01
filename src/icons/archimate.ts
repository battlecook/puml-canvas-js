/**
 * The symbols of the ArchiMate notation, drawn for this library: 20 × 20, as
 * lines of width 1. Coordinates are those of the paths; `o` is a circle.
 */
import type { Sprite } from '../scene/sprite.js';
import type { Shape } from '../scene/types.js';

const K = 0.5523;
/** An ellipse as four curves. */
function o(cx: number, cy: number, rx: number, ry = rx): string {
  const [a, b] = [rx * K, ry * K];
  return `M ${cx - rx} ${cy} C ${cx - rx} ${cy - b} ${cx - a} ${cy - ry} ${cx} ${cy - ry} C ${cx + a} ${cy - ry} ${cx + rx} ${cy - b} ${cx + rx} ${cy} `
    + `C ${cx + rx} ${cy + b} ${cx + a} ${cy + ry} ${cx} ${cy + ry} C ${cx - a} ${cy + ry} ${cx - rx} ${cy + b} ${cx - rx} ${cy} Z`;
}
const box = (x: number, y: number, w: number, h: number): string => `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`;

/** A wheel with `teeth` teeth. */
function gear(cx: number, cy: number, r: number, teeth: number): string {
  const at = (k: number, q: number): string => `${(cx + Math.cos(k) * q).toFixed(2)} ${(cy + Math.sin(k) * q).toFixed(2)}`;
  const step = (Math.PI * 2) / teeth;
  return `${Array.from({ length: teeth }, (_, i) => {
    const a = i * step;
    return `${i ? 'L' : 'M'} ${at(a, r * 0.78)} L ${at(a + step * 0.2, r)} L ${at(a + step * 0.5, r)} L ${at(a + step * 0.7, r * 0.78)}`;
  }).join(' ')} Z`;
}

interface Drawing { line?: string; fill?: string }

const COLLABORATION = { line: `${o(7.2, 10, 5.8)} ${o(12.7, 10, 5.8)}` };
const EVENT = { line: 'M 1 7 L 14 7 C 20 7 20 16 14 16 L 1 16 L 6 11.5 Z' };
const FUNCTION = { line: 'M 1 8.8 L 10 4.7 L 19 8.8 L 19 16.8 L 10 12.8 L 1 16.8 Z' };
const INTERACTION = { line: 'M 8.6 5.2 C 0.8 5.2 0.8 16.8 8.6 16.8 Z M 11.4 5.2 C 19.2 5.2 19.2 16.8 11.4 16.8 Z' };
const INTERFACE = { line: `${o(12.5, 9.6, 5.9)} M 1 9.8 L 6.6 9.8` };
const PROCESS = { line: 'M 1 7.1 L 14 7.1 L 14 4 L 19 10 L 14 16 L 14 13 L 1 13 Z' };
const SERVICE = { line: 'M 6.5 6.4 L 13.8 6.4 C 19.8 6.4 19.8 15.3 13.8 15.3 L 6.5 15.3 C 0.5 15.3 0.5 6.4 6.5 6.4 Z' };
const OBJECT = { line: `${box(1, 4.2, 18, 12.2)} M 1 7.2 L 19 7.2` };
const LOCATION = { line: 'M 10 18 C 9.4 13.5 4.6 11.8 4.6 7.6 C 4.6 0.4 15.4 0.4 15.4 7.6 C 15.4 11.8 10.6 13.5 10 18 Z' };
const ROLE = { line: `M 15.4 6 L 5 6 C 1 6 1 14 5 14 L 15.4 14 ${o(15.4, 10, 2.9, 4)}` };
const TARGET = { line: `${o(10, 10, 5.9)} ${o(10, 10, 3.4)}`, fill: o(10, 10, 1.6) };
const PARALLELOGRAM = 'M 5 7.1 L 19 7.1 L 15 15 L 1 15 Z';

const DRAWINGS: Readonly<Record<string, Drawing>> = {
  'application-collaboration': COLLABORATION, 'business-collaboration': COLLABORATION, 'technology-collaboration': COLLABORATION,
  'application-event': EVENT, 'business-event': EVENT, 'technology-event': EVENT, 'implementation-event': EVENT,
  'application-function': FUNCTION, 'business-function': FUNCTION, 'technology-function': FUNCTION,
  'application-interaction': INTERACTION, 'business-interaction': INTERACTION, 'technology-interaction': INTERACTION,
  'application-interface': INTERFACE, 'business-interface': INTERFACE, 'technology-interface': INTERFACE,
  'application-process': PROCESS, 'business-process': PROCESS, 'technology-process': PROCESS,
  'application-service': SERVICE, 'business-service': SERVICE, 'technology-service': SERVICE,
  'application-dataobject': OBJECT, 'business-object': OBJECT,
  'application-component': { line: `M 4 7 L 4 5.2 L 18.8 5.2 L 18.8 16.5 L 4 16.5 L 4 13 M 4 9 L 4 11 ${box(1, 7, 6, 2)} ${box(1, 11, 6, 2)}` },
  'business-actor': { line: `${o(10, 4.6, 3.1)} M 4 9.9 L 16 9.9 M 10 7.7 L 10 13.8 L 7 18.9 M 10 13.8 L 13 18.9` },
  'business-contract': { line: `${box(1, 4.2, 18, 12.2)} M 1 7.2 L 19 7.2 M 1 13.4 L 19 13.4` },
  'business-location': LOCATION, location: LOCATION,
  'business-product': { line: `${box(1, 4.3, 18, 12.2)} M 1 7.3 L 10 7.3 L 10 4.3` },
  'business-representation': { line: 'M 1 16.5 L 1 4.2 L 19 4.2 L 19 16.5 C 12 8 10 22 1 16.5 M 1 7.2 L 19 7.2' },
  'business-role': ROLE, 'motivation-stakeholder': ROLE,
  'implementation-deliverable': { line: 'M 1 16.5 L 1 3.8 L 19 3.8 L 19 16 C 12 8 10 22 1 16.5' },
  'implementation-gap': { line: `${o(10, 10.8, 5.8)} M 1 9 L 19 9 M 1 13 L 19 13` },
  'implementation-plateau': { fill: `${box(6.2, 6, 12, 2)} ${box(4.1, 10, 12, 2)} ${box(2.1, 14, 12, 2)}` },
  'implementation-workpackage': { line: 'M 15 15.5 L 7.8 15.5 C 0.2 15.5 0.2 4 7.8 4 C 13.4 4 15.5 10 12 13.8', fill: 'M 14.6 12.8 L 19.3 15.5 L 14.6 18.2 Z' },
  'motivation-assessment': { line: `${o(13.6, 6.5, 4.4)} M 10.6 9.9 L 4.2 16.6` },
  'motivation-constraint': { line: `${PARALLELOGRAM} M 8 7.1 L 4 15` },
  'motivation-driver': { line: `${o(10, 10, 5.4)} M 10 2 L 10 18 M 2 10 L 18 10 M 4.3 4.3 L 15.7 15.7 M 15.7 4.3 L 4.3 15.7`, fill: o(10, 10, 1.6) },
  'motivation-goal': TARGET,
  'motivation-meaning': {
    line: 'M 6 7 C 2 6.5 1.5 12 6.3 12 C 7 14.5 10.5 14.5 11.2 12.8 C 13 14.2 15.6 13.5 15.6 12 C 19.5 11.5 19 5.5 15 6 C 14.5 3.5 11 3.5 10 5.6 C 8.5 3 4.5 4 6 7 Z '
      + `${o(4.8, 15, 2.3, 1.1)} ${o(2.5, 18, 0.9)}`,
  },
  'motivation-outcome': { line: `${o(7.4, 12.6, 5.9)} ${o(7.4, 12.6, 3.4)} M 7.4 12.6 L 15.2 4.6 L 15.2 1.8 M 15.2 4.6 L 18 4.6`, fill: o(7.4, 12.6, 1.6) },
  'motivation-principle': {
    line: 'M 4 4.5 C 8 3.9 12 3.9 16 4.5 C 17 4.7 17.2 5 17.4 6 C 18 9 18 11 17.4 14.4 C 17.2 15.5 17 15.7 16 15.9 C 12 16.5 8 16.5 4 15.9 C 3 15.7 2.8 15.5 2.6 14.4 C 2 11 2 9 2.6 6 C 2.8 5 3 4.7 4 4.5 Z',
    fill: `M 8.5 6 L 11.5 6 L 10.5 11.8 L 9.5 11.8 Z ${o(10, 14, 0.9)}`,
  },
  'motivation-requirement': { line: PARALLELOGRAM },
  'motivation-value': { line: o(10, 10, 8.6, 5.1) },
  'other-grouping': { line: 'M 1.3 5.8 L 1.3 4.9 L 3.4 4.9 M 5 4.9 L 7.4 4.9 M 9 4.9 L 11.4 4.9 M 13 4.9 L 15.4 4.9 L 15.4 6.8 M 1.3 9.8 L 1.3 8 L 3.4 8 M 5 8 L 7.4 8 M 9 8 L 11.4 8 M 13 8 L 15.4 8 M 17 8 L 18.4 8 L 18.4 9.6 M 18.4 11.2 L 18.4 13.6 M 18.4 15.2 L 18.4 17 L 16.8 17 M 15 17 L 12.8 17 M 11 17 L 8.8 17 M 7 17 L 4.8 17 M 3 17 L 1.3 17 L 1.3 15.4 M 1.3 13.8 L 1.3 11.4' },
  'strategy-capability': { line: `${box(11.9, 2.8, 5, 15)} M 11.9 7.8 L 6.8 7.8 L 6.8 17.8 L 11.9 17.8 M 11.9 7.8 L 16.9 7.8 M 6.8 12.8 L 1.8 12.8 L 1.8 17.8 L 6.8 17.8 M 6.8 12.8 L 16.9 12.8` },
  'strategy-courseofaction': {
    line: `${o(13.1, 6.7, 5.9)} ${o(13.1, 6.7, 3.4)}`,
    fill: `${o(13.1, 6.7, 1.6)} M 0.6 18.5 C 0.9 15 2 12.8 3.8 11.6 L 1 11.8 L 1 10.8 L 7.6 10.1 L 6.4 16.6 L 5.4 16.4 L 5.6 13.8 C 4 15 3.4 16.6 3.1 18.9 Z`,
  },
  'strategy-resource': { line: `${box(1, 5.7, 15, 9.4)} M 16 7.9 L 18 7.9 L 18 13 L 16 13 M 3.1 7.8 L 3.1 13 M 6 7.8 L 6 13 M 9 7.8 L 9 13` },
  'strategy-valuestream': { line: 'M 1 4 L 14 4 L 19 10 L 14 16 L 1 16 L 6 10 Z' },
  'technology-artifact': { line: 'M 5 4.1 L 12.4 4.1 L 15.4 7.1 L 15.4 16.3 L 5 16.3 Z M 12.4 4.1 L 12.4 7.1 L 15.4 7.1' },
  'technology-communicationnetwork': { line: 'M 7.5 7.5 L 16.4 7.5 L 12.3 15 L 3.4 15 Z', fill: `${o(7.5, 7.5, 1.6)} ${o(16.4, 7.5, 1.6)} ${o(12.3, 15, 1.6)} ${o(3.4, 15, 1.6)}` },
  'technology-device': { line: `${box(2, 3.6, 16, 10)} M 5.3 13.8 L 3 16.5 L 17 16.5 L 14.7 13.8` },
  'technology-distributionnetwork': { line: 'M 6 5.9 L 1.1 11 L 6 15.9 M 14 5.9 L 18.9 11 L 14 15.9 M 3.1 9 L 16.9 9 M 3.1 13 L 16.9 13' },
  'technology-equipment': { line: `${gear(8.1, 12.1, 6.9, 10)} ${o(8.1, 12.1, 2.2)} ${gear(15.3, 4.8, 3.8, 6)} ${o(15.3, 4.8, 1)}` },
  'technology-facility': { line: 'M 2.1 18.4 L 2.1 2.4 L 5.4 2.4 L 5.4 12.2 L 9.5 9.2 L 9.5 12.2 L 13.4 9.2 L 13.4 12.2 L 17.5 9.2 L 17.5 18.4 Z' },
  'technology-material': { line: 'M 5.6 2.7 L 14.4 2.7 L 18.6 10 L 14.4 17.3 L 5.6 17.3 L 1.4 10 Z M 7.8 5.5 L 5.2 10 M 12.3 5.5 L 15 10 M 7 14.1 L 13.2 14.1' },
  'technology-node': { line: 'M 1.9 6.4 L 6 3.4 L 18 3.5 L 18 12.2 L 13.9 15.3 L 1.9 15.3 Z M 1.9 6.4 L 13.9 6.4 L 18 3.5 M 13.9 6.4 L 13.9 15.3' },
  'technology-path': { line: 'M 6 5 L 1.1 10 L 6 15 M 14 5 L 18.9 10 L 14 15 M 4.2 10 L 8 10 M 12 10 L 16 10' },
  'technology-systemsoftware': { line: `${o(9.2, 11.8, 5.9)} M 4.6 7.5 C 6.6 2.9 12 2.3 14.8 5.2 C 17.4 8 16.4 12.6 14.6 14` },
};

/** Spelling without hyphens, layers named as in the drawings. */
const plain = (name: string): string => name.replace(/-filled$/, '').replace(/^physical-/, 'technology-').replace(/-/g, '');
const ALIASES = new Map<string, string>();
// `process` is short for the first element of that name.
for (const key of Object.keys(DRAWINGS)) {
  for (const name of [plain(key), plain(key.replace(/^\w+-/, ''))]) if (!ALIASES.has(name)) ALIASES.set(name, key);
}

/** The symbol of an ArchiMate element, such as `business-process`. */
export function archimateIcon(name: string): Sprite | undefined {
  const key = ALIASES.get(plain(name.toLowerCase()));
  if (!key) return undefined;
  const { line, fill } = DRAWINGS[key]!;
  const shapes: Shape[] = [];
  if (fill) shapes.push({ type: 'path', d: fill, style: { fill: 'currentColor', stroke: 'none' } });
  if (line) shapes.push({ type: 'path', d: line, style: { fill: 'none', stroke: 'currentColor', strokeWidth: 1 } });
  return { w: 20, h: 20, shapes };
}

export const ARCHIMATE_ICONS: readonly string[] = Object.keys(DRAWINGS);
