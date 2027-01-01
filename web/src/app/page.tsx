import { ButtonLink } from "@/components/button-link";
import { SampleCard } from "@/components/home/sample-card";
import { PageFrame } from "@/components/page-frame";
import { HeaderLink } from "@/components/site-header";
import { WakeEngine } from "@/components/wake-engine";

const steps = [
  {
    label: "Check",
    title: "See what is wrong",
    text: "Get a score from 0 to 100 and a list of missing values, duplicate rows, unusual values and format problems, down to each column.",
  },
  {
    label: "Fix",
    title: "Choose what to change",
    text: "Pick the fixes you want for spaces, dates, money, names and more. A preview marks the changed cells and shows their old values.",
  },
  {
    label: "Download",
    title: "Take a clean copy with you",
    text: "The result is a new CSV file. Your original file stays unchanged.",
  },
];

export default function HomePage() {
  return (
    <>
      <WakeEngine />
      <PageFrame
        links={
          <>
            <HeaderLink href="/login">Log in</HeaderLink>
            <ButtonLink href="/signup" size="default">
              Sign up
            </ButtonLink>
          </>
        }
        className="flex flex-col gap-20 py-16 sm:gap-24 sm:py-24"
      >
        <div className="grid items-center gap-12 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
          <div className="flex flex-col items-start gap-6">
            <h1 className="text-4xl font-semibold tracking-[-0.05em] text-balance sm:text-5xl sm:leading-none">
              Find out what is wrong with your CSV, and fix it
            </h1>
            <p className="text-muted-foreground max-w-prose text-lg">
              TidyRows checks a messy file, shows you its problems and lets you
              download a clean copy.
            </p>
            <div className="flex flex-wrap gap-3">
              <ButtonLink href="/demo" size="pill">
                Try the sample
              </ButtonLink>
              <ButtonLink href="/signup" size="pill" variant="outline">
                Sign up
              </ButtonLink>
            </div>
          </div>
          <SampleCard />
        </div>

        <section aria-labelledby="steps">
          <h2 id="steps" className="text-title">
            How it works
          </h2>
          <ol className="mt-8 grid gap-4 md:grid-cols-3">
            {steps.map(({ label, title, text }) => (
              <li key={label} className="bg-card rounded-xl border p-6">
                <p className="text-eyebrow text-muted-foreground font-mono uppercase">
                  {label}
                </p>
                <h3 className="text-heading mt-3">{title}</h3>
                <p className="text-muted-foreground mt-2 text-sm">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section
          aria-labelledby="start"
          className="flex flex-col items-center gap-4 text-center"
        >
          <h2 id="start" className="text-title text-balance">
            Look around before you upload anything
          </h2>
          <p className="text-muted-foreground max-w-prose text-balance">
            The sample is a list of made-up coffee shop orders. You can check
            and clean it without an account.
          </p>
          <ButtonLink href="/demo" size="pill" className="mt-2">
            Try the sample
          </ButtonLink>
        </section>
      </PageFrame>
      <footer className="border-t">
        <div className="text-muted-foreground mx-auto flex max-w-[1200px] flex-wrap justify-between gap-x-6 gap-y-2 px-4 py-8 text-sm sm:px-6">
          <p>TidyRows, a CSV data health checker</p>
          <a
            href="https://github.com/twinyjoe/tidyrows"
            className="text-foreground underline underline-offset-4"
          >
            See the code on GitHub
          </a>
        </div>
      </footer>
    </>
  );
}
