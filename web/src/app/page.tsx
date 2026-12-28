import Link from "next/link";

import { ButtonLink } from "@/components/button-link";
export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-4 px-6 py-16">
      <h1 className="text-4xl font-semibold tracking-tight">TidyRows</h1>
      <p className="text-lg">
        Upload a messy CSV, see what is wrong with it, fix it, and download a
        clean copy.
      </p>
      <p className="text-muted-foreground">
        This app is still being built. You can already see the report for a
        sample file. Reports for your own files come next.
      </p>
      <div className="flex flex-wrap gap-3">
        <ButtonLink href="/demo">Try the sample</ButtonLink>
        <ButtonLink href="/signup" variant="outline">
          Sign up
        </ButtonLink>
      </div>
      <p className="text-muted-foreground text-sm">
        Already have an account?{" "}
        <Link
          href="/login"
          className="text-foreground underline underline-offset-4"
        >
          Log in
        </Link>
      </p>
    </main>
  );
}
