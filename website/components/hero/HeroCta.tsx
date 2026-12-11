"use client";

import { INSTALL_COMMAND, hero } from "@/content/site";
import { ButtonLink, GoogleIcon, buttonStyles } from "@/components/ui/Button";
import { CopyCommand } from "@/components/ui/CopyCommand";
import { useSession } from "@/lib/auth/useSession";

/**
 * The hero buttons. Signed out (the static default), the first button signs in with Google.
 * Once signed in, it becomes the install command with a Copy button.
 */
export function HeroCta() {
  const session = useSession();
  return (
    <div className={buttonStyles.actions} data-hero-block>
      {session.status === "signed-in" ? (
        <CopyCommand command={INSTALL_COMMAND} />
      ) : (
        <ButtonLink
          href={`/sign-in?next=${encodeURIComponent("/#start")}`}
          variant="primary"
          prefetch={false}
        >
          <GoogleIcon />
          {hero.signIn}
        </ButtonLink>
      )}
      <ButtonLink href="/#what" variant="ghost">
        {hero.whatIs}
      </ButtonLink>
    </div>
  );
}
