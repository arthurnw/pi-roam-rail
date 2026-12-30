// Pure archive preview sorting, timestamp fallback, and N-cap helpers for `anw.rail`.

import type { ArchivedRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { extractCreatedAt } from "./rail-sort.ts";

export const ARCHIVE_APP_ID = "anw.archive.app";
export const ARCHIVE_PREVIEW_LIMIT_PREF_KEY = "anw.archive.rail-preview-limit";
export const ARCHIVE_PREVIEW_LIMIT_STORAGE_KEY = "anw.rail.archivePreviewLimit";
export const ARCHIVE_PREVIEW_LIMIT_EVENT = "anw:rail-archive-limit";

export const DEFAULT_ARCHIVE_PREVIEW_LIMIT = 5;
export const MIN_ARCHIVE_PREVIEW_LIMIT = 0;
export const MAX_ARCHIVE_PREVIEW_LIMIT = 100;

export type PreviewableArchivedRow = Pick<ArchivedRow, "workspace" | "kind" | "name" | "parent"> & {
	readonly archivedAt?: number | null;
	readonly touchedAt?: number | null;
};

export interface ArchivePreviewSelection<Row extends PreviewableArchivedRow> {
	readonly rows: readonly Row[];
	readonly hasMore: boolean;
	readonly hiddenCount: number;
}

const nameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Clamps a user-configured archive preview limit to `[0, 100]`, defaulting to `5`. */
export function clampArchivePreviewLimit(value: unknown): number {
	const num = typeof value === "number" ? value : typeof value === "string" ? Number.parseInt(value, 10) : Number.NaN;
	if (!Number.isFinite(num)) return DEFAULT_ARCHIVE_PREVIEW_LIMIT;
	const rounded = Math.trunc(num);
	if (rounded < MIN_ARCHIVE_PREVIEW_LIMIT) return MIN_ARCHIVE_PREVIEW_LIMIT;
	if (rounded > MAX_ARCHIVE_PREVIEW_LIMIT) return MAX_ARCHIVE_PREVIEW_LIMIT;
	return rounded;
}

/**
 * Returns the effective timestamp used to order archived rows:
 * `archivedAt` when available (> 0), falling back to `touchedAt` (last updated),
 * and finally UUIDv7 creation time when neither is present.
 */
export function effectiveArchivePreviewTimestamp(row: PreviewableArchivedRow): number {
	if (typeof row.archivedAt === "number" && Number.isFinite(row.archivedAt) && row.archivedAt > 0) {
		return row.archivedAt;
	}
	if (typeof row.touchedAt === "number" && Number.isFinite(row.touchedAt) && row.touchedAt > 0) {
		return row.touchedAt;
	}
	return extractCreatedAt(row.workspace as WorkspaceId) ?? 0;
}

/**
 * Sorts archived rows by effective archived timestamp descending (with deterministic tie-breakers)
 * and caps the inline rail preview to `limit` rows.
 */
export function selectArchivePreviewRows<Row extends PreviewableArchivedRow>(
	rows: readonly Row[],
	limit: number,
	moreAfter = false,
): ArchivePreviewSelection<Row> {
	const cappedLimit = clampArchivePreviewLimit(limit);
	const sorted = [...rows].sort((a, b) => {
		const diff = effectiveArchivePreviewTimestamp(b) - effectiveArchivePreviewTimestamp(a);
		if (diff !== 0) return diff;
		const nameCmp = nameCollator.compare(a.name, b.name);
		if (nameCmp !== 0) return nameCmp;
		return a.workspace.localeCompare(b.workspace);
	});
	const visible = cappedLimit === 0 ? [] : sorted.slice(0, cappedLimit);
	const hiddenCount = Math.max(0, sorted.length - visible.length);
	return {
		rows: visible,
		hasMore: moreAfter || hiddenCount > 0,
		hiddenCount,
	};
}
