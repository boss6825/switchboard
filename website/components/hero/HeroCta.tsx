"use client";

import { INSTALL_COMMAND, WRAPPED_SIGN_IN, hero } from "@/content/site";
import { ButtonLink, buttonStyles } from "@/components/ui/Button";
import { CopyCommand } from "@/components/ui/CopyCommand";
import { useSession } from "@/lib/auth/useSession";

/**
 * The hero buttons. Signed out (the static default), the first button starts sign-up.
 * Once signed in, it becomes the install command with a Copy button.
 */
export function HeroCta() {
  const session = useSession();
  const signedIn = session.status === "signed-in";
  return (
    <div className={buttonStyles.actions} data-hero-block>
      {signedIn ? (
        <CopyCommand command={INSTALL_COMMAND} />
      ) : (
        <ButtonLink href={WRAPPED_SIGN_IN} variant="primary" prefetch={false}>
          {hero.signIn}
        </ButtonLink>
      )}
      <ButtonLink href={signedIn ? "/dashboard" : "/#what"} variant="ghost" prefetch={!signedIn}>
        {signedIn ? "Dashboard" : hero.whatIs}
      </ButtonLink>
    </div>
  );
}
