import { columnName } from "@/components/report/column-details";
import { RefreshWhileWaiting } from "@/components/report/refresh-while-waiting";
import { errorDetailsSchema } from "@/lib/analysis";
import { cleaningProblem } from "@/lib/cleaning";
import { plural } from "@/lib/format";
import type { loadCleaning } from "@/server/cleaning";

type Cleaning = NonNullable<Awaited<ReturnType<typeof loadCleaning>>>;

/** Says how the newest cleaning run goes. */
export function CleanStatus({
  report,
  newestRun,
  finishedRun,
  engineAnswers,
}: Pick<Cleaning, "report" | "newestRun" | "finishedRun" | "engineAnswers">) {
  return (
    <div role="status" className="flex max-w-prose flex-col gap-2">
      {message()}
      {newestRun?.status === "running" && <RefreshWhileWaiting />}
    </div>
  );

  function message() {
    switch (newestRun?.status) {
      case undefined:
        return (
          <p>
            Choose the fixes, then look at the result before you download it.
          </p>
        );
      case "running":
        return (
          <p>
            {engineAnswers
              ? "Cleaning a copy of the file. The result appears here when it is ready."
              : "The part of TidyRows that cleans files does not answer. This page keeps trying."}
          </p>
        );
      case "failed": {
        const details = errorDetailsSchema.safeParse(newestRun.errorDetails);
        const position = (details.data?.column ?? 0) - 1;
        const column = report.columns[position];
        return (
          <>
            <p className="text-destructive">
              {cleaningProblem(
                newestRun.errorCode,
                column && columnName(column.name, position),
              )}
            </p>
            {finishedRun && (
              <p>The clean file from your earlier choices is still here.</p>
            )}
          </>
        );
      }
      case "done": {
        const { rowCount = 0, changedCells = 0 } = newestRun.changes ?? {};
        const removed = report.rowCount - rowCount;
        return (
          <p>
            The clean file is ready. It has {plural(rowCount, "row")}, with{" "}
            {plural(changedCells, "cell")} changed and {plural(removed, "row")}{" "}
            removed.
          </p>
        );
      }
    }
  }
}
