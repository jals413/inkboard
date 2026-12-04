// The account control at the right of the top bar: "Sign in" for visitors,
// the user's initial with a sync dot once signed in. Hidden entirely when
// the app is built without a Supabase project.

import type { Session } from "@supabase/supabase-js";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { deleteAccount, enabledProviders, googleClientId, knownProviders, renderGoogleButton, sendMagicLink, signInWith, signOut, verifyCode, type Provider } from "./cloud/client";
import type { SyncStatus } from "./cloud/useCloud";
import { ConfirmDialog, Modal, type ConfirmRequest } from "./Dialogs";

const GoogleMark = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M22.6 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6a5.1 5.1 0 0 1-2.2 3.3v2.8h3.6c2-1.9 3.2-4.7 3.2-8.2Z" />
    <path fill="#34A853" d="M12 23c3 0 5.5-1 7.4-2.7l-3.6-2.8c-1 .7-2.3 1.1-3.8 1.1-2.9 0-5.4-2-6.3-4.6H2v2.9A11 11 0 0 0 12 23Z" />
    <path fill="#FBBC05" d="M5.7 14c-.2-.7-.4-1.3-.4-2s.1-1.4.4-2V7.1H2A11 11 0 0 0 2 16.9L5.7 14Z" />
    <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2 7.1L5.7 10c.9-2.7 3.4-4.6 6.3-4.6Z" />
  </svg>
);

const GitHubMark = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="currentColor"
      d="M12 1.3a10.7 10.7 0 0 0-3.4 20.9c.5.1.7-.2.7-.5v-1.9c-3 .6-3.6-1.3-3.6-1.3-.5-1.2-1.2-1.6-1.2-1.6-1-.7.1-.7.1-.7 1 .1 1.6 1.1 1.6 1.1 1 1.7 2.6 1.2 3.2.9.1-.7.4-1.2.7-1.5-2.4-.3-4.9-1.2-4.9-5.3 0-1.2.4-2.1 1.1-2.9-.1-.3-.5-1.4.1-2.9 0 0 .9-.3 2.9 1.1a10 10 0 0 1 5.3 0c2-1.4 2.9-1.1 2.9-1.1.6 1.5.2 2.6.1 2.9.7.8 1.1 1.7 1.1 2.9 0 4.1-2.5 5-4.9 5.3.4.3.7 1 .7 2v2.9c0 .3.2.6.7.5A10.7 10.7 0 0 0 12 1.3Z"
    />
  </svg>
);

const STATUS_TEXT: Record<SyncStatus, string> = {
  off: "Sync is off",
  syncing: "Syncing…",
  synced: "All scenes synced",
  offline: "Offline: changes upload when you reconnect",
  error: "Sync failed",
};

const ago = (ts: number) => {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

/** Google's own button: its screens then name loosedraw, not Supabase. */
function GoogleIdButton({ onError }: { onError: (message: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current) return;
    const dark = matchMedia("(prefers-color-scheme: dark)").matches || document.documentElement.style.colorScheme === "dark";
    renderGoogleButton(box.current, dark, onError).catch((e: Error) => onError(e.message));
  }, [onError]);
  return <div ref={box} className="google-id-button" />;
}

