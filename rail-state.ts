// Persistent client-side state for the unified rail:
// - Active mode id (shared across Coding and all other apps)
// - 3-state workspace fold map (`true` = expanded, `false` = collapsed, `undefined` = untouched)
// - Desktop sidebar width bounds & CSS offset formatting (persisted via shared `pi.coding` page slots)

import type { KindName, OpensWith, ViewId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { HomeApp } from "@earendil-works/pi-roam/v1/home";
import type { SessionStatus } from "@earendil-works/pi-roam/v1/web/sessions";
import { useCallback, useSyncExternalStore } from "react";
import type { RailModeEntry } from "./contract.web.ts";
import {
	DEFAULT_SORT_PREFS,
	EMPTY_MANUAL_ORDERS,
	type ManualOrderMap,
	parseManualOrders,
	parseSortPrefs,
	pickSortField,
	type RailSortField,
	type RailSortPrefs,
} from "./rail-sort.ts";

const MODE_KEY = "anw.rail:mode";
const LEGACY_MODE_KEY = "anw.coordinators:rail-mode";
const FOLDS_KEY = "anw.rail:folds";
const LEGACY_FOLDS_KEY = "anw.coordinators:rail-folds";
const DEFAULT_APPS_KEY = "anw.rail:default-apps";
const SORT_KEY = "anw.rail:sort";
const MANUAL_ORDER_KEY = "anw.rail:manual-order";
const THING_FOLDS_KEY = "anw.rail:thing-folds";
const PINNED_KEY = "anw.rail:pinned";

export const DEFAULT_DESKTOP_WIDTH = 288;
export const MIN_DESKTOP_WIDTH = 200;
export const MAX_DESKTOP_WIDTH = 480;
export const COLLAPSED_DESKTOP_WIDTH = 52;

type Listener = () => void;

function createStorageStore<T>(key: string, read: () => T, write: (value: T) => void, fallback: T) {
	const listeners = new Set<Listener>();
	let initialized = false;
	let cached: T = fallback;

	const getSnapshot = (): T => {
		if (!initialized) {
			cached = read();
			initialized = true;
		}
		return cached;
	};

	const set = (next: T): void => {
		cached = next;
		initialized = true;
		write(next);
		for (const fn of listeners) fn();
	};

	const onStorage = (event: StorageEvent) => {
		if (event.key !== key) return;
		cached = read();
		initialized = true;
		for (const fn of listeners) fn();
	};

	const subscribe = (onChange: Listener): (() => void) => {
		if (listeners.size === 0 && typeof window !== "undefined") {
			window.addEventListener("storage", onStorage);
		}
		listeners.add(onChange);
		return () => {
			listeners.delete(onChange);
			if (listeners.size === 0 && typeof window !== "undefined") {
				window.removeEventListener("storage", onStorage);
			}
		};
	};

	return { getSnapshot, set, subscribe };
}

function safeGet(key: string): string | null {
	if (typeof localStorage === "undefined") return null;
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function safeSet(key: string, value: string): void {
	if (typeof localStorage === "undefined") return;
	try {
		localStorage.setItem(key, value);
	} catch {
		// Ignore storage quota or private browsing errors.
	}
}

const modeStore = createStorageStore<string | null>(
	MODE_KEY,
	() => {
		const raw = safeGet(MODE_KEY);
		if (raw) return raw;
		// Migrate legacy mode choice from anw.coordinators on first read.
		const legacy = safeGet(LEGACY_MODE_KEY);
		return legacy === "coordinators" || legacy === "all" ? legacy : null;
	},
	(next) => {
		if (next !== null) safeSet(MODE_KEY, next);
	},
	null,
);

/** Persisted rail mode id, falling back to `defaultModeId` until explicitly chosen. */
export function useRailMode(defaultModeId: string): readonly [string, (next: string) => void] {
	const stored = useSyncExternalStore(modeStore.subscribe, modeStore.getSnapshot, () => null);
	return [stored ?? defaultModeId, modeStore.set] as const;
}

export type WorkspaceFolds = Readonly<Record<string, boolean>>;
const EMPTY_FOLDS: WorkspaceFolds = {};

function parseFolds(raw: string | null): WorkspaceFolds {
	if (!raw) return EMPTY_FOLDS;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return EMPTY_FOLDS;
		const next: Record<string, boolean> = {};
		for (const [k, v] of Object.entries(parsed)) {
			if (typeof v === "boolean") next[k] = v;
		}
		return next;
	} catch {
		return EMPTY_FOLDS;
	}
}

const foldsStore = createStorageStore<WorkspaceFolds>(
	FOLDS_KEY,
	() => {
		const raw = safeGet(FOLDS_KEY);
		if (raw !== null) return parseFolds(raw);
		return parseFolds(safeGet(LEGACY_FOLDS_KEY));
	},
	(next) => safeSet(FOLDS_KEY, JSON.stringify(next)),
	EMPTY_FOLDS,
);

/**
 * 3-state fold map:
 * - `true`: explicitly expanded by the user
 * - `false`: explicitly collapsed by the user (never auto-expanded on navigation)
 * - `undefined`: untouched (falls back to kind default)
 */
export function useWorkspaceFolds() {
	const folds = useSyncExternalStore(foldsStore.subscribe, foldsStore.getSnapshot, () => EMPTY_FOLDS);
	const setFold = useCallback((workspace: WorkspaceId, open: boolean) => {
		const current = foldsStore.getSnapshot();
		if (current[workspace] === open) return;
		foldsStore.set({ ...current, [workspace]: open });
	}, []);
	return { folds, setFold };
}

export function clampDesktopWidth(width: number): number {
	return Math.max(MIN_DESKTOP_WIDTH, Math.min(MAX_DESKTOP_WIDTH, Math.round(width)));
}

/**
 * Formats the CSS `margin-inline-start` offset for non-Coding apps so it matches `.anw-rail-desktop-shell`
 * and `pi.coding`'s `[data-coding-sidebar]` pixel-for-pixel in default, resized, clamped, and collapsed states.
 */
export function formatDesktopOffset(collapsed: boolean, width: number | undefined): string {
	if (collapsed) return "var(--anw-rail-collapsed-width)";
	const target = width === undefined ? "var(--anw-rail-default-width)" : `${width}px`;
	return `clamp(var(--anw-rail-min-width), ${target}, var(--anw-rail-max-width))`;
}

export type WorkspaceDefaultApps = Readonly<Record<string, ViewId>>;
const EMPTY_DEFAULT_APPS: WorkspaceDefaultApps = {};

function parseDefaultApps(raw: string | null): WorkspaceDefaultApps {
	if (!raw) return EMPTY_DEFAULT_APPS;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return EMPTY_DEFAULT_APPS;
		const next: Record<string, ViewId> = {};
		for (const [k, v] of Object.entries(parsed)) {
			if (typeof v === "string" && v.length > 0) next[k] = v as ViewId;
		}
		return next;
	} catch {
		return EMPTY_DEFAULT_APPS;
	}
}

