// The rule for one scene during sync, kept apart so it can be tested alone.

export type Decision = "push" | "pull" | "none" | "fork";

/**
 * What to do with one scene.
 *
 * - `local`: updatedAt of this device's copy, undefined if it has none.
 * - `remote`: updatedAt of the cloud copy, undefined if there is none.
 * - `lastSynced`: the updatedAt both sides had at the last sync, undefined
 *   if this scene has never been synced from this device.
 *
 * "push" sends this device's copy up (with no local copy, that records the
 * scene as deleted for good); "pull" takes the cloud copy (or deletes the
 * local one if the cloud says it was deleted); "fork" keeps this device's
 * version as a separate copy, then pulls; "none" leaves both alone.
 */
export function decide(local?: number, remote?: number, lastSynced?: number): Decision {
  // Only on this device: upload it, unless it is already known in sync.
  if (remote === undefined) return local === undefined ? "none" : "push";
  // Only in the cloud: new from another device, or deleted here since the
  // last sync (then the deletion goes up, unless the cloud changed since).
  if (local === undefined) {
    if (lastSynced === undefined) return "pull";
    return remote === lastSynced ? "push" : "pull";
  }
  if (local === remote) return "none";
  const localChanged = local !== lastSynced;
  const remoteChanged = remote !== lastSynced;
  if (localChanged && !remoteChanged) return "push";
  if (remoteChanged && !localChanged) return "pull";
  // Both changed since the last sync (or never synced and different):
  // never throw work away. Keep this device's version as a copy.
  return "fork";
}
