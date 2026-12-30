// Unified workspace/project/session tree for `anw.rail`:
// - Indented project hierarchy with folder icons (FolderOpen when expanded) or custom icons
// - Expand/collapse carets on the right of foldable place names
// - Nested custom rows (e.g. Coordinators) flush-aligned with sibling sessions
// - Persistent 3-state fold state (explicitly collapsed rows stay collapsed)
// - Default app resolution: user default > native workspace opensWith > customizer app > parent opensWith > CodingApp
// - Extensible row menu via kebab (⋯), desktop right-click, and touch long-press with dynamic "Open in <App>" & "Set default app"

import { ContextMenu as BaseContextMenu } from "@base-ui/react/context-menu";
import { Button, Menu as ElanorMenu, IconButton, Input } from "@earendil-works/elanor-react";
import {
	type ArchivedRow,
	type ChildRow,
	type Context,
	type KindName,
	NAME_MAX,
	PI_WORKSPACE,
	Pi,
	type ThingId,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ActionRow,
	Apps,
	AppsIcon,
	ArchiveIcon,
	AutoAwesomeIcon,
	CheckIcon,
	ChevronRightIcon,
	ChoiceRow,
	ConfirmSheet,
	ContextMenu,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	FolderIcon,
	FolderOpenIcon,
	KeepIcon,
	KeepOffIcon,
	KeyboardArrowDownIcon,
	Menu,
	MoreHorizIcon,
	MoveDialog,
	MoveUpIcon,
	OpenInNewIcon,
	type RegisteredApp,
	RowHeading,
	RowList,
	RowSheet,
	SettingsIcon,
	SheetFrame,
	UnarchiveIcon,
	useAction,
	useArchived,
	useKindIcon,
	useLinks,
	useMessages,
	useMessageText,
	useNames,
	useNarrowViewport,
	usePageSlot,
	usePopup,
	useRegistry,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions, CodingRailRows, type RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { ThingPages } from "@earendil-works/pi-roam/v1/web/kit";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type ComponentType,
	type CSSProperties,
	type FormEvent,
	type MouseEvent,
	memo,
	type ReactNode,
	type PointerEvent as ReactPointerEvent,
	type RefObject,
	type TouchEvent,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { CodingSidebarSwitches, type RailThings } from "./coding-slots.ts";
import {
	type RailAppOpener,
	RailAppOpeners,
	type RailRowAction,
	RailRowActions,
	type RailRowContext,
	RailRowCustomizers,
} from "./contract.web.ts";
import { messages } from "./messages.ts";
import { type ManualOrderMap, type RailSortPrefs, reorderSiblings, sortChildRows } from "./rail-sort.ts";
import {
	filterVisibleChildren,
	filterWorkspaceApps,
	isActiveInHiddenChild,
	type RowManagementPermissions,
	resolveArchivedRowPermissions,
	resolveDefaultApp,
	resolveRowManagementPermissions,
	useArchiveOpen,
	useManualOrders,
	usePinnedWorkspaces,
	useRailSort,
	useThingFolds,
	useWorkspaceDefaultApps,
	useWorkspaceFolds,
	type WorkspaceDefaultApps,
	type WorkspaceFolds,
} from "./rail-state.ts";
import { PlaceLevelWithThings, SessionThingsChildren } from "./rail-things-view.tsx";
import { SessionStatusMark } from "./status-mark.tsx";

const ROOT_READ = ["info", "children"] as const;
const CHILDREN_READ = ["children"] as const;
const INFO_READ = ["info"] as const;
const INFO_ACTIVITY_READ = ["info", "activity"] as const;
const EMPTY_SIBLINGS: readonly WorkspaceId[] = [];
const ARCHIVE_SCREEN = { screen: "anw.rail" } as const;
const SETTINGS_FACE = { kind: "settings" } as const;
const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_PX = 10;
const DRAG_THRESHOLD_PX = 6;

type DragPayload = {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly parentId: WorkspaceId;
	readonly siblingIds: readonly WorkspaceId[];
};

type DropTarget = {
	readonly parentId: WorkspaceId;
	readonly targetId: WorkspaceId;
	readonly edge: "before" | "after";
};

type DragController = {
	readonly enabled: boolean;
	readonly draggingId: WorkspaceId | null;
	readonly dropTarget: DropTarget | null;
	readonly suppressClick: RefObject<boolean>;
	readonly start: (payload: DragPayload) => (event: ReactPointerEvent<HTMLElement>) => void;
};

function useManualReorderDrag(
	enabled: boolean,
	onReorder: (parentId: WorkspaceId, orderedIds: readonly WorkspaceId[]) => void,
): { readonly controller: DragController; readonly ghost: ReactNode } {
	const [drag, setDrag] = useState<{ readonly payload: DragPayload; readonly x: number; readonly y: number } | null>(
		null,
	);
	const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
	const suppressClick = useRef(false);
	const onReorderRef = useRef(onReorder);
	onReorderRef.current = onReorder;
	const activeCleanupRef = useRef<(() => void) | null>(null);

	useEffect(() => () => activeCleanupRef.current?.(), []);

	const start = useCallback(
		(payload: DragPayload) => (down: ReactPointerEvent<HTMLElement>) => {
			if (!enabled) return;
			if (down.button !== 0 || down.pointerType === "touch") return;
			const targetEl = down.target as HTMLElement | null;
			if (targetEl?.closest("button, [data-anw-rail-more], .anw-rail-fold")) return;

			activeCleanupRef.current?.();
			suppressClick.current = false;
			const origin = { x: down.clientX, y: down.clientY };
			let started = false;
			let rafId: number | undefined;
			let latestX = origin.x;
			let latestY = origin.y;

			const findDropTarget = (x: number, y: number): DropTarget | null => {
				const element = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-rail-item]");
				if (!element) return null;
				const targetParent = element.dataset.railParent as WorkspaceId | undefined;
				const targetId = element.dataset.railItem as WorkspaceId | undefined;
				if (!targetParent || !targetId) return null;
				if (targetParent !== payload.parentId || targetId === payload.workspace) return null;
				const rect = element.getBoundingClientRect();
				const edge: "before" | "after" = y < rect.top + rect.height / 2 ? "before" : "after";
				return { parentId: targetParent, targetId, edge };
			};

			const finish = () => {
				if (rafId !== undefined) {
					cancelAnimationFrame(rafId);
					rafId = undefined;
				}
				window.removeEventListener("pointermove", move);
				window.removeEventListener("pointerup", up);
				window.removeEventListener("pointercancel", finish);
				window.removeEventListener("keydown", onKeyDown);
				if (activeCleanupRef.current === finish) activeCleanupRef.current = null;
				setDrag(null);
				setDropTarget(null);
			};

			const move = (event: PointerEvent) => {
				latestX = event.clientX;
				latestY = event.clientY;
				if (!started && Math.hypot(latestX - origin.x, latestY - origin.y) < DRAG_THRESHOLD_PX) {
					return;
				}
				started = true;
				if (rafId !== undefined) return;
				rafId = requestAnimationFrame(() => {
					rafId = undefined;
					setDrag({ payload, x: latestX, y: latestY });
					const nextTarget = findDropTarget(latestX, latestY);
					setDropTarget((prev) => {
						if (prev === null && nextTarget === null) return prev;
						if (
							prev !== null &&
							nextTarget !== null &&
							prev.parentId === nextTarget.parentId &&
							prev.targetId === nextTarget.targetId &&
							prev.edge === nextTarget.edge
						) {
							return prev;
						}
						return nextTarget;
					});
				});
			};

			const up = (event: PointerEvent) => {
				if (started) {
					suppressClick.current = true;
					// Clear suppressClick after the click event loop tick in case pointerup occurred off-link.
					setTimeout(() => {
						suppressClick.current = false;
					}, 0);
					const target = findDropTarget(event.clientX, event.clientY);
					if (target !== null) {
						const next = reorderSiblings(payload.siblingIds, payload.workspace, target.targetId, target.edge);
						if (next !== null) onReorderRef.current(payload.parentId, next);
					}
				}
				finish();
			};

			const onKeyDown = (event: KeyboardEvent) => {
				if (event.key === "Escape") finish();
			};

			activeCleanupRef.current = finish;
			window.addEventListener("pointermove", move);
			window.addEventListener("pointerup", up);
			window.addEventListener("pointercancel", finish);
			window.addEventListener("keydown", onKeyDown);
		},
		[enabled],
	);

	const controller: DragController = useMemo(
		() => ({
			enabled,
			draggingId: drag?.payload.workspace ?? null,
			dropTarget,
			suppressClick,
			start,
		}),
		[enabled, drag?.payload.workspace, dropTarget, start],
	);

	const ghost =
		drag !== null && typeof document !== "undefined"
			? createPortal(
					<div aria-hidden className="anw-rail-drag-ghost" style={{ left: drag.x + 12, top: drag.y + 8 }}>
						{drag.payload.name}
					</div>,
					document.body,
				)
			: null;

	return { controller, ghost };
}

function DragGripIcon() {
	return (
		<svg aria-hidden="true" fill="currentColor" height="12" viewBox="0 0 12 12" width="12">
			<title>Drag to reorder</title>
			<circle cx="4" cy="2.5" r="1" />
			<circle cx="8" cy="2.5" r="1" />
			<circle cx="4" cy="6" r="1" />
			<circle cx="8" cy="6" r="1" />
			<circle cx="4" cy="9.5" r="1" />
			<circle cx="8" cy="9.5" r="1" />
		</svg>
	);
}

