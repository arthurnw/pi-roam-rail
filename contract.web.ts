// Public web contract for `anw.rail` (`anw-rail/contract.web`): typed registries for extending
// the unified side rail / mobile drawer without duplicating rail code.

import type { Context, KindName, MessageData, ViewId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Links } from "@earendil-works/pi-roam/v1/web";
import type { ComponentType } from "react";
import { railPlugin } from "./plugin.ts";

/** Built-in default mode id: the full workspace/project/session tree. */
export const ALL_RAIL_MODE_ID = "all";

/** Props passed to a registered rail mode view or custom app sidebar view. */
export type RailModeProps = {
	readonly activePath: readonly WorkspaceId[];
	readonly activeWorkspace: WorkspaceId | undefined;
	/** Called when a user clicks an item to navigate (closes mobile drawer). */
	readonly onNavigate?: () => void;
};

/** A top-level mode shown in the rail's segmented mode switcher (e.g. Coordinators | All). */
export type RailModeEntry = {
	/** Unique mode id (e.g. "anw.coordinators.coordinators"). */
	readonly id: string;
	/** Label shown in the segmented mode switcher. */
	readonly label: MessageData;
	/** Sort order in the switcher (lower = left; built-in "All" is 100). */
	readonly order: number;
	/** Optional app ids where this mode is the default until the user explicitly chooses one. */
	readonly defaultForApps?: readonly string[];
	/** Component rendered in the rail body when this mode is active. */
	readonly component: ComponentType<RailModeProps>;
	/** Optional "+ New" action when this mode is active. */
	readonly onNew?: {
		readonly label: MessageData;
		/** Workspace kind to pre-select in AddThing at Pi, or custom callback. */
		readonly workspaceKind?: KindName;
		readonly run?: () => void;
	};
};

/** Registered top-level rail modes, sorted by `order`. */
export const RailModes = railPlugin.registry<readonly RailModeEntry[], readonly RailModeEntry[]>("modes", {
	version: 1,
});

/** Context passed to row customizers and row actions in the unified workspace tree. */
export type RailRowContext = {
	readonly workspace: WorkspaceId;
	readonly workspaceKind: KindName;
	readonly name: string;
	readonly path: readonly WorkspaceId[];
	readonly depth: number;
	readonly open: boolean;
	readonly active: boolean;
	/** Parent workspace kind when this row is nested beneath another workspace row in the tree. */
	readonly parentKind?: KindName;
	/** Parent workspace summary facts from `ChildPresence`, when available. */
	readonly parentSummary?: Readonly<Record<string, unknown>> | null;
	/** This workspace's own summary facts from `ChildPresence`, when present. */
	readonly summary?: Readonly<Record<string, unknown>> | null;
};

/** Menu item shown in a workspace row's overflow menu. */
export type RailRowAction = {
	readonly id: string;
	readonly title: MessageData;
	readonly icon?: ComponentType;
	readonly order: number;
	/** Optional predicate; omitted means every row of the registered kind (or all rows for global actions). */
	readonly appliesTo?: (row: RailRowContext) => boolean;
	readonly run: (row: RailRowContext, ctx: Context, links: Pick<Links, "open">) => Promise<void>;
};

