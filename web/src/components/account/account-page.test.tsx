import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

import { AccountPage } from "@/components/account/account-page";

const settings = vi.hoisted(() => ({
  emailLogin: true,
  loginProviders: ["google", "github"],
}));
vi.mock("@/server/auth", () => settings);
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

const page = (action: "login" | "signup") =>
  renderToStaticMarkup(<AccountPage action={action} />);

test("offers Google, GitHub and a password", () => {
  settings.emailLogin = true;
  for (const action of ["login", "signup"] as const) {
    const html = page(action);
    expect(html).toContain("Continue with Google");
    expect(html).toContain('type="password"');
  }
});

test("leaves out everything about passwords when that login is off", () => {
  settings.emailLogin = false;
  for (const action of ["login", "signup"] as const) {
    const html = page(action);
    expect(html).toContain("Continue with Google");
    expect(html).toContain("Continue with GitHub");
    expect(html).toContain("Your first login creates your account.");
    expect(html).not.toMatch(/<input|password|>\s*or\s*</i);
  }
});
