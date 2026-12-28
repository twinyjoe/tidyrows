"use client";

import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { accountErrorText, MIN_PASSWORD_LENGTH } from "@/lib/account";
import { authClient } from "@/lib/auth-client";

export function AccountForm({ action }: { action: "login" | "signup" }) {
  const isSignup = action === "signup";
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    const login = { email: text("email"), password: text("password") };

    setPending(true);
    setError(null);
    // A lost connection throws, unlike an answer from the server.
    const result = await (
      isSignup
        ? authClient.signUp.email({ ...login, name: text("name").trim() })
        : authClient.signIn.email(login)
    ).catch(() => ({ error: {} }));

    if (result.error) {
      setError(accountErrorText(result.error));
      setPending(false);
      return;
    }
    // A full page load drops everything saved for the signed-out visitor.
    window.location.replace("/reports");
  }

  return (
    // Without "post", a submit before the page is ready would put the password
    // in the address bar.
    <form method="post" onSubmit={submit} className="flex flex-col gap-5">
      {isSignup && (
        <Field label="Name" name="name" autoComplete="name" maxLength={100} />
      )}
      <Field label="Email" name="email" type="email" autoComplete="email" />
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete={isSignup ? "new-password" : "current-password"}
        minLength={isSignup ? MIN_PASSWORD_LENGTH : undefined}
        hint={
          isSignup ? `At least ${MIN_PASSWORD_LENGTH} characters.` : undefined
        }
      />
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" disabled={pending}>
        {isSignup ? "Sign up" : "Log in"}
      </Button>
    </form>
  );
}

function Field({
  label,
  hint,
  name,
  ...input
}: { label: string; hint?: string; name: string } & React.ComponentProps<
  typeof Input
>) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name}
        name={name}
        required
        aria-describedby={hint && `${name}-hint`}
        className="h-9"
        {...input}
      />
      {hint && (
        <p id={`${name}-hint`} className="text-muted-foreground text-sm">
          {hint}
        </p>
      )}
    </div>
  );
}
