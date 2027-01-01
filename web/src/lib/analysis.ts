import { z } from "zod";

import { formatCount, plural } from "@/lib/format";

/** Numbers that say where a problem is. Which ones depends on the code. */
export const errorDetailsSchema = z
  .object({
    row: z.int(),
    column: z.int(),
    found: z.int(),
    expected: z.int(),
    limit: z.int(),
  })
  .partial();

export type ErrorDetails = z.infer<typeof errorDetailsSchema>;

/** Explains why there is no report, and whether trying again can help. */
export function analysisProblem(
  errorCode: string | null,
  details: ErrorDetails = {},
) {
  const { row = 0, found = 0, expected = 0, limit = 0 } = details;
  const fixFile = (text: string) => ({ text, canRetry: false });

  switch (errorCode) {
    case "EMPTY_FILE":
      return fixFile("This file is empty.");
    case "NO_HEADER":
      return fixFile(
        "The first row is blank. Put the column names there, then upload the file again.",
      );
    case "ROW_LENGTH_MISMATCH":
      return fixFile(
        `Row ${formatCount(row)} has ${plural(found, "value")}, but the first row has ${plural(expected, "column name")}. ${
          found > expected
            ? "Often, a value with a comma in it needs quotation marks around it."
            : "Some values may be missing, or the row may be cut in two."
        } Fix that row, then upload the file again.`,
      );
    case "BAD_QUOTES":
      return fixFile(
        `Row ${formatCount(row)} has a quotation mark (") that is never closed or is in the middle of a value. Fix that row, or save the file again from a spreadsheet app, then upload it.`,
      );
    case "TOO_MANY_COLUMNS":
      return fixFile(
        `This file has ${plural(found, "column")}. The limit is ${formatCount(limit)}.`,
      );
    case "TOO_MANY_ROWS":
      return fixFile(
        `This file has ${plural(found, "row")}. The limit is ${formatCount(limit)}. Split it into smaller files, then upload those.`,
      );
    case "TOO_MANY_CELLS":
      return fixFile(
        `This file has ${plural(found, "cell")}, counting blank ones. The limit is ${formatCount(limit)}. Remove columns you do not need, or split the file, then upload it again.`,
      );
    case "UNREADABLE_TEXT":
      return fixFile(
        "This file is not readable text. It may be a spreadsheet with a .csv name, or it may be damaged. Open it in a spreadsheet app, save it as CSV with UTF-8, then upload it again.",
      );
    case "UNREADABLE_CSV":
      return fixFile(
        "This file could not be read as CSV. Open it in a spreadsheet app, save it as CSV with UTF-8, then upload it again.",
      );
    case "INTERRUPTED":
      return {
        text: "The check stopped before the end. Your file is still here.",
        canRetry: true,
      };
    default:
      return {
        text: "The file could not be checked because something went wrong on our side. Your file is still here.",
        canRetry: true,
      };
  }
}
