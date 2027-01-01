/** A line between neighbouring layers. */
export interface LayoutSegment { from: string; to: string; parentEdgeIdx: number }

export interface CoordinateOptions {
  layers: string[][];
  segments: LayoutSegment[];
  /** Extent along the layer; 0 for routing points. */
  extent(id: string): number;
  /** Space between two neighbours of a layer. */
  gap(a: string, b: string): number;
  /** Offset from the centre of `id` at which a segment attaches. */
  port(id: string, segment: LayoutSegment): number;
  /** Pull of a node towards its neighbours; routing points weigh more. */
  weight(id: string): number;
}

const SWEEPS = 12;

/**
 * Centre positions along each layer: every node as close as possible to the
 * nodes it is connected to, in the given order and without overlaps.
 */
export function alignLayers(opts: CoordinateOptions): { center: Map<string, number>; extent: number } {
  const { layers, segments } = opts;
  const layerOf = new Map(layers.flatMap((ids, l) => ids.map((id) => [id, l] as const)));
  const links = new Map<string, Array<{ other: string; shift: number; layer: number }>>();
  const link = (id: string, other: string, seg: LayoutSegment): void => {
    const list = links.get(id) ?? [];
    list.push({ other, shift: opts.port(other, seg) - opts.port(id, seg), layer: layerOf.get(other)! });
    links.set(id, list);
  };
  for (const s of segments) {
    link(s.from, s.to, s);
    link(s.to, s.from, s);
  }

  const center = new Map<string, number>();
  const separation = layers.map((ids) => ids.slice(1).map((id, i) =>
    (opts.extent(ids[i]!) + opts.extent(id)) / 2 + opts.gap(ids[i]!, id)));
  layers.forEach((ids, l) => {
    const total = separation[l]!.reduce((a, b) => a + b, 0);
    let x = -total / 2;
    ids.forEach((id, i) => {
      center.set(id, x);
      x += separation[l]![i] ?? 0;
    });
  });

  const settle = (l: number, from: (layer: number) => boolean): void => {
    const ids = layers[l]!;
    const wanted = ids.map((id) => {
      const near = (links.get(id) ?? []).filter((k) => from(k.layer));
      return near.length === 0 ? center.get(id)!
        : near.reduce((sum, k) => sum + center.get(k.other)! + k.shift, 0) / near.length;
    });
    const weights = ids.map((id) => ((links.get(id) ?? []).some((k) => from(k.layer)) ? opts.weight(id) : 0.01));
    spread(wanted, weights, separation[l]!).forEach((x, i) => center.set(ids[i]!, x));
  };
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    for (let l = 1; l < layers.length; l++) settle(l, (k) => k < l);
    for (let l = layers.length - 2; l >= 0; l--) settle(l, (k) => k > l);
  }
  for (let l = 0; l < layers.length; l++) settle(l, () => true);

  const all = [...center];
  if (all.length === 0) return { center, extent: 0 };
  const min = Math.min(...all.map(([id, x]) => x - opts.extent(id) / 2));
  const max = Math.max(...all.map(([id, x]) => x + opts.extent(id) / 2));
  return { center: new Map(all.map(([id, x]) => [id, x - min])), extent: max - min };
}

/**
 * Positions closest to `wanted` (weighted least squares) that keep the order
 * and the minimum separations: isotonic regression by pooling neighbours.
 */
function spread(wanted: number[], weights: number[], separation: number[]): number[] {
  const offsets = wanted.map(() => 0);
  for (let i = 1; i < wanted.length; i++) offsets[i] = offsets[i - 1]! + separation[i - 1]!;
  const pools: Array<{ sum: number; weight: number; count: number }> = [];
  wanted.forEach((x, i) => {
    let pool = { sum: (x - offsets[i]!) * weights[i]!, weight: weights[i]!, count: 1 };
    while (pools.length > 0 && pools[pools.length - 1]!.sum / pools[pools.length - 1]!.weight >= pool.sum / pool.weight) {
      const last = pools.pop()!;
      pool = { sum: last.sum + pool.sum, weight: last.weight + pool.weight, count: last.count + pool.count };
    }
    pools.push(pool);
  });
  return pools.flatMap((p) => Array.from({ length: p.count }, () => p.sum / p.weight)).map((x, i) => x + offsets[i]!);
}
