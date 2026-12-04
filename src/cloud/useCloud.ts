import type { Session } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Library } from "../store";
import { cloudEnabled, watchSession } from "./client";
import { syncNow } from "./sync";

export type SyncStatus = "off" | "syncing" | "synced" | "offline" | "error";

/** Wait this long after the last change before uploading. */
const DEBOUNCE_MS = 2000;
/** Check for changes from other devices this often while the tab is open. */
const POLL_MS = 60_000;

/** What sync cares about: scene details and folder names, not open tabs. */
const fingerprint = (lib: Library) =>
  JSON.stringify([
    lib.scenes.map((s) => [s.id, s.updatedAt, s.deletedAt ?? 0]),
    lib.folders.map((f) => [f.id, f.name]),
  ]);

export function useCloud(
  lib: Library | null,
  update: (fn: (l: Library) => Library) => void,
  onPulled: (ids: string[]) => void,
) {
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<SyncStatus>("off");
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState<number | null>(null);

  const libRef = useRef(lib);
  libRef.current = lib;
  const userId = session?.user.id ?? null;
  const running = useRef(false);
  const again = useRef(false);
  const pulledRef = useRef(onPulled);
  pulledRef.current = onPulled;

  useEffect(() => watchSession(setSession), []);

  const run = useCallback(async () => {
    const current = libRef.current;
    if (!userId || !current) return;
    // One sync at a time; a request made meanwhile runs once it finishes.
    if (running.current) {
      again.current = true;
      return;
    }
    if (!navigator.onLine) {
      setStatus("offline");
      return;
    }
    running.current = true;
    setStatus("syncing");
    try {
      const result = await syncNow(current, userId);
      update(result.apply);
      if (result.pulled.length) pulledRef.current(result.pulled);
      setStatus("synced");
      setError(null);
      setSyncedAt(Date.now());
    } catch (e) {
      setStatus(navigator.onLine ? "error" : "offline");
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      running.current = false;
      if (again.current) {
        again.current = false;
        void run();
      }
    }
  }, [userId, update]);

  // Sync on sign-in, then whenever the scenes change.
  const print = lib ? fingerprint(lib) : "";
  const ready = lib !== null;
  useEffect(() => {
    if (!userId || !ready) {
      setStatus("off");
      return;
    }
    // Just signed in: show that a sync is on its way rather than "off".
    setStatus((current) => (current === "off" ? "syncing" : current));
    const t = window.setTimeout(() => void run(), DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [userId, ready, print, run]);

  // Pick up changes from other devices: on return to the tab, when back
  // online, and every minute.
  useEffect(() => {
    if (!userId) return;
    const onVisible = () => document.visibilityState === "visible" && void run();
    const onOnline = () => void run();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    const poll = window.setInterval(() => document.visibilityState === "visible" && void run(), POLL_MS);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      window.clearInterval(poll);
    };
  }, [userId, run]);

  return { enabled: cloudEnabled, session, status, error, syncedAt, syncNow: run };
}
