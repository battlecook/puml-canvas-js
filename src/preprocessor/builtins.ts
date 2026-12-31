import { access, setKey, toBool, toNumber, toText, type Json, type Value } from './expression.js';

/**
 * Stand-in for a line break produced by `%newline()`. It counts as a single
 * character and becomes the literal `\n` escape in the final source.
 */
export const NEWLINE = '\uE100';

export interface Host {
  now: Date;
  getVariable(name: string): Value | undefined;
  setVariable(name: string, value: Value): void;
  callableExists(name: string): boolean;
  invoke(name: string, args: Value[]): Value;
  readFile(path: string): string | undefined;
}

type Builtin = (args: Value[], host: Host) => Value;

const bit = (b: boolean): number => (b ? 1 : 0);
const text = (args: Value[], i: number): string => toText(args[i] ?? '');
const num = (args: Value[], i: number): number => toNumber(args[i] ?? 0);

type Rgb = [number, number, number];

/** The colour names of CSS. */
const NAMED = new Map((
  'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 '
  + 'blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e '
  + 'coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b '
  + 'darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 '
  + 'darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f '
  + 'darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 '
  + 'floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 '
  + 'green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c '
  + 'lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff '
  + 'lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa '
  + 'lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 '
  + 'linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db '
  + 'mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 '
  + 'mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 '
  + 'orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 '
  + 'peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f '
  + 'royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 '
  + 'skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 '
  + 'thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32'
).match(/\w+ \w+/g)!.map((pair) => pair.split(' ') as [string, string]));

