import type { Metadata } from "next";

import { AccountPage } from "@/components/account/account-page";
import { providerErrorText } from "@/lib/account";
import { emailLogin } from "@/server/auth";
import { requireVisitor } from "@/server/session";

export const metadata: Metadata = { title: "Log in - TidyRows" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  await requireVisitor();
  const { error } = await searchParams;
  return (
    <AccountPage
      action="login"
      problem={
        typeof error === "string"
          ? providerErrorText(error, emailLogin)
          : undefined
      }
    />
  );
}
