import { ButtonLink } from "@/components/button-link";

/** Instead of a demo page, while the engine does not answer. */
export function SampleUnavailable({ retry }: { retry: string }) {
  return (
    <div className="flex max-w-prose flex-col items-start gap-4">
      <h1 className="text-3xl font-semibold tracking-tight">
        The sample report is not available
      </h1>
      <p>
        The part of TidyRows that checks files did not answer. Wait a moment,
        then try again.
      </p>
      <ButtonLink href={retry} prefetch={false}>
        Try again
      </ButtonLink>
    </div>
  );
}
