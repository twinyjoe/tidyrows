import type { Metadata } from "next";
import Link from "next/link";

import { ReportView } from "@/components/report/report-view";
import { buttonVariants } from "@/components/ui/button";
import { getSampleReport } from "@/server/engine/report";

export const metadata: Metadata = { title: "Sample report - TidyRows" };

// Without this, a build would need the engine and save its answer forever.
export const dynamic = "force-dynamic";

export default async function DemoPage() {
  const report = await getSampleReport().catch((error: unknown) => {
    console.error("The sample report failed:", error);
    return null;
  });

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6">
      <nav className="mb-10">
        <Link href="/" className="font-semibold">
          TidyRows
        </Link>
      </nav>
      <main>
        {report ? (
          <ReportView
            fileName="orders.csv"
            note="A built-in sample of made-up coffee shop orders."
            report={report}
          />
        ) : (
          <Unavailable />
        )}
      </main>
    </div>
  );
}

function Unavailable() {
  return (
    <div className="flex max-w-prose flex-col items-start gap-4">
      <h1 className="text-3xl font-semibold tracking-tight">
        The sample report is not available
      </h1>
      <p>
        The part of TidyRows that checks files did not answer. Wait a moment,
        then try again.
      </p>
      <Link
        href="/demo"
        prefetch={false}
        className={buttonVariants({ size: "lg" })}
      >
        Try again
      </Link>
    </div>
  );
}