export function AllWorkspacesTree({
	root = PI_WORKSPACE,
	activeWorkspace,
	activeThing,
	activePath,
	inCoding = false,
	onNavigate,
}: {
	readonly root?: WorkspaceId;
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activeThing?: ThingId;
	readonly activePath: readonly WorkspaceId[];
	readonly inCoding?: boolean;
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const hold = useWorkspace(root, ROOT_READ);
	const [switches] = usePageSlot(CodingSidebarSwitches);
	const thingsShown = switches.things;
	const thingPages = useRegistry(ThingPages);
	const hasViews = useCallback((kind: KindName) => (thingPages?.get(kind)?.value.views.length ?? 0) > 0, [thingPages]);
	const { folds, setFold } = useWorkspaceFolds();
	const { thingFolds, setThingFold } = useThingFolds();
	const { pinnedIds, togglePin, unpin } = usePinnedWorkspaces();
	const pinnedSet = useMemo(() => new Set<WorkspaceId>(pinnedIds), [pinnedIds]);
	const { defaults, setDefaultApp } = useWorkspaceDefaultApps();
	const { sort } = useRailSort();
	const { orders: manualOrders, setParentOrder } = useManualOrders();
	const { controller: drag, ghost } = useManualReorderDrag(sort.field === "manual", setParentOrder);
	const activeAncestors = useMemo(
		() => new Set<string>(activePath.length > 1 ? activePath.slice(0, -1) : []),
		[activePath],
	);

	const rootId = hold.kind === "ready" ? hold.held.data.info.workspace : undefined;
	const rootRows = hold.kind === "ready" ? hold.held.data.children.rows : undefined;
	const sortedRootRows = useMemo(
		() => (rootRows && rootId ? sortChildRows(rootRows, sort, manualOrders[rootId]) : []),
		[rootRows, rootId, sort, manualOrders],
	);
	const rootSiblingIds = useMemo(() => sortedRootRows.map((row) => row.workspace), [sortedRootRows]);

	if (hold.kind !== "ready" || rootId === undefined) return null;

	const rootInfo = hold.held.data.info;
	const rootOpensWith = rootInfo.opensWith?.kind === "app" ? rootInfo.opensWith.app : undefined;

	const rootChildren = sortedRootRows.map((row) => (
		<TreeNode
			activeAncestors={activeAncestors}
			activePath={activePath}
			activeThing={activeThing}
			activeWorkspace={activeWorkspace}
			defaultApps={defaults}
			depth={0}
			drag={drag}
			folds={folds}
			hasViews={hasViews}
			inCoding={inCoding}
			key={row.workspace}
			manualOrders={manualOrders}
			onNavigate={onNavigate}
			onSetDefaultApp={setDefaultApp}
			onSetFold={setFold}
			onSetThingFold={setThingFold}
			onTogglePin={togglePin}
			onUnpin={unpin}
			parentId={rootId}
			parentKind={rootInfo.kind}
			parentOpensWith={rootOpensWith}
			parentSummary={null}
			path={[rootId, row.workspace]}
			pinnedSet={pinnedSet}
			root={rootId}
			row={row}
			siblingIds={rootSiblingIds}
			sort={sort}
			thingFolds={thingFolds}
			thingsShown={thingsShown}
		/>
	));

	return (
		<>
			{pinnedIds.length > 0 ? (
				<section aria-label={t("pinned")} className="anw-rail-pinned" data-anw-rail-pinned-section="">
					<div className="anw-rail-section-label" data-anw-rail-pinned-label="">
						{t("pinned")}
					</div>
					<ul className="anw-rail-tree anw-rail-pinned-list" data-anw-rail-pinned="">
						{pinnedIds.map((pinnedId) => (
							<PinnedWorkspaceNode
								activeAncestors={activeAncestors}
								activePath={activePath}
								activeThing={activeThing}
								activeWorkspace={activeWorkspace}
								defaultApps={defaults}
								drag={drag}
								folds={folds}
								hasViews={hasViews}
								inCoding={inCoding}
								key={pinnedId}
								manualOrders={manualOrders}
								onNavigate={onNavigate}
								onSetDefaultApp={setDefaultApp}
								onSetFold={setFold}
								onSetThingFold={setThingFold}
								onTogglePin={togglePin}
								onUnpin={unpin}
								pinnedSet={pinnedSet}
								root={rootId}
								rootKind={rootInfo.kind}
								rootOpensWith={rootOpensWith}
								sort={sort}
								thingFolds={thingFolds}
								thingsShown={thingsShown}
								workspace={pinnedId}
							/>
						))}
					</ul>
				</section>
			) : null}
			<ul
				className="anw-rail-tree"
				data-anw-rail-tree=""
				data-dragging={drag.draggingId !== null ? "true" : undefined}
			>
				{thingsShown !== "none" && rootInfo.present ? (
					<PlaceLevelWithThings
						activeThing={activeThing}
						activeWorkspace={activeWorkspace}
						depth={0}
						hasViews={hasViews}
						hasWorkspaceChildren={sortedRootRows.length > 0}
						inCoding={inCoding}
						isRoot
						mode={thingsShown}
						onNavigate={onNavigate}
						onSetThingFold={setThingFold}
						path={[rootId]}
						thingFolds={thingFolds}
						workspace={rootId}
					>
						{rootChildren}
					</PlaceLevelWithThings>
				) : (
					rootChildren
				)}
			</ul>
			{ghost}
		</>
	);
}

function PinnedWorkspaceNode({
	workspace,
	root,
	rootKind,
	rootOpensWith,
	activeWorkspace,
	activeThing,
	activePath,
	activeAncestors,
	folds,
	thingFolds,
	thingsShown,
	hasViews,
	pinnedSet,
	defaultApps,
	sort,
	manualOrders,
	drag,
	inCoding,
	onSetFold,
	onSetThingFold,
	onTogglePin,
	onUnpin,
	onSetDefaultApp,
	onNavigate,
}: {
	readonly workspace: WorkspaceId;
	readonly root: WorkspaceId;
	readonly rootKind: KindName;
	readonly rootOpensWith: ViewId | undefined;
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activeThing: ThingId | undefined;
	readonly activePath: readonly WorkspaceId[];
	readonly activeAncestors: ReadonlySet<string>;
	readonly folds: WorkspaceFolds;
	readonly thingFolds: WorkspaceFolds;
	readonly thingsShown: RailThings;
	readonly hasViews: (kind: KindName) => boolean;
	readonly pinnedSet: ReadonlySet<WorkspaceId>;
	readonly defaultApps: WorkspaceDefaultApps;
	readonly sort: RailSortPrefs;
	readonly manualOrders: ManualOrderMap;
	readonly drag: DragController;
	readonly inCoding: boolean;
	readonly onSetFold: (workspace: WorkspaceId, open: boolean) => void;
	readonly onSetThingFold: (key: string, open: boolean) => void;
	readonly onTogglePin: (workspace: WorkspaceId) => void;
	readonly onUnpin: (workspace: WorkspaceId) => void;
	readonly onSetDefaultApp: (workspace: WorkspaceId, app: ViewId | null) => void;
	readonly onNavigate?: () => void;
}) {
	const hold = useWorkspace(workspace, INFO_ACTIVITY_READ);
	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	const activity = hold.kind === "ready" ? hold.held.data.activity : undefined;

	const row = useMemo((): ChildRow | undefined => {
		if (!info?.present || activity === undefined) return undefined;
		return {
			workspace: info.workspace,
			kind: info.kind,
			name: info.name,
			leaf: info.kind === SessionWorkspace.name,
			presence: {
				kind: "present",
				touchedAt: activity.touchedAt,
				attention: activity.attention,
				summary: activity.summary,
				access: { private: info.private, count: 0, elevated: 0 },
				marks: {},
			},
		};
	}, [info, activity]);

	const path = useMemo((): readonly WorkspaceId[] => {
		if (!info) return [root, workspace];
		return info.parent !== null ? [info.parent, info.workspace] : [root, info.workspace];
	}, [info, root, workspace]);

	if (row === undefined || !info?.present) return null;

	return (
		<TreeNode
			activeAncestors={activeAncestors}
			activePath={activePath}
			activeThing={activeThing}
			activeWorkspace={activeWorkspace}
			defaultApps={defaultApps}
			depth={0}
			drag={drag}
			folds={folds}
			hasViews={hasViews}
			inCoding={inCoding}
			inPinnedSection
			manualOrders={manualOrders}
			onNavigate={onNavigate}
			onSetDefaultApp={onSetDefaultApp}
			onSetFold={onSetFold}
			onSetThingFold={onSetThingFold}
			onTogglePin={onTogglePin}
			onUnpin={onUnpin}
			parentId={info.parent ?? root}
			parentKind={rootKind}
			parentOpensWith={rootOpensWith}
			parentSummary={null}
			path={path}
			pinnedSet={pinnedSet}
			root={root}
			row={row}
			siblingIds={EMPTY_SIBLINGS}
			sort={sort}
			thingFolds={thingFolds}
			thingsShown={thingsShown}
		/>
	);
}

function TreeChildren({
	workspace,
	root,
	depth,
	path,
	parentKind,
	parentOpensWith,
	parentSummary,
	hiddenChildIds,
	activeWorkspace,
	activeThing,
	activePath,
	activeAncestors,
	folds,
	thingFolds,
	thingsShown,
	hasViews,
	pinnedSet,
	defaultApps,
	sort,
	manualOrders,
	drag,
	inCoding,
	onSetFold,
	onSetThingFold,
	onTogglePin,
	onUnpin,
	onSetDefaultApp,
	onNavigate,
}: {
	readonly workspace: WorkspaceId;
	readonly root: WorkspaceId;
	readonly depth: number;
	readonly path: readonly WorkspaceId[];
	readonly parentKind: KindName;
	readonly parentOpensWith: ViewId | undefined;
	readonly parentSummary: Readonly<Record<string, unknown>> | null;
	readonly hiddenChildIds: ReadonlySet<WorkspaceId> | undefined;
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activeThing: ThingId | undefined;
	readonly activePath: readonly WorkspaceId[];
	readonly activeAncestors: ReadonlySet<string>;
	readonly folds: WorkspaceFolds;
	readonly thingFolds: WorkspaceFolds;
	readonly thingsShown: RailThings;
	readonly hasViews: (kind: KindName) => boolean;
	readonly pinnedSet: ReadonlySet<WorkspaceId>;
	readonly defaultApps: WorkspaceDefaultApps;
	readonly sort: RailSortPrefs;
	readonly manualOrders: ManualOrderMap;
	readonly drag: DragController;
	readonly inCoding: boolean;
	readonly onSetFold: (workspace: WorkspaceId, open: boolean) => void;
	readonly onSetThingFold: (key: string, open: boolean) => void;
	readonly onTogglePin: (workspace: WorkspaceId) => void;
	readonly onUnpin: (workspace: WorkspaceId) => void;
	readonly onSetDefaultApp: (workspace: WorkspaceId, app: ViewId | null) => void;
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const hold = useWorkspace(workspace, CHILDREN_READ);
	const rawRows = hold.kind === "ready" ? hold.held.data.children.rows : undefined;
	const rows = useMemo(() => {
		if (!rawRows) return [];
		const visible = filterVisibleChildren(rawRows, hiddenChildIds);
		return sortChildRows(visible, sort, manualOrders[workspace]);
	}, [rawRows, hiddenChildIds, sort, manualOrders, workspace]);
	const siblingIds = useMemo(() => rows.map((row) => row.workspace), [rows]);

	if (hold.kind !== "ready") return null;

	const childNodes = rows.map((row) => (
		<TreeNode
			activeAncestors={activeAncestors}
			activePath={activePath}
			activeThing={activeThing}
			activeWorkspace={activeWorkspace}
			defaultApps={defaultApps}
			depth={depth}
			drag={drag}
			folds={folds}
			hasViews={hasViews}
			inCoding={inCoding}
			key={row.workspace}
			manualOrders={manualOrders}
			onNavigate={onNavigate}
			onSetDefaultApp={onSetDefaultApp}
			onSetFold={onSetFold}
			onSetThingFold={onSetThingFold}
			onTogglePin={onTogglePin}
			onUnpin={onUnpin}
			parentId={workspace}
			parentKind={parentKind}
			parentOpensWith={parentOpensWith}
			parentSummary={parentSummary}
			path={[...path, row.workspace]}
			pinnedSet={pinnedSet}
			root={root}
			row={row}
			siblingIds={siblingIds}
			sort={sort}
			thingFolds={thingFolds}
			thingsShown={thingsShown}
		/>
	));

	if (thingsShown !== "none") {
		return (
			<PlaceLevelWithThings
				activeThing={activeThing}
				activeWorkspace={activeWorkspace}
				depth={depth}
				hasViews={hasViews}
				hasWorkspaceChildren={rows.length > 0}
				inCoding={inCoding}
				isRoot={false}
				mode={thingsShown}
				onNavigate={onNavigate}
				onSetThingFold={onSetThingFold}
				path={path}
				thingFolds={thingFolds}
				workspace={workspace}
			>
				{childNodes}
			</PlaceLevelWithThings>
		);
	}

	if (rows.length === 0) {
		return (
			<li className="anw-rail-quiet" style={{ "--rail-depth": depth } as CSSProperties}>
				{t("emptyPlace")}
			</li>
		);
	}
	return <>{childNodes}</>;
}

type ResolvedAction = {
	readonly id: string;
	readonly title: string;
	readonly icon?: ComponentType;
	readonly order: number;
	readonly run: () => Promise<void>;
};

type RowDialog = { readonly kind: "rename" } | { readonly kind: "move" } | { readonly kind: "delete" };

function TreeNode({
	row,
	root,
	parentId,
	siblingIds,
	depth,
	path,
	parentKind,
	parentOpensWith,
	parentSummary,
	activeWorkspace,
	activeThing,
	activePath,
	activeAncestors,
	folds,
	thingFolds,
	thingsShown,
	hasViews,
	pinnedSet,
	defaultApps,
	sort,
	manualOrders,
	drag,
	inCoding,
	inPinnedSection = false,
	onSetFold,
	onSetThingFold,
	onTogglePin,
	onUnpin,
	onSetDefaultApp,
	onNavigate,
}: {
	readonly row: ChildRow;
	readonly root: WorkspaceId;
	readonly parentId: WorkspaceId;
	readonly siblingIds: readonly WorkspaceId[];
	readonly depth: number;
	readonly path: readonly WorkspaceId[];
	readonly parentKind: KindName;
	readonly parentOpensWith: ViewId | undefined;
	readonly parentSummary: Readonly<Record<string, unknown>> | null;
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activeThing: ThingId | undefined;
	readonly activePath: readonly WorkspaceId[];
	readonly activeAncestors: ReadonlySet<string>;
	readonly folds: WorkspaceFolds;
	readonly thingFolds: WorkspaceFolds;
	readonly thingsShown: RailThings;
	readonly hasViews: (kind: KindName) => boolean;
	readonly pinnedSet: ReadonlySet<WorkspaceId>;
	readonly defaultApps: WorkspaceDefaultApps;
	readonly sort: RailSortPrefs;
	readonly manualOrders: ManualOrderMap;
	readonly drag: DragController;
	readonly inCoding: boolean;
	readonly inPinnedSection?: boolean;
	readonly onSetFold: (workspace: WorkspaceId, open: boolean) => void;
	readonly onSetThingFold: (key: string, open: boolean) => void;
	readonly onTogglePin: (workspace: WorkspaceId) => void;
	readonly onUnpin: (workspace: WorkspaceId) => void;
	readonly onSetDefaultApp: (workspace: WorkspaceId, app: ViewId | null) => void;
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const appsRegistry = useRegistry(Apps);
	const appOpeners = useRegistry(RailAppOpeners);
	const customizers = useRegistry(RailRowCustomizers);
	const globalActions = useRegistry(RailRowActions);
	const codingRows = useRegistry(CodingRailRows);
	const codingActions = useRegistry(CodingRailActions);
	const iconOf = useKindIcon();
	const names = useNames();
	const narrow = useNarrowViewport();

	const menuPopup = usePopup();
	const contextPopup = usePopup();
	const [sheetOpen, setSheetOpen] = useState(false);
	const [activeDialog, setActiveDialog] = useState<RowDialog | undefined>(undefined);

	const isPresent = row.presence.kind === "present";
	const isRoot = row.workspace === root;
	const parentWorkspace = !isRoot ? path.at(-2) : undefined;
	const menuHeld = menuPopup.open || contextPopup.open || sheetOpen || activeDialog !== undefined;

	const summary = row.presence.kind === "present" ? row.presence.summary : null;
	const ownHold = useWorkspace(isPresent ? row.workspace : undefined, INFO_READ);
	const parentHold = useWorkspace(
		menuHeld && isPresent && parentWorkspace !== undefined ? parentWorkspace : undefined,
		INFO_READ,
	);
	const ownOpensWith = ownHold.kind === "ready" ? ownHold.held.data.info.opensWith : undefined;
	const ownCan = ownHold.kind === "ready" ? ownHold.held.can : undefined;
	const parentCan = parentHold.kind === "ready" ? parentHold.held.can : undefined;

	const permissions = resolveRowManagementPermissions({
		isPresent,
		isRoot,
		isPiKind: row.kind === Pi.name,
		hasParent: parentWorkspace !== undefined,
		ownCanRename: ownCan?.rename !== undefined,
		ownCanShare: ownCan?.share !== undefined,
		parentCanMove: parentCan?.move !== undefined,
	});

	// Close an open management dialog if the user's permission is revoked while it is open.
	useEffect(() => {
		if (activeDialog === undefined) return;
		if (activeDialog.kind === "rename" && ownHold.kind === "ready" && !permissions.canRename) {
			setActiveDialog(undefined);
		} else if (
			activeDialog.kind === "move" &&
			ownHold.kind === "ready" &&
			parentHold.kind === "ready" &&
			!permissions.canMove
		) {
			setActiveDialog(undefined);
		} else if (activeDialog.kind === "delete" && parentHold.kind === "ready" && !permissions.canDelete) {
			setActiveDialog(undefined);
		}
	}, [activeDialog, ownHold.kind, parentHold.kind, permissions.canRename, permissions.canMove, permissions.canDelete]);

	const leaveIfActive = () => {
		if (parentWorkspace === undefined) return;
		if (activeWorkspace !== row.workspace && !activePath.includes(row.workspace)) return;
		onNavigate?.();
		links.replace({ kind: "workspace", workspace: parentWorkspace });
	};

	const renameWorkspace =
		permissions.canRename && ownCan?.rename !== undefined
			? async (name: string, ctx: Context) => {
					await ownCan.rename!.setName({ name }, ctx);
				}
			: undefined;

	const archiveWorkspace =
		permissions.canArchive && parentCan?.move !== undefined
			? async (ctx: Context) => {
					leaveIfActive();
					await parentCan.move!.archiveWorkspace({ workspace: row.workspace, archived: true }, ctx);
					onUnpin(row.workspace);
				}
			: undefined;

	const deleteWorkspace =
		permissions.canDelete && parentCan?.move !== undefined
			? async (ctx: Context) => {
					leaveIfActive();
					await parentCan.move!.removeWorkspace({ workspace: row.workspace }, ctx);
					onUnpin(row.workspace);
				}
			: undefined;

	const isSession = row.kind === SessionWorkspace.name;
	const customizer = customizers?.get(row.kind);
	const codingRow = codingRows?.get(row.kind);
	const foldable = !inPinnedSection && isPresent && (!isSession || thingsShown === "all");

	const hiddenChildIds = useMemo(() => {
		if (!customizer?.hiddenChildren) return undefined;
		const ids = customizer.hiddenChildren({
			workspace: row.workspace,
			workspaceKind: row.kind,
			name: row.name,
			path,
			depth,
			open: false,
			active: activeWorkspace === row.workspace,
			parentKind,
			parentSummary,
			summary,
		});
		return ids.length > 0 ? new Set<WorkspaceId>(ids) : undefined;
	}, [
		customizer,
		row.workspace,
		row.kind,
		row.name,
		path,
		depth,
		activeWorkspace,
		parentKind,
		parentSummary,
		summary,
	]);

	// Respect explicit user fold first; otherwise expand only if kind allows auto-expanding active ancestors
	// and the active workspace isn't a hidden child of this row.
	const activeInHiddenChild = isActiveInHiddenChild(hiddenChildIds, activeWorkspace, activePath);
	const autoExpand = customizer?.autoExpandActive ?? true;
	const explicit = folds[row.workspace];
	const isOpen =
		foldable &&
		(explicit !== undefined ? explicit : autoExpand && activeAncestors.has(row.workspace) && !activeInHiddenChild);
	const active = (activeThing === undefined && activeWorkspace === row.workspace) || activeInHiddenChild;

	const rowContext: RailRowContext = useMemo(
		() => ({
			workspace: row.workspace,
			workspaceKind: row.kind,
			name: row.name,
			path,
			depth,
			open: isOpen,
			active,
			parentKind,
			parentSummary,
			summary,
		}),
		[row.workspace, row.kind, row.name, path, depth, isOpen, active, parentKind, parentSummary, summary],
	);

	const codingRailRow: RailRow = useMemo(
		() => ({
			kind: "workspace",
			workspace: row.workspace,
			workspaceKind: row.kind,
			name: row.name,
			path,
			presence: row.presence,
			access: row.presence.kind === "present" ? row.presence.access : undefined,
		}),
		[row, path],
	);

	const installedAppIds = useMemo(
		() => (appsRegistry === undefined ? undefined : new Set(appsRegistry.byId.keys())),
		[appsRegistry],
	);

	const userDefaultApp = defaultApps[row.workspace];
	const defaultApp = resolveDefaultApp({
		userDefault: userDefaultApp,
		ownOpensWith,
		customizerApp: customizer?.app,
		parentOpensWith,
		installedAppIds,
		fallbackApp: CodingApp,
	});
	const childInheritedOpensWith: ViewId | undefined =
		ownOpensWith?.kind === "app" ? ownOpensWith.app : parentOpensWith;

	const href = links.href({ kind: "workspace", workspace: row.workspace }, { kind: "app", app: defaultApp });

	// Long-press on touch opens the row menu cleanly without triggering navigation.
	const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const longPressOrigin = useRef<{ x: number; y: number } | null>(null);
	const longPressFired = useRef(false);

	const clearLongPress = useCallback(() => {
		if (longPressTimer.current !== null) {
			clearTimeout(longPressTimer.current);
			longPressTimer.current = null;
		}
		longPressOrigin.current = null;
	}, []);
	useEffect(() => clearLongPress, [clearLongPress]);

	const onTouchStart = (event: TouchEvent<HTMLElement>) => {
		if (event.touches.length !== 1) return;
		const touch = event.touches[0]!;
		longPressFired.current = false;
		longPressOrigin.current = { x: touch.clientX, y: touch.clientY };
		longPressTimer.current = setTimeout(() => {
			longPressTimer.current = null;
			longPressFired.current = true;
			if (narrow) {
				setSheetOpen(true);
			} else {
				menuPopup.onOpenChange(true);
			}
		}, LONG_PRESS_MS);
	};

	const onTouchMove = (event: TouchEvent<HTMLElement>) => {
		const origin = longPressOrigin.current;
		if (!origin || event.touches.length !== 1) return;
		const touch = event.touches[0]!;
		if (
			Math.abs(touch.clientX - origin.x) > LONG_PRESS_MOVE_PX ||
			Math.abs(touch.clientY - origin.y) > LONG_PRESS_MOVE_PX
		) {
			clearLongPress();
		}
	};

	const onLinkClick = (event: MouseEvent<HTMLAnchorElement>) => {
		if (drag.suppressClick.current) {
			drag.suppressClick.current = false;
			event.preventDefault();
			return;
		}
		if (longPressFired.current) {
			longPressFired.current = false;
			event.preventDefault();
			return;
		}
		const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0;
		if (!modified) {
			if (customizer?.onOpen?.(rowContext, links) === true) {
				event.preventDefault();
				onNavigate?.();
				return;
			}
			const defaultOpener = appOpeners?.get(defaultApp);
			if (defaultOpener?.open) {
				event.preventDefault();
				onNavigate?.();
				defaultOpener.open(rowContext, links);
				return;
			}
		}
		onNavigate?.();
	};

	const status =
		isSession && row.presence.kind === "present"
			? row.presence.attention === "working"
				? ("working" as const)
				: row.presence.attention === "failed"
					? ("failed" as const)
					: row.presence.attention === "needs-you"
						? ("unread" as const)
						: undefined
			: undefined;

	const CustomIcon = customizer?.icon;
	const CodingFallbackIcon = !CustomIcon && !isSession ? codingRow?.icon : undefined;
	const BaseKindIcon = !CustomIcon && !CodingFallbackIcon && !isSession ? iconOf(row.kind) : undefined;
	const ResolvedKindIcon = BaseKindIcon === FolderIcon && isOpen ? FolderOpenIcon : BaseKindIcon;
	const CustomEnd = customizer?.end;

	const rowClasses = ["anw-rail-row", customizer?.rowClass].filter(Boolean).join(" ");

	const listedApps = useMemo((): readonly RegisteredApp[] => {
		if (!appsRegistry) return [];
		const registered = Array.from(appsRegistry.byId.values(), ({ value }) => value);
		return filterWorkspaceApps(registered, appOpeners, rowContext);
	}, [appsRegistry, appOpeners, rowContext]);

	const canPin = isPresent && !isRoot;
	const isPinned = pinnedSet.has(row.workspace);

	const menuProps = {
		rowContext,
		codingRailRow,
		customizerActions: customizer?.actions,
		globalActions,
		codingRowActions: codingRow?.actions,
		codingActions,
		listedApps,
		appOpeners,
		defaultApp,
		userDefaultApp,
		onSetDefaultApp: (app: ViewId | null) => onSetDefaultApp(row.workspace, app),
		onNavigate,
		canPin,
		isPinned,
		onTogglePin: () => onTogglePin(row.workspace),
		permissions,
		onRename: renameWorkspace,
		onArchive: archiveWorkspace,
		onOpenDialog: setActiveDialog,
	};

	const kindTitle = names.kind(row.kind);
	const FallbackKindIcon = iconOf(row.kind) ?? FolderIcon;
	const SheetRowIcon: ComponentType = CustomIcon
		? () => <CustomIcon row={rowContext} />
		: CodingFallbackIcon
			? () => <CodingFallbackIcon row={codingRailRow} />
			: (ResolvedKindIcon ?? FallbackKindIcon);

	const manualSortable = !inPinnedSection && drag.enabled && siblingIds.length > 1;
	const isDraggingRow = drag.draggingId === row.workspace;
	const dropEdge =
		drag.dropTarget !== null && drag.dropTarget.parentId === parentId && drag.dropTarget.targetId === row.workspace
			? drag.dropTarget.edge
			: undefined;
	const onRowPointerDown = manualSortable
		? drag.start({ workspace: row.workspace, name: row.name, parentId, siblingIds })
		: undefined;

	const rowInner = (
		<>
			{manualSortable ? (
				<span aria-hidden className="anw-rail-drag-grip" title={t("dragToReorder")}>
					<DragGripIcon />
				</span>
			) : null}
			<a
				aria-current={active ? "page" : undefined}
				className="anw-rail-link"
				data-active={active ? "" : undefined}
				data-coding-row={row.workspace}
				draggable={manualSortable ? false : undefined}
				href={href}
				onClick={onLinkClick}
			>
				{CustomIcon ? (
					<span className="anw-rail-icon">
						<CustomIcon row={rowContext} />
					</span>
				) : CodingFallbackIcon ? (
					<span className="anw-rail-icon">
						<CodingFallbackIcon row={codingRailRow} />
					</span>
				) : ResolvedKindIcon ? (
					<span className="anw-rail-icon">
						<ResolvedKindIcon />
					</span>
				) : null}
				<span className="anw-rail-name">{row.name}</span>
			</a>
			{foldable ? (
				<button
					aria-expanded={isOpen}
					aria-label={row.name}
					className="anw-rail-fold"
					onClick={(event) => {
						event.stopPropagation();
						onSetFold(row.workspace, !isOpen);
					}}
					type="button"
				>
					<KeyboardArrowDownIcon />
				</button>
			) : null}
			<span className="anw-rail-end">
				{CustomEnd ? <CustomEnd row={rowContext} /> : status ? <SessionStatusMark status={status} /> : null}
				{narrow ? (
					<IconButton
						aria-label={t("rowActions", rowContext.name)}
						className="anw-rail-more"
						data-anw-rail-more=""
						density="compact"
						hierarchy="tertiary"
						onClick={(event) => {
							event.stopPropagation();
							setSheetOpen(true);
						}}
					>
						<MoreHorizIcon />
					</IconButton>
				) : (
					<Menu.Root popup={menuPopup}>
						<Menu.Trigger
							render={
								<IconButton
									aria-label={t("rowActions", rowContext.name)}
									className="anw-rail-more"
									data-anw-rail-more=""
									density="compact"
									hierarchy="tertiary"
									onClick={(event) => event.stopPropagation()}
								/>
							}
						>
							<MoreHorizIcon />
						</Menu.Trigger>
						<Menu.Portal>
							<Menu.Positioner align="end" sideOffset={4}>
								<Menu.Popup className="anw-rail-menu">
									<RowMenuContent
										{...menuProps}
										onCloseMenu={() => menuPopup.onOpenChange(false)}
										parts={Menu}
									/>
								</Menu.Popup>
							</Menu.Positioner>
						</Menu.Portal>
					</Menu.Root>
				)}
			</span>
		</>
	);

	return (
		<li>
			{narrow ? (
				<>
					<div
						className={rowClasses}
						data-active={active ? "true" : undefined}
						data-anw-rail-kind={row.kind}
						data-dragging={isDraggingRow ? "true" : undefined}
						data-drop-edge={dropEdge}
						data-foldable={foldable ? "true" : undefined}
						data-manual-sortable={manualSortable ? "true" : undefined}
						data-rail-item={row.workspace}
						data-rail-parent={parentId}
						onPointerDown={onRowPointerDown}
						onTouchCancel={clearLongPress}
						onTouchEnd={clearLongPress}
						onTouchMove={onTouchMove}
						onTouchStart={onTouchStart}
						style={{ "--rail-depth": depth } as CSSProperties}
					>
						{rowInner}
					</div>
					{sheetOpen ? (
						<RowMenuSheet
							{...menuProps}
							Icon={SheetRowIcon}
							line={kindTitle === row.name ? null : kindTitle}
							onClose={() => setSheetOpen(false)}
						/>
					) : null}
				</>
			) : (
				<ContextMenu.Root popup={contextPopup}>
					<ContextMenu.Trigger
						render={
							<div
								className={rowClasses}
								data-active={active ? "true" : undefined}
								data-anw-rail-kind={row.kind}
								data-dragging={isDraggingRow ? "true" : undefined}
								data-drop-edge={dropEdge}
								data-foldable={foldable ? "true" : undefined}
								data-manual-sortable={manualSortable ? "true" : undefined}
								data-rail-item={row.workspace}
								data-rail-parent={parentId}
								onPointerDown={onRowPointerDown}
								onTouchCancel={clearLongPress}
								onTouchEnd={clearLongPress}
								onTouchMove={onTouchMove}
								onTouchStart={onTouchStart}
								style={{ "--rail-depth": depth } as CSSProperties}
							/>
						}
					>
						{rowInner}
					</ContextMenu.Trigger>
					<ContextMenu.Portal>
						<ContextMenu.Positioner>
							<ContextMenu.Popup className="anw-rail-menu">
								<RowMenuContent
									{...menuProps}
									onCloseMenu={() => contextPopup.onOpenChange(false)}
									parts={ContextMenu}
								/>
							</ContextMenu.Popup>
						</ContextMenu.Positioner>
					</ContextMenu.Portal>
				</ContextMenu.Root>
			)}
			{activeDialog?.kind === "rename" && renameWorkspace !== undefined ? (
				<RenameWorkspaceDialog
					initialName={row.name}
					onClose={() => setActiveDialog(undefined)}
					onRename={renameWorkspace}
				/>
			) : null}
			{activeDialog?.kind === "move" && parentWorkspace !== undefined ? (
				<MoveDialog
					kind={row.kind}
					moving="workspace"
					onClose={() => setActiveDialog(undefined)}
					parent={parentWorkspace}
					workspace={row.workspace}
				/>
			) : null}
			{activeDialog?.kind === "delete" && deleteWorkspace !== undefined ? (
				<ConfirmSheet
					act={t("deleteConfirm")}
					onClose={() => setActiveDialog(undefined)}
					onConfirm={deleteWorkspace}
					text={t("deleteWorkspaceWarning")}
					title={t("deleteTitle", row.name)}
				/>
			) : null}
			{isOpen ? (
				<ul className="anw-rail-tree">
					{isSession ? (
						<SessionThingsChildren
							activeThing={activeThing}
							activeWorkspace={activeWorkspace}
							depth={depth + 1}
							hasViews={hasViews}
							inCoding={inCoding}
							onNavigate={onNavigate}
							onSetThingFold={onSetThingFold}
							path={path}
							thingFolds={thingFolds}
							workspace={row.workspace}
						/>
					) : (
						<TreeChildren
							activeAncestors={activeAncestors}
							activePath={activePath}
							activeThing={activeThing}
							activeWorkspace={activeWorkspace}
							defaultApps={defaultApps}
							depth={depth + 1}
							drag={drag}
							folds={folds}
							hasViews={hasViews}
							hiddenChildIds={hiddenChildIds}
							inCoding={inCoding}
							manualOrders={manualOrders}
							onNavigate={onNavigate}
							onSetDefaultApp={onSetDefaultApp}
							onSetFold={onSetFold}
							onSetThingFold={onSetThingFold}
							onTogglePin={onTogglePin}
							onUnpin={onUnpin}
							parentKind={row.kind}
							parentOpensWith={childInheritedOpensWith}
							parentSummary={summary}
							path={path}
							pinnedSet={pinnedSet}
							root={root}
							sort={sort}
							thingFolds={thingFolds}
							thingsShown={thingsShown}
							workspace={row.workspace}
						/>
					)}
				</ul>
			) : null}
		</li>
	);
}

type MenuParts = Pick<typeof Menu, "Item" | "Separator">;

type SharedRowMenuProps = {
	readonly rowContext: RailRowContext;
	readonly codingRailRow: RailRow;
	readonly customizerActions: readonly RailRowAction[] | undefined;
	readonly globalActions: readonly RailRowAction[] | undefined;
	readonly codingRowActions:
		| readonly {
				readonly id: string;
				readonly title: RailRowAction["title"];
				readonly icon?: ComponentType;
				readonly order: number;
				readonly appliesTo?: (row: RailRow) => boolean;
				readonly run: (
					row: RailRow,
					ctx: Parameters<RailRowAction["run"]>[1],
					links: Parameters<RailRowAction["run"]>[2],
				) => Promise<void>;
		  }[]
		| undefined;
	readonly codingActions:
		| readonly {
				readonly id: string;
				readonly title: RailRowAction["title"];
				readonly icon?: ComponentType;
				readonly order: number;
				readonly appliesTo?: (row: RailRow) => boolean;
				readonly run: (
					row: RailRow,
					ctx: Parameters<RailRowAction["run"]>[1],
					links: Parameters<RailRowAction["run"]>[2],
				) => Promise<void>;
		  }[]
		| undefined;
	readonly listedApps: readonly RegisteredApp[];
	readonly appOpeners: ReadonlyMap<ViewId, RailAppOpener> | undefined;
	readonly defaultApp: ViewId;
	readonly userDefaultApp: ViewId | undefined;
	readonly onSetDefaultApp: (app: ViewId | null) => void;
	readonly onNavigate?: () => void;
	readonly canPin: boolean;
	readonly isPinned: boolean;
	readonly onTogglePin: () => void;
	readonly permissions: RowManagementPermissions;
	readonly onRename: ((name: string, ctx: Context) => Promise<void>) | undefined;
	readonly onArchive: ((ctx: Context) => Promise<void>) | undefined;
	readonly onOpenDialog: (dialog: RowDialog) => void;
};

function useResolvedRowActions({
	rowContext,
	codingRailRow,
	customizerActions,
	globalActions,
	codingRowActions,
	codingActions,
}: Pick<
	SharedRowMenuProps,
	"rowContext" | "codingRailRow" | "customizerActions" | "globalActions" | "codingRowActions" | "codingActions"
>): readonly ResolvedAction[] {
	const text = useMessageText();
	const links = useLinks();
	const { overlap } = useAction();

	return useMemo((): readonly ResolvedAction[] => {
		const seen = new Set<string>();
		const list: ResolvedAction[] = [];

		const addRailAction = (action: RailRowAction) => {
			if (seen.has(action.id)) return;
			if (action.appliesTo && !action.appliesTo(rowContext)) return;
			seen.add(action.id);
			list.push({
				id: action.id,
				title: text(action.title),
				icon: action.icon,
				order: action.order,
				run: async () => {
					await overlap((ctx) => action.run(rowContext, ctx, links));
				},
			});
		};

		for (const action of customizerActions ?? []) addRailAction(action);
		for (const action of globalActions ?? []) addRailAction(action);

		const addCodingAction = (action: NonNullable<typeof codingActions>[number]) => {
			if (seen.has(action.id)) return;
			if (action.appliesTo && !action.appliesTo(codingRailRow)) return;
			seen.add(action.id);
			list.push({
				id: action.id,
				title: text(action.title),
				icon: action.icon,
				order: action.order,
				run: async () => {
					await overlap((ctx) => action.run(codingRailRow, ctx, links));
				},
			});
		};

		for (const action of codingRowActions ?? []) addCodingAction(action);
		for (const action of codingActions ?? []) addCodingAction(action);

		return list.sort((a, b) => a.order - b.order);
	}, [
		codingActions,
		codingRailRow,
		codingRowActions,
		customizerActions,
		globalActions,
		links,
		overlap,
		rowContext,
		text,
	]);
}

function RowMenuContent({
	parts,
	onCloseMenu,
	rowContext,
	codingRailRow,
	customizerActions,
	globalActions,
	codingRowActions,
	codingActions,
	listedApps,
	appOpeners,
	defaultApp,
	userDefaultApp,
	onSetDefaultApp,
	onNavigate,
	canPin,
	isPinned,
	onTogglePin,
	permissions,
	onArchive,
	onOpenDialog,
}: SharedRowMenuProps & {
	readonly parts: MenuParts;
	readonly onCloseMenu: () => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const links = useLinks();
	const archiveAction = useAction();
	const shownRef = useRef(false);
	useEffect(() => {
		shownRef.current = true;
		return () => {
			shownRef.current = false;
		};
	}, []);

	const customItems = useResolvedRowActions({
		rowContext,
		codingRailRow,
		customizerActions,
		globalActions,
		codingRowActions,
		codingActions,
	});

	const openInApp = (app: RegisteredApp) => {
		onNavigate?.();
		const opener = appOpeners?.get(app.id);
		if (opener?.open) {
			opener.open(rowContext, links);
			return;
		}
		links.open({ kind: "workspace", workspace: rowContext.workspace }, { kind: "app", app: app.id });
	};

	const { Item, Separator } = parts;
	const hasDestructive = permissions.canArchive || permissions.canDelete;

	return (
		<>
			<ErrorLine text={archiveAction.error} />
			{canPin ? (
				<>
					<Item
						closeOnClick
						icon={isPinned ? <KeepOffIcon /> : <KeepIcon />}
						key="anw.rail.pin"
						onClick={onTogglePin}
					>
						{isPinned ? t("unpin") : t("pin")}
					</Item>
					<Separator />
				</>
			) : null}
			{customItems.length > 0 ? (
				<>
					{customItems.map((item) => {
						const Icon = item.icon;
						return (
							<Item
								icon={Icon ? <Icon /> : undefined}
								key={item.id}
								onClick={() => {
									void item.run();
								}}
							>
								{item.title}
							</Item>
						);
					})}
					<Separator />
				</>
			) : null}
			{listedApps.length > 0 ? (
				<>
					<BaseContextMenu.SubmenuRoot>
						<BaseContextMenu.SubmenuTrigger className="anw-rail-submenu-trigger">
							<span aria-hidden className="anw-rail-submenu-icon">
								<OpenInNewIcon />
							</span>
							<span className="anw-rail-submenu-label">{t("openInMenu")}</span>
							<span aria-hidden className="anw-rail-submenu-chevron">
								<ChevronRightIcon />
							</span>
						</BaseContextMenu.SubmenuTrigger>
						<ElanorMenu.Portal>
							<ElanorMenu.Positioner align="start" alignOffset={-4} side="right" sideOffset={2}>
								<ElanorMenu.Popup className="anw-rail-menu anw-rail-submenu">
									{listedApps.map((app) => {
										const Icon = app.icon;
										const title = text(app.title);
										const isDefault = app.id === defaultApp;
										return (
											<ElanorMenu.Item icon={<Icon />} key={`open:${app.id}`} onClick={() => openInApp(app)}>
												<span className="anw-rail-menu-row-text">
													<span className="anw-rail-menu-row-title">{title}</span>
													{isDefault ? (
														<span className="anw-rail-menu-badge">{t("defaultBadge")}</span>
													) : null}
												</span>
											</ElanorMenu.Item>
										);
									})}
								</ElanorMenu.Popup>
							</ElanorMenu.Positioner>
						</ElanorMenu.Portal>
					</BaseContextMenu.SubmenuRoot>
					<BaseContextMenu.SubmenuRoot>
						<BaseContextMenu.SubmenuTrigger className="anw-rail-submenu-trigger">
							<span aria-hidden className="anw-rail-submenu-icon">
								<AppsIcon />
							</span>
							<span className="anw-rail-submenu-label">{t("defaultAppHeading")}</span>
							<span aria-hidden className="anw-rail-submenu-chevron">
								<ChevronRightIcon />
							</span>
						</BaseContextMenu.SubmenuTrigger>
						<ElanorMenu.Portal>
							<ElanorMenu.Positioner align="start" alignOffset={-4} side="right" sideOffset={2}>
								<ElanorMenu.Popup className="anw-rail-menu anw-rail-submenu">
									<ElanorMenu.Item
										endAdornment={userDefaultApp === undefined ? <CheckIcon /> : undefined}
										icon={<AutoAwesomeIcon />}
										key="default:auto"
										onClick={() => onSetDefaultApp(null)}
									>
										{t("automaticDefault")}
									</ElanorMenu.Item>
									<ElanorMenu.Separator />
									{listedApps.map((app) => {
										const Icon = app.icon;
										const title = text(app.title);
										const selected = userDefaultApp === app.id;
										return (
											<ElanorMenu.Item
												endAdornment={selected ? <CheckIcon /> : undefined}
												icon={<Icon />}
												key={`default:${app.id}`}
												onClick={() => onSetDefaultApp(app.id)}
											>
												{title}
											</ElanorMenu.Item>
										);
									})}
								</ElanorMenu.Popup>
							</ElanorMenu.Positioner>
						</ElanorMenu.Portal>
					</BaseContextMenu.SubmenuRoot>
					<Separator />
				</>
			) : null}
			{permissions.canRename ? (
				<Item
					closeOnClick
					icon={<EditIcon />}
					key="anw.rail.rename"
					onClick={() => onOpenDialog({ kind: "rename" })}
				>
					{t("rename")}
				</Item>
			) : null}
			{permissions.canMove ? (
				<Item closeOnClick icon={<MoveUpIcon />} key="anw.rail.move" onClick={() => onOpenDialog({ kind: "move" })}>
					{t("move")}
				</Item>
			) : null}
			<Item
				icon={<SettingsIcon />}
				key="anw.rail.settings"
				onClick={() => {
					onNavigate?.();
					links.open({ kind: "workspace", workspace: rowContext.workspace }, SETTINGS_FACE);
				}}
			>
				{t("settings")}
			</Item>
			{hasDestructive ? (
				<>
					<Separator />
					{permissions.canArchive && onArchive !== undefined ? (
						<Item
							closeOnClick={false}
							disabled={archiveAction.pending}
							icon={<ArchiveIcon />}
							key="anw.rail.archive"
							onClick={() => {
								void archiveAction.run(onArchive).then((result) => {
									if (result.kind === "done" && shownRef.current) onCloseMenu();
								});
							}}
						>
							{t("archive")}
						</Item>
					) : null}
					{permissions.canDelete ? (
						<Item
							className="anw-rail-menu-danger"
							closeOnClick
							icon={<DeleteIcon />}
							key="anw.rail.delete"
							onClick={() => onOpenDialog({ kind: "delete" })}
						>
							{t("delete")}
						</Item>
					) : null}
				</>
			) : null}
		</>
	);
}

function RowMenuSheet({
	Icon,
	line,
	onClose,
	rowContext,
	codingRailRow,
	customizerActions,
	globalActions,
	codingRowActions,
	codingActions,
	listedApps,
	appOpeners,
	defaultApp,
	userDefaultApp,
	onSetDefaultApp,
	onNavigate,
	canPin,
	isPinned,
	onTogglePin,
	permissions,
	onRename,
	onArchive,
	onOpenDialog,
}: SharedRowMenuProps & {
	readonly Icon: ComponentType;
	readonly line: string | null;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const links = useLinks();
	const archiveAction = useAction();
	const pendingDialog = useRef<RowDialog | undefined>(undefined);
	const customItems = useResolvedRowActions({
		rowContext,
		codingRailRow,
		customizerActions,
		globalActions,
		codingRowActions,
		codingActions,
	});

	const openInApp = (app: RegisteredApp, close: () => void) => {
		close();
		onNavigate?.();
		const opener = appOpeners?.get(app.id);
		if (opener?.open) {
			opener.open(rowContext, links);
			return;
		}
		links.open({ kind: "workspace", workspace: rowContext.workspace }, { kind: "app", app: app.id });
	};

	const handleClose = () => {
		onClose();
		const next = pendingDialog.current;
		pendingDialog.current = undefined;
		if (next !== undefined) onOpenDialog(next);
	};

	const hasDestructive = permissions.canArchive || permissions.canDelete;

	return (
		<RowSheet Icon={Icon} line={line} onClose={handleClose} onRename={onRename} title={rowContext.name}>
			{({ close, rename }) => (
				<>
					<ErrorLine text={archiveAction.error} />
					{canPin ? (
						<RowList>
							<ActionRow
								Icon={isPinned ? KeepOffIcon : KeepIcon}
								label={isPinned ? t("unpin") : t("pin")}
								onChoose={() => {
									close();
									onTogglePin();
								}}
								plain
							/>
						</RowList>
					) : null}
					{customItems.length > 0 ? (
						<RowList>
							{customItems.map((item) => (
								<ActionRow
									Icon={item.icon}
									key={item.id}
									label={item.title}
									onChoose={() => {
										close();
										void item.run();
									}}
									plain
								/>
							))}
						</RowList>
					) : null}
					{listedApps.length > 0 ? (
						<>
							<section className="anw-rail-sheet-section">
								<RowHeading>{t("openInMenu")}</RowHeading>
								<RowList>
									{listedApps.map((app) => {
										const isDefault = app.id === defaultApp;
										return (
											<ChoiceRow
												end={
													isDefault ? (
														<span className="anw-rail-menu-badge">{t("defaultBadge")}</span>
													) : undefined
												}
												Icon={app.icon}
												key={`sheet-open:${app.id}`}
												name={text(app.title)}
												onChoose={() => openInApp(app, close)}
											/>
										);
									})}
								</RowList>
							</section>
							<section className="anw-rail-sheet-section">
								<RowHeading>{t("defaultAppHeading")}</RowHeading>
								<RowList>
									<ChoiceRow
										current={userDefaultApp === undefined}
										Icon={AutoAwesomeIcon}
										key="sheet-default:auto"
										name={t("automaticDefault")}
										onChoose={() => {
											onSetDefaultApp(null);
											close();
										}}
									/>
									{listedApps.map((app) => (
										<ChoiceRow
											current={userDefaultApp === app.id}
											Icon={app.icon}
											key={`sheet-default:${app.id}`}
											name={text(app.title)}
											onChoose={() => {
												onSetDefaultApp(app.id);
												close();
											}}
										/>
									))}
								</RowList>
							</section>
						</>
					) : null}
					<RowList>
						{permissions.canRename ? (
							<ActionRow Icon={EditIcon} label={t("rename")} onChoose={rename} plain />
						) : null}
						{permissions.canMove ? (
							<ActionRow
								Icon={MoveUpIcon}
								label={t("move")}
								onChoose={() => {
									pendingDialog.current = { kind: "move" };
									close();
								}}
								plain
							/>
						) : null}
						<ActionRow
							Icon={SettingsIcon}
							label={t("settings")}
							onChoose={() => {
								close();
								onNavigate?.();
								links.open({ kind: "workspace", workspace: rowContext.workspace }, SETTINGS_FACE);
							}}
							plain
						/>
					</RowList>
					{hasDestructive ? (
						<RowList>
							{permissions.canArchive && onArchive !== undefined ? (
								<ActionRow
									disabled={archiveAction.pending}
									Icon={ArchiveIcon}
									label={t("archive")}
									onChoose={() => {
										void archiveAction.run(onArchive).then((result) => {
											if (result.kind === "done") close();
										});
									}}
									plain
								/>
							) : null}
							{permissions.canDelete ? (
								<ActionRow
									danger
									Icon={DeleteIcon}
									label={t("delete")}
									onChoose={() => {
										pendingDialog.current = { kind: "delete" };
										close();
									}}
								/>
							) : null}
						</RowList>
					) : null}
				</>
			)}
		</RowSheet>
	);
}

function RenameWorkspaceDialog({
	initialName,
	onRename,
	onClose,
}: {
	readonly initialName: string;
	readonly onRename: (name: string, ctx: Context) => Promise<void>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [draft, setDraft] = useState(initialName);
	const inputRef = useRef<HTMLInputElement>(null);

	useLayoutEffect(() => {
		inputRef.current?.focus();
		inputRef.current?.select();
	}, []);

	const trimmed = draft.trim();
	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (action.pending || trimmed === "") return;
		if (trimmed === initialName.trim()) {
			onClose();
			return;
		}
		void action
			.run((ctx) => onRename(trimmed, ctx))
			.then((result) => {
				if (result.kind === "done") onClose();
			});
	};

	return (
		<SheetFrame onClose={onClose} title={t("renameTitle", initialName)}>
			<form className="anw-rail-rename-form" onSubmit={onSubmit}>
				<Input
					aria-label={t("rename")}
					autoComplete="off"
					maxLength={NAME_MAX}
					onValueChange={setDraft}
					placeholder={t("renamePlaceholder")}
					readOnly={action.pending}
					ref={inputRef}
					value={draft}
				/>
				<ErrorLine text={action.error} />
				<div className="anw-rail-rename-actions">
					<Button disabled={action.pending} hierarchy="secondary" onClick={onClose} type="button">
						{t("cancel")}
					</Button>
					<Button disabled={action.pending || trimmed === ""} type="submit">
						{t("save")}
					</Button>
				</div>
			</form>
		</SheetFrame>
	);
}

/**
 * Collapsible Archive section pinned to the bottom of the `All` rail view.
 * Collapsed by default; `useArchived` is only mounted while expanded so it adds zero overhead when folded.
 */
export const ArchiveSection = memo(function ArchiveSection({
	root,
	onNavigate,
}: {
	readonly root: WorkspaceId;
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useArchiveOpen();

	return (
		<section className="anw-rail-archive" data-anw-rail-archive={open ? "open" : "folded"}>
			<button
				aria-expanded={open}
				className="anw-rail-archive-toggle"
				data-anw-rail-archive-toggle=""
				onClick={() => setOpen(!open)}
				type="button"
			>
				<span aria-hidden className="anw-rail-icon">
					<ArchiveIcon />
				</span>
				<span className="anw-rail-name">{t("archive")}</span>
				<span aria-hidden className="anw-rail-archive-caret">
					<KeyboardArrowDownIcon />
				</span>
			</button>
			{open ? (
				<div className="anw-rail-archive-body">
					<ArchivedRows onNavigate={onNavigate} root={root} />
				</div>
			) : null}
		</section>
	);
});

function ArchivedRows({ root, onNavigate }: { readonly root: WorkspaceId; readonly onNavigate?: () => void }) {
	const { t } = useMessages(messages);
	const archived = useArchived(root, ARCHIVE_SCREEN);

	if (archived.kind === "loading") return null;
	if (archived.kind === "unavailable") {
		return (
			<div className="anw-rail-quiet anw-rail-archive-note" data-anw-rail-archive-note="">
				{t("archiveNotAvailable")}
			</div>
		);
	}
	if (archived.kind === "failed") {
		return (
			<div className="anw-rail-archive-error">
				<ErrorLine text={archived.error} />
			</div>
		);
	}
	if (archived.rows.length === 0) {
		return (
			<div className="anw-rail-quiet anw-rail-archive-note" data-anw-rail-archive-note="">
				{t("nothingArchived")}
			</div>
		);
	}

	return (
		<ul className="anw-rail-tree anw-rail-archive-list" data-anw-rail-archived={root}>
			{archived.rows.map((row) => (
				<ArchivedRowItem key={row.workspace} onNavigate={onNavigate} root={root} row={row} />
			))}
			{archived.moreAfter ? <ArchivedMoreItem more={archived.more} /> : null}
		</ul>
	);
}

function ArchivedMoreItem({ more }: { readonly more: (ctx: Context) => Promise<null> }) {
	const { t } = useMessages(messages);
	const action = useAction();

	return (
		<li className="anw-rail-archive-more-item">
			<button
				className="anw-rail-archive-more"
				disabled={action.pending}
				onClick={() => void action.run(more)}
				type="button"
			>
				{t("more")}
			</button>
			<ErrorLine text={action.error} />
		</li>
	);
}

function ArchivedRowItem({
	row,
	root,
	onNavigate,
}: {
	readonly row: ArchivedRow;
	readonly root: WorkspaceId;
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const names = useNames();
	const iconOf = useKindIcon();
	const narrow = useNarrowViewport();

	const menuPopup = usePopup();
	const contextPopup = usePopup();
	const [sheetOpen, setSheetOpen] = useState(false);
	const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

	const place = useWorkspace(row.parent, INFO_READ);
	const held = place.kind === "ready" ? place.held : undefined;
	const action = useAction(held);
	const info = held?.data.info;
	const move = held?.can.move;
	const permissions = resolveArchivedRowPermissions({ parentCanMove: move !== undefined });
	const canManage = permissions.canRestore || permissions.canDelete;

	const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const longPressOrigin = useRef<{ x: number; y: number } | null>(null);
	const clearLongPress = useCallback(() => {
		if (longPressTimer.current !== null) {
			clearTimeout(longPressTimer.current);
			longPressTimer.current = null;
		}
		longPressOrigin.current = null;
	}, []);
	useEffect(() => clearLongPress, [clearLongPress]);

	const onTouchStart = (event: TouchEvent<HTMLDivElement>) => {
		if (!narrow || !canManage || event.touches.length !== 1) return;
		const touch = event.touches[0];
		if (!touch) return;
		longPressOrigin.current = { x: touch.clientX, y: touch.clientY };
		clearLongPress();
		longPressTimer.current = setTimeout(() => {
			longPressTimer.current = null;
			setSheetOpen(true);
		}, LONG_PRESS_MS);
	};

	const onTouchMove = (event: TouchEvent<HTMLDivElement>) => {
		if (!longPressOrigin.current || event.touches.length !== 1) {
			clearLongPress();
			return;
		}
		const touch = event.touches[0];
		if (!touch) return;
		if (
			Math.abs(touch.clientX - longPressOrigin.current.x) > LONG_PRESS_MOVE_PX ||
			Math.abs(touch.clientY - longPressOrigin.current.y) > LONG_PRESS_MOVE_PX
		) {
			clearLongPress();
		}
	};

	const KindIcon = iconOf(row.kind) ?? FolderIcon;
	const showLeadIcon = row.kind !== SessionWorkspace.name;
	const kindTitle = names.kind(row.kind);

	const textContent = (
		<span className="anw-rail-archived-text">
			<span className="anw-rail-archived-name">{row.name}</span>
			{row.parent !== root && info !== undefined ? (
				<span className="anw-rail-archived-place">{t("archivedIn", names.place(info.kind, info.name))}</span>
			) : null}
		</span>
	);

	const timeEl = (
		<span className="anw-rail-archived-time">
			<TimeAgo at={row.archivedAt} />
		</span>
	);

	if (!canManage || move === undefined) {
		return (
			<li data-anw-rail-archived-row={row.workspace}>
				<div className="anw-rail-row anw-rail-archived-row" style={{ "--rail-depth": 1 } as CSSProperties}>
					<div className="anw-rail-archived-static">
						{showLeadIcon ? (
							<span aria-hidden className="anw-rail-icon">
								<KindIcon />
							</span>
						) : null}
						{textContent}
					</div>
					<span className="anw-rail-end">{timeEl}</span>
				</div>
			</li>
		);
	}

	const restore = async (ctx: Context): Promise<void> => {
		await move.archiveWorkspace({ workspace: row.workspace, archived: false }, ctx);
	};
	const restoreAndOpen = async (ctx: Context) => {
		await restore(ctx);
		onNavigate?.();
		links.open({ kind: "workspace", workspace: row.workspace });
	};
	const deleteWorkspace = (ctx: Context) => move.removeWorkspace({ workspace: row.workspace }, ctx);

	const rowInner = (
		<>
			<button
				aria-description={t("restoreAndOpen")}
				className="anw-rail-link anw-rail-archived-trigger"
				data-anw-rail-restore-line={row.workspace}
				disabled={action.pending}
				onClick={() => void action.run(restoreAndOpen)}
				title={t("restoreAndOpen")}
				type="button"
			>
				{showLeadIcon ? (
					<span aria-hidden className="anw-rail-icon">
						<KindIcon />
					</span>
				) : null}
				{textContent}
			</button>
			<span className="anw-rail-end">
				{timeEl}
				{narrow ? (
					<IconButton
						aria-label={t("rowActions", row.name)}
						className="anw-rail-more"
						data-anw-rail-more=""
						density="compact"
						hierarchy="tertiary"
						onClick={(event) => {
							event.stopPropagation();
							setSheetOpen(true);
						}}
					>
						<MoreHorizIcon />
					</IconButton>
				) : (
					<Menu.Root popup={menuPopup}>
						<Menu.Trigger
							render={
								<IconButton
									aria-label={t("rowActions", row.name)}
									className="anw-rail-more"
									data-anw-rail-more=""
									density="compact"
									hierarchy="tertiary"
									onClick={(event) => event.stopPropagation()}
								/>
							}
						>
							<MoreHorizIcon />
						</Menu.Trigger>
						<Menu.Portal>
							<Menu.Positioner align="end" sideOffset={4}>
								<Menu.Popup className="anw-rail-menu">
									<ArchivedRowMenuContent
										canDelete={permissions.canDelete}
										canRestore={permissions.canRestore}
										onCloseMenu={() => menuPopup.onOpenChange(false)}
										onOpenDelete={() => setDeleteDialogOpen(true)}
										onRestore={restore}
										parts={Menu}
									/>
								</Menu.Popup>
							</Menu.Positioner>
						</Menu.Portal>
					</Menu.Root>
				)}
			</span>
		</>
	);

	return (
		<li data-anw-rail-archived-row={row.workspace}>
			{narrow ? (
				<>
					<div
						className="anw-rail-row anw-rail-archived-row"
						onTouchCancel={clearLongPress}
						onTouchEnd={clearLongPress}
						onTouchMove={onTouchMove}
						onTouchStart={onTouchStart}
						style={{ "--rail-depth": 1 } as CSSProperties}
					>
						{rowInner}
					</div>
					{sheetOpen ? (
						<ArchivedRowMenuSheet
							canDelete={permissions.canDelete}
							canRestore={permissions.canRestore}
							Icon={KindIcon}
							line={kindTitle === row.name ? null : kindTitle}
							onClose={() => setSheetOpen(false)}
							onOpenDelete={() => setDeleteDialogOpen(true)}
							onRestore={restore}
							title={row.name}
						/>
					) : null}
				</>
			) : (
				<ContextMenu.Root popup={contextPopup}>
					<ContextMenu.Trigger
						render={
							<div
								className="anw-rail-row anw-rail-archived-row"
								style={{ "--rail-depth": 1 } as CSSProperties}
							/>
						}
					>
						{rowInner}
					</ContextMenu.Trigger>
					<ContextMenu.Portal>
						<ContextMenu.Positioner>
							<ContextMenu.Popup className="anw-rail-menu">
								<ArchivedRowMenuContent
									canDelete={permissions.canDelete}
									canRestore={permissions.canRestore}
									onCloseMenu={() => contextPopup.onOpenChange(false)}
									onOpenDelete={() => setDeleteDialogOpen(true)}
									onRestore={restore}
									parts={ContextMenu}
								/>
							</ContextMenu.Popup>
						</ContextMenu.Positioner>
					</ContextMenu.Portal>
				</ContextMenu.Root>
			)}
			<ErrorLine text={action.error} />
			{deleteDialogOpen ? (
				<ConfirmSheet
					act={t("deleteConfirm")}
					onClose={() => setDeleteDialogOpen(false)}
					onConfirm={deleteWorkspace}
					text={t("deleteWorkspaceWarning")}
					title={t("deleteTitle", row.name)}
				/>
			) : null}
		</li>
	);
}

function ArchivedRowMenuContent({
	parts,
	canRestore,
	canDelete,
	onRestore,
	onOpenDelete,
	onCloseMenu,
}: {
	readonly parts: MenuParts;
	readonly canRestore: boolean;
	readonly canDelete: boolean;
	readonly onRestore: (ctx: Context) => Promise<void>;
	readonly onOpenDelete: () => void;
	readonly onCloseMenu: () => void;
}) {
	const { t } = useMessages(messages);
	const restoreAction = useAction();
	const { Item, Separator } = parts;

	return (
		<>
			<ErrorLine text={restoreAction.error} />
			{canRestore ? (
				<Item
					disabled={restoreAction.pending}
					icon={<UnarchiveIcon />}
					onClick={() => {
						void restoreAction.run(onRestore).then((result) => {
							if (result.kind === "done") onCloseMenu();
						});
					}}
				>
					{t("restore")}
				</Item>
			) : null}
			{canRestore && canDelete ? <Separator /> : null}
			{canDelete ? (
				<Item
					className="anw-rail-menu-danger"
					icon={<DeleteIcon />}
					onClick={() => {
						onCloseMenu();
						onOpenDelete();
					}}
				>
					{t("delete")}
				</Item>
			) : null}
		</>
	);
}

function ArchivedRowMenuSheet({
	Icon,
	title,
	line,
	canRestore,
	canDelete,
	onRestore,
	onOpenDelete,
	onClose,
}: {
	readonly Icon: ComponentType;
	readonly title: string;
	readonly line: string | null;
	readonly canRestore: boolean;
	readonly canDelete: boolean;
	readonly onRestore: (ctx: Context) => Promise<void>;
	readonly onOpenDelete: () => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const restoreAction = useAction();
	const pendingDelete = useRef(false);

	const handleClose = () => {
		onClose();
		if (pendingDelete.current) {
			pendingDelete.current = false;
			onOpenDelete();
		}
	};

	return (
		<RowSheet Icon={Icon} line={line} onClose={handleClose} title={title}>
			{({ close }) => (
				<>
					<ErrorLine text={restoreAction.error} />
					<RowList>
						{canRestore ? (
							<ActionRow
								disabled={restoreAction.pending}
								Icon={UnarchiveIcon}
								label={t("restore")}
								onChoose={() => {
									void restoreAction.run(onRestore).then((result) => {
										if (result.kind === "done") close();
									});
								}}
								plain
							/>
						) : null}
						{canDelete ? (
							<ActionRow
								danger
								Icon={DeleteIcon}
								label={t("delete")}
								onChoose={() => {
									pendingDelete.current = true;
									close();
								}}
							/>
						) : null}
					</RowList>
				</>
			)}
		</RowSheet>
	);
}