export function SignInDialog({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [providers, setProviders] = useState<Provider[]>(knownProviders);

  useEffect(() => {
    void enabledProviders().then(setProviders);
  }, []);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const provider = async (p: Provider) => {
    setProblem(null);
    try {
      await signInWith(p); // leaves the page on success
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Could not reach the sign-in service.");
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await sendMagicLink(email.trim());
      setSent(true);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Could not send the link.");
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await verifyCode(email.trim(), code.replace(/\s/g, ""));
    } catch {
      setProblem("That code didn’t work. Check it, or send a new email.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Sign in to loosedraw" onClose={onClose} className="signin">
      <p className="modal-text">
        Your scenes sync across your devices. Everything keeps working without an account, saved in this browser.
      </p>
      {sent ? (
        <>
          <p className="signin-sent">
            We sent an email to <strong>{email}</strong>. Click the link in it, or type the code here.
          </p>
          <form onSubmit={submitCode} className="signin-email">
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6-digit code"
              aria-label="Code from the email"
              maxLength={12}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ""))}
              autoFocus
              className="signin-code"
            />
            <button className="primary" disabled={busy || code.replace(/\s/g, "").length < 6}>
              {busy ? "Checking…" : "Sign in"}
            </button>
          </form>
          <button
            className="signin-back"
            onClick={() => {
              setSent(false);
              setCode("");
              setProblem(null);
            }}
          >
            Use a different email
          </button>
        </>
      ) : (
        <>
          {providers.length > 0 && (
            <>
              <div className="signin-providers">
                {providers.includes("google") && googleClientId && <GoogleIdButton onError={setProblem} />}
                {providers.includes("google") && !googleClientId && (
                  <button onClick={() => void provider("google")}>
                    {GoogleMark}
                    Continue with Google
                  </button>
                )}
                {providers.includes("github") && (
                  <button onClick={() => void provider("github")}>
                    {GitHubMark}
                    Continue with GitHub
                  </button>
                )}
              </div>
              <div className="signin-or">
                <span>or</span>
              </div>
            </>
          )}
          <form onSubmit={submit} className="signin-email">
            <input
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              aria-label="Email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <button className="primary" disabled={busy || !email.trim()}>
              {busy ? "Sending…" : "Email me a link"}
            </button>
          </form>
        </>
      )}
      {problem && <p className="signin-problem">{problem}</p>}
      <p className="signin-legal">
        By continuing, you agree to the{" "}
        <a href="./terms.html" target="_blank" rel="noopener">Terms</a> and{" "}
        <a href="./privacy.html" target="_blank" rel="noopener">Privacy policy</a>.
      </p>
    </Modal>
  );
}

export function AccountButton(p: {
  session: Session | null;
  status: SyncStatus;
  error: string | null;
  syncedAt: number | null;
  onSyncNow: () => void;
}) {
  const [dialog, setDialog] = useState(false);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Close the dialog once a sign-in lands (an emailed link opened in another tab).
  useEffect(() => {
    if (p.session) setDialog(false);
  }, [p.session]);

  if (!p.session) {
    return (
      <>
        <button className="signin-button" onClick={() => setDialog(true)}>
          Sign in
        </button>
        {dialog && <SignInDialog onClose={() => setDialog(false)} />}
      </>
    );
  }

  const user = p.session.user;
  const name = (user.user_metadata?.full_name as string | undefined) ?? user.email ?? "Account";
  const avatar = user.user_metadata?.avatar_url as string | undefined;
  const status = p.status === "synced" && p.syncedAt ? `Synced ${ago(p.syncedAt)}` : STATUS_TEXT[p.status];

  return (
    <div className="more account" ref={root}>
      <button
        className={`avatar ${open ? "on" : ""}`}
        title={`${name} · ${status}`}
        aria-label="Account"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {avatar ? <img src={avatar} alt="" referrerPolicy="no-referrer" /> : name.slice(0, 1).toUpperCase()}
        <span className={`sync-dot ${p.status}`} />
      </button>
      {open && (
        <div className="menu account-menu" role="menu">
          <div className="account-who">
            <strong>{name}</strong>
            {user.email && user.email !== name && <span>{user.email}</span>}
          </div>
          <div className={`account-status ${p.status}`}>
            <span className={`sync-dot ${p.status}`} />
            <span>{status}</span>
          </div>
          {p.status === "error" && p.error && <p className="account-error">{p.error}</p>}
          <hr />
          <button role="menuitem" onClick={() => p.onSyncNow()} disabled={p.status === "syncing"}>
            <span>Sync now</span>
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setOpen(false);
              void signOut();
            }}
          >
            <span>Sign out</span>
          </button>
          <p className="account-note">Signing out keeps your scenes on this device.</p>
          <hr />
          <button
            role="menuitem"
            className="danger-item"
            onClick={() => {
              setOpen(false);
              setConfirm({
                title: "Delete account",
                message:
                  "Your account and every scene synced to it will be deleted from loosedraw's servers. Scenes on this device stay here. This cannot be undone.",
                confirmLabel: "Delete account",
                danger: true,
                onConfirm: () =>
                  void deleteAccount().catch((e: Error) => setDeleteError(`Could not delete the account: ${e.message}`)),
              });
            }}
          >
            <span>Delete account…</span>
          </button>
        </div>
      )}
      {confirm && <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />}
      {deleteError && (
        <Modal title="Delete account" onClose={() => setDeleteError(null)}>
          <p className="modal-text">{deleteError}</p>
        </Modal>
      )}
    </div>
  );
}
