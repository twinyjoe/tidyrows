import Link from "next/link";

import { AccountForm } from "@/components/account/account-form";
import { SiteHeader } from "@/components/site-header";

const text = {
  login: {
    title: "Log in",
    question: "No account yet?",
    otherPage: "/signup",
    otherTitle: "Sign up",
  },
  signup: {
    title: "Sign up",
    question: "Already have an account?",
    otherPage: "/login",
    otherTitle: "Log in",
  },
} as const;

/** The login and sign-up pages, which differ only in words and one field. */
export function AccountPage({ action }: { action: "login" | "signup" }) {
  const { title, question, otherPage, otherTitle } = text[action];
  return (
    <div className="mx-auto max-w-sm px-4 py-8">
      <SiteHeader />
      <main>
        <h1 className="mb-6 text-3xl font-semibold tracking-tight">{title}</h1>
        <AccountForm action={action} />
        <p className="text-muted-foreground mt-6 text-sm">
          {question}{" "}
          <Link
            href={otherPage}
            className="text-foreground underline underline-offset-4"
          >
            {otherTitle}
          </Link>
        </p>
      </main>
    </div>
  );
}
