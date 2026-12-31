import type { TimingAst } from '../../ast/timing.js';

const TICK_PX = 50;
const MAX_TICKS = 40;

export interface Axis {
  start: number;
  end: number;
  step: number;
  pxPerUnit: number;
  ticks: number[];
  /** Ticks that carry a label. */
  labelled: number[];
  format(time: number): string;
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** One tick per greatest common step of the times used, as PlantUML does. */
export function buildAxis(ast: TimingAst): Axis {
  const eventTimes = [...new Set(ast.events.map((e) => e.time))].sort((a, b) => a - b);
  // The first full period of a clock counts as a time of its own.
  const periods = ast.tracks.flatMap((t) => (t.kind === 'clock' && t.period ? [t.period] : []));
  const extra = [
    ...(ast.messages ?? []), ...(ast.measurements ?? []), ...(ast.highlights ?? []),
  ].flatMap((r) => [r.time1, r.time2]);
  const start = Math.min(...eventTimes);
  const last = Math.max(...eventTimes, ...extra.filter(Number.isFinite));
  const span = last - start;
  const shown = [...new Set([...eventTimes, ...periods.filter((p) => p > start && p < last)])].sort((a, b) => a - b);

  let step: number;
  let pxPerUnit: number;
  if (ast.scale) {
    step = ast.scale.units;
    pxPerUnit = ast.scale.pixels / ast.scale.units;
    // A tiny scale on a long diagram would otherwise emit millions of ticks.
    while (span / step > 2000) step *= 10;
  } else {
    // Work in integers so decimal offsets such as 5.5 have a common step.
    const unit = 1e6;
    const offsets = [...eventTimes.map((t) => t - start), ...periods];
    step = offsets.reduce((g, t) => gcd(g, Math.round(t * unit)), 0) / unit;
    // Uneven fractions share only a tiny step; tick whole units instead.
    if (step < 1 && step > 0 && span / step > MAX_TICKS) step = offsets.reduce((g, t) => gcd(g, Math.floor(t)), 0) || step;
    if (step === 0) step = Math.abs(start) || 1;
    pxPerUnit = TICK_PX / step;
    if (span / step > MAX_TICKS) {
      pxPerUnit = (MAX_TICKS * TICK_PX) / span;
      step *= Math.ceil(span / step / MAX_TICKS);
    }
  }
  const count = Math.floor(span / step + 1e-9) + 1;
  const ticks = Array.from({ length: count + 1 }, (_, i) => start + i * step);
  return {
    start, end: ticks[count]!, step, pxPerUnit, ticks,
    labelled: ast.scale && !ast.manualTimeAxis ? ticks : shown,
    format: (t) => formatTime(t, ast),
  };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const two = (n: number): string => String(n).padStart(2, '0');

function formatTime(time: number, ast: TimingAst): string {
  if (ast.domain === 'clock') {
    const sign = time < 0 ? '-' : '';
    const s = Math.abs(time);
    return `${sign}${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(Math.floor(s % 60))}`;
  }
  if (ast.domain !== 'date') return String(Number(time.toFixed(4)));
  const d = new Date(time * 1000);
  return (ast.dateFormat ?? 'MM/dd').replace(/'([^']*)'|([yY]+|M+|d+|E+|H+|h+|m+|s+|a)/g, (_, literal: string | undefined, f: string) => {
    if (literal !== undefined) return literal || "'";
    const pad = (n: number): string => String(n).padStart(f.length, '0');
    switch (f[0]) {
      case 'y': case 'Y': return f.length === 2 ? two(d.getUTCFullYear() % 100) : pad(d.getUTCFullYear());
      case 'M': {
        const name = MONTHS[d.getUTCMonth()]!;
        return f.length > 3 ? name : f.length === 3 ? name.slice(0, 3) : pad(d.getUTCMonth() + 1);
      }
      case 'd': return pad(d.getUTCDate());
      case 'E': return f.length > 3 ? DAYS[d.getUTCDay()]! : DAYS[d.getUTCDay()]!.slice(0, 3);
      case 'H': return pad(d.getUTCHours());
      case 'h': return pad(d.getUTCHours() % 12 || 12);
      case 'm': return pad(d.getUTCMinutes());
      case 's': return pad(d.getUTCSeconds());
      default: return d.getUTCHours() < 12 ? 'AM' : 'PM';
    }
  });
}
