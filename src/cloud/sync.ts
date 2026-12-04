// Cloud sync. The browser stays the source the app reads from; this copies
// changes both ways between it and the user's rows in Supabase.
//
// Every scene carries `updatedAt`, set by the device that last changed it.
// For each scene we also remember the `updatedAt` both sides agreed on at
// the last sync. Comparing against that, rather than comparing two clocks
// with each other, tells which side changed: a device whose clock is wrong
// cannot make its old copy look new.

import { get, set } from "idb-keyval";
import type { Folder, Library, SceneMeta } from "../store";
import { deleteSceneData, loadScene, saveScene, uid } from "../store";
import { supabase } from "./client";

import { decide } from "./decide";

type SyncState = {
  userId: string;
  /** Per scene: the updatedAt both sides agreed on at the last sync. */
  scenes: Record<string, number>;
  /** The folder list as last synced, and the cloud's time for it. */
  foldersJson: string;
  foldersAt: number;
};

const STATE_KEY = "cloud-sync";

const freshState = (userId: string): SyncState => ({ userId, scenes: {}, foldersJson: "", foldersAt: 0 });

const loadState = async (userId: string) => {
  const saved = await get<SyncState>(STATE_KEY);
  // Another account signed in on this browser starts from scratch.
  return saved?.userId === userId ? saved : freshState(userId);
};

type RemoteMeta = {
  id: string;
  name: string;
  folder_id: string | null;
  background: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  purged: boolean;
};

const META_COLUMNS = "id,name,folder_id,background,created_at,updated_at,deleted_at,purged";
const PAGE = 1000;

const fromRemote = (r: RemoteMeta): SceneMeta => ({
  id: r.id,
  name: r.name,
  folderId: r.folder_id,
  createdAt: Number(r.created_at),
  updatedAt: Number(r.updated_at),
  deletedAt: r.deleted_at === null ? undefined : Number(r.deleted_at),
  background: r.background ?? undefined,
});

/** Only what other devices need to know: open/closed is this device's. */
const folderJson = (folders: Folder[]) => JSON.stringify(folders.map(({ id, name }) => ({ id, name })));

export type SyncResult = {
  /** Brings the app's library up to date; run on its latest state. */
  apply: (lib: Library) => Library;
  /** Scenes whose drawing was replaced by the cloud copy. */
  pulled: string[];
  pushed: number;
};

const fail = (what: string, error: { message: string } | null) => {
  if (error) throw new Error(`${what}: ${error.message}`);
};