function rgb(color: string): Rgb {
  let hex = color.replace(/^#/, '').toLowerCase();
  hex = NAMED.get(hex) ?? hex;
  if (/^[0-9a-f]{3}$/.test(hex)) hex = hex.replace(/./g, '$&$&');
  if (!/^[0-9a-f]{6}/.test(hex)) return [0, 0, 0];
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
}

const toHex = (c: Rgb): string =>
  `#${c.map((v) => Math.min(255, Math.max(0, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;

function toHsl([r, g, b]: Rgb): Rgb {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const max = Math.max(x, y, z);
  const min = Math.min(x, y, z);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l * 100];
  const h = max === x ? ((y - z) / d + 6) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [h * 60, (d / (1 - Math.abs(2 * l - 1))) * 100, l * 100];
}

function fromHsl(h: number, s: number, l: number): Rgb {
  const S = Math.min(100, Math.max(0, s)) / 100;
  const L = Math.min(100, Math.max(0, l)) / 100;
  const f = (n: number): number => {
    const k = (n + h / 30) % 12;
    return (L - S * Math.min(L, 1 - L) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
  };
  return [f(0), f(8), f(4)];
}

const shade = (color: string, percent: number): string => {
  const [h, s, l] = toHsl(rgb(color));
  return toHex(fromHsl(h, s, l * (1 + percent / 100)));
};
const isDark = (color: string): boolean => {
  const [r, g, b] = rgb(color);
  return r * 0.299 + g * 0.587 + b * 0.114 < 128;
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Java-style date pattern (`yyyy-MM-dd HH:mm`). */
function formatDate(pattern: string, d: Date): string {
  const pad = (n: number, w: number): string => String(n).padStart(w, '0');
  return pattern.replace(/'([^']*)'|([A-Za-z])\2*/g, (tok, quoted: string | undefined, letter: string) => {
    if (quoted !== undefined) return quoted || "'";
    const w = tok.length;
    switch (letter) {
      case 'y': case 'Y': return w === 2 ? pad(d.getFullYear() % 100, 2) : pad(d.getFullYear(), w);
      case 'M': return w >= 4 ? MONTHS[d.getMonth()]! : w === 3 ? MONTHS[d.getMonth()]!.slice(0, 3) : pad(d.getMonth() + 1, w);
      case 'd': return pad(d.getDate(), w);
      case 'E': return w >= 4 ? DAYS[d.getDay()]! : DAYS[d.getDay()]!.slice(0, 3);
      case 'H': return pad(d.getHours(), w);
      case 'h': return pad(d.getHours() % 12 || 12, w);
      case 'm': return pad(d.getMinutes(), w);
      case 's': return pad(d.getSeconds(), w);
      case 'S': return pad(d.getMilliseconds(), w);
      case 'a': return d.getHours() < 12 ? 'AM' : 'PM';
      default: return tok;
    }
  });
}

const isObject = (v: Value | undefined): v is { [key: string]: Json } =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const copy = (v: { [key: string]: Json }): { [key: string]: Json } => {
  const out: { [key: string]: Json } = {};
  for (const [k, x] of Object.entries(v)) setKey(out, k, x);
  return out;
};

const parseJson = (s: string): Value => {
  try {
    return JSON.parse(s) as Json;
  } catch {
    return '';
  }
};

const constant = (v: Value): Builtin => () => v;

const setJson: Builtin = (a) => {
  const [target, key, value = ''] = a;
  if (Array.isArray(target)) {
    if (a.length < 3) return [...target, key ?? ''];
    const list = [...target];
    const i = toNumber(key ?? 0);
    if (i >= 0 && i <= list.length) list[i] = value;
    return list;
  }
  if (!isObject(target)) return target ?? '';
  const out = copy(target);
  setKey(out, toText(key ?? ''), value);
  return out;
};

const BUILTINS: Record<string, Builtin> = {
  '%true': constant(1),
  '%false': constant(0),
  '%newline': constant(NEWLINE),
  '%n': constant(NEWLINE),
  '%breakline': constant(NEWLINE),
  '%tab': constant('\t'),
  '%backslash': constant('\\'),
  '%dollar': constant('$'),
  '%percent': constant('%'),
  // The sandbox has no process environment, file system or bundled themes.
  '%getenv': constant(''),
  '%dirpath': constant(''),
  '%filename': constant(''),
  '%filenameNoExtension': constant(''),
  '%get_all_theme': constant([]),
  '%feature': constant(0),
  '%version': constant('1.2025.4'),

  '%not': (a) => bit(!toBool(a[0] ?? '')),
  '%boolval': (a) => bit(/^(?:true|1)$/i.test(text(a, 0))),
  '%intval': (a) => num(a, 0),
  '%string': (a) => text(a, 0),
  '%mod': (a) => (num(a, 1) === 0 ? 0 : num(a, 0) % num(a, 1)),
  '%dec2hex': (a) => num(a, 0).toString(16),
  '%hex2dec': (a) => parseInt(text(a, 0), 16) || 0,
  '%random': (a) => {
    const [lo, hi] = a.length > 1 ? [num(a, 0), num(a, 1)] : [0, a.length === 1 ? num(a, 0) : 2];
    return lo + Math.floor(Math.random() * Math.max(1, hi - lo));
  },

  '%strlen': (a) => text(a, 0).length,
  '%strpos': (a) => text(a, 0).indexOf(text(a, 1)),
  '%substr': (a) => (a.length > 2
    ? text(a, 0).slice(num(a, 1), num(a, 1) + num(a, 2)) : text(a, 0).slice(num(a, 1))),
  '%lower': (a) => text(a, 0).toLowerCase(),
  '%upper': (a) => text(a, 0).toUpperCase(),
  '%chr': (a) => (num(a, 0) === 10 ? NEWLINE : String.fromCodePoint(Math.min(0x10ffff, Math.max(0, num(a, 0))))),
  '%ord': (a) => text(a, 0).codePointAt(0) ?? 0,
  '%splitstr': (a) => (text(a, 1) ? text(a, 0).split(text(a, 1)) : [text(a, 0)]),
  '%splitstr_regex': (a) => {
    try {
      return text(a, 0).split(new RegExp(text(a, 1)));
    } catch {
      return [text(a, 0)];
    }
  },

  '%size': (a) => (Array.isArray(a[0]) ? a[0].length : isObject(a[0]) ? Object.keys(a[0]).length : text(a, 0).length),
  '%str2json': (a) => parseJson(text(a, 0)),
  '%load_json': (a, h) => parseJson(h.readFile(text(a, 0)) ?? ''),
  '%json_key_exists': (a) => bit(isObject(a[0]) && Object.prototype.hasOwnProperty.call(a[0], text(a, 1))),
  '%get_json_key': (a) => (isObject(a[0]) ? Object.keys(a[0]) : []),
  '%get_json_keys': (a) => (isObject(a[0]) ? Object.keys(a[0]) : []),
  '%get_json_attribute': (a) => access(a[0] ?? '', a[1] ?? ''),
  '%get_json_type': (a) => {
    const v = a[0] ?? null;
    return Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v;
  },
  '%json_add': setJson,
  '%json_set': setJson,
  '%json_remove': (a) => {
    if (Array.isArray(a[0])) return a[0].filter((_, i) => i !== num(a, 1));
    if (!isObject(a[0])) return a[0] ?? '';
    const out = copy(a[0]);
    delete out[text(a, 1)];
    return out;
  },
  '%json_merge': (a) => {
    if (Array.isArray(a[0]) && Array.isArray(a[1])) return [...a[0], ...a[1]];
    if (!isObject(a[0]) || !isObject(a[1])) return a[0] ?? '';
    const out = copy(a[0]);
    for (const [k, v] of Object.entries(a[1])) setKey(out, k, v);
    return out;
  },

  '%now': (_, h) => Math.floor(h.now.getTime() / 1000),
  '%date': (a, h) => formatDate(
    text(a, 0) || 'EEE MMM d HH:mm:ss yyyy', a.length > 1 ? new Date(num(a, 1) * 1000) : h.now),

  '%darken': (a) => shade(text(a, 0), -num(a, 1)),
  '%lighten': (a) => shade(text(a, 0), num(a, 1)),
  '%is_dark': (a) => bit(isDark(text(a, 0))),
  '%is_light': (a) => bit(!isDark(text(a, 0))),
  '%reverse_color': (a) => toHex(rgb(text(a, 0)).map((v) => 255 - v) as Rgb),
  '%reverse_hsluv_color': (a) => {
    const [h, s, l] = toHsl(rgb(text(a, 0)));
    return toHex(fromHsl(h, s, 100 - l));
  },
  '%hsl_color': (a) => toHex(fromHsl(num(a, 0), num(a, 1), num(a, 2))),

  '%variable_exists': (a, h) => bit(h.getVariable(text(a, 0)) !== undefined),
  '%get_variable_value': (a, h) => h.getVariable(text(a, 0)) ?? '',
  '%set_variable_value': (a, h) => {
    h.setVariable(text(a, 0), a[1] ?? '');
    return '';
  },
  '%function_exists': (a, h) => bit(builtin(text(a, 0)) !== undefined || h.callableExists(text(a, 0))),
  '%file_exists': (a, h) => bit(h.readFile(text(a, 0)) !== undefined),
  '%call_user_func': (a, h) => h.invoke(text(a, 0), a.slice(1)),
  '%invoke_procedure': (a, h) => h.invoke(text(a, 0), a.slice(1)),
};

export function builtin(name: string): Builtin | undefined {
  return Object.prototype.hasOwnProperty.call(BUILTINS, name) ? BUILTINS[name] : undefined;
}
