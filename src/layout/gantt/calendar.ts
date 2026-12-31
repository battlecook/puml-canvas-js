/** Names of days and months, and the bands of dates above and below a chart. */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

interface Words {
  start: string;
  end: string;
  duration: string;
  days(n: number): string;
}

const WORDS: Record<string, Words> = {
  en: { start: 'Start', end: 'End', duration: 'Duration', days: (n) => `${n} day${n === 1 ? '' : 's'}` },
  de: { start: 'Start', end: 'Ende', duration: 'Dauer', days: (n) => `${n} Tag${n === 1 ? '' : 'e'}` },
  fr: { start: 'Début', end: 'Fin', duration: 'Durée', days: (n) => `${n} jour${n === 1 ? '' : 's'}` },
  es: { start: 'Inicio', end: 'Fin', duration: 'Duración', days: (n) => `${n} día${n === 1 ? '' : 's'}` },
  it: { start: 'Inizio', end: 'Fine', duration: 'Durata', days: (n) => `${n} giorn${n === 1 ? 'o' : 'i'}` },
  pt: { start: 'Início', end: 'Fim', duration: 'Duração', days: (n) => `${n} dia${n === 1 ? '' : 's'}` },
  ja: { start: '開始', end: '終了', duration: '期間', days: (n) => `${n}日` },
  zh: { start: '开始', end: '结束', duration: '持续时间', days: (n) => `${n}天` },
  ko: { start: '시작', end: '끝', duration: '기간', days: (n) => `${n}일` },
};

export interface Names {
  words: Words;
  month(ms: number, form: 'long' | 'short'): string;
  weekday(ms: number): string;
  /** `Jul 6` */
  date(ms: number): string;
}

export function namesFor(language = 'en'): Names {
  const words = WORDS[language.slice(0, 2).toLowerCase()] ?? WORDS.en!;
  const english: Names = {
    words,
    month: (ms, form) => {
      const name = MONTHS[new Date(ms).getUTCMonth()]!;
      return form === 'long' ? name : name.slice(0, 3);
    },
    weekday: (ms) => WEEKDAYS[new Date(ms).getUTCDay()]!,
    date: (ms) => `${MONTHS[new Date(ms).getUTCMonth()]!.slice(0, 3)} ${new Date(ms).getUTCDate()}`,
  };
  if (/^en/i.test(language)) return english;
  try {
    const of = (options: Intl.DateTimeFormatOptions): ((ms: number) => string) => {
      const f = new Intl.DateTimeFormat(language, { timeZone: 'UTC', ...options });
      return (ms) => f.format(ms);
    };
    const [long, short, day, date] = [of({ month: 'long' }), of({ month: 'short' }), of({ weekday: 'short' }), of({ month: 'short', day: 'numeric' })];
    return {
      words, date,
      month: (ms, form) => (form === 'long' ? long : short)(ms),
      weekday: (ms) => day(ms).replace(/^[周週]/, '').slice(0, 2),
    };
  } catch {
    return english;
  }
}

/** Number of the week that starts on `ms`; the first of a year has `minDays` in it. */
export function weekNumber(ms: number, minDays: number): number {
  const day = 86400000;
  const firstOf = (year: number): number => {
    // Start of the week, counted from the same weekday, which holds January 1st.
    const jan1 = Date.UTC(year, 0, 1);
    const back = ((Math.round((jan1 - ms) / day) % 7) + 7) % 7;
    return 7 - back >= minDays ? jan1 - back * day : jan1 + (7 - back) * day;
  };
  let year = new Date(ms).getUTCFullYear() + 1;
  while (firstOf(year) > ms) year--;
  return Math.round((ms - firstOf(year)) / (7 * day)) + 1;
}
