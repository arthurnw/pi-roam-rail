// Unified workspace/project/session tree for `anw.rail`:
// - Indented project hierarchy with folder icons (FolderOpen when expanded) or custom icons
// - Expand/collapse carets on the right of foldable place names
// - Nested custom rows (e.g. Coordinators) flush-aligned with sibling sessions
// - Persistent 3-state fold state (explicitly collapsed rows stay collapsed)
// - Default app resolution: user default > native workspace opensWith > customizer app > parent opensWith > CodingApp
// - Extensible row menu via kebab (⋯), desktop right-click, and touch long-press with dynamic "Open in <App>" & "Set default app"

import { IconButton } from "@earendil-works/elanor-react";
import {
	type ChildRow,
	type Context,
	type KindName,
	PI_WORKSPACE,
	Pi,
	type ThingId,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	Apps,
	ConfirmSheet,
	ContextMenu,
	FolderIcon,
	FolderOpenIcon,
	KeyboardArrowDownIcon,
	Menu,
	MoreHorizIcon,
	MoveDialog,
	type RegisteredApp,
	useKindIcon,
	useLinks,
	useMessages,
	useNames,
	useNarrowViewport,
	usePageSlot,
	usePopup,
	useRegistry,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions, CodingRailRows, type RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { ThingPages } from "@earendil-works/pi-roam/v1/web/kit";
import {
	type ComponentType,
	type CSSProperties,
	type MouseEvent,
	useCallback,
	useEffect,
	useMemo,
	useState,
} from "react";
import { CodingSidebarSwitches, type RailThings } from "./coding-slots.ts";
import { RailAppOpeners, RailRowActions, type RailRowContext, RailRowCustomizers } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { type DragController, DragGripIcon, useManualReorderDrag } from "./rail-drag.tsx";
import { RowMenuContent, RowMenuSheet } from "./rail-row-menu.tsx";
import { type EntityDialog, RenameDialog, useLongPress } from "./rail-shared-ui.tsx";
import { type ManualOrderMap, type RailSortPrefs, sortChildRows } from "./rail-sort.ts";
import {
	filterVisibleChildren,
	filterWorkspaceApps,
	isActiveInHiddenChild,
	resolveChildInheritedOpensWith,
	resolveDefaultApp,
	resolveRowManagementPermissions,
	sessionStatusOf,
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
	const [activeDialog, setActiveDialog] = useState<EntityDialog | undefined>(undefined);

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
	const childInheritedOpensWith = resolveChildInheritedOpensWith({
		ownOpensWith,
		parentOpensWith,
		inheritAppToChildren: customizer?.inheritAppToChildren,
	});

	const href = links.href({ kind: "workspace", workspace: row.workspace }, { kind: "app", app: defaultApp });

	const longPress = useLongPress({
		onLongPress: () => {
			if (narrow) setSheetOpen(true);
			else menuPopup.onOpenChange(true);
		},
	});

	const onLinkClick = (event: MouseEvent<HTMLAnchorElement>) => {
		if (drag.suppressClick.current) {
			drag.suppressClick.current = false;
			event.preventDefault();
			return;
		}
		if (longPress.consumeFired()) {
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

	const status = isSession && row.presence.kind === "present" ? sessionStatusOf(row.presence.attention) : undefined;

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
						onTouchCancel={longPress.clear}
						onTouchEnd={longPress.clear}
						onTouchMove={longPress.onTouchMove}
						onTouchStart={longPress.onTouchStart}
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
								onTouchCancel={longPress.clear}
								onTouchEnd={longPress.clear}
								onTouchMove={longPress.onTouchMove}
								onTouchStart={longPress.onTouchStart}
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
				<RenameDialog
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
