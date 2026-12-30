import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KindName, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	clampArchivePreviewLimit,
	DEFAULT_ARCHIVE_PREVIEW_LIMIT,
	effectiveArchivePreviewTimestamp,
	type PreviewableArchivedRow,
	selectArchivePreviewRows,
} from "../rail-archive-preview.ts";

function makeRow(id: string, name: string, overrides: Partial<PreviewableArchivedRow> = {}): PreviewableArchivedRow {
	return {
		workspace: id as WorkspaceId,
		kind: "pi.sessions.session" as KindName,
		name,
		parent: "root" as WorkspaceId,
		archivedAt: 1_000,
		...overrides,
	};
}

describe("rail-archive-preview", () => {
	it("clamps archive preview limit to [0, 100] with default 5", () => {
		assert.equal(DEFAULT_ARCHIVE_PREVIEW_LIMIT, 5);
		assert.equal(clampArchivePreviewLimit(undefined), 5);
		assert.equal(clampArchivePreviewLimit("invalid"), 5);
		assert.equal(clampArchivePreviewLimit(-3), 0);
		assert.equal(clampArchivePreviewLimit(0), 0);
		assert.equal(clampArchivePreviewLimit(7), 7);
		assert.equal(clampArchivePreviewLimit("12"), 12);
		assert.equal(clampArchivePreviewLimit(500), 100);
	});

	it("orders by archivedAt when present and falls back to touchedAt then UUIDv7", () => {
		const withArchived = makeRow("w1", "Archived", { archivedAt: 500, touchedAt: 400 });
		const fallbackTouched = makeRow("w2", "Touched", { archivedAt: 0, touchedAt: 450 });
		const fallbackMissing = makeRow("w3", "Missing", { archivedAt: undefined, touchedAt: 300 });
		const fallbackUuidV7 = makeRow("01a2bdce-5382-70dd-a0d1-c15880728fe8", "V7", {
			archivedAt: 0,
			touchedAt: 0,
		});

		assert.equal(effectiveArchivePreviewTimestamp(withArchived), 500);
		assert.equal(effectiveArchivePreviewTimestamp(fallbackTouched), 450);
		assert.equal(effectiveArchivePreviewTimestamp(fallbackMissing), 300);
		assert.equal(effectiveArchivePreviewTimestamp(fallbackUuidV7), 0x01a2bdce5382);
	});

	it("sorts descending by effective timestamp and caps to N with accurate hasMore/hiddenCount", () => {
		const rows: PreviewableArchivedRow[] = [
			makeRow("a", "Oldest", { archivedAt: 100 }),
			makeRow("b", "Fallback high", { archivedAt: 0, touchedAt: 550 }),
			makeRow("c", "Newest", { archivedAt: 700 }),
			makeRow("d", "Mid 1", { archivedAt: 400 }),
			makeRow("e", "Mid 2", { archivedAt: 300 }),
			makeRow("f", "Mid 3", { archivedAt: 200 }),
		];

		const defaultCap = selectArchivePreviewRows(rows, DEFAULT_ARCHIVE_PREVIEW_LIMIT);
		assert.deepEqual(
			defaultCap.rows.map((r) => r.workspace),
			["c", "b", "d", "e", "f"],
		);
		assert.equal(defaultCap.hasMore, true);
		assert.equal(defaultCap.hiddenCount, 1);

		const cap2 = selectArchivePreviewRows(rows, 2);
		assert.deepEqual(
			cap2.rows.map((r) => r.workspace),
			["c", "b"],
		);
		assert.equal(cap2.hasMore, true);
		assert.equal(cap2.hiddenCount, 4);

		const cap0 = selectArchivePreviewRows(rows, 0);
		assert.equal(cap0.rows.length, 0);
		assert.equal(cap0.hasMore, true);
		assert.equal(cap0.hiddenCount, 6);

		const capAll = selectArchivePreviewRows(rows, 10, false);
		assert.equal(capAll.rows.length, 6);
		assert.equal(capAll.hasMore, false);
		assert.equal(capAll.hiddenCount, 0);

		// Respects server moreAfter even when rows.length <= limit
		const capWithMoreAfter = selectArchivePreviewRows(rows, 10, true);
		assert.equal(capWithMoreAfter.hasMore, true);
		assert.equal(capWithMoreAfter.hiddenCount, 0);
	});
});
