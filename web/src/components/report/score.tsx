import { CircleCheck, CircleX, TriangleAlert } from "lucide-react";

import { Card } from "@/components/ui/card";
import {
  TableBody,
  TableCard,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatPercent } from "@/lib/format";
import type { Report } from "@/server/engine/report";

const partText = {
  completeness: ["Completeness", "Cells that are filled in"],
  uniqueness: ["Uniqueness", "Rows that do not repeat an earlier row"],
  consistency: ["Consistency", "Filled cells without a format problem"],
  outliers: ["Usual values", "Numbers that are not unusually high or low"],
} as const;

/** The words and icon for a score. Always show them together with the number. */
export function scoreBand(value: number) {
  if (value >= 95) return { label: "Healthy", Icon: CircleCheck };
  if (value >= 70) return { label: "Needs some cleaning", Icon: TriangleAlert };
  return { label: "Needs a lot of cleaning", Icon: CircleX };
}

export function Score({ score }: { score: Report["score"] }) {
  // Parts with nothing to check do not count, so the others count for more.
  const totalWeight = score.parts
    .filter((part) => part.ratio !== null)
    .reduce((sum, part) => sum + part.weight, 0);

  return (
    <section aria-labelledby="score">
      <h2 id="score" className="text-heading">
        Quality score
      </h2>
      <div className="mt-4 grid gap-4 md:grid-cols-[18rem_1fr]">
        <Card className="flex flex-col justify-center p-6">
          <ScoreValue value={score.value} />
        </Card>
        <TableCard>
          <TableHeader>
            <TableRow>
              <TableHead>What counts</TableHead>
              <TableHead className="text-right">Result</TableHead>
              <TableHead className="text-right">Share of score</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {score.parts.map((part) => {
              const [name, meaning] = partText[part.name];
              return (
                <TableRow key={part.name}>
                  <TableHead
                    scope="row"
                    className="h-auto py-2 whitespace-normal"
                  >
                    {name}
                    <span className="text-muted-foreground block font-normal">
                      {meaning}
                    </span>
                  </TableHead>
                  <TableCell className="text-right tabular-nums">
                    {part.ratio === null
                      ? "Nothing to check"
                      : formatPercent(part.ratio)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {part.ratio === null
                      ? "None"
                      : formatPercent(part.weight / totalWeight)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </TableCard>
      </div>
    </section>
  );
}

/** The number with its words and icon. */
export function ScoreValue({ value }: { value: number | null }) {
  if (value === null) {
    return (
      <p className="text-muted-foreground">
        No score, because the file has no rows below the header.
      </p>
    );
  }

  const { label, Icon } = scoreBand(value);
  return (
    <>
      <p className="text-6xl font-semibold tracking-[-0.05em] tabular-nums">
        {value}
        <span className="text-muted-foreground text-lg font-normal tracking-normal">
          {" "}
          out of 100
        </span>
      </p>
      <p className="mt-3 flex items-center gap-2 font-medium">
        <Icon aria-hidden className="size-5" />
        {label}
      </p>
    </>
  );
}
