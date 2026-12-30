// Pure Things layer classification, filtering, grouping, navigation, and permission logic for `anw.rail`.
// Mirrors `pi.coding/rail-model.ts` so `none` / `content` / `all` semantics match Pi Roam identically.

import {
	compareNames,
	type KindName,
	type ManagedRow,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	type Destination,
	type GroupedRows,
	groupRows,
	inEffectOf,
	type KindGrouping,
	type Links,
	type Target,
} from "@earendil-works/pi-roam/v1/web";
import type { RailThings } from "./coding-slots.ts";

/** Whether a listing is for a place (content + local + inherited + disabled) or a session (local non-fixed only). */
export type ThingLevelKind = "place" | "session";

/** A classified thing row ready for rendering in the rail tree. */
export type ClassifiedThingRow = {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly thingKind: KindName;
	readonly name: string;
	/** Shown at the row's end when another thing at this level shares the same name. */
	readonly kindTitle: string | undefined;
	readonly from: WorkspaceId | null;
	readonly letIn: boolean;
	readonly shares: boolean;
	readonly places: boolean;
	readonly fixed: boolean;
	readonly kept: boolean;
	readonly hidden: boolean;
	readonly path: readonly WorkspaceId[];
	readonly inSession: boolean;
};

/** A grouped set of classified thing rows (by kind or interface heading). */
export type ClassifiedThingGroup = GroupedRows<ClassifiedThingRow>;

/** The partitioned things visible at a level for a given `RailThings` mode. */
export type ClassifiedLevelThings = {
	readonly content: readonly ClassifiedThingRow[];
	readonly here: readonly ClassifiedThingGroup[];
	readonly above: readonly ClassifiedThingGroup[];
	readonly aboveCount: number;
	readonly hidden: readonly ClassifiedThingRow[];
};

export const EMPTY_CLASSIFIED_THINGS: ClassifiedLevelThings = {
	content: [],
	here: [],
	above: [],
	aboveCount: 0,
	hidden: [],
};

export type ThingClassificationInputs = {
	readonly workspace: WorkspaceId;
	readonly path: readonly WorkspaceId[];
	readonly rows: readonly ManagedRow[];
	readonly grouping: KindGrouping;
	readonly level: ThingLevelKind;
	readonly mode: RailThings;
	readonly thingName: (kind: KindName, name: string) => string;
	readonly kindTitle: (kind: KindName) => string;
	readonly hasViews: (kind: KindName) => boolean;
};

type NamedRow = { readonly row: ManagedRow; readonly name: string; readonly key: string };

function overriddenAt(rows: readonly ManagedRow[], grouping: KindGrouping): ReadonlySet<ManagedRow> {
	const overridden = new Set<ManagedRow>();
	const inEffect = new Map<KindName, ManagedRow | undefined>();
	for (const row of rows) {
		if (row.from === null || row.hidden || !grouping.override(row.kind)) continue;
		if (!inEffect.has(row.kind)) inEffect.set(row.kind, inEffectOf(rows, row.kind));
		if (inEffect.get(row.kind) !== row) overridden.add(row);
	}
	return overridden;
}

function namedOf(row: ManagedRow, thingName: (kind: KindName, name: string) => string): NamedRow {
	const name = thingName(row.kind, row.name);
	return { row, name, key: `${row.hidden ? "disabled:" : ""}${name.toLocaleLowerCase()}` };
}

function kindTitleOf(kind: KindName, name: string, titleOf: (kind: KindName) => string): string | undefined {
	const title = titleOf(kind);
	return title.toLocaleLowerCase() === name.toLocaleLowerCase() ? undefined : title;
}

function namesTwice(rows: readonly NamedRow[]): ReadonlySet<string> {
	const seen = new Set<string>();
	const twice = new Set<string>();
	for (const { key } of rows) {
		if (seen.has(key)) twice.add(key);
		seen.add(key);
	}
	return twice;
}

function thingKindOf(row: ClassifiedThingRow): KindName {
	return row.thingKind;
}

/**
 * Classifies and filters a level's managed things according to `mode` (`none` | `content` | `all`):
 * - `none`: nothing shown.
 * - `content`: only local (`from === null`) things whose kind has a view of its own (`hasViews`), at places only.
 * - `all`: `content` at top, local non-view things in `here`, inherited non-overridden things in `above`,
 *   and disabled things in `hidden`; at sessions, local non-fixed things only.
 */
