import { ButtonLink } from "@/components/button-link";
import { RefreshWhileWaiting } from "@/components/report/refresh-while-waiting";
import { WakingUp } from "@/components/waking-up";

/** Instead of a demo page, while there is no report to show. */
export function SampleUnavailable({
  retry,
  engineAnswers,
}: {
  retry: string;
  engineAnswers: boolean;
}) {
  if (!engineAnswers) {
    return (
      <div className="flex max-w-prose flex-col items-start gap-4">
        <h1 className="text-title">Opening the sample</h1>
        <p role="status">
          <WakingUp />
        </p>
        <RefreshWhileWaiting />
      </div>
    );
  }
  return (
    <div className="flex max-w-prose flex-col items-start gap-4">
      <h1 className="text-title">The sample report is not available</h1>
      <p>
        The part of TidyRows that checks files had a problem. Wait a moment,
        then try again.
      </p>
      <ButtonLink href={retry} prefetch={false}>
        Try again
      </ButtonLink>
    </div>
  );
}
