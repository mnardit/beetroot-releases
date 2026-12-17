import { getActiveLanguage } from "./i18n";

let rtf = new Intl.RelativeTimeFormat(getActiveLanguage(), { numeric: "auto", style: "narrow" });
let rtfLang = getActiveLanguage();

/** "now", "5 min ago", "2 days ago" in the app language; a date after a week. */
export function formatTimeAgo(dateStr: string): string {
  // Recreate formatter if in-app language changed
  const lang = getActiveLanguage();
  if (lang !== rtfLang) {
    rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto", style: "narrow" });
    rtfLang = lang;
  }
  const date = clipDate(dateStr);
  if (Number.isNaN(date.getTime())) return "—";
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);

  if (seconds < 60) return rtf.format(0, "second"); // "now" / "сейчас" / "maintenant"
  if (seconds < 3600) return rtf.format(-Math.floor(seconds / 60), "minute");
  if (seconds < 86400) return rtf.format(-Math.floor(seconds / 3600), "hour");
  if (seconds < 604800) return rtf.format(-Math.floor(seconds / 86400), "day");
  return date.toLocaleDateString(lang);
}

type DurationUnit = "minute" | "hour" | "day";

function clipFormatters(lang: string) {
  const units = new Map<DurationUnit, Intl.NumberFormat>();
  return {
    duration(value: number, unit: DurationUnit) {
      let formatter = units.get(unit);
      if (!formatter) {
        try {
          formatter = new Intl.NumberFormat(lang, { style: "unit", unit, unitDisplay: "narrow" });
        } catch {
          // Older WebViews without unit formatting can still show a localized duration.
          return null;
        }
        units.set(unit, formatter);
      }
      return formatter.format(value);
    },
    relative: new Intl.RelativeTimeFormat(lang, { numeric: "auto" }),
    absolute: new Intl.DateTimeFormat(lang, { dateStyle: "full", timeStyle: "medium" }),
    shortDate: new Intl.DateTimeFormat(lang, { month: "short", day: "numeric" }),
    numericDate: new Intl.DateTimeFormat(lang, { month: "numeric", day: "numeric" }),
  };
}

let formats: ReturnType<typeof clipFormatters> | undefined;
let formatsLang: string;

/** SQLite stores UTC timestamps without a zone. Also accept ISO timestamps from imports. */
export function clipDate(value: string): Date {
  return new Date(/(?:Z|[+-]\d\d:?\d\d)$/i.test(value) ? value : value + "Z");
}

/** The list has room for a duration or a short date. Keep the preview's format separate. */
export function formatClipTime(value: string, lang = getActiveLanguage()) {
  const date = clipDate(value);
  if (Number.isNaN(date.getTime())) return { short: "—", full: "—" };
  if (!formats || formatsLang !== lang) {
    try {
      formats = clipFormatters(lang);
    } catch {
      formats = clipFormatters("en");
    }
    formatsLang = lang;
  }

  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  const [amount, unit]: [number, DurationUnit] =
    seconds < 3600
      ? [Math.floor(seconds / 60), "minute"]
      : seconds < 86400
        ? [Math.floor(seconds / 3600), "hour"]
        : [Math.floor(seconds / 86400), "day"];
  const relative = amount
    ? formats.relative.format(-amount, unit)
    : formats.relative.format(0, "second");
  const full = `${relative} · ${formats.absolute.format(date)}`;
  if (unit === "day" && amount >= 7) {
    return {
      short: formats.shortDate.format(date),
      numeric: formats.numericDate.format(date),
      full,
    };
  }
  const duration = formats.duration(amount || 1, unit);
  const short =
    duration === null
      ? amount
        ? new Intl.RelativeTimeFormat(formatsLang, { style: "narrow" }).format(-amount, unit)
        : relative
      : amount
        ? duration
        : `<${duration}`;
  return { short, full };
}
