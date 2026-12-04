// Run: node --experimental-strip-types scripts/tests/decide.test.ts
import assert from "node:assert/strict";
import { decide } from "../../src/cloud/decide.ts";

const cases: [string, number | undefined, number | undefined, number | undefined, string][] = [
  ["new on this device", 5, undefined, undefined, "push"],
  ["new on another device", undefined, 5, undefined, "pull"],
  ["unchanged both sides", 5, 5, 5, "none"],
  ["edited here", 9, 5, 5, "push"],
  ["edited elsewhere", 5, 9, 5, "pull"],
  ["edited on both", 8, 9, 5, "fork"],
  ["deleted here", undefined, 5, 5, "push"],
  ["deleted here, edited elsewhere", undefined, 9, 5, "pull"],
  ["first sync, same copy", 5, 5, undefined, "none"],
  ["first sync, different copies", 6, 5, undefined, "fork"],
  ["gone everywhere", undefined, undefined, 5, "none"],
];
for (const [name, local, remote, last, want] of cases) {
  assert.equal(decide(local, remote, last), want, name);
}
console.log(`decide: ${cases.length} cases pass`);
