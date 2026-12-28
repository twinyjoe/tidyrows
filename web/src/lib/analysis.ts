/** Explains why there is no report, and whether trying again can help. */
export function analysisProblem(errorCode: string | null) {
  switch (errorCode) {
    case "EMPTY_FILE":
      return { text: "This file is empty.", canRetry: false };
    case "UNREADABLE_CSV":
      return {
        text: "This file could not be read as CSV. Open it in a spreadsheet app, save it as CSV with UTF-8, then upload it again.",
        canRetry: false,
      };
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
