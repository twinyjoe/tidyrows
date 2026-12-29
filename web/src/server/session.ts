import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { auth } from "@/server/auth";

/** The signed-in user, or null. Asks the database once per request. */
export const getUser = cache(async () => {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user ?? null;
});

/** For private pages. Visitors go to the login page. */
export async function requireUser() {
  const user = await getUser();
  if (!user) redirect("/login");
  return user;
}

/** For the login and sign-up pages, which make no sense once signed in. */
export async function requireVisitor() {
  if (await getUser()) redirect("/reports");
}
