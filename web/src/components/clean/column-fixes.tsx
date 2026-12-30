"use client";

import { useId } from "react";

import { Choice } from "@/components/clean/choice";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import {
  offeredFixes,
  type ColumnForm,
  type MissingAction,
  type OpenQuestion,
} from "@/lib/clean-form";
import { formatCount, plural } from "@/lib/format";
import type { Report } from "@/server/engine/report";

type Column = Report["columns"][number];

const missingNames: Record<MissingAction, string> = {
  dropRow: "Remove the row",
  median: "Fill with the median (the middle value)",
  mean: "Fill with the average",
  mostCommon: "Fill with the most common value",
  text: "Fill with my own text",
};

/** The field that a message about an open question leads to. */
export function questionId({ column, about }: OpenQuestion) {
  return `question-${column}-${about}`;
}

/** The fixes for one column. Shows only those that fit it. */
export function ColumnFixes({
  column,
  index,
  form,
  onChange,
  showOpenQuestions,
}: {
  column: Column;
  index: number;
  form: ColumnForm;
  onChange: (changes: Partial<ColumnForm>) => void;
  showOpenQuestions: boolean;
}) {
  const id = useId();
  const offered = offeredFixes(column, form);
  const textMissing = showOpenQuestions && form.missingText.trim() === "";
  const textId = questionId({ column: index, about: "text" });

  return (
    <div className="flex flex-col gap-5">
      {offered.dates && (
        <Choice
          type="checkbox"
          label="Write dates as YYYY-MM-DD"
          hint="For example, Sep 1, 2026 becomes 2026-09-01."
          checked={form.dates}
          onChange={(event) => onChange({ dates: event.target.checked })}
        />
      )}
      {offered.asksAboutDates && form.dates && column.type === "date" && (
        <DateQuestion
          id={questionId({ column: index, about: "dates" })}
          statistics={column.statistics}
          answer={form.unclearDates}
          onAnswer={(unclearDates) => onChange({ unclearDates })}
          showError={showOpenQuestions && !form.unclearDates}
        />
      )}
      {offered.names && (
        <Choice
          type="checkbox"
          label="Fix capital letters in people's names"
          hint="JOHN SMITH becomes John Smith. Names with both kinds of letters, such as McDonald, stay as they are."
          checked={form.names}
          onChange={(event) => onChange({ names: event.target.checked })}
        />
      )}
      {offered.footnotes && (
        <Choice
          type="checkbox"
          label="Remove footnote marks"
          hint="Marks at the end of a value, such as [2] or *."
          checked={form.footnotes}
          onChange={(event) => onChange({ footnotes: event.target.checked })}
        />
      )}
      {offered.numberWords && (
        <Choice
          type="checkbox"
          label="Write number words as digits"
          hint="For example, forty becomes 40. Works for English words up to 999."
          checked={form.numberWords}
          onChange={(event) => onChange({ numberWords: event.target.checked })}
        />
      )}
      {offered.money && (
        <Choice
          type="checkbox"
          label="Write money as plain numbers"
          hint="For example, $1,200.50 becomes 1200.50."
          checked={form.money}
          onChange={(event) => onChange({ money: event.target.checked })}
        />
      )}
      {offered.mixedCurrencies && (
        <p className="text-muted-foreground text-sm">
          Money cannot be written as plain numbers here, because the column has
          more than one currency ({offered.mixedCurrencies.join(", ")}). Without
          the symbols, the amounts would look the same.
        </p>
      )}

      {offered.outliers && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-outliers`}>
            Unusual values ({formatCount(column.outlierCount)} found)
          </Label>
          <NativeSelect
            id={`${id}-outliers`}
            value={form.outliers ?? ""}
            onChange={(event) =>
              onChange({
                outliers: (event.target.value ||
                  null) as ColumnForm["outliers"],
              })
            }
          >
            <option value="">Leave them</option>
            <option value="cap">Move them to the nearest usual limit</option>
            <option value="blank">Make them blank</option>
            <option value="dropRow">Remove the row</option>
          </NativeSelect>
        </div>
      )}

      {offered.missing.length > 0 && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-missing`}>
            Missing values ({formatCount(column.missingCount)} found)
          </Label>
          <NativeSelect
            id={`${id}-missing`}
            value={form.missing ?? ""}
            onChange={(event) =>
              onChange({
                missing: (event.target.value || null) as MissingAction | null,
              })
            }
          >
            <option value="">Leave them</option>
            {offered.missing.map((action) => (
              <option key={action} value={action}>
                {missingNames[action]}
              </option>
            ))}
          </NativeSelect>
          {form.missing === "text" && (
            <>
              <Label htmlFor={textId} className="mt-1">
                Text to fill in
              </Label>
              <Input
                id={textId}
                className="h-9"
                maxLength={200}
                value={form.missingText}
                aria-invalid={textMissing}
                aria-describedby={textMissing ? `${textId}-error` : undefined}
                onChange={(event) =>
                  onChange({ missingText: event.target.value })
                }
              />
              {textMissing && (
                <p id={`${textId}-error`} className="text-destructive text-sm">
                  Type the text to fill in.
                </p>
              )}
            </>
          )}
          {(form.missing === "mean" || form.missing === "median") && (
            <p className="text-muted-foreground text-sm">
              Many equal values in the middle can make other values look unusual
              when you check the clean file again.
            </p>
          )}
        </div>
      )}

      {offered.scaling && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-scaling`}>Scale the numbers</Label>
          <NativeSelect
            id={`${id}-scaling`}
            value={form.scaling ?? ""}
            onChange={(event) =>
              onChange({
                scaling: (event.target.value || null) as ColumnForm["scaling"],
              })
            }
          >
            <option value="">Leave them</option>
            <option value="minMax">From 0 to 1 (min-max)</option>
            <option value="zScore">Distance from the average (z-score)</option>
          </NativeSelect>
          {form.scaling && (
            <p className="text-muted-foreground text-sm">
              {form.scaling === "minMax"
                ? "The lowest number becomes 0, the highest becomes 1, and the rest fall in between."
                : "The average becomes 0. A 1 means one standard deviation above it, and -1 means one below."}{" "}
              The original numbers are not in the clean file.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Asks how to read dates that fit both orders. Nothing is chosen in advance. */
function DateQuestion({
  id,
  statistics,
  answer,
  onAnswer,
  showError,
}: {
  id: string;
  statistics: Extract<Column, { type: "date" }>["statistics"];
  answer: ColumnForm["unclearDates"];
  onAnswer: (answer: NonNullable<ColumnForm["unclearDates"]>) => void;
  showError: boolean;
}) {
  const { ambiguousCount, dayFirstCount, monthFirstCount } = statistics;
  const answers = [
    ["dayFirst", "Day first: 3 April 2026"],
    ["monthFirst", "Month first: March 4, 2026"],
    ["keep", "Leave these dates as they are"],
  ] as const;

  return (
    <fieldset
      id={id}
      tabIndex={-1}
      aria-describedby={`${id}-hint${showError ? ` ${id}-error` : ""}`}
      className={`focus-visible:ring-ring/50 rounded-lg border p-4 outline-none focus-visible:ring-3 ${showError ? "border-destructive" : ""}`}
    >
      <legend className="px-1 text-sm font-medium">
        How should a date such as 03/04/2026 be read?
      </legend>
      <p id={`${id}-hint`} className="text-muted-foreground text-sm">
        {ambiguousCount === 1
          ? "1 date here has two readings."
          : `${formatCount(ambiguousCount)} dates here have two readings.`}{" "}
        {dayFirstCount !== null && monthFirstCount !== null && (
          <DateHint dayFirst={dayFirstCount} monthFirst={monthFirstCount} />
        )}
      </p>
      <div className="mt-3 flex flex-col gap-3">
        {answers.map(([value, label]) => (
          <Choice
            key={value}
            type="radio"
            name={id}
            label={label}
            checked={answer === value}
            onChange={() => onAnswer(value)}
          />
        ))}
      </div>
      {showError && (
        <p id={`${id}-error`} className="text-destructive mt-3 text-sm">
          Choose how to read these dates.
        </p>
      )}
    </fieldset>
  );
}

/** What the clear dates in the column look like. It helps to decide. */
function DateHint({
  dayFirst,
  monthFirst,
}: {
  dayFirst: number;
  monthFirst: number;
}) {
  if (dayFirst + monthFirst === 0) {
    return "No other date in this column shows which order is meant.";
  }
  return `Clear dates of this kind in this column: ${formatCount(dayFirst)} with the day first, such as 25/09/2026, and ${formatCount(monthFirst)} with the month first, such as 09/25/2026.`;
}

/** What the report found in a column, in a few words. */
export function columnProblems(column: Column) {
  return [
    column.missingCount > 0 && `${formatCount(column.missingCount)} missing`,
    column.outlierCount > 0 && `${formatCount(column.outlierCount)} unusual`,
    column.formatCount > 0 && plural(column.formatCount, "format problem"),
  ].filter((text) => text !== false);
}
