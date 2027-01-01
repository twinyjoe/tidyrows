import type { Metadata } from "next";

import { ButtonLink } from "@/components/button-link";
import { LogoutButton } from "@/components/account/logout-button";
import { LIST_HEADING_ID } from "@/components/report/delete-button";
import { RefreshWhileWaiting } from "@/components/report/refresh-while-waiting";
import { ReportList } from "@/components/report/report-list";
import { PageFrame } from "@/components/page-frame";
import { UploadArea } from "@/components/upload/upload-area";
import { WakeEngine } from "@/components/wake-engine";
import { loadReportList } from "@/server/analysis";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Your reports - TidyRows" };

export default async function ReportsPage() {
  const user = await requireUser();
  const items = await loadReportList(user.id);

  return (
    <PageFrame
      links={
        <>
          <span className="text-muted-foreground truncate">{user.email}</span>
          <LogoutButton />
        </>
      }
      className="flex flex-col items-start gap-6"
    >
      <h1
        id={LIST_HEADING_ID}
        tabIndex={-1}
        className="text-title outline-none"
      >
        Your reports
      </h1>
      {items.length === 0 && (
        <p>
          You have no reports yet. Upload a file to see what is wrong with it,
          or look at the sample.
        </p>
      )}
      <UploadArea />
      {items.length === 0 ? (
        <ButtonLink href="/demo" variant="outline">
          See the sample report
        </ButtonLink>
      ) : (
        <ReportList items={items} />
      )}
      {items.some(
        ({ status }) => status === "analyzing" || status === "deleting",
      ) ? (
        <RefreshWhileWaiting />
      ) : (
        <WakeEngine />
      )}
    </PageFrame>
  );
}
