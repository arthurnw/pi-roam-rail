import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	monogramOf,
	parsePinnedWorkspaces,
	removePinnedWorkspace,
	sessionStatusOf,
	shouldSkipInCollapsedPinnedDock,
	togglePinnedWorkspace,
} from "../rail-state.ts";

const WS_A = "ws-a" as WorkspaceId;
const WS_B = "ws-b" as WorkspaceId;
const WS_C = "ws-c" as WorkspaceId;

describe("anw.rail manual pins", () => {
	it("parses persisted pinned workspace IDs resiliently while preserving order and deduplicating", () => {
		assert.deepEqual(parsePinnedWorkspaces(null), []);
		assert.deepEqual(parsePinnedWorkspaces(""), []);
		assert.deepEqual(parsePinnedWorkspaces("not json"), []);
		assert.deepEqual(parsePinnedWorkspaces("{}"), []);
		assert.deepEqual(parsePinnedWorkspaces(JSON.stringify(["ws-a", "", 42, "ws-b", "ws-a", null, "ws-c"])), [
			WS_A,
			WS_B,
			WS_C,
		]);
	});

	it("toggles and removes pinned workspaces without mutating input arrays", () => {
		const initial: readonly WorkspaceId[] = [];
		const one = togglePinnedWorkspace(initial, WS_A);
		assert.deepEqual(one, [WS_A]);
		assert.deepEqual(initial, []);

		const two = togglePinnedWorkspace(one, WS_B);
		assert.deepEqual(two, [WS_A, WS_B]);

		const unpinnedA = togglePinnedWorkspace(two, WS_A);
		assert.deepEqual(unpinnedA, [WS_B]);

		// Removing a non-pinned ID returns the exact same reference
		assert.equal(removePinnedWorkspace(unpinnedA, WS_C), unpinnedA);

		// Removing the last pinned ID returns an empty list
		assert.deepEqual(removePinnedWorkspace(unpinnedA, WS_B), []);
	});

	it("deduplicates coordinator workspaces in the collapsed Pinned dock when CoordinatorsCollapsedDock is active", () => {
		assert.equal(shouldSkipInCollapsedPinnedDock("anw.coordinators.workspace", true), true);
		assert.equal(shouldSkipInCollapsedPinnedDock("anw.coordinators.workspace", false), false);
		assert.equal(shouldSkipInCollapsedPinnedDock("pi.coding.project", true), false);
		assert.equal(shouldSkipInCollapsedPinnedDock("pi.sessions.session", true), false);
	});

	it("generates crisp 1-2 character uppercase monograms for pinned dock badges", () => {
		assert.equal(monogramOf("Pi Roam Rail"), "PR");
		assert.equal(monogramOf("pi-roam-rail"), "PR");
		assert.equal(monogramOf("Backend"), "BA");
		assert.equal(monogramOf("x"), "X");
		assert.equal(monogramOf("   "), "?");
	});

	it("maps session attention values consistently to SessionStatus marks", () => {
		assert.equal(sessionStatusOf("working"), "working");
		assert.equal(sessionStatusOf("failed"), "failed");
		assert.equal(sessionStatusOf("needs-you"), "unread");
		assert.equal(sessionStatusOf("none"), undefined);
		assert.equal(sessionStatusOf("other"), undefined);
	});
});
