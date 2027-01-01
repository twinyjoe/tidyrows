import { ButtonLink } from "@/components/button-link";
import { PageFrame } from "@/components/page-frame";

export default function SharedReportNotFound() {
  return (
    <PageFrame>
      <div className="flex max-w-prose flex-col items-start gap-4">
        <h1 className="text-title">This report is not available</h1>
        <p>
          The link may be incomplete, or it was turned off. You can still try
          TidyRows with a sample file.
        </p>
        <ButtonLink href="/demo">Try the sample</ButtonLink>
      </div>
    </PageFrame>
  );
}
