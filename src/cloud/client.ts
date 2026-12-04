// The connection to loosedraw's Supabase project. Accounts are optional:
// without the two settings below the app runs exactly as before, saving
// to this browser only, and shows no sign-in button.
//
// Settings, in .env.local (git-ignored) or the build environment:
//   VITE_SUPABASE_URL              https://<project>.supabase.co
//   VITE_SUPABASE_PUBLISHABLE_KEY  sb_publishable_…  (safe to ship: row
//                                  level security protects the data)

import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const supabase: SupabaseClient | null =
  url && key
    ? createClient(url, key, {
        auth: {
          // Sign-in links come back with ?code=…, exchanged for a session here.
          flowType: "pkce",
          detectSessionInUrl: true,
          persistSession: true,
          autoRefreshToken: true,
        },
      })
    : null;

export const cloudEnabled = supabase !== null;

export type Provider = "google" | "github";

/** Where sign-in links and providers send the user back to: this page. */
const returnUrl = () => location.origin + location.pathname;

export const signInWith = async (provider: Provider) => {
  if (!supabase) return;
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: returnUrl() },
  });
  if (error) throw error;
};

const PROVIDERS_KEY = "auth-providers";

/** Last known answer, so the buttons show at once; refreshed in the background. */
export const knownProviders = (): Provider[] => {
  try {
    return JSON.parse(localStorage.getItem(PROVIDERS_KEY) ?? "[]");
  } catch {
    return [];
  }
};

let providersRequest: Promise<Provider[]> | null = null;

/** The providers switched on for the project, so only working buttons show. */
export const enabledProviders = (): Promise<Provider[]> =>
  (providersRequest ??= (async () => {
    if (!url || !key) return [];
    try {
      const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });
      const settings = (await res.json()) as { external?: Record<string, boolean> };
      const list = (["google", "github"] as Provider[]).filter((p) => settings.external?.[p]);
      try {
        localStorage.setItem(PROVIDERS_KEY, JSON.stringify(list));
      } catch {
        /* private mode: fine, just slower next time */
      }
      return list;
    } catch {
      providersRequest = null;
      return knownProviders();
    }
  })());

// Ask as soon as the app loads, long before anyone opens the dialog.
if (supabase) void enabledProviders();

/**
 * Google's own sign-in button, when a Google client id is configured. It
 * runs on our page and hands back a signed ID token, which Supabase checks.
 * Unlike the redirect, Google's screens then name our site, not Supabase.
 */
export const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

type GoogleId = {
  initialize: (config: Record<string, unknown>) => void;
  renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
};
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

let gsiScript: Promise<GoogleId> | null = null;
const loadGoogle = () =>
  (gsiScript ??= new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => (window.google ? resolve(window.google.accounts.id) : reject(new Error("Google sign-in did not load")));
    script.onerror = () => {
      gsiScript = null;
      reject(new Error("Could not reach Google"));
    };
    document.head.appendChild(script);
  }));

const sha256Hex = async (text: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
};

/** Draw Google's button into `parent`; signing in with it signs in here. */
export const renderGoogleButton = async (
  parent: HTMLElement,
  dark: boolean,
  onError: (message: string) => void,
) => {
  if (!supabase || !googleClientId) return;
  const db = supabase;
  const google = await loadGoogle();
  // Google signs a hash of this value into the token; Supabase is given the
  // value itself and checks the two match, so a stolen token cannot be replayed.
  const nonce = crypto.randomUUID();
  google.initialize({
    client_id: googleClientId,
    nonce: await sha256Hex(nonce),
    use_fedcm_for_button: true,
    callback: async ({ credential }: { credential: string }) => {
      const { error } = await db.auth.signInWithIdToken({ provider: "google", token: credential, nonce });
      if (error) onError(error.message);
    },
  });
  parent.replaceChildren();
  google.renderButton(parent, {
    type: "standard",
    theme: dark ? "filled_black" : "outline",
    size: "large",
    text: "continue_with",
    shape: "rectangular",
    logo_alignment: "center",
    width: Math.min(400, parent.clientWidth || 360),
  });
};

/** Email a one-time sign-in link. New addresses get an account. */
export const sendMagicLink = async (email: string) => {
  if (!supabase) return;
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: returnUrl(), shouldCreateUser: true },
  });
  if (error) throw error;
};

/** Sign in with the code from the same email: works in any browser. */
export const verifyCode = async (email: string, code: string) => {
  if (!supabase) return;
  const { error } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
  if (error) throw error;
};

/** Delete the account and everything stored with it, then sign out. */
export const deleteAccount = async () => {
  if (!supabase) return;
  const { error } = await supabase.rpc("delete_my_account");
  if (error) throw error;
  await supabase.auth.signOut({ scope: "local" });
};

export const signOut = async () => {
  await supabase?.auth.signOut();
};

/** Call back with the session now and whenever it changes. */
export const watchSession = (callback: (session: Session | null) => void) => {
  if (!supabase) return () => {};
  void supabase.auth.getSession().then(({ data }) => callback(data.session));
  const { data } = supabase.auth.onAuthStateChange((_event, session) => callback(session));
  return () => data.subscription.unsubscribe();
};
