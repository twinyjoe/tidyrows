"use client";

import { useEffect, useState } from "react";

import { ProviderLogo } from "@/components/account/provider-logo";
import { Button } from "@/components/ui/button";
import {
  accountErrorText,
  PROVIDER_NAMES,
  type LoginProvider,
} from "@/lib/account";
import { authClient } from "@/lib/auth-client";
import { useIsReady } from "@/lib/use-is-ready";

/** The same buttons log in and sign up: the first login creates the account. */
export function ProviderButtons({ providers }: { providers: LoginProvider[] }) {
  const isReady = useIsReady();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // The Back button can bring this page back exactly as it was left.
  useEffect(() => {
    const reset = () => setPending(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  async function logIn(provider: LoginProvider) {
    setPending(true);
    setError(null);
    // On success the browser leaves for the provider's own page.
    const result = await authClient.signIn
      .social({ provider, callbackURL: "/reports" })
      .catch(() => ({ error: {} }));
    if (result.error) {
      setError(accountErrorText(result.error));
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {providers.map((provider) => (
        <Button
          key={provider}
          variant="outline"
          size="lg"
          disabled={!isReady || pending}
          onClick={() => logIn(provider)}
        >
          <ProviderLogo provider={provider} />
          Continue with {PROVIDER_NAMES[provider]}
        </Button>
      ))}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