const defaultAppsStore = createStorageStore<WorkspaceDefaultApps>(
	DEFAULT_APPS_KEY,
	() => parseDefaultApps(safeGet(DEFAULT_APPS_KEY)),
	(next) => safeSet(DEFAULT_APPS_KEY, JSON.stringify(next)),
	EMPTY_DEFAULT_APPS,
);

/** Per-workspace user-chosen default app overrides, persisted in localStorage. */
export function useWorkspaceDefaultApps() {
	const defaults = useSyncExternalStore(
		defaultAppsStore.subscribe,
		defaultAppsStore.getSnapshot,
		() => EMPTY_DEFAULT_APPS,
	);
	const setDefaultApp = useCallback((workspace: WorkspaceId, app: ViewId | null) => {
		const current = defaultAppsStore.getSnapshot();
		if (app === null) {
			if (!(workspace in current)) return;
			const next = { ...current };
			delete next[workspace];
			defaultAppsStore.set(next);
			return;
		}
		if (current[workspace] === app) return;
		defaultAppsStore.set({ ...current, [workspace]: app });
	}, []);
	return { defaults, setDefaultApp };
}

/**
 * Resolves the default app to open a workspace in:
 * 1. Explicit user-chosen default app for this workspace (if installed)
 * 2. Workspace's own Pi Roam `opensWith` app (if installed)
 * 3. Registered `RailRowCustomizer.app` (if installed)
 * 4. Inherited ancestor `opensWith` app (if installed)
 * 5. `fallbackApp` (CodingApp)
 */
