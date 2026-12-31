/** Arrow heads by their Graphviz names. */
import type { Shape } from '../../scene/types.js';

type Vec = { x: number; y: number };
interface Head { name: string; open: boolean; side?: 'l' | 'r' }

const LENGTH: Record<string, number> = { normal: 10, inv: 10, dot: 8, diamond: 12, box: 8, tee: 3, vee: 10, crow: 9 };
const OLD: Record<string, string> = {
  empty: 'onormal', invempty: 'oinv', open: 'vee', halfopen: 'lvee', ediamond: 'odiamond', invdot: 'invdot', invodot: 'invodot',
};

/** `odot`, `lvee`, `normaldot`: up to four heads after one another, the first at the tip. */
export function readHead(name: string): Head[] {
  const heads: Head[] = [];
  let rest = OLD[name.toLowerCase()] ?? name.toLowerCase();
  for (let m; heads.length < 4 && (m = /^(o?)([lr]?)(normal|inv|dot|diamond|box|tee|vee|crow|none)/.exec(rest)); rest = rest.slice(m[0].length)) {
    if (m[3] !== 'none') heads.push({ name: m[3]!, open: m[1] === 'o', ...(m[2] ? { side: m[2] as 'l' | 'r' } : {}) });
  }
  return heads;
}

export const headLength = (heads: Head[], size: number): number => heads.reduce((s, h) => s + LENGTH[h.name]! * size, 0);

/** `dir` points along the edge to the tip. */
export function drawHead(heads: Head[], tip: Vec, dir: Vec, size: number, color: string, width: number): Shape[] {
  let done = 0;
  return heads.flatMap((head): Shape[] => {
    const length = LENGTH[head.name]! * size;
    const at = (along: number, across: number): [number, number] => {
      const [a, c] = [done + along * size, across * size];
      return [tip.x - dir.x * a - dir.y * c, tip.y - dir.y * a + dir.x * c];
    };
    const [l, r] = [head.side === 'r' ? 0 : 1, head.side === 'l' ? 0 : 1];
    const style = { fill: head.open ? 'none' : color, stroke: color, strokeWidth: width };
    const polygon = (...points: Array<[number, number]>): Shape[] => [{ type: 'polygon', points, style }];
    const shapes = ((): Shape[] => {
      switch (head.name) {
        case 'normal': return polygon(at(0, 0), at(10, 3.5 * l), at(10, -3.5 * r));
        case 'inv': return polygon(at(10, 0), at(0, 3.5 * l), at(0, -3.5 * r));
        case 'vee': return polygon(at(0, 0), at(10, 4.5 * l), at(6.7, 0), at(10, -4.5 * r));
        case 'crow': return polygon(at(9, 0), at(0, 4.5 * l), at(4, 0), at(0, -4.5 * r));
        case 'diamond': return polygon(at(0, 0), at(6, 4 * l), at(12, 0), at(6, -4 * r));
        case 'box': return polygon(at(0, 4 * l), at(8, 4 * l), at(8, -4 * r), at(0, -4 * r));
        case 'tee': return polygon(at(1, 5 * l), at(3, 5 * l), at(3, -5 * r), at(1, -5 * r));
        default: {
          const [cx, cy] = at(4, 0);
          return [{ type: 'circle', cx, cy, r: 4 * size, style }];
        }
      }
    })();
    done += length;
    return shapes;
  });
}
