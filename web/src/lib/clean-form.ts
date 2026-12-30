import type { CleanOptions } from "@/lib/cleaning";
import type { Report } from "@/server/engine/report";

type Column = Report["columns"][number];
type Fixes = CleanOptions["columns"][string];
export type MissingAction = NonNullable<Fixes["missing"]>["action"];

/** What is chosen for one column, also while an answer is still open. */
export type ColumnForm = {
  dates: boolean;
  /** Null until the user has chosen. Never fill it in for them. */
  unclearDates: Fixes["dates"] | null;
  names: boolean;
  footnotes: boolean;
  numberWords: boolean;
  money: boolean;
  outliers: Fixes["outliers"] | null;
  missing: MissingAction | null;
  missingText: string;
  scaling: Fixes["scaling"] | null;
};

export type CleanForm = Omit<CleanOptions, "columns"> & {
  /** By the position of the column. One without an entry has no fixes. */
  columns: Record<number, ColumnForm>;
};

export const noFixes: ColumnForm = {
  dates: false,
  unclearDates: null,
  names: false,
  footnotes: false,
  numberWords: false,
  money: false,
  outliers: null,
  missing: null,
  missingText: "",
  scaling: null,
};

/** The fixes that make sense for a column, from what the report found in it. */
export function offeredFixes(column: Column, form: ColumnForm) {
  const has = (problem: Column["examples"][number]["problem"]) =>
    column.examples.some((example) => example.problem === problem);
  const isNumber = column.type === "number";
  const currencies = isNumber
    ? // Older reports know only the main one. The engine checks for others.
      (column.statistics.currencies ??
      [column.statistics.currency].filter((currency) => currency !== null))
    : [];

  return {
    dates: column.type === "date",
    asksAboutDates:
      column.type === "date" && column.statistics.ambiguousCount > 0,
    names: column.type === "text",
    footnotes: has("footnote"),
    numberWords: isNumber && column.statistics.wordCount > 0,
    money: currencies.length === 1,
    mixedCurrencies: currencies.length > 1 ? currencies : null,
    outliers: isNumber && column.statistics.outlierLimits !== null,
    scaling: isNumber,
    // Blanking an unusual value makes a missing one.
    missing:
      column.missingCount > 0 || form.outliers === "blank"
        ? missingActions(column)
        : [],
  };
}

function missingActions(column: Column): MissingAction[] {
  switch (column.type) {
    case "number":
      return ["dropRow", "median", "mean", "mostCommon", "text"];
    case "empty":
      // Removing the rows would leave nothing.
      return ["text"];
    default:
      return ["dropRow", "mostCommon", "text"];
  }
}

/** Something the user still has to fill in before cleaning can start. */
export type OpenQuestion = { column: number; about: "dates" | "text" };

/** Turns the form into what the engine needs, and lists what is still open. */
export function readForm(form: CleanForm, report: Report) {
  const questions: OpenQuestion[] = [];
  const columns: CleanOptions["columns"] = {};

  report.columns.forEach((column, index) => {
    const chosen = form.columns[index];
    if (!chosen) return;
    const offered = offeredFixes(column, chosen);
    const fixes: Fixes = {};

    if (offered.dates && chosen.dates) {
      if (!offered.asksAboutDates) fixes.dates = "keep";
      else if (chosen.unclearDates) fixes.dates = chosen.unclearDates;
      else questions.push({ column: index, about: "dates" });
    }
    if (offered.names && chosen.names) fixes.names = true;
    if (offered.footnotes && chosen.footnotes) fixes.footnotes = true;
    if (offered.numberWords && chosen.numberWords) fixes.numberWords = true;
    if (offered.money && chosen.money) fixes.money = true;
    if (offered.outliers && chosen.outliers) fixes.outliers = chosen.outliers;
    if (offered.scaling && chosen.scaling) fixes.scaling = chosen.scaling;
    if (chosen.missing && offered.missing.includes(chosen.missing)) {
      const text = chosen.missingText.trim();
      if (chosen.missing !== "text") fixes.missing = { action: chosen.missing };
      else if (text) fixes.missing = { action: "text", text };
      else questions.push({ column: index, about: "text" });
    }
    if (Object.keys(fixes).length > 0) columns[index] = fixes;
  });

  const { spaces, duplicates, markers } = form;
  const options: CleanOptions = { spaces, duplicates, markers, columns };
  return { options, questions };
}

/** Says whether the form asks for exactly what an earlier run did. */
export function isSameAs(
  earlier: CleanOptions,
  form: CleanForm,
  report: Report,
) {
  // Read in the same way, so that the order of the fields cannot differ.
  const [before, now] = [startForm(report, earlier), form].map((form) =>
    readForm(form, report),
  );
  return (
    now?.questions.length === 0 &&
    JSON.stringify(before?.options) === JSON.stringify(now.options)
  );
}

/** The markers in a report that the user can untick. Blank cells always count. */
export function markersIn(report: Report) {
  return report.problems.missing.markers.filter(
    ({ marker }) => marker !== "empty",
  );
}

/** The form as it was for an earlier run, or the suggested start. */
export function startForm(report: Report, earlier?: CleanOptions): CleanForm {
  if (!earlier) {
    return {
      spaces: true,
      duplicates: true,
      markers: markersIn(report).map(({ marker }) => marker),
      columns: {},
    };
  }

  const columns = Object.entries(earlier.columns).map(([index, fixes]) => {
    const { dates, missing, ...others } = fixes;
    const form: ColumnForm = {
      ...noFixes,
      ...others,
      dates: dates !== undefined,
      unclearDates: dates ?? null,
      missing: missing?.action ?? null,
      missingText: missing?.action === "text" ? missing.text : "",
    };
    return [index, form] as const;
  });
  return { ...earlier, columns: Object.fromEntries(columns) };
}