export async function syncNow(lib: Library, userId: string): Promise<SyncResult> {
  if (!supabase) return { apply: (l) => l, pulled: [], pushed: 0 };
  const db = supabase;
  const state = await loadState(userId);

  // The cloud's list of scenes, without their drawings.
  const remote = new Map<string, RemoteMeta>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from("scenes").select(META_COLUMNS).range(from, from + PAGE - 1);
    fail("Could not list scenes", error);
    for (const row of (data ?? []) as RemoteMeta[]) remote.set(row.id, row);
    if (!data || data.length < PAGE) break;
  }

  const local = new Map(lib.scenes.map((s) => [s.id, s]));
  const ids = new Set([...local.keys(), ...remote.keys()]);
  const pulledMeta = new Map<string, SceneMeta>();
  const removed = new Set<string>();
  const forks: SceneMeta[] = [];
  const pulled: string[] = [];
  let pushed = 0;

  const pull = async (r: RemoteMeta) => {
    if (r.purged) {
      if (local.has(r.id)) {
        removed.add(r.id);
        await deleteSceneData(r.id);
      }
    } else {
      const { data, error } = await db.from("scenes").select("shapes").eq("id", r.id).single();
      fail(`Could not download “${r.name}”`, error);
      await saveScene(r.id, { shapes: data?.shapes ?? [] });
      pulledMeta.set(r.id, fromRemote(r));
      pulled.push(r.id);
    }
    state.scenes[r.id] = Number(r.updated_at);
  };

  // A device signing in for the first time made an empty starter scene
  // when it opened. If the account already has scenes, drop it rather than
  // adding an empty scene to the account from every new device.
  const firstSync = Object.keys(state.scenes).length === 0 && remote.size > 0;
  if (firstSync) {
    for (const l of lib.scenes) {
      if (remote.has(l.id) || l.deletedAt) continue;
      const data = await loadScene(l.id);
      if (!data?.shapes.length) {
        removed.add(l.id);
        ids.delete(l.id);
        await deleteSceneData(l.id);
      }
    }
  }

  for (const id of ids) {
    const l = local.get(id);
    const r = remote.get(id);
    const decision = decide(l?.updatedAt, r === undefined ? undefined : Number(r.updated_at), state.scenes[id]);

    if (decision === "push") {
      if (l) {
        const shapes = (await loadScene(id))?.shapes ?? [];
        const { error } = await db.from("scenes").upsert({
          id,
          name: l.name,
          folder_id: l.folderId,
          background: l.background ?? null,
          shapes,
          created_at: l.createdAt,
          updated_at: l.updatedAt,
          deleted_at: l.deletedAt ?? null,
          purged: false,
        });
        fail(`Could not upload “${l.name}”`, error);
        state.scenes[id] = l.updatedAt;
      } else if (r && !r.purged) {
        // Deleted for good here: empty the cloud copy and mark it.
        const now = Date.now();
        const { error } = await db.from("scenes").update({ shapes: [], purged: true, updated_at: now }).eq("id", id);
        fail("Could not delete a scene", error);
        state.scenes[id] = now;
      }
      pushed++;
    } else if (decision === "pull" && r) {
      await pull(r);
    } else if (decision === "fork" && r && l) {
      // Keep this device's version beside the cloud's. The copy is new, so
      // the next sync uploads it.
      const copy: SceneMeta = { ...l, id: uid(), name: `${l.name} (this device)`, updatedAt: Date.now() };
      await saveScene(copy.id, (await loadScene(id)) ?? { shapes: [] });
      forks.push(copy);
      await pull(r);
    } else if (l && r && l.updatedAt === Number(r.updated_at)) {
      state.scenes[id] = l.updatedAt;
    }
  }

  // Folders: one list per account. Changes on both sides are merged.
  const { data: ws, error: wsError } = await db.from("workspaces").select("folders,updated_at").maybeSingle();
  fail("Could not read folders", wsError);
  const localJson = folderJson(lib.folders);
  const localChanged = localJson !== state.foldersJson;
  const remoteChanged = ws !== null && Number(ws.updated_at) > state.foldersAt;
  let folders: { id: string; name: string }[] | null = null;
  if (remoteChanged) {
    const theirs = ws.folders as { id: string; name: string }[];
    const extra = localChanged ? lib.folders.filter((f) => !theirs.some((t) => t.id === f.id)) : [];
    folders = [...theirs, ...extra.map(({ id, name }) => ({ id, name }))];
  }
  const merged = folders ? JSON.stringify(folders) : localJson;
  if (localChanged && merged !== (ws ? JSON.stringify(ws.folders) : "")) {
    const now = Date.now();
    const { error } = await db.from("workspaces").upsert({ owner: userId, folders: JSON.parse(merged), updated_at: now });
    fail("Could not save folders", error);
    state.foldersAt = now;
  } else if (ws) {
    state.foldersAt = Number(ws.updated_at);
  }
  state.foldersJson = merged;
  await set(STATE_KEY, state);

  const seen = new Map(lib.scenes.map((s) => [s.id, s.updatedAt]));
  const apply = (current: Library): Library => {
    let scenes = current.scenes
      .filter((s) => !removed.has(s.id))
      .map((s) => {
        const next = pulledMeta.get(s.id);
        // Edited while the sync ran: keep it; the next sync uploads it.
        return next && seen.get(s.id) === s.updatedAt ? next : s;
      });
    for (const [id, meta] of pulledMeta) if (!scenes.some((s) => s.id === id)) scenes.push(meta);
    scenes = [...scenes, ...forks];
    let openTabs = current.openTabs.filter((id) => !removed.has(id));
    let activeId = current.activeId && removed.has(current.activeId) ? (openTabs[0] ?? null) : current.activeId;
    if (!activeId) {
      // Nothing left open: open the most recently changed scene.
      const latest = scenes.filter((s) => !s.deletedAt).sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (latest) {
        activeId = latest.id;
        openTabs = [...openTabs, latest.id];
      }
    }
    const nextFolders = folders
      ? folders.map((f) => ({ ...f, collapsed: current.folders.find((c) => c.id === f.id)?.collapsed }))
      : current.folders;
    return { ...current, scenes, folders: nextFolders, openTabs, activeId };
  };

  return { apply, pulled, pushed };
}
