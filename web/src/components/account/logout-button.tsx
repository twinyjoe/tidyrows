"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function LogoutButton() {
  const [state, setState] = useState<"ready" | "pending" | "failed">("ready");

  async function logOut() {
    setState("pending");
    const result = await authClient.signOut().catch(() => ({ error: {} }));
    if (result.error) {
      setState("failed");
      return;
    }
    // A full page load drops private pages that the browser still holds.
    window.location.replace("/");
  }

  return (
    <>
      <Button variant="outline" onClick={logOut} disabled={state === "pending"}>
        Log out
      </Button>
      {state === "failed" && (
        <p role="alert" className="text-destructive">
          You are still logged in. Try again.
        </p>
      )}
    </>
  );
}