export function resolveDefaultApp({
	userDefault,
	ownOpensWith,
	customizerApp,
	parentOpensWith,
	installedAppIds,
	fallbackApp,
}: {
	readonly userDefault: ViewId | undefined;
	readonly ownOpensWith: OpensWith | undefined;
	readonly customizerApp: ViewId | undefined;
	readonly parentOpensWith: ViewId | undefined;
	readonly installedAppIds: ReadonlySet<string> | undefined;
	readonly fallbackApp: ViewId;
}): ViewId {
	const isInstalled = (app: ViewId | undefined): app is ViewId =>
		app !== undefined && (installedAppIds === undefined || installedAppIds.has(app));

	if (isInstalled(userDefault)) return userDefault;
	const nativeApp = ownOpensWith?.kind === "app" ? ownOpensWith.app : undefined;
	if (isInstalled(nativeApp)) return nativeApp;
	if (isInstalled(customizerApp)) return customizerApp;
	if (isInstalled(parentOpensWith)) return parentOpensWith;
	return fallbackApp;
}

/**
 * Resolves the ancestor `opensWith` app passed down to direct children of a workspace row.
 * When `inheritAppToChildren` is explicitly `false`, inheritance stops (`undefined`) so child
 * workspaces (such as `SessionWorkspace`s under a Desk) resolve to their own default or `fallbackApp`.
 */
export function resolveChildInheritedOpensWith({
	ownOpensWith,
	parentOpensWith,
	inheritAppToChildren,
}: {
	readonly ownOpensWith: OpensWith | undefined;
	readonly parentOpensWith: ViewId | undefined;
	readonly inheritAppToChildren?: boolean;
}): ViewId | undefined {
	if (inheritAppToChildren === false) return undefined;
	return ownOpensWith?.kind === "app" ? ownOpensWith.app : parentOpensWith;
}

/**
 * Returns true when the active workspace (or an ancestor in `activePath`) is one of `hiddenChildIds`,
 * so the parent row can highlight as active in place of its hidden child.
 */
export function isActiveInHiddenChild(
	hiddenChildIds: ReadonlySet<WorkspaceId> | undefined,
	activeWorkspace: WorkspaceId | undefined,
	activePath: readonly WorkspaceId[],
): boolean {
	if (hiddenChildIds === undefined || hiddenChildIds.size === 0) return false;
	if (activeWorkspace !== undefined && hiddenChildIds.has(activeWorkspace)) return true;
	return activePath.some((id) => hiddenChildIds.has(id));
}

/** Filters direct child rows, omitting any workspace IDs listed in `hiddenChildIds`. */
export function filterVisibleChildren<T extends { readonly workspace: WorkspaceId }>(
	rows: readonly T[],
	hiddenChildIds: ReadonlySet<WorkspaceId> | undefined,
): readonly T[] {
	if (hiddenChildIds === undefined || hiddenChildIds.size === 0) return rows;
	return rows.filter((row) => !hiddenChildIds.has(row.workspace));
}

export type WorkspaceAppCandidate = {
	readonly id: ViewId;
	readonly listed: boolean;
	readonly route: unknown;
};

/**
 * Filters registered Pi Roam apps down to those that can open individual workspaces/sessions.
 * - Omits unlisted apps (`listed: false`).
 * - Respects explicit `RailAppOpener.canOpen` predicates when registered.
 * - Apps without a workspace route (e.g. `pi.home`, `anw.spend`) are excluded unless they
 *   explicitly register a `RailAppOpener`.
 */
