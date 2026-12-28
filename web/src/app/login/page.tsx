import type { Metadata } from "next";

import { AccountPage } from "@/components/account/account-page";
import { requireVisitor } from "@/server/session";

export const metadata: Metadata = { title: "Log in - TidyRows" };

export default async function LoginPage() {
  await requireVisitor();
  return <AccountPage action="login" />;
}
