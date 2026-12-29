// Pure sorting, UUIDv7 creation-time extraction, and manual sibling-order reconciliation for `anw.rail`.

import type { ChildRow, KindName, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";

export type RailSortField = "updated" | "created" | "name" | "manual";
export type RailSortDirection = "ascending" | "descending";

export type RailSortPrefs = {
	readonly field: RailSortField;
	readonly direction: RailSortDirection;
	readonly placesFirst: boolean;
};

export type ManualOrderMap = Readonly<Record<string, readonly WorkspaceId[]>>;

export const DEFAULT_SORT_PREFS: RailSortPrefs = {
	field: "updated",
	direction: "descending",
	placesFirst: true,
};

export const SORT_FIELDS: readonly {
	readonly field: RailSortField;
	readonly natural: RailSortDirection;
	readonly directional: boolean;
}[] = [
	{ field: "updated", natural: "descending", directional: true },
	{ field: "created", natural: "descending", directional: true },
	{ field: "name", natural: "ascending", directional: true },
	{ field: "manual", natural: "ascending", directional: false },
];

export type SortableChildRow = Pick<ChildRow, "workspace" | "kind" | "name" | "presence">;

const UUID_V7_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/**
 * Extracts the 48-bit Unix epoch millisecond creation timestamp from a UUIDv7 workspace ID.
 * Returns `null` for non-UUIDv7 IDs (e.g. legacy v4 or keyed workspace IDs).
 */
export function extractCreatedAt(workspace: WorkspaceId): number | null {
	if (!UUID_V7_RE.test(workspace)) return null;
	const hex = `${workspace.slice(0, 8)}${workspace.slice(9, 13)}`;
	const ms = Number.parseInt(hex, 16);
	return Number.isFinite(ms) ? ms : null;
}

/** True for non-session workspaces (projects, coordinators, folders) that can hold children. */
export function isPlaceRow(row: Pick<SortableChildRow, "kind">): boolean {
	return row.kind !== (SessionWorkspace.name as KindName);
}

function touchedAtOf(row: Pick<SortableChildRow, "presence">): number {
	return row.presence.kind === "present" ? row.presence.touchedAt : 0;
}

function createdAtOf(row: Pick<SortableChildRow, "workspace" | "presence">): number {
	return extractCreatedAt(row.workspace) ?? touchedAtOf(row);
}

function compareText(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function compareNames(a: SortableChildRow, b: SortableChildRow): number {
	return nameCollator.compare(a.name, b.name) || compareText(a.workspace, b.workspace);
}

/**
 * Picking a different sort field switches to it with its natural direction (newest first for dates, A-Z for name).
 * Picking the already-active directional field flips its direction. Picking `manual` activates manual ordering.
 */
export function pickSortField(current: RailSortPrefs, field: RailSortField): RailSortPrefs {
	if (field === "manual") {
		return current.field === "manual" ? current : { ...current, field: "manual" };
	}
	const meta = SORT_FIELDS.find((item) => item.field === field);
	const natural = meta?.natural ?? "descending";
	if (current.field !== field) {
		return { ...current, field, direction: natural };
	}
	return {
		...current,
		direction: current.direction === "ascending" ? "descending" : "ascending",
	};
}

/** Comparator for non-manual sort modes (`updated`, `created`, `name`). */
export function compareRows(a: SortableChildRow, b: SortableChildRow, prefs: RailSortPrefs): number {
	if (prefs.placesFirst && prefs.field !== "manual") {
		const aPlace = isPlaceRow(a);
		const bPlace = isPlaceRow(b);
		if (aPlace !== bPlace) return aPlace ? -1 : 1;
	}

	if (prefs.field === "name") {
		const sign = prefs.direction === "ascending" ? 1 : -1;
		return sign * nameCollator.compare(a.name, b.name) || compareText(a.workspace, b.workspace);
	}

	const sign = prefs.direction === "descending" ? -1 : 1;

	if (prefs.field === "created") {
		const diff = createdAtOf(a) - createdAtOf(b);
		if (diff !== 0) return sign * diff;
		return compareNames(a, b);
	}

	// Default: "updated"
	const touchedDiff = touchedAtOf(a) - touchedAtOf(b);
	if (touchedDiff !== 0) return sign * touchedDiff;
	const createdDiff = createdAtOf(a) - createdAtOf(b);
	if (createdDiff !== 0) return sign * createdDiff;
	return compareNames(a, b);
}

/**
 * Sorts sibling rows according to `prefs`.
 * In `manual` mode, rows present in `manualOrder` appear first in their saved order,
 * followed by any new/untracked rows in their incoming order. Deleted IDs in `manualOrder` are ignored.
 */
export function sortChildRows<T extends SortableChildRow>(
	rows: readonly T[],
	prefs: RailSortPrefs,
	manualOrder: readonly WorkspaceId[] | undefined,
): readonly T[] {
	if (rows.length <= 1) return rows;
	if (prefs.field === "manual") {
		if (!manualOrder || manualOrder.length === 0) return rows;
		const rank = new Map<WorkspaceId, number>();
		for (let i = 0; i < manualOrder.length; i++) {
			const id = manualOrder[i]!;
			if (!rank.has(id)) rank.set(id, i);
		}
		const ordered: T[] = [];
		const unseen: T[] = [];
		for (const row of rows) {
			if (rank.has(row.workspace)) ordered.push(row);
			else unseen.push(row);
		}
		ordered.sort((a, b) => rank.get(a.workspace)! - rank.get(b.workspace)!);
		return [...ordered, ...unseen];
	}
	return [...rows].sort((a, b) => compareRows(a, b, prefs));
}

/**
 * Computes the next sibling ID order when dropping `movedId` before or after `targetId`.
 * Returns `null` when the drop is invalid or produces the exact same order.
 */
export function reorderSiblings(
	currentIds: readonly WorkspaceId[],
	movedId: WorkspaceId,
	targetId: WorkspaceId,
	edge: "before" | "after",
): readonly WorkspaceId[] | null {
	if (movedId === targetId) return null;
	if (!currentIds.includes(movedId) || !currentIds.includes(targetId)) return null;
	const without = currentIds.filter((id) => id !== movedId);
	const targetIndex = without.indexOf(targetId);
	if (targetIndex === -1) return null;
	const insertAt = targetIndex + (edge === "after" ? 1 : 0);
	const next = [...without.slice(0, insertAt), movedId, ...without.slice(insertAt)];
	if (next.length === currentIds.length && next.every((id, index) => id === currentIds[index])) {
		return null;
	}
	return next;
}

const VALID_FIELDS = new Set<RailSortField>(["updated", "created", "name", "manual"]);
const VALID_DIRECTIONS = new Set<RailSortDirection>(["ascending", "descending"]);

export function parseSortPrefs(raw: string | null): RailSortPrefs {
	if (!raw) return DEFAULT_SORT_PREFS;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return DEFAULT_SORT_PREFS;
		const rec = parsed as Record<string, unknown>;
		const field =
			typeof rec.field === "string" && VALID_FIELDS.has(rec.field as RailSortField)
				? (rec.field as RailSortField)
				: DEFAULT_SORT_PREFS.field;
		const direction =
			typeof rec.direction === "string" && VALID_DIRECTIONS.has(rec.direction as RailSortDirection)
				? (rec.direction as RailSortDirection)
				: (SORT_FIELDS.find((item) => item.field === field)?.natural ?? DEFAULT_SORT_PREFS.direction);
		const placesFirst = typeof rec.placesFirst === "boolean" ? rec.placesFirst : DEFAULT_SORT_PREFS.placesFirst;
		return { field, direction, placesFirst };
	} catch {
		return DEFAULT_SORT_PREFS;
	}
}

export const EMPTY_MANUAL_ORDERS: ManualOrderMap = {};

export function parseManualOrders(raw: string | null): ManualOrderMap {
	if (!raw) return EMPTY_MANUAL_ORDERS;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return EMPTY_MANUAL_ORDERS;
		const next: Record<string, readonly WorkspaceId[]> = {};
		for (const [parent, value] of Object.entries(parsed)) {
			if (!Array.isArray(value)) continue;
			const seen = new Set<string>();
			const ids: WorkspaceId[] = [];
			for (const entry of value) {
				if (typeof entry === "string" && entry.length > 0 && !seen.has(entry)) {
					seen.add(entry);
					ids.push(entry as WorkspaceId);
				}
			}
			if (ids.length > 0) next[parent] = ids;
		}
		return next;
	} catch {
		return EMPTY_MANUAL_ORDERS;
	}
}