export function filterWorkspaceApps<T extends WorkspaceAppCandidate, Row>(
	apps: Iterable<T>,
	appOpeners: ReadonlyMap<ViewId, { readonly canOpen?: (row: Row) => boolean }> | undefined,
	row: Row,
): readonly T[] {
	const list: T[] = [];
	for (const app of apps) {
		if (!app.listed) continue;
		const opener = appOpeners?.get(app.id);
		if (opener?.canOpen) {
			if (!opener.canOpen(row)) continue;
		} else if (!opener && app.route === undefined) {
			continue;
		}
		list.push(app);
	}
	return list;
}

/** Pure filter selecting listed apps for the collapsed dock switcher (excluding Home, which PiMark opens). */
export function selectDockApps<T extends { readonly id: ViewId; readonly listed: boolean }>(
	apps: readonly T[],
): readonly T[] {
	return apps.filter((app) => app.listed && app.id !== HomeApp);
}

export type RowManagementPermissions = {
	readonly canRename: boolean;
	readonly canMove: boolean;
	readonly canArchive: boolean;
	readonly canDelete: boolean;
};

/**
 * Resolves workspace/session management permissions for a rail row, matching `pi.coding`'s rules:
 * - Inert rows offer no management actions.
 * - Rename requires `own.can.rename` and is never offered on the `pi.pi` root kind.
 * - Move requires `parent.can.move` and `own.can.share` (and a non-root workspace with a parent).
 * - Archive and Delete require `parent.can.move` (and a non-root workspace with a parent).
 */
export function resolveRowManagementPermissions(input: {
	readonly isPresent: boolean;
	readonly isRoot: boolean;
	readonly isPiKind: boolean;
	readonly hasParent: boolean;
	readonly ownCanRename: boolean;
	readonly ownCanShare: boolean;
	readonly parentCanMove: boolean;
}): RowManagementPermissions {
	if (!input.isPresent) {
		return { canRename: false, canMove: false, canArchive: false, canDelete: false };
	}
	const canRename = !input.isPiKind && input.ownCanRename;
	const canManageInParent = !input.isRoot && input.hasParent && input.parentCanMove;
	return {
		canRename,
		canMove: canManageInParent && input.ownCanShare,
		canArchive: canManageInParent,
		canDelete: canManageInParent,
	};
}

export type ArchivedRowPermissions = {
	readonly canRestore: boolean;
	readonly canDelete: boolean;
};

/**
 * Resolves management permissions for an archived row, matching `pi.coding`:
 * Restore and Delete both require `move` permission on the archived row's live parent workspace.
 */
export function resolveArchivedRowPermissions(input: { readonly parentCanMove: boolean }): ArchivedRowPermissions {
	return {
		canRestore: input.parentCanMove,
		canDelete: input.parentCanMove,
	};
}

const archiveOpenListeners = new Set<Listener>();
let archiveOpenState = false;

export function getArchiveOpen(): boolean {
	return archiveOpenState;
}

export function setArchiveOpen(open: boolean): void {
	if (archiveOpenState === open) return;
	archiveOpenState = open;
	for (const fn of archiveOpenListeners) fn();
}

function subscribeArchiveOpen(onChange: Listener): () => void {
	archiveOpenListeners.add(onChange);
	return () => {
		archiveOpenListeners.delete(onChange);
	};
}

/**
 * In-memory Archive section fold state: always starts collapsed on page load so `useArchived` adds
 * zero startup overhead, while staying open across in-tab navigation between apps.
 */
export function useArchiveOpen(): readonly [boolean, (open: boolean) => void] {
	const open = useSyncExternalStore(subscribeArchiveOpen, getArchiveOpen, () => false);
	return [open, setArchiveOpen] as const;
}

const sortStore = createStorageStore<RailSortPrefs>(
	SORT_KEY,
	() => parseSortPrefs(safeGet(SORT_KEY)),
	(next) => safeSet(SORT_KEY, JSON.stringify(next)),
	DEFAULT_SORT_PREFS,
);

/** Persisted sort preferences (`field`, `direction`, `placesFirst`), synced across tabs and apps. */
export function useRailSort() {
	const sort = useSyncExternalStore(sortStore.subscribe, sortStore.getSnapshot, () => DEFAULT_SORT_PREFS);
	const pickSort = useCallback((field: RailSortField) => {
		const current = sortStore.getSnapshot();
		const next = pickSortField(current, field);
		if (next === current) return;
		sortStore.set(next);
	}, []);
	const setPlacesFirst = useCallback((placesFirst: boolean) => {
		const current = sortStore.getSnapshot();
		if (current.placesFirst === placesFirst) return;
		sortStore.set({ ...current, placesFirst });
	}, []);
	return { sort, setSort: sortStore.set, pickSort, setPlacesFirst };
}

