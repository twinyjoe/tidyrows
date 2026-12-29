const whole = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const decimals = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const small = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 3 });
// Rounds down, so 99.99% never looks like 100%.
const percent = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 1,
  roundingMode: "floor",
});

export function formatCount(count: number) {
  return whole.format(count);
}

/**
 * Two decimals, or three digits for small values such as 0.00123.
 * `formatNumber(-5, "$")` gives "-$5".
 */
export function formatNumber(value: number | null, currency?: string | null) {
  if (value === null) return "Not available";
  const text = (Math.abs(value) < 1 ? small : decimals).format(value);
  return withCurrency(text, currency);
}

/** `withCurrency("-5", "$")` gives "-$5". */
export function withCurrency(text: string, currency?: string | null) {
  if (!currency) return text;
  return text.startsWith("-")
    ? `-${currency}${text.slice(1)}`
    : currency + text;
}

export function formatPercent(ratio: number) {
  return percent.format(ratio);
}

/** `plural(2, "row")` gives "2 rows". */
export function plural(count: number, one: string, many = `${one}s`) {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}

const oneDecimal = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 1,
  // Rounds up, so a file just over a limit never seems to fit.
  roundingMode: "ceil",
});

/** `formatBytes(1536)` gives "1.5 KB". One KB is 1024 bytes. */
export function formatBytes(bytes: number) {
  if (bytes < 1024) return plural(bytes, "byte");
  const kilobytes = bytes / 1024;
  if (kilobytes < 1024) return `${oneDecimal.format(kilobytes)} KB`;
  return `${oneDecimal.format(kilobytes / 1024)} MB`;
}

/**
 * `formatDateTime(date, "UTC")` gives "Dec 29, 2026, 15:04". Without a time
 * zone, it uses the one of the computer it runs on.
 */
export function formatDateTime(date: Date, timeZone?: string) {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    hourCycle: "h23",
    timeZone,
  }).format(date);
}
