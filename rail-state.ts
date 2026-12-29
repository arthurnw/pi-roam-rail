// Persistent client-side state for the unified rail:
// - Active mode id (shared across Coding and all other apps)
// - 3-state workspace fold map (`true` = expanded, `false` = collapsed, `undefined` = untouched)
// - Desktop sidebar collapsed state and resizable width

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useCallback, useSyncExternalStore } from "react";

const MODE_KEY = "anw.rail:mode";
const LEGACY_MODE_KEY = "anw.coordinators:rail-mode";
const FOLDS_KEY = "anw.rail:folds";
const LEGACY_FOLDS_KEY = "anw.coordinators:rail-folds";
const COLLAPSED_KEY = "anw.rail:desktop-collapsed";
const WIDTH_KEY = "anw.rail:desktop-width";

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

	const subscribe = (onChange: Listener): (() => void) => {
		listeners.add(onChange);
		const onStorage = (event: StorageEvent) => {
			if (event.key !== key) return;
			cached = read();
			initialized = true;
			onChange();
		};
		if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
		return () => {
			listeners.delete(onChange);
			if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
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

const collapsedStore = createStorageStore<boolean>(
	COLLAPSED_KEY,
	() => safeGet(COLLAPSED_KEY) === "true",
	(next) => safeSet(COLLAPSED_KEY, next ? "true" : "false"),
	false,
);

export function useDesktopCollapsed(): readonly [boolean, (next: boolean) => void] {
	const collapsed = useSyncExternalStore(collapsedStore.subscribe, collapsedStore.getSnapshot, () => false);
	return [collapsed, collapsedStore.set] as const;
}

export function clampDesktopWidth(width: number): number {
	return Math.max(MIN_DESKTOP_WIDTH, Math.min(MAX_DESKTOP_WIDTH, Math.round(width)));
}

const widthStore = createStorageStore<number>(
	WIDTH_KEY,
	() => {
		const raw = safeGet(WIDTH_KEY);
		if (!raw) return DEFAULT_DESKTOP_WIDTH;
		const parsed = Number(raw);
		return Number.isFinite(parsed) ? clampDesktopWidth(parsed) : DEFAULT_DESKTOP_WIDTH;
	},
	(next) => safeSet(WIDTH_KEY, String(clampDesktopWidth(next))),
	DEFAULT_DESKTOP_WIDTH,
);

export function useDesktopWidth(): readonly [number, (next: number) => void] {
	const width = useSyncExternalStore(widthStore.subscribe, widthStore.getSnapshot, () => DEFAULT_DESKTOP_WIDTH);
	return [width, widthStore.set] as const;
}