const manualOrderStore = createStorageStore<ManualOrderMap>(
	MANUAL_ORDER_KEY,
	() => parseManualOrders(safeGet(MANUAL_ORDER_KEY)),
	(next) => safeSet(MANUAL_ORDER_KEY, JSON.stringify(next)),
	EMPTY_MANUAL_ORDERS,
);

/** Per-parent manual sibling orders, persisted in localStorage. */
export function useManualOrders() {
	const orders = useSyncExternalStore(
		manualOrderStore.subscribe,
		manualOrderStore.getSnapshot,
		() => EMPTY_MANUAL_ORDERS,
	);
	const setParentOrder = useCallback((parentId: WorkspaceId, orderedIds: readonly WorkspaceId[]) => {
		const current = manualOrderStore.getSnapshot();
		manualOrderStore.set({ ...current, [parentId]: orderedIds });
	}, []);
	const clearManualOrders = useCallback(() => {
		manualOrderStore.set(EMPTY_MANUAL_ORDERS);
	}, []);
	return { orders, setParentOrder, clearManualOrders };
}

const thingFoldsStore = createStorageStore<WorkspaceFolds>(
	THING_FOLDS_KEY,
	() => parseFolds(safeGet(THING_FOLDS_KEY)),
	(next) => safeSet(THING_FOLDS_KEY, JSON.stringify(next)),
	EMPTY_FOLDS,
);

/** Persisted fold state for thing groups, Inherited, and Disabled sections (collapsed by default). */
export function useThingFolds() {
	const thingFolds = useSyncExternalStore(thingFoldsStore.subscribe, thingFoldsStore.getSnapshot, () => EMPTY_FOLDS);
	const setThingFold = useCallback((key: string, open: boolean) => {
		const current = thingFoldsStore.getSnapshot();
		if (current[key] === open) return;
		thingFoldsStore.set({ ...current, [key]: open });
	}, []);
	return { thingFolds, setThingFold };
}

const EMPTY_PINNED: readonly WorkspaceId[] = [];
const COORDINATOR_WORKSPACE_KIND = "anw.coordinators.workspace";
export const COORDINATOR_DOCK_SECTION_ID = "anw.coordinators.dock";

/** Parses persisted pinned workspace/session IDs from JSON, deduplicating while preserving order. */
export function parsePinnedWorkspaces(raw: string | null): readonly WorkspaceId[] {
	if (!raw) return EMPTY_PINNED;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return EMPTY_PINNED;
		const seen = new Set<string>();
		const next: WorkspaceId[] = [];
		for (const item of parsed) {
			if (typeof item === "string" && item.length > 0 && !seen.has(item)) {
				seen.add(item);
				next.push(item as WorkspaceId);
			}
		}
		return next.length > 0 ? next : EMPTY_PINNED;
	} catch {
		return EMPTY_PINNED;
	}
}

/** Adds `workspace` to the end of `current` if absent, or removes it if already pinned. */
export function togglePinnedWorkspace(current: readonly WorkspaceId[], workspace: WorkspaceId): readonly WorkspaceId[] {
	if (current.includes(workspace)) {
		const next = current.filter((id) => id !== workspace);
		return next.length > 0 ? next : EMPTY_PINNED;
	}
	return [...current, workspace];
}

/** Removes `workspace` from `current` if present; returns `current` unchanged otherwise. */
export function removePinnedWorkspace(current: readonly WorkspaceId[], workspace: WorkspaceId): readonly WorkspaceId[] {
	if (!current.includes(workspace)) return current;
	const next = current.filter((id) => id !== workspace);
	return next.length > 0 ? next : EMPTY_PINNED;
}

/**
 * Skips coordinator workspaces in the collapsed Pinned dock when `CoordinatorsCollapsedDock` is already active,
 * preventing duplicate avatars in the 52px collapsed rail.
 */
