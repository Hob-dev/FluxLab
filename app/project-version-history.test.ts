import assert from "node:assert/strict";
import test from "node:test";

import { buildProjectVersionRows } from "./project-version-history.ts";

const versions = [
  { commit: "latest", created_at: "2026-08-11T12:00:00Z", message: "Latest save" },
  { commit: "older", created_at: "2026-08-11T11:00:00Z", message: "Older save" },
];

test("the loaded latest version is labeled without a redundant restore action", () => {
  const rows = buildProjectVersionRows(versions, "latest");
  assert.equal(rows[0].isLatest, true);
  assert.equal(rows[0].isLoaded, true);
  assert.equal(rows[0].canRestore, false);
  assert.equal(rows[1].canRestore, true);
});

test("restoring an older version keeps the latest version restorable", () => {
  const rows = buildProjectVersionRows(versions, "older");
  assert.equal(rows[0].isLatest, true);
  assert.equal(rows[0].isLoaded, false);
  assert.equal(rows[0].canRestore, true);
  assert.equal(rows[0].restoreLabel, "Restore latest");
  assert.equal(rows[1].isLoaded, true);
  assert.equal(rows[1].canRestore, false);
});

test("an untracked workspace can restore any repository version", () => {
  const rows = buildProjectVersionRows(versions, null);
  assert.deepEqual(rows.map((row) => row.canRestore), [true, true]);
});
