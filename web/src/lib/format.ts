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

/** Two decimals, or three digits for small values such as 0.00123. */
export function formatNumber(value: number | null) {
  if (value === null) return "Not available";
  return (Math.abs(value) < 1 ? small : decimals).format(value);
}

export function formatPercent(ratio: number) {
  return percent.format(ratio);
}

/** `plural(2, "row")` gives "2 rows". */
export function plural(count: number, one: string, many = `${one}s`) {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}