export function shouldSkipInCollapsedPinnedDock(kind: string, hasCoordinatorDock: boolean): boolean {
	return hasCoordinatorDock && kind === COORDINATOR_WORKSPACE_KIND;
}

/** Maps a workspace activity/presence attention value to a `SessionStatus` mark. */
export function sessionStatusOf(attention: string): SessionStatus | undefined {
	if (attention === "working") return "working";
	if (attention === "failed") return "failed";
	if (attention === "needs-you") return "unread";
	return undefined;
}

/** Extracts a crisp 1-2 character uppercase monogram for a pinned item without a custom icon. */
export function monogramOf(name: string): string {
	const trimmed = name.trim();
	if (trimmed.length === 0) return "?";
	const words = trimmed.split(/[\s\-_/]+/).filter((part) => part.length > 0);
	if (words.length >= 2) {
		const first = [...words[0]!][0] ?? "";
		const second = [...words[1]!][0] ?? "";
		return `${first}${second}`.toUpperCase();
	}
	const chars = [...trimmed];
	return chars.slice(0, 2).join("").toUpperCase();
}

const pinnedStore = createStorageStore<readonly WorkspaceId[]>(
	PINNED_KEY,
	() => parsePinnedWorkspaces(safeGet(PINNED_KEY)),
	(next) => safeSet(PINNED_KEY, JSON.stringify(next)),
	EMPTY_PINNED,
);

/** Persisted manually pinned workspace/session IDs, synced across tabs and apps. */
export function usePinnedWorkspaces() {
	const pinnedIds = useSyncExternalStore(pinnedStore.subscribe, pinnedStore.getSnapshot, () => EMPTY_PINNED);
	const togglePin = useCallback((workspace: WorkspaceId) => {
		const current = pinnedStore.getSnapshot();
		pinnedStore.set(togglePinnedWorkspace(current, workspace));
	}, []);
	const unpin = useCallback((workspace: WorkspaceId) => {
		const current = pinnedStore.getSnapshot();
		const next = removePinnedWorkspace(current, workspace);
		if (next !== current) pinnedStore.set(next);
	}, []);
	return { pinnedIds, togglePin, unpin };
}

export type RailNewThingRequest = {
	readonly workspace: WorkspaceId;
	readonly startKind?: KindName;
};

export type RailNewAction =
	| { readonly kind: "run"; readonly run: () => void }
	| { readonly kind: "add-thing"; readonly request: RailNewThingRequest };

/** Resolves what tapping the rail's `+` button does for the active mode and root workspace. */
export function resolveRailNewAction(
	activeMode: Pick<RailModeEntry, "onNew"> | undefined,
	piWorkspace: WorkspaceId | undefined,
): RailNewAction | undefined {
	if (activeMode?.onNew?.run !== undefined) {
		return { kind: "run", run: activeMode.onNew.run };
	}
	if (piWorkspace === undefined) return undefined;
	const startKind = activeMode?.onNew?.workspaceKind;
	return {
		kind: "add-thing",
		request: startKind !== undefined ? { workspace: piWorkspace, startKind } : { workspace: piWorkspace },
	};
}

/**
 * Executes the rail's `+` action. Only calls `onNavigate` (closing a mobile drawer) before opening
 * `AddThing` when the host hoisted the dialog via `onNewThing`; otherwise leaves the drawer mounted
 * so a local `AddThing` is not immediately unmounted.
 */
export function dispatchRailNewAction(
	action: RailNewAction | undefined,
	handlers: {
		readonly onNavigate?: () => void;
		readonly onNewThing?: (request: RailNewThingRequest) => void;
		readonly onLocalNewThing: (request: RailNewThingRequest) => void;
	},
): boolean {
	if (action === undefined) return false;
	if (action.kind === "run") {
		handlers.onNavigate?.();
		action.run();
		return true;
	}
	if (handlers.onNewThing !== undefined) {
		handlers.onNavigate?.();
		handlers.onNewThing(action.request);
		return true;
	}
	handlers.onLocalNewThing(action.request);
	return true;
}