export function classifyLevelThings({
	workspace,
	path,
	rows,
	grouping,
	level,
	mode,
	thingName,
	kindTitle: titleOf,
	hasViews,
}: ThingClassificationInputs): ClassifiedLevelThings {
	if (mode === "none") return EMPTY_CLASSIFIED_THINGS;
	if (level === "session" && mode !== "all") return EMPTY_CLASSIFIED_THINGS;

	const listing = level === "session" ? rows.filter((row) => row.from === null && !row.fixed) : rows;
	const sorted = [...listing].sort(compareNames);
	const overridden = overriddenAt(listing, grouping);
	const shown = sorted.filter((row) => !overridden.has(row)).map((row) => namedOf(row, thingName));
	const twice = namesTwice(shown);

	const toRow = ({ row, name, key }: NamedRow): ClassifiedThingRow => ({
		workspace,
		thing: row.thing,
		thingKind: row.kind,
		name,
		kindTitle: twice.has(key) ? kindTitleOf(row.kind, name, titleOf) : undefined,
		from: row.from,
		letIn: row.letIn,
		shares: row.shares,
		places: row.places,
		fixed: row.fixed,
		kept: row.kept !== null,
		hidden: row.hidden,
		path,
		inSession: level === "session",
	});

	const content = shown.filter(({ row }) => row.from === null && !row.hidden && hasViews(row.kind)).map(toRow);
	if (mode === "content") {
		return { content, here: [], above: [], aboveCount: 0, hidden: [] };
	}

	const here = groupRows(
		shown.filter(({ row }) => row.from === null && !row.hidden && !hasViews(row.kind)).map(toRow),
		thingKindOf,
		grouping,
	);
	const aboveRows = shown.filter(({ row }) => row.from !== null && !row.hidden).map(toRow);
	const above = groupRows(aboveRows, thingKindOf, grouping);
	const hidden = shown.filter(({ row }) => row.hidden).map(toRow);

	return {
		content,
		here,
		above,
		aboveCount: aboveRows.length,
		hidden,
	};
}

/** Whether a classified level has any visible thing rows at all. */
export function hasVisibleLevelThings(things: ClassifiedLevelThings): boolean {
	return things.content.length + things.here.length + things.aboveCount + things.hidden.length > 0;
}

export type ThingManagementPermissions = {
	readonly canRename: boolean;
	readonly canMove: boolean;
	readonly canHide: boolean;
	readonly canShow: boolean;
	readonly canDelete: boolean;
};

/**
 * Resolves row-menu permissions for a thing row, matching `pi.coding/rail-model.ts` (`thingItems`).
 */
export function resolveThingManagementPermissions(
	row: Pick<ClassifiedThingRow, "from" | "fixed" | "kept" | "letIn" | "shares" | "places" | "hidden">,
	ownCan: {
		readonly canRename: boolean;
		readonly canMove: boolean;
		readonly canHide: boolean;
	},
): ThingManagementPermissions {
	const here = row.from === null;
	return {
		canRename: here && ownCan.canRename,
		canMove: here && ownCan.canMove && !row.fixed && !row.kept && row.letIn && row.shares && row.places,
		canHide: !here && !row.hidden && ownCan.canHide && row.places,
		canShow: !here && row.hidden && ownCan.canHide && row.places,
		canDelete: here && ownCan.canMove && !row.fixed && !row.kept && row.places,
	};
}

export const SETTINGS_FACE = { kind: "settings" } as const satisfies Destination;

/** Computes the navigation target + destination for opening a thing row. */
export function thingDestinationOf(
	row: Pick<ClassifiedThingRow, "workspace" | "thing" | "inSession" | "letIn">,
	inCoding: boolean,
): { readonly target: Target; readonly destination: Destination | undefined } {
	if (row.inSession) {
		const piece = ["~thing", row.thing] as const;
		return {
			target: { kind: "workspace", workspace: row.workspace },
			destination: inCoding ? { kind: "piece", piece } : { kind: "app", app: CodingApp, piece },
		};
	}
	return {
		target: { kind: "thing", workspace: row.workspace, thing: row.thing },
		destination: row.letIn ? undefined : SETTINGS_FACE,
	};
}

/** Computes the `href` for a thing row's link. */
export function thingHrefOf(
	row: Pick<ClassifiedThingRow, "workspace" | "thing" | "inSession" | "letIn">,
	links: Pick<Links, "href">,
	inCoding: boolean,
): string {
	const { target, destination } = thingDestinationOf(row, inCoding);
	return links.href(target, destination);
}
