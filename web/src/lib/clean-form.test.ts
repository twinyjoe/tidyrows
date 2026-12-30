import { expect, test } from "vitest";

import {
  isSameAs,
  noFixes,
  offeredFixes,
  readForm,
  startForm,
  type ColumnForm,
} from "@/lib/clean-form";
import { cleanOptionsSchema, type CleanOptions } from "@/lib/cleaning";
import { reportSchema } from "@/server/engine/report";

import options from "../../../contracts/clean-options.json";
import contract from "../../../contracts/report.json";

const report = reportSchema.parse(contract);
const [code, date, amount, taxRate, city, note] = report.columns;

function read(columns: Record<number, Partial<ColumnForm>>) {
  const entries = Object.entries(columns).map(
    ([index, form]) => [index, { ...noFixes, ...form }] as const,
  );
  const form = { ...startForm(report), columns: Object.fromEntries(entries) };
  const { options, questions } = readForm(form, report);
  return { columns: options.columns, questions };
}

test("starts with spaces, duplicates and every marker of the report", () => {
  const { options, questions } = readForm(startForm(report), report);
  expect(options).toEqual({
    spaces: true,
    duplicates: true,
    markers: ["N/A"],
    columns: {},
  });
  expect(questions).toEqual([]);
});

test("never answers the question about unclear dates itself", () => {
  const open = read({ 1: { dates: true } });
  expect(open.columns).toEqual({});
  expect(open.questions).toEqual([{ column: 1, about: "dates" }]);

  for (const unclearDates of ["dayFirst", "monthFirst", "keep"] as const) {
    const { columns, questions } = read({ 1: { dates: true, unclearDates } });
    expect(columns).toEqual({ 1: { dates: unclearDates } });
    expect(questions).toEqual([]);
  }
});

test("does not ask when every date is clear", () => {
  if (date?.type !== "date") throw new Error("not a date");
  const clear = {
    ...date,
    statistics: { ...date.statistics, ambiguousCount: 0 },
  };
  const form = {
    ...startForm(report),
    columns: { 0: { ...noFixes, dates: true } },
  };
  const { options, questions } = readForm(form, {
    ...report,
    columns: [clear],
  });
  expect(options.columns).toEqual({ 0: { dates: "keep" } });
  expect(questions).toEqual([]);
});

test("asks for the text to fill in, and leaves out spaces around it", () => {
  const open = read({ 4: { missing: "text", missingText: "  " } });
  expect(open.questions).toEqual([{ column: 4, about: "text" }]);
  const { columns } = read({ 4: { missing: "text", missingText: " Rome " } });
  expect(columns).toEqual({ 4: { missing: { action: "text", text: "Rome" } } });
});

test("offers only the fixes that fit a column", () => {
  const offered = (column = code) => {
    const { missing, ...others } = offeredFixes(column!, noFixes);
    const names = Object.entries(others).filter(([, value]) => value);
    return [names.map(([name]) => name).join(" "), missing.join(" ")];
  };
  expect(offered(code)).toEqual(["names", ""]);
  expect(offered(date)).toEqual(["dates asksAboutDates", ""]);
  expect(offered(amount)).toEqual(["money outliers scaling", ""]);
  // Most of its numbers are the same, so nothing counts as unusual.
  expect(offered(taxRate)).toEqual(["scaling", ""]);
  expect(offered(city)).toEqual(["names", "dropRow mostCommon text"]);
  // Removing the rows of an empty column would leave nothing.
  expect(offered(note)).toEqual(["", "text"]);
});

test("offers digits only for a column with numbers in words", () => {
  if (amount?.type !== "number") throw new Error("not a number");
  const statistics = { ...amount.statistics, wordCount: 2 };
  const ages = { ...amount, statistics };
  expect(offeredFixes(ages, noFixes).numberWords).toBe(true);
  const form = {
    ...startForm(report),
    columns: { 0: { ...noFixes, numberWords: true } },
  };
  const columns = (column: typeof amount) =>
    readForm(form, { ...report, columns: [column] }).options.columns;
  expect(columns(ages)).toEqual({ 0: { numberWords: true } });
  expect(columns(amount)).toEqual({});
});

test("does not offer plain numbers for several currencies", () => {
  if (amount?.type !== "number") throw new Error("not a number");
  const money = (changes: Partial<typeof amount.statistics>) => {
    const statistics = { ...amount.statistics, ...changes };
    const { money, mixedCurrencies } = offeredFixes(
      { ...amount, statistics },
      noFixes,
    );
    return [money, mixedCurrencies];
  };
  expect(money({ currencies: ["$", "€"] })).toEqual([false, ["$", "€"]]);
  expect(money({ currencies: [] })).toEqual([false, null]);
  // An older report.
  expect(money({ currencies: null, currency: "$" })).toEqual([true, null]);
  expect(money({ currencies: null, currency: null })).toEqual([false, null]);
});

test("blanked unusual values can be filled, until that is turned off", () => {
  const blank = { outliers: "blank", missing: "median" } as const;
  expect(read({ 2: blank }).columns).toEqual({
    2: { outliers: "blank", missing: { action: "median" } },
  });
  expect(read({ 2: { ...blank, outliers: null } }).columns).toEqual({});
});

test("leaves out what does not fit the column", () => {
  const everything: ColumnForm = {
    dates: true,
    unclearDates: "keep",
    names: true,
    footnotes: true,
    numberWords: true,
    money: true,
    outliers: "cap",
    missing: "mean",
    missingText: "",
    scaling: "zScore",
  };
  expect(read({ 0: everything }).columns).toEqual({ 0: { names: true } });
  expect(read({ 9: everything }).columns).toEqual({});
});

test("shows the choices of an earlier run again", () => {
  const earlier: CleanOptions = {
    ...cleanOptionsSchema.parse(options),
    duplicates: false,
    markers: [],
  };
  // This report has no footnote marks and no numbers in words, so those fixes
  // are not on offer.
  delete earlier.columns[2]?.footnotes;
  delete earlier.columns[2]?.numberWords;
  expect(readForm(startForm(report, earlier), report)).toEqual({
    options: earlier,
    questions: [],
  });
});

test("knows whether the form still asks for the same as an earlier run", () => {
  const earlier = cleanOptionsSchema.parse({
    ...options,
    // The database gives fields back in another order.
    columns: {
      4: { missing: { text: "Nowhere", action: "text" }, names: true },
      1: { dates: "dayFirst" },
    },
    markers: ["N/A"],
  });
  const form = startForm(report, earlier);
  expect(isSameAs(earlier, form, report)).toBe(true);
  // A fix that was opened and turned off again makes no difference.
  const columns = { ...form.columns, 2: noFixes };
  expect(isSameAs(earlier, { ...form, columns }, report)).toBe(true);

  expect(isSameAs(earlier, { ...form, spaces: false }, report)).toBe(false);
  expect(isSameAs(earlier, { ...form, markers: [] }, report)).toBe(false);
  const open = { ...form.columns, 1: { ...noFixes, dates: true } };
  expect(isSameAs(earlier, { ...form, columns: open }, report)).toBe(false);
});
