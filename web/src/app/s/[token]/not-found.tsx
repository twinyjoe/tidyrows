import { ButtonLink } from "@/components/button-link";
import { SiteHeader } from "@/components/site-header";

export default function SharedReportNotFound() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6">
      <SiteHeader />
      <main className="flex max-w-prose flex-col items-start gap-4">
        <h1 className="text-3xl font-semibold tracking-tight">
          This report is not available
        </h1>
        <p>
          The link may be incomplete, or it was turned off. You can still try
          TidyRows with a sample file.
        </p>
        <ButtonLink href="/demo">Try the sample</ButtonLink>
      </main>
    </div>
  );
}
