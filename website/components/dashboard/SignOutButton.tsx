"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { auth } from "@/lib/auth";
import { forgetGoogleChoice } from "@/lib/auth/google";

export function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <div>
      <Button
        variant="ghost"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setFailed(false);
          try {
            await auth.signOut();
            forgetGoogleChoice();
            router.replace("/");
            router.refresh();
          } catch {
            setBusy(false);
            setFailed(true);
          }
        }}
      >
        {busy ? "Signing out…" : "Sign out"}
      </Button>
      {failed && <p role="alert">Couldn&apos;t sign out. Try again.</p>}
    </div>
  );
}
