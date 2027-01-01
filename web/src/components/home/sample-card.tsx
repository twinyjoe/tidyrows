import Link from "next/link";

import { ScoreValue } from "@/components/report/score";

/**
 * What the report at /demo says. The numbers are written down here, so that the
 * home page does not have to wait for the engine. A browser test compares them
 * with the real report.
 */
const sample = {
  fileName: "orders.csv",
  size: "200 rows, 8 columns",
  score: 87,
  problems: [
    ["Format problems", "232 cells", "bg-issue-format"],
    ["Duplicate rows", "28 rows", "bg-issue-duplicate"],
    ["Missing values", "210 cells", "bg-issue-missing"],
    ["Unusual values worth checking", "8 cells", "bg-issue-outlier"],
  ],
} as const;

/** The main results of the built-in sample, as a taste of a real report. */
export function SampleCard() {
  return (
    <section
      aria-labelledby="sample"
      className="bg-card rounded-xl border p-6 sm:p-8"
    >
      <p className="text-eyebrow text-muted-foreground font-mono uppercase">
        Sample report
      </p>
      <h2 id="sample" className="text-heading mt-2">
        {sample.fileName}
      </h2>
      <p className="text-muted-foreground text-sm">{sample.size}</p>
      <div className="mt-6">
        <ScoreValue value={sample.score} />
      </div>
      <ul className="mt-6 divide-y border-y text-sm">
        {sample.problems.map(([title, amount, color]) => (
          <li key={title} className="flex items-baseline gap-2 py-2.5">
            <span
              aria-hidden
              className={`size-3 shrink-0 self-center rounded-sm ${color}`}
            />
            {title}
            <span className="ml-auto shrink-0 tabular-nums">{amount}</span>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-sm">
        <Link href="/demo" className="underline underline-offset-4">
          See the full report
        </Link>
      </p>
    </section>
  );
}
