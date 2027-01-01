import Link from "next/link";

import { AccountForm } from "@/components/account/account-form";
import { ProviderButtons } from "@/components/account/provider-buttons";
import { PageFrame } from "@/components/page-frame";
import { Card } from "@/components/ui/card";
import { emailLogin, loginProviders } from "@/server/auth";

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

/**
 * The login and sign-up pages, which differ only in words and one field. Without
 * an email login both do the same, because the first login makes the account.
 */
export function AccountPage({
  action,
  problem,
}: {
  action: "login" | "signup";
  problem?: string;
}) {
  const { title, question, otherPage, otherTitle } = text[action];
  return (
    <PageFrame>
      <Card className="mx-auto max-w-sm p-6">
        <h1 className="text-title mb-6">{title}</h1>
        {problem && (
          <p role="alert" className="text-destructive mb-6 text-sm">
            {problem}
          </p>
        )}
        {loginProviders.length > 0 && (
          <ProviderButtons providers={loginProviders} />
        )}
        {emailLogin && loginProviders.length > 0 && (
          <p className="text-muted-foreground before:bg-border after:bg-border my-6 flex items-center gap-3 text-sm before:h-px before:flex-1 after:h-px after:flex-1">
            or
          </p>
        )}
        {emailLogin ? (
          <>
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
          </>
        ) : (
          <p className="text-muted-foreground mt-6 text-sm">
            Your first login creates your account. To look around without one,{" "}
            <Link
              href="/demo"
              className="text-foreground underline underline-offset-4"
            >
              try the sample
            </Link>
            .
          </p>
        )}
      </Card>
    </PageFrame>
  );
}
