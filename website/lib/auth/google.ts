// Google Identity Services: loads Google's script once and renders its sign-in button.
// The button returns an ID token (a JWT) that we hand straight to the backend; it is never stored.

export const GIS_SRC = "https://accounts.google.com/gsi/client";

type CredentialResponse = { credential?: string };
type Gis = {
  accounts: {
    id: {
      initialize(options: {
        client_id: string;
        callback: (response: CredentialResponse) => void;
        ux_mode?: "popup" | "redirect";
        use_fedcm_for_button?: boolean;
        itp_support?: boolean;
        context?: "signin" | "signup" | "use";
      }): void;
      renderButton(parent: HTMLElement, options: Record<string, unknown>): void;
      disableAutoSelect(): void;
    };
  };
};
declare global {
  interface Window {
    google?: Gis;
  }
}

let loading: Promise<Gis> | null = null;

export function loadGoogle(): Promise<Gis> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  loading ??= new Promise<Gis>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = GIS_SRC;
    script.async = true;
    script.onload = () =>
      window.google ? resolve(window.google) : reject(new Error("Google sign-in did not load"));
    script.onerror = () => {
      loading = null;
      reject(new Error("Couldn't reach Google"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** Renders Google's own button into `parent`; `onCredential` gets the ID token. */
export async function renderGoogleButton(
  parent: HTMLElement,
  clientId: string,
  onCredential: (credential: string) => void,
  onError: (error: Error) => void,
) {
  const google = await loadGoogle();
  google.accounts.id.initialize({
    client_id: clientId,
    // a popup keeps the visitor on this page; FedCM is used where the browser supports it
    ux_mode: "popup",
    use_fedcm_for_button: true,
    itp_support: true,
    context: "signin",
    callback: (response) =>
      response.credential
        ? onCredential(response.credential)
        : onError(new Error("Google returned no credential")),
  });
  google.accounts.id.renderButton(parent, {
    type: "standard",
    theme: "filled_black",
    size: "large",
    shape: "pill",
    text: "continue_with",
    logo_alignment: "left",
    width: Math.min(320, parent.clientWidth || 320),
  });
}

export function forgetGoogleChoice() {
  window.google?.accounts.id.disableAutoSelect();
}
