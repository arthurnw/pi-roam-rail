import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EpochMs, KindName, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	DEFAULT_SORT_PREFS,
	extractCreatedAt,
	parseManualOrders,
	parseSortPrefs,
	pickSortField,
	type RailSortPrefs,
	reorderSiblings,
	type SortableChildRow,
	sortChildRows,
} from "../rail-sort.ts";

const PROJECT_KIND = "pi.coding.project" as KindName;
const SESSION_KIND = SessionWorkspace.name as KindName;

/** Builds a valid UUIDv7 string encoding the given epoch millisecond timestamp. */
function makeUuidV7(ms: number, suffix = "000000000000"): WorkspaceId {
	const hex = ms.toString(16).padStart(12, "0");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7000-8000-${suffix.padStart(12, "0")}` as WorkspaceId;
}

function makeRow({
	workspace,
	kind = SESSION_KIND,
	name,
	touchedAt,
	inert = false,
}: {
	workspace: WorkspaceId;
	kind?: KindName;
	name: string;
	touchedAt?: number;
	inert?: boolean;
}): SortableChildRow {
	return {
		workspace,
		kind,
		name,
		presence: inert
			? { kind: "inert" }
			: {
					kind: "present",
					touchedAt: (touchedAt ?? 0) as EpochMs,
					attention: "none",
					summary: null,
					access: { private: false, count: 1, elevated: 0 },
					marks: {},
				},
	};
}

describe("anw.rail sorting", () => {
	it("extracts creation timestamps from UUIDv7 workspace IDs and returns null for non-v7 IDs", () => {
		const ts = 1_750_000_123_456;
		const id = makeUuidV7(ts);
		assert.equal(extractCreatedAt(id), ts);
		assert.equal(extractCreatedAt(id.toUpperCase() as WorkspaceId), ts);

		// UUIDv4 (version nibble is 4, not 7)
		assert.equal(extractCreatedAt("550e8400-e29b-41d4-a716-446655440000" as WorkspaceId), null);
		// Non-UUID / keyed ID
		assert.equal(extractCreatedAt("custom-workspace-key" as WorkspaceId), null);
	});

	it("toggles sort field and direction like bb (new field uses natural direction, same field flips)", () => {
		const start = DEFAULT_SORT_PREFS; // updated, descending
		// Clicking active field flips direction
		const updatedAsc = pickSortField(start, "updated");
		assert.deepEqual(updatedAsc, { field: "updated", direction: "ascending", placesFirst: true });

		// Switching to name starts ascending
		const nameAsc = pickSortField(updatedAsc, "name");
		assert.deepEqual(nameAsc, { field: "name", direction: "ascending", placesFirst: true });

		// Clicking name again flips to descending
		const nameDesc = pickSortField(nameAsc, "name");
		assert.deepEqual(nameDesc, { field: "name", direction: "descending", placesFirst: true });

		// Switching to created starts descending
		const createdDesc = pickSortField(nameDesc, "created");
		assert.deepEqual(createdDesc, { field: "created", direction: "descending", placesFirst: true });

		// Switching to manual keeps field manual and repeated clicks are a no-op
		const manual = pickSortField(createdDesc, "manual");
		assert.equal(manual.field, "manual");
		assert.equal(pickSortField(manual, "manual"), manual);

		// Switching back from manual to name uses natural ascending direction
		assert.deepEqual(pickSortField(manual, "name"), {
			field: "name",
			direction: "ascending",
			placesFirst: true,
		});
	});

	it("sorts by last updated (descending and ascending), including inert rows and tiebreaks", () => {
		const r1 = makeRow({ workspace: makeUuidV7(1_000, "1"), name: "Old", touchedAt: 100 });
		const r2 = makeRow({ workspace: makeUuidV7(2_000, "2"), name: "Fresh", touchedAt: 500 });
		const r3 = makeRow({ workspace: makeUuidV7(3_000, "3"), name: "Mid", touchedAt: 300 });
		const rInert = makeRow({ workspace: makeUuidV7(4_000, "4"), name: "Inert", inert: true });

		const desc: RailSortPrefs = { field: "updated", direction: "descending", placesFirst: false };
		assert.deepEqual(
			sortChildRows([r1, r2, r3, rInert], desc, undefined).map((r) => r.name),
			["Fresh", "Mid", "Old", "Inert"],
		);

		const asc: RailSortPrefs = { field: "updated", direction: "ascending", placesFirst: false };
		assert.deepEqual(
			sortChildRows([r1, r2, r3, rInert], asc, undefined).map((r) => r.name),
			["Inert", "Old", "Mid", "Fresh"],
		);
	});

	it("sorts by creation time using UUIDv7 timestamps with touchedAt fallback for non-v7 IDs", () => {
		const oldest = makeRow({ workspace: makeUuidV7(1_000, "1"), name: "First", touchedAt: 9_000 });
		const middle = makeRow({ workspace: "legacy-id" as WorkspaceId, name: "Legacy", touchedAt: 2_000 });
		const newest = makeRow({ workspace: makeUuidV7(3_000, "3"), name: "Latest", touchedAt: 1_000 });

		const desc: RailSortPrefs = { field: "created", direction: "descending", placesFirst: false };
		assert.deepEqual(
			sortChildRows([oldest, middle, newest], desc, undefined).map((r) => r.name),
			["Latest", "Legacy", "First"],
		);

		const asc: RailSortPrefs = { field: "created", direction: "ascending", placesFirst: false };
		assert.deepEqual(
			sortChildRows([oldest, middle, newest], asc, undefined).map((r) => r.name),
			["First", "Legacy", "Latest"],
		);
	});

	it("sorts by name with numeric-aware, case-insensitive collation", () => {
		const rows = [
			makeRow({ workspace: makeUuidV7(1_000, "1"), name: "Task 10" }),
			makeRow({ workspace: makeUuidV7(2_000, "2"), name: "alpha" }),
			makeRow({ workspace: makeUuidV7(3_000, "3"), name: "Task 2" }),
			makeRow({ workspace: makeUuidV7(4_000, "4"), name: "Beta" }),
		];

		const asc: RailSortPrefs = { field: "name", direction: "ascending", placesFirst: false };
		assert.deepEqual(
			sortChildRows(rows, asc, undefined).map((r) => r.name),
			["alpha", "Beta", "Task 2", "Task 10"],
		);

		const desc: RailSortPrefs = { field: "name", direction: "descending", placesFirst: false };
		assert.deepEqual(
			sortChildRows(rows, desc, undefined).map((r) => r.name),
			["Task 10", "Task 2", "Beta", "alpha"],
		);
	});

	it("keeps places ahead of sessions when placesFirst is enabled and interleaves when disabled", () => {
		const project = makeRow({
			workspace: makeUuidV7(1_000, "1"),
			kind: PROJECT_KIND,
			name: "Zeta Project",
			touchedAt: 100,
		});
		const session = makeRow({
			workspace: makeUuidV7(2_000, "2"),
			kind: SESSION_KIND,
			name: "Alpha Session",
			touchedAt: 900,
		});

		assert.deepEqual(
			sortChildRows(
				[session, project],
				{ field: "updated", direction: "descending", placesFirst: true },
				undefined,
			).map((r) => r.name),
			["Zeta Project", "Alpha Session"],
		);
		assert.deepEqual(
			sortChildRows(
				[session, project],
				{ field: "updated", direction: "descending", placesFirst: false },
				undefined,
			).map((r) => r.name),
			["Alpha Session", "Zeta Project"],
		);
		assert.deepEqual(
			sortChildRows([session, project], { field: "name", direction: "ascending", placesFirst: true }, undefined).map(
				(r) => r.name,
			),
			["Zeta Project", "Alpha Session"],
		);
	});

	it("reconciles manual order cleanly: respects saved order, drops removed IDs, appends new items, allows free mixing", () => {
		const a = makeRow({ workspace: makeUuidV7(1_000, "a"), kind: PROJECT_KIND, name: "Project A" });
		const b = makeRow({ workspace: makeUuidV7(2_000, "b"), kind: SESSION_KIND, name: "Session B" });
		const c = makeRow({ workspace: makeUuidV7(3_000, "c"), kind: SESSION_KIND, name: "Session C" });
		const d = makeRow({ workspace: makeUuidV7(4_000, "d"), kind: PROJECT_KIND, name: "Project D" });
		const deleted = makeUuidV7(5_000, "e");

		const manualPrefs: RailSortPrefs = { field: "manual", direction: "descending", placesFirst: true };

		// No saved order yet -> preserves incoming order.
		assert.deepEqual(
			sortChildRows([a, b, c], manualPrefs, undefined).map((r) => r.workspace),
			[a.workspace, b.workspace, c.workspace],
		);

		// Saved order puts Session C before Project A, contains a deleted ID, and omits newly added B and D.
		const saved = [c.workspace, deleted, a.workspace];
		assert.deepEqual(
			sortChildRows([a, b, c, d], manualPrefs, saved).map((r) => r.workspace),
			[c.workspace, a.workspace, b.workspace, d.workspace],
		);
	});

	it("computes sibling reorders and detects no-op or invalid drops", () => {
		const a = "ws-a" as WorkspaceId;
		const b = "ws-b" as WorkspaceId;
		const c = "ws-c" as WorkspaceId;
		const d = "ws-d" as WorkspaceId;
		const ids = [a, b, c, d];

		// Move d before a
		assert.deepEqual(reorderSiblings(ids, d, a, "before"), [d, a, b, c]);
		// Move a after c
		assert.deepEqual(reorderSiblings(ids, a, c, "after"), [b, c, a, d]);
		// Move c before b
		assert.deepEqual(reorderSiblings(ids, c, b, "before"), [a, c, b, d]);

		// No-op drops
		assert.equal(reorderSiblings(ids, b, b, "before"), null);
		assert.equal(reorderSiblings(ids, a, b, "before"), null);
		assert.equal(reorderSiblings(ids, b, a, "after"), null);

		// Unknown IDs
		assert.equal(reorderSiblings(ids, "ws-x" as WorkspaceId, a, "before"), null);
		assert.equal(reorderSiblings(ids, a, "ws-x" as WorkspaceId, "after"), null);
	});

	it("parses persisted sort prefs and manual order maps resiliently", () => {
		assert.deepEqual(parseSortPrefs(null), DEFAULT_SORT_PREFS);
		assert.deepEqual(parseSortPrefs("not-json"), DEFAULT_SORT_PREFS);
		assert.deepEqual(parseSortPrefs(JSON.stringify({ field: "bogus", direction: "sideways", placesFirst: "yes" })), {
			field: "updated",
			direction: "descending",
			placesFirst: true,
		});
		assert.deepEqual(parseSortPrefs(JSON.stringify({ field: "name", placesFirst: false })), {
			field: "name",
			direction: "ascending",
			placesFirst: false,
		});

		assert.deepEqual(parseManualOrders(null), {});
		assert.deepEqual(parseManualOrders("[]"), {});
		assert.deepEqual(parseManualOrders(JSON.stringify({ p1: ["a", "b", "a", 42, ""], p2: "bad", p3: [] })), {
			p1: ["a", "b"],
		});
	});
});
