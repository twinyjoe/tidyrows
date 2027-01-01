import { z } from "zod";

/** The fixes for one column. One that is left out is off. */
const columnFixesSchema = z
  .strictObject({
    /** How to read dates that fit both orders. The user has to choose. */
    dates: z.enum(["dayFirst", "monthFirst", "keep"]),
    names: z.boolean(),
    footnotes: z.boolean(),
    numberWords: z.boolean(),
    money: z.boolean(),
    outliers: z.enum(["cap", "blank", "dropRow"]),
    missing: z.discriminatedUnion("action", [
      z.strictObject({
        action: z.enum(["dropRow", "median", "mean", "mostCommon"]),
      }),
      z.strictObject({
        action: z.literal("text"),
        // Spaces around it would be a new problem in the clean file.
        text: z.string().trim().min(1).max(200),
      }),
    ]),
    scaling: z.enum(["minMax", "zScore"]),
  })
  .partial();

/** The chosen fixes, as agreed in contracts/clean-options.json. */
export const cleanOptionsSchema = z.strictObject({
  spaces: z.boolean(),
  duplicates: z.boolean(),
  /** What counts as missing besides blank cells. */
  markers: z.array(z.string()),
  /** By the position of the column, from 0, because names can repeat. */
  columns: z.record(z.string().regex(/^(0|[1-9]\d{0,3})$/), columnFixesSchema),
});

export type CleanOptions = z.infer<typeof cleanOptionsSchema>;

/** Explains why there is no clean file. `column` is the name of one, if known. */
export function cleaningProblem(errorCode: string | null, column?: string) {
  switch (errorCode) {
    case "MIXED_CURRENCIES":
      return `${column ? `The column "${column}"` : "A column"} has more than one currency. Without the symbols, the amounts would look the same. Turn off "Write money as plain numbers" for it, then try again.`;
    case "CLEAN_FILE_TOO_LARGE":
      return "Filling the missing values would make the file too large. Choose a shorter text, then try again.";
    case "INVALID_OPTIONS":
      return "One of the fixes does not fit its column. Turn off the fix you chose last, then try again.";
    case "TOO_MANY_TRIES":
      return "You cleaned the sample many times in a short time. Wait a minute, then try again.";
    case "INTERRUPTED":
      return "Cleaning stopped before the end. Try again.";
    default:
      return "The file could not be cleaned because something went wrong on our side. Try again.";
  }
}