/** Per-workspace-kind customization for rows in the unified workspace tree. */
export type RailRowCustomizer = {
	/** Workspace kind this customizer applies to (e.g. Project.name, CoordinatedWorkspace.name). */
	readonly kind: KindName;
	/** Custom leading icon or avatar component. */
	readonly icon?: ComponentType<{ readonly row: RailRowContext }>;
	/** Optional trailing status mark or metadata component. */
	readonly end?: ComponentType<{ readonly row: RailRowContext }>;
	/** Target app id to open rows of this kind in (fallback after user default & native opensWith). */
	readonly app?: ViewId;
	/**
	 * Whether this workspace's `opensWith` app (or an inherited ancestor app) cascades down onto
	 * direct child rows in the rail tree. Defaults to `true` (e.g. Coordinator threads inherit the
	 * Coordinator app); set `false` for workspace kinds like Desk whose child `SessionWorkspace`s
	 * should resolve to their own default or fallback app (Coding) instead of the parent app.
	 */
	readonly inheritAppToChildren?: boolean;
	/**
	 * Optional custom click handler when opening a row of this kind.
	 * Return `true` to prevent default navigation and handle opening yourself.
	 */
	readonly onOpen?: (row: RailRowContext, links: Pick<Links, "open">) => boolean | undefined;
	/**
	 * Whether untouched rows of this kind auto-expand when they contain the active workspace.
	 * Defaults to `true` (Projects expand to reveal the active session); set `false` for kinds
	 * like Coordinators that should stay collapsed until explicitly opened.
	 */
	readonly autoExpandActive?: boolean;
	/**
	 * Optional function returning direct child workspace IDs to omit from the rail tree beneath
	 * this row (for example, a Coordinator's internal own session). When the active workspace is
	 * one of these hidden children, this parent row is highlighted as active instead.
	 */
	readonly hiddenChildren?: (row: RailRowContext) => readonly WorkspaceId[];
	/** Optional CSS class added to the row container for styling. */
	readonly rowClass?: string;
	/** Extra row menu actions for this workspace kind. */
	readonly actions?: readonly RailRowAction[];
};

/** Registered per-kind row customizers, keyed by workspace kind. */
export const RailRowCustomizers = railPlugin.registry<
	readonly RailRowCustomizer[],
	ReadonlyMap<KindName, RailRowCustomizer>
>("row-customizers", { version: 1 });

/** Global row actions applying across workspace kinds (filtered by `appliesTo`). */
export const RailRowActions = railPlugin.registry<readonly RailRowAction[], readonly RailRowAction[]>("row-actions", {
	version: 1,
});

/** Per-app override: opt out of the global rail or supply a custom sidebar/drawer view. */
export type RailAppOverride =
	| {
			/** App id (e.g. "acme.my-app"). */
			readonly app: string;
			readonly mode: "opt-out";
	  }
	| {
			/** App id (e.g. "acme.my-app"). */
			readonly app: string;
			readonly mode: "custom";
			readonly component: ComponentType<RailModeProps>;
	  };

/** Registered app-level rail overrides, keyed by app id. */
export const RailAppOverrides = railPlugin.registry<readonly RailAppOverride[], ReadonlyMap<string, RailAppOverride>>(
	"app-overrides",
	{ version: 1 },
);

/** Per-app customization for "Open in <App>" in the row menu and default-app opening. */
export type RailAppOpener = {
	/** App id (must match a registered Pi Roam AppView id). */
	readonly app: ViewId;
	/** Return `false` to hide this app from "Open in <App>" for `row`. */
	readonly canOpen?: (row: RailRowContext) => boolean;
	/** Optional custom open handler when this app is used to open `row`. */
	readonly open?: (row: RailRowContext, links: Pick<Links, "open">) => void;
};

/** Registered per-app row openers, keyed by app id. */
export const RailAppOpeners = railPlugin.registry<readonly RailAppOpener[], ReadonlyMap<ViewId, RailAppOpener>>(
	"app-openers",
	{ version: 1 },
);

/** Props passed to a section rendered inside the 52px collapsed desktop rail dock. */
export type RailCollapsedSectionProps = {
	readonly activePath: readonly WorkspaceId[];
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly currentAppId: string | undefined;
};

/** A compact vertical section rendered in the 52px collapsed desktop rail dock. */
export type RailCollapsedSection = {
	/** Unique section id (e.g. "anw.coordinators.dock"). */
	readonly id: string;
	/** Sort order in the collapsed dock (lower = higher; built-in App switcher is 100). */
	readonly order: number;
	/** Component rendered inside the 52px collapsed dock. Return `null` when empty. */
	readonly component: ComponentType<RailCollapsedSectionProps>;
};

/** Registered collapsed-rail dock sections, sorted by `order`. */
export const RailCollapsedSections = railPlugin.registry<
	readonly RailCollapsedSection[],
	readonly RailCollapsedSection[]
>("collapsed-sections", { version: 1 });
