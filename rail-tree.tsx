// Unified workspace/project/session tree for `anw.rail`:
// - Indented project hierarchy with folder icons (FolderOpen when expanded) or custom icons
// - Expand/collapse carets on the right of foldable place names
// - Nested custom rows (e.g. Coordinators) flush-aligned with sibling sessions
// - Persistent 3-state fold state (explicitly collapsed rows stay collapsed)
// - Default app resolution: user default > native workspace opensWith > customizer app > parent opensWith > CodingApp
// - Extensible row menu via kebab (⋯), desktop right-click, and touch long-press with dynamic "Open in <App>" & "Set default app"

import { ContextMenu as BaseContextMenu } from "@base-ui/react/context-menu";
import { Menu as ElanorMenu, IconButton } from "@earendil-works/elanor-react";
import { type ChildRow, type KindName, PI_WORKSPACE, type ViewId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ActionRow,
	Apps,
	AppsIcon,
	AutoAwesomeIcon,
	CheckIcon,
	ChevronRightIcon,
	ChoiceRow,
	ContextMenu,
	FolderIcon,
	FolderOpenIcon,
	KeyboardArrowDownIcon,
	Menu,
	MoreHorizIcon,
	OpenInNewIcon,
	type RegisteredApp,
	RowHeading,
	RowList,
	RowSheet,
	SettingsIcon,
	useAction,
	useKindIcon,
	useLinks,
	useMessages,
	useMessageText,
	useNames,
	useNarrowViewport,
	usePopup,
	useRegistry,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions, CodingRailRows, type RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import {
	type ComponentType,
	type CSSProperties,
	type MouseEvent,
	type TouchEvent,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	type RailAppOpener,
	RailAppOpeners,
	type RailRowAction,
	RailRowActions,
	type RailRowContext,
	RailRowCustomizers,
} from "./contract.web.ts";
import { messages } from "./messages.ts";
import {
	filterVisibleChildren,
	filterWorkspaceApps,
	isActiveInHiddenChild,
	resolveDefaultApp,
	useWorkspaceDefaultApps,
	useWorkspaceFolds,
	type WorkspaceDefaultApps,
	type WorkspaceFolds,
} from "./rail-state.ts";
import { SessionStatusMark } from "./status-mark.tsx";

const ROOT_READ = ["info", "children"] as const;
const CHILDREN_READ = ["children"] as const;
const INFO_READ = ["info"] as const;
const SETTINGS_FACE = { kind: "settings" } as const;
const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_PX = 10;

export function AllWorkspacesTree({
	root = PI_WORKSPACE,
	activeWorkspace,
	activePath,
	inCoding = false,
	onNavigate,
}: {
	readonly root?: WorkspaceId;
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activePath: readonly WorkspaceId[];
	readonly inCoding?: boolean;
	readonly onNavigate?: () => void;
}) {
	const hold = useWorkspace(root, ROOT_READ);
	const { folds, setFold } = useWorkspaceFolds();
	const { defaults, setDefaultApp } = useWorkspaceDefaultApps();
	const activeAncestors = useMemo(
		() => new Set<string>(activePath.length > 1 ? activePath.slice(0, -1) : []),
		[activePath],
	);

	if (hold.kind !== "ready") return null;

	const rootInfo = hold.held.data.info;
	const rootId = rootInfo.workspace;
	const rootOpensWith = rootInfo.opensWith?.kind === "app" ? rootInfo.opensWith.app : undefined;

	return (
		<ul className="anw-rail-tree" data-anw-rail-tree="">
			{hold.held.data.children.rows.map((row) => (
				<TreeNode
					activeAncestors={activeAncestors}
					activePath={activePath}
					activeWorkspace={activeWorkspace}
					defaultApps={defaults}
					depth={0}
					folds={folds}
					inCoding={inCoding}
					key={row.workspace}
					onNavigate={onNavigate}
					onSetDefaultApp={setDefaultApp}
					onSetFold={setFold}
					parentKind={rootInfo.kind}
					parentOpensWith={rootOpensWith}
					parentSummary={null}
					path={[rootId, row.workspace]}
					row={row}
				/>
			))}
		</ul>
	);
}

function TreeChildren({
	workspace,
	depth,
	path,
	parentKind,
	parentOpensWith,
	parentSummary,
	hiddenChildIds,
	activeWorkspace,
	activePath,
	activeAncestors,
	folds,
	defaultApps,
	inCoding,
	onSetFold,
	onSetDefaultApp,
	onNavigate,
}: {
	readonly workspace: WorkspaceId;
	readonly depth: number;
	readonly path: readonly WorkspaceId[];
	readonly parentKind: KindName;
	readonly parentOpensWith: ViewId | undefined;
	readonly parentSummary: Readonly<Record<string, unknown>> | null;
	readonly hiddenChildIds: ReadonlySet<WorkspaceId> | undefined;
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activePath: readonly WorkspaceId[];
	readonly activeAncestors: ReadonlySet<string>;
	readonly folds: WorkspaceFolds;
	readonly defaultApps: WorkspaceDefaultApps;
	readonly inCoding: boolean;
	readonly onSetFold: (workspace: WorkspaceId, open: boolean) => void;
	readonly onSetDefaultApp: (workspace: WorkspaceId, app: ViewId | null) => void;
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const hold = useWorkspace(workspace, CHILDREN_READ);
	if (hold.kind !== "ready") return null;
	const rows = filterVisibleChildren(hold.held.data.children.rows, hiddenChildIds);
	if (rows.length === 0) {
		return (
			<li className="anw-rail-quiet" style={{ "--rail-depth": depth } as CSSProperties}>
				{t("emptyPlace")}
			</li>
		);
	}
	return (
		<>
			{rows.map((row) => (
				<TreeNode
					activeAncestors={activeAncestors}
					activePath={activePath}
					activeWorkspace={activeWorkspace}
					defaultApps={defaultApps}
					depth={depth}
					folds={folds}
					inCoding={inCoding}
					key={row.workspace}
					onNavigate={onNavigate}
					onSetDefaultApp={onSetDefaultApp}
					onSetFold={onSetFold}
					parentKind={parentKind}
					parentOpensWith={parentOpensWith}
					parentSummary={parentSummary}
					path={[...path, row.workspace]}
					row={row}
				/>
			))}
		</>
	);
}

type ResolvedAction = {
	readonly id: string;
	readonly title: string;
	readonly icon?: ComponentType;
	readonly order: number;
	readonly run: () => Promise<void>;
};

function TreeNode({
	row,
	depth,
	path,
	parentKind,
	parentOpensWith,
	parentSummary,
	activeWorkspace,
	activePath,
	activeAncestors,
	folds,
	defaultApps,
	inCoding,
	onSetFold,
	onSetDefaultApp,
	onNavigate,
}: {
	readonly row: ChildRow;
	readonly depth: number;
	readonly path: readonly WorkspaceId[];
	readonly parentKind: KindName;
	readonly parentOpensWith: ViewId | undefined;
	readonly parentSummary: Readonly<Record<string, unknown>> | null;
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activePath: readonly WorkspaceId[];
	readonly activeAncestors: ReadonlySet<string>;
	readonly folds: WorkspaceFolds;
	readonly defaultApps: WorkspaceDefaultApps;
	readonly inCoding: boolean;
	readonly onSetFold: (workspace: WorkspaceId, open: boolean) => void;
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

	const isPresent = row.presence.kind === "present";
	const summary = row.presence.kind === "present" ? row.presence.summary : null;
	const ownHold = useWorkspace(isPresent ? row.workspace : undefined, INFO_READ);
	const ownOpensWith = ownHold.kind === "ready" ? ownHold.held.data.info.opensWith : undefined;

	const isSession = row.kind === SessionWorkspace.name;
	const customizer = customizers?.get(row.kind);
	const codingRow = codingRows?.get(row.kind);
	const foldable = !isSession && isPresent;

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
	const active = activeWorkspace === row.workspace || activeInHiddenChild;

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

	const clearLongPress = () => {
		if (longPressTimer.current !== null) {
			clearTimeout(longPressTimer.current);
			longPressTimer.current = null;
		}
		longPressOrigin.current = null;
	};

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
	};

	const kindTitle = names.kind(row.kind);
	const FallbackKindIcon = iconOf(row.kind) ?? FolderIcon;
	const SheetRowIcon: ComponentType = CustomIcon
		? () => <CustomIcon row={rowContext} />
		: CodingFallbackIcon
			? () => <CodingFallbackIcon row={codingRailRow} />
			: (ResolvedKindIcon ?? FallbackKindIcon);

	const rowInner = (
		<>
			<a
				aria-current={active ? "page" : undefined}
				className="anw-rail-link"
				data-active={active ? "" : undefined}
				data-coding-row={row.workspace}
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
									<RowMenuContent {...menuProps} parts={Menu} />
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
						data-foldable={foldable ? "true" : undefined}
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
								data-foldable={foldable ? "true" : undefined}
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
								<RowMenuContent {...menuProps} parts={ContextMenu} />
							</ContextMenu.Popup>
						</ContextMenu.Positioner>
					</ContextMenu.Portal>
				</ContextMenu.Root>
			)}
			{isOpen ? (
				<ul className="anw-rail-tree">
					<TreeChildren
						activeAncestors={activeAncestors}
						activePath={activePath}
						activeWorkspace={activeWorkspace}
						defaultApps={defaultApps}
						depth={depth + 1}
						folds={folds}
						hiddenChildIds={hiddenChildIds}
						inCoding={inCoding}
						onNavigate={onNavigate}
						onSetDefaultApp={onSetDefaultApp}
						onSetFold={onSetFold}
						parentKind={row.kind}
						parentOpensWith={childInheritedOpensWith}
						parentSummary={summary}
						path={path}
						workspace={row.workspace}
					/>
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
}: SharedRowMenuProps & { readonly parts: MenuParts }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const links = useLinks();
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

	return (
		<>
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
}: SharedRowMenuProps & {
	readonly Icon: ComponentType;
	readonly line: string | null;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const links = useLinks();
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

	return (
		<RowSheet Icon={Icon} line={line} onClose={onClose} title={rowContext.name}>
			{({ close }) => (
				<>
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
				</>
			)}
		</RowSheet>
	);
}
