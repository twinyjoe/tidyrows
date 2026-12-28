import type { Metadata } from "next";

import { AccountPage } from "@/components/account/account-page";
import { requireVisitor } from "@/server/session";

export const metadata: Metadata = { title: "Sign up - TidyRows" };

export default async function SignupPage() {
  await requireVisitor();
  return <AccountPage action="signup" />;
}
