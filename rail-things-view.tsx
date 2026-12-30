// Things layer UI components for `anw.rail`:
// - Renders content things (views of their own) at the top of expanded places in `content` and `all` modes
// - Renders local config things, Inherited fold, and Disabled fold after places in `all` mode
// - Renders session-local things under expanded sessions in `all` mode
// - Only calls `useManagedThings` when mounted (never in `none` mode or for collapsed parents)

import { Button, IconButton, Input } from "@earendil-works/elanor-react";
import {
	type Context,
	type KindName,
	NAME_MAX,
	type ThingId,
	thingsMessages,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	ConfirmSheet,
	ContextMenu,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	KeyboardArrowDownIcon,
	Menu,
	MoreHorizIcon,
	MoveDialog,
	MoveUpIcon,
	OpenInNewIcon,
	RowList,
	RowSheet,
	SettingsIcon,
	SheetFrame,
	SubdirectoryArrowRightIcon,
	useAction,
	useKindGrouping,
	useKindIcon,
	useLinks,
	useManagedThings,
	useMessages,
	useNames,
	useNarrowViewport,
	usePopup,
	useWorkspace,
	VisibilityIcon,
	VisibilityOffIcon,
} from "@earendil-works/pi-roam/v1/web";
import {
	type ComponentType,
	type CSSProperties,
	type FormEvent,
	type MouseEvent,
	memo,
	type ReactNode,
	type TouchEvent,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type { RailThings } from "./coding-slots.ts";
import { messages } from "./messages.ts";
import type { WorkspaceFolds } from "./rail-state.ts";
import {
	type ClassifiedLevelThings,
	type ClassifiedThingGroup,
	type ClassifiedThingRow,
	classifyLevelThings,
	hasVisibleLevelThings,
	resolveThingManagementPermissions,
	type ThingLevelKind,
	type ThingManagementPermissions,
	thingDestinationOf,
	thingHrefOf,
} from "./rail-things.ts";

const INFO_READ = ["info"] as const;
const SETTINGS_FACE = { kind: "settings" } as const;
const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_PX = 10;

type LevelThingsState =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly things: ClassifiedLevelThings };

function useLevelThingsData(
	workspace: WorkspaceId,
	path: readonly WorkspaceId[],
	level: ThingLevelKind,
	mode: Exclude<RailThings, "none">,
	hasViews: (kind: KindName) => boolean,
): LevelThingsState {
	const listed = useManagedThings(workspace);
	const grouping = useKindGrouping();
	const names = useNames();

	return useMemo((): LevelThingsState => {
		if (listed.kind === "loading" || grouping === undefined) return { kind: "loading" };
		if (listed.kind === "failed") return { kind: "failed", error: listed.error };
		const rows = listed.kind === "unavailable" ? [] : listed.rows;
		const things = classifyLevelThings({
			workspace,
			path,
			rows,
			grouping,
			level,
			mode,
			thingName: names.thing,
			kindTitle: names.kind,
			hasViews,
		});
		return { kind: "ready", things };
	}, [workspace, path, listed, grouping, level, mode, names, hasViews]);
}

export type SharedThingsProps = {
	readonly mode: Exclude<RailThings, "none">;
	readonly hasViews: (kind: KindName) => boolean;
	readonly thingFolds: WorkspaceFolds;
	readonly onSetThingFold: (key: string, open: boolean) => void;
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activeThing: ThingId | undefined;
	readonly inCoding: boolean;
	readonly onNavigate?: () => void;
};

/**
 * Wraps a present expanded place's (or root's) workspace/session children with its Things layer.
 * Calls `useManagedThings` exactly once per expanded place, and is only mounted when `things !== "none"`.
 */
export function PlaceLevelWithThings({
	workspace,
	path,
	depth,
	isRoot,
	hasWorkspaceChildren,
	children,
	mode,
	hasViews,
	thingFolds,
	onSetThingFold,
	activeWorkspace,
	activeThing,
	inCoding,
	onNavigate,
}: SharedThingsProps & {
	readonly workspace: WorkspaceId;
	readonly path: readonly WorkspaceId[];
	readonly depth: number;
	readonly isRoot: boolean;
	readonly hasWorkspaceChildren: boolean;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const rootLabel = useMessages(thingsMessages).t("root");
	const state = useLevelThingsData(workspace, path, "place", mode, hasViews);

	const sharedRowProps = {
		activeThing,
		activeWorkspace,
		inCoding,
		onNavigate,
		onSetThingFold,
		thingFolds,
	};

	const showEmpty = !isRoot && !hasWorkspaceChildren && state.kind === "ready" && !hasVisibleLevelThings(state.things);

	const hasOtherThings =
		state.kind === "ready" && state.things.here.length + state.things.aboveCount + state.things.hidden.length > 0;

	return (
		<>
			{state.kind === "ready"
				? state.things.content.map((row) => (
						<ThingRowItem
							activeThing={activeThing}
							activeWorkspace={activeWorkspace}
							depth={depth}
							inCoding={inCoding}
							key={row.thing}
							onNavigate={onNavigate}
							row={row}
						/>
					))
				: null}
			{children}
			{showEmpty ? (
				<li className="anw-rail-quiet" style={{ "--rail-depth": depth } as CSSProperties}>
					{t("emptyPlace")}
				</li>
			) : null}
			{mode === "all" ? (
				state.kind === "loading" ? (
					<li className="anw-rail-quiet" style={{ "--rail-depth": depth } as CSSProperties}>
						{t("loadingThings")}
					</li>
				) : state.kind === "failed" ? (
					<li className="anw-rail-thing-error" style={{ "--rail-depth": depth } as CSSProperties}>
						<ErrorLine text={`${t("thingsFailed")} ${state.error}`} />
					</li>
				) : hasOtherThings ? (
					<>
						{isRoot ? (
							<li className="anw-rail-things-label" data-coding-things-label="">
								{rootLabel}
							</li>
						) : null}
						<ThingGroupsAndFolds {...sharedRowProps} depth={depth} level={workspace} things={state.things} />
					</>
				) : null
			) : null}
		</>
	);
}

/**
 * Renders an expanded session's own non-fixed things. Mounted only when `things === "all"` and the session is open.
 */
export function SessionThingsChildren({
	workspace,
	path,
	depth,
	hasViews,
	thingFolds,
	onSetThingFold,
	activeWorkspace,
	activeThing,
	inCoding,
	onNavigate,
}: Omit<SharedThingsProps, "mode"> & {
	readonly workspace: WorkspaceId;
	readonly path: readonly WorkspaceId[];
	readonly depth: number;
}) {
	const { t } = useMessages(messages);
	const state = useLevelThingsData(workspace, path, "session", "all", hasViews);

	if (state.kind === "loading") {
		return (
			<li className="anw-rail-quiet" style={{ "--rail-depth": depth } as CSSProperties}>
				{t("loadingThings")}
			</li>
		);
	}
	if (state.kind === "failed") {
		return (
			<li className="anw-rail-thing-error" style={{ "--rail-depth": depth } as CSSProperties}>
				<ErrorLine text={`${t("thingsFailed")} ${state.error}`} />
			</li>
		);
	}
	if (!hasVisibleLevelThings(state.things)) {
		return (
			<li className="anw-rail-quiet" data-coding-empty-note="" style={{ "--rail-depth": depth } as CSSProperties}>
				{t("noThings")}
			</li>
		);
	}

	return (
		<>
			{state.things.content.map((row) => (
				<ThingRowItem
					activeThing={activeThing}
					activeWorkspace={activeWorkspace}
					depth={depth}
					inCoding={inCoding}
					key={row.thing}
					onNavigate={onNavigate}
					row={row}
				/>
			))}
			<ThingGroupsAndFolds
				activeThing={activeThing}
				activeWorkspace={activeWorkspace}
				depth={depth}
				inCoding={inCoding}
				level={workspace}
				onNavigate={onNavigate}
				onSetThingFold={onSetThingFold}
				thingFolds={thingFolds}
				things={state.things}
			/>
		</>
	);
}

function ThingGroupsAndFolds({
	level,
	things,
	depth,
	thingFolds,
	onSetThingFold,
	activeWorkspace,
	activeThing,
	inCoding,
	onNavigate,
}: {
	readonly level: WorkspaceId;
	readonly things: ClassifiedLevelThings;
	readonly depth: number;
	readonly thingFolds: WorkspaceFolds;
	readonly onSetThingFold: (key: string, open: boolean) => void;
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activeThing: ThingId | undefined;
	readonly inCoding: boolean;
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const aboveKey = `above:${level}`;
	const hiddenKey = `hidden:${level}`;
	const aboveOpen = thingFolds[aboveKey] === true;
	const hiddenOpen = thingFolds[hiddenKey] === true;

	return (
		<>
			{things.here.map((group) => (
				<ThingGroupItem
					activeThing={activeThing}
					activeWorkspace={activeWorkspace}
					among="here"
					depth={depth}
					group={group}
					inCoding={inCoding}
					key={group.group.key}
					level={level}
					onNavigate={onNavigate}
					onSetThingFold={onSetThingFold}
					thingFolds={thingFolds}
				/>
			))}
			{things.aboveCount > 0 ? (
				<ThingSectionFold
					count={things.aboveCount}
					depth={depth}
					fold="above"
					Icon={SubdirectoryArrowRightIcon}
					onToggle={(next) => onSetThingFold(aboveKey, next)}
					open={aboveOpen}
					title={t("fromAbove")}
				>
					{things.above.map((group) => (
						<ThingGroupItem
							activeThing={activeThing}
							activeWorkspace={activeWorkspace}
							among="above"
							depth={depth + 1}
							group={group}
							inCoding={inCoding}
							key={group.group.key}
							level={level}
							muted
							onNavigate={onNavigate}
							onSetThingFold={onSetThingFold}
							thingFolds={thingFolds}
						/>
					))}
				</ThingSectionFold>
			) : null}
			{things.hidden.length > 0 ? (
				<ThingSectionFold
					count={things.hidden.length}
					depth={depth}
					fold="hidden"
					Icon={VisibilityOffIcon}
					onToggle={(next) => onSetThingFold(hiddenKey, next)}
					open={hiddenOpen}
					title={t("disabled")}
				>
					{things.hidden.map((row) => (
						<ThingRowItem
							activeThing={activeThing}
							activeWorkspace={activeWorkspace}
							depth={depth + 1}
							folded="hidden"
							inCoding={inCoding}
							key={row.thing}
							muted
							onNavigate={onNavigate}
							row={row}
						/>
					))}
				</ThingSectionFold>
			) : null}
		</>
	);
}

function ThingSectionFold({
	fold,
	title,
	Icon,
	count,
	depth,
	open,
	onToggle,
	children,
}: {
	readonly fold: "above" | "hidden";
	readonly title: string;
	readonly Icon: ComponentType;
	readonly count: number;
	readonly depth: number;
	readonly open: boolean;
	readonly onToggle: (open: boolean) => void;
	readonly children: ReactNode;
}) {
	return (
		<li className="anw-rail-thing-muted" data-anw-rail-things-fold-item={fold}>
			<button
				aria-expanded={open}
				className="anw-rail-thing-fold"
				data-coding-things-fold={fold}
				onClick={() => onToggle(!open)}
				style={{ "--rail-depth": depth } as CSSProperties}
				type="button"
			>
				<span aria-hidden className="anw-rail-icon">
					<Icon />
				</span>
				<span className="anw-rail-name">{title}</span>
				<span className="anw-rail-thing-fold-end">
					<span className="anw-rail-thing-count">{count}</span>
					<span aria-hidden className="anw-rail-thing-caret">
						<KeyboardArrowDownIcon />
					</span>
				</span>
			</button>
			{open ? <ul className="anw-rail-tree">{children}</ul> : null}
		</li>
	);
}

function ThingGroupItem({
	group: { group, rows },
	level,
	among,
	depth,
	muted = false,
	thingFolds,
	onSetThingFold,
	activeWorkspace,
	activeThing,
	inCoding,
	onNavigate,
}: {
	readonly group: ClassifiedThingGroup;
	readonly level: WorkspaceId;
	readonly among: "here" | "above";
	readonly depth: number;
	readonly muted?: boolean;
	readonly thingFolds: WorkspaceFolds;
	readonly onSetThingFold: (key: string, open: boolean) => void;
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activeThing: ThingId | undefined;
	readonly inCoding: boolean;
	readonly onNavigate?: () => void;
}) {
	const [only] = rows;
	if (rows.length === 1 && only !== undefined) {
		return (
			<ThingRowItem
				activeThing={activeThing}
				activeWorkspace={activeWorkspace}
				depth={depth}
				folded={among === "above" ? "above" : undefined}
				inCoding={inCoding}
				muted={muted}
				onNavigate={onNavigate}
				row={only}
			/>
		);
	}

	const foldKey = `group:${level}:${among}:${group.key}`;
	const open = thingFolds[foldKey] === true;
	const GroupIcon = group.icon;

	return (
		<li className={muted ? "anw-rail-thing-muted" : undefined} data-coding-group-item={group.key}>
			<button
				aria-expanded={open}
				className="anw-rail-thing-fold"
				data-coding-things-group={group.key}
				onClick={() => onSetThingFold(foldKey, !open)}
				style={{ "--rail-depth": depth } as CSSProperties}
				type="button"
			>
				<span aria-hidden className="anw-rail-icon">
					<GroupIcon />
				</span>
				<span className="anw-rail-name">{group.title}</span>
				<span className="anw-rail-thing-fold-end">
					<span className="anw-rail-thing-count">{rows.length}</span>
					<span aria-hidden className="anw-rail-thing-caret">
						<KeyboardArrowDownIcon />
					</span>
				</span>
			</button>
			{open ? (
				<ul className="anw-rail-tree">
					{rows.map((row) => (
						<ThingRowItem
							activeThing={activeThing}
							activeWorkspace={activeWorkspace}
							depth={depth + 1}
							folded={among === "above" ? "above" : undefined}
							inCoding={inCoding}
							key={row.thing}
							muted={muted}
							onNavigate={onNavigate}
							row={row}
						/>
					))}
				</ul>
			) : null}
		</li>
	);
}

type ThingDialog = { readonly kind: "rename" } | { readonly kind: "move" } | { readonly kind: "delete" };

const ThingRowItem = memo(function ThingRowItem({
	row,
	depth,
	folded,
	muted = false,
	activeWorkspace,
	activeThing,
	inCoding,
	onNavigate,
}: {
	readonly row: ClassifiedThingRow;
	readonly depth: number;
	readonly folded?: "above" | "hidden";
	readonly muted?: boolean;
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activeThing: ThingId | undefined;
	readonly inCoding: boolean;
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const iconOf = useKindIcon();
	const names = useNames();
	const narrow = useNarrowViewport();
	const menuPopup = usePopup();
	const contextPopup = usePopup();
	const [sheetOpen, setSheetOpen] = useState(false);
	const [activeDialog, setActiveDialog] = useState<ThingDialog | undefined>(undefined);

	const menuHeld = menuPopup.open || contextPopup.open || sheetOpen || activeDialog !== undefined;
	const ownHold = useWorkspace(menuHeld ? row.workspace : undefined, INFO_READ);
	const ownCan = ownHold.kind === "ready" ? ownHold.held.can : undefined;

	const permissions = resolveThingManagementPermissions(row, {
		canRename: ownCan?.rename !== undefined,
		canMove: ownCan?.move !== undefined,
		canHide: ownCan?.hide !== undefined,
	});

	// Close an open dialog if permissions are revoked while open.
	useEffect(() => {
		if (activeDialog === undefined || ownHold.kind !== "ready") return;
		if (activeDialog.kind === "rename" && !permissions.canRename) setActiveDialog(undefined);
		else if (activeDialog.kind === "move" && !permissions.canMove) setActiveDialog(undefined);
		else if (activeDialog.kind === "delete" && !permissions.canDelete) setActiveDialog(undefined);
	}, [activeDialog, ownHold.kind, permissions.canRename, permissions.canMove, permissions.canDelete]);

	const renameThing =
		permissions.canRename && ownCan?.rename !== undefined
			? async (name: string, ctx: Context) => {
					await ownCan.rename!.renameThing({ thing: row.thing, name }, ctx);
				}
			: undefined;

	const toggleHidden =
		(permissions.canHide || permissions.canShow) && ownCan?.hide !== undefined
			? async (ctx: Context) => {
					await ownCan.hide!.hideThing({ thing: row.thing, shown: row.hidden }, ctx);
				}
			: undefined;

	const removeThing =
		permissions.canDelete && ownCan?.move !== undefined
			? async (ctx: Context) => {
					await ownCan.move!.removeThing({ thing: row.thing }, ctx);
				}
			: undefined;

	const active = activeWorkspace === row.workspace && activeThing === row.thing;
	const href = thingHrefOf(row, links, inCoding);
	const KindIcon = iconOf(row.thingKind);
	const kindLabel = names.kind(row.thingKind);

	const openThing = () => {
		onNavigate?.();
		const { target, destination } = thingDestinationOf(row, inCoding);
		links.open(target, destination);
	};

	const openSettings = () => {
		onNavigate?.();
		links.open({ kind: "thing", workspace: row.workspace, thing: row.thing }, SETTINGS_FACE);
	};

	// Long-press on touch opens the row sheet without triggering navigation.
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
	useEffect(
		() => () => {
			if (longPressTimer.current !== null) {
				clearTimeout(longPressTimer.current);
				longPressTimer.current = null;
			}
			longPressOrigin.current = null;
		},
		[],
	);

	const onTouchStart = (event: TouchEvent<HTMLElement>) => {
		if (event.touches.length !== 1) return;
		const touch = event.touches[0]!;
		longPressFired.current = false;
		longPressOrigin.current = { x: touch.clientX, y: touch.clientY };
		longPressTimer.current = setTimeout(() => {
			longPressTimer.current = null;
			longPressFired.current = true;
			if (narrow) setSheetOpen(true);
			else menuPopup.onOpenChange(true);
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
		onNavigate?.();
	};

	const showOrigin = row.from !== null && row.from !== row.path[0];
	const hasMeta = row.kindTitle !== undefined || showOrigin;

	const menuProps = {
		row,
		permissions,
		onOpen: openThing,
		onOpenSettings: openSettings,
		onRename: renameThing,
		onToggleHidden: toggleHidden,
		onOpenDialog: setActiveDialog,
	};

	const rowInner = (
		<>
			<a
				aria-current={active ? "page" : undefined}
				className="anw-rail-link"
				data-active={active ? "" : undefined}
				data-coding-thing={row.thing}
				href={href}
				onClick={onLinkClick}
			>
				<span className="anw-rail-icon">
					<KindIcon />
				</span>
				<span className="anw-rail-name">{row.name}</span>
			</a>
			<span className="anw-rail-end">
				{hasMeta ? (
					<span className="anw-rail-thing-meta">
						{row.kindTitle !== undefined ? <span data-coding-thing-kind="">{row.kindTitle}</span> : null}
						{showOrigin && row.from !== null ? (
							<ThingOriginName from={row.from} hasPrefix={row.kindTitle !== undefined} />
						) : null}
					</span>
				) : null}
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
									<ThingMenuContent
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

	const rowClassName = muted
		? "anw-rail-row anw-rail-thing-row anw-rail-thing-muted"
		: "anw-rail-row anw-rail-thing-row";

	return (
		<li data-coding-folded={folded} data-coding-item={row.thing}>
			{narrow ? (
				<>
					<div
						className={rowClassName}
						data-active={active ? "true" : undefined}
						data-anw-rail-thing-kind={row.thingKind}
						onTouchCancel={clearLongPress}
						onTouchEnd={clearLongPress}
						onTouchMove={onTouchMove}
						onTouchStart={onTouchStart}
						style={{ "--rail-depth": depth } as CSSProperties}
					>
						{rowInner}
					</div>
					{sheetOpen ? (
						<ThingMenuSheet
							{...menuProps}
							Icon={KindIcon}
							line={kindLabel === row.name ? null : kindLabel}
							onClose={() => setSheetOpen(false)}
						/>
					) : null}
				</>
			) : (
				<ContextMenu.Root popup={contextPopup}>
					<ContextMenu.Trigger
						render={
							<div
								className={rowClassName}
								data-active={active ? "true" : undefined}
								data-anw-rail-thing-kind={row.thingKind}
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
								<ThingMenuContent
									{...menuProps}
									onCloseMenu={() => contextPopup.onOpenChange(false)}
									parts={ContextMenu}
								/>
							</ContextMenu.Popup>
						</ContextMenu.Positioner>
					</ContextMenu.Portal>
				</ContextMenu.Root>
			)}
			{activeDialog?.kind === "rename" && renameThing !== undefined ? (
				<RenameThingDialog
					initialName={row.name}
					onClose={() => setActiveDialog(undefined)}
					onRename={renameThing}
				/>
			) : null}
			{activeDialog?.kind === "move" && permissions.canMove ? (
				<MoveDialog
					from={row.workspace}
					kind={row.thingKind}
					moving="thing"
					name={row.name}
					onClose={() => setActiveDialog(undefined)}
					thing={row.thing}
				/>
			) : null}
			{activeDialog?.kind === "delete" && removeThing !== undefined ? (
				<ConfirmSheet
					act={t("deleteConfirm")}
					onClose={() => setActiveDialog(undefined)}
					onConfirm={removeThing}
					text={t("deleteThingWarning")}
					title={t("deleteTitle", row.name)}
				/>
			) : null}
		</li>
	);
});

function ThingOriginName({ from, hasPrefix }: { readonly from: WorkspaceId; readonly hasPrefix: boolean }) {
	const hold = useWorkspace(from, INFO_READ);
	const names = useNames();
	if (hold.kind !== "ready") return null;
	const { kind, name } = hold.held.data.info;
	return (
		<>
			{hasPrefix ? " · " : null}
			<span data-coding-thing-from={from}>{names.place(kind, name)}</span>
		</>
	);
}

type ThingMenuParts = Pick<typeof Menu, "Item" | "Separator">;

type SharedThingMenuProps = {
	readonly row: ClassifiedThingRow;
	readonly permissions: ThingManagementPermissions;
	readonly onOpen: () => void;
	readonly onOpenSettings: () => void;
	readonly onRename: ((name: string, ctx: Context) => Promise<void>) | undefined;
	readonly onToggleHidden: ((ctx: Context) => Promise<void>) | undefined;
	readonly onOpenDialog: (dialog: ThingDialog) => void;
};

function ThingMenuContent({
	parts,
	onCloseMenu,
	row,
	permissions,
	onOpen,
	onOpenSettings,
	onToggleHidden,
	onOpenDialog,
}: SharedThingMenuProps & {
	readonly parts: ThingMenuParts;
	readonly onCloseMenu: () => void;
}) {
	const { t } = useMessages(messages);
	const hideAction = useAction();
	const shownRef = useRef(false);
	useEffect(() => {
		shownRef.current = true;
		return () => {
			shownRef.current = false;
		};
	}, []);

	const { Item, Separator } = parts;
	const canToggleVisibility = (permissions.canHide || permissions.canShow) && onToggleHidden !== undefined;

	return (
		<>
			<ErrorLine text={hideAction.error} />
			<Item icon={<OpenInNewIcon />} key="anw.rail.thing.open" onClick={onOpen}>
				{t("open")}
			</Item>
			<Item icon={<SettingsIcon />} key="anw.rail.thing.settings" onClick={onOpenSettings}>
				{t("openSettings")}
			</Item>
			{permissions.canRename || permissions.canMove || canToggleVisibility ? <Separator /> : null}
			{permissions.canRename ? (
				<Item
					closeOnClick
					icon={<EditIcon />}
					key="anw.rail.thing.rename"
					onClick={() => onOpenDialog({ kind: "rename" })}
				>
					{t("rename")}
				</Item>
			) : null}
			{permissions.canMove ? (
				<Item
					closeOnClick
					icon={<MoveUpIcon />}
					key="anw.rail.thing.move"
					onClick={() => onOpenDialog({ kind: "move" })}
				>
					{t("move")}
				</Item>
			) : null}
			{canToggleVisibility ? (
				<Item
					closeOnClick={false}
					disabled={hideAction.pending}
					icon={row.hidden ? <VisibilityIcon /> : <VisibilityOffIcon />}
					key="anw.rail.thing.hide"
					onClick={() => {
						void hideAction.run(onToggleHidden).then((result) => {
							if (result.kind === "done" && shownRef.current) onCloseMenu();
						});
					}}
				>
					{row.hidden ? t("showThing") : t("hideThing")}
				</Item>
			) : null}
			{permissions.canDelete ? (
				<>
					<Separator />
					<Item
						className="anw-rail-menu-danger"
						closeOnClick
						icon={<DeleteIcon />}
						key="anw.rail.thing.delete"
						onClick={() => onOpenDialog({ kind: "delete" })}
					>
						{t("delete")}
					</Item>
				</>
			) : null}
		</>
	);
}

function ThingMenuSheet({
	Icon,
	line,
	onClose,
	row,
	permissions,
	onOpen,
	onOpenSettings,
	onRename,
	onToggleHidden,
	onOpenDialog,
}: SharedThingMenuProps & {
	readonly Icon: ComponentType;
	readonly line: string | null;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const hideAction = useAction();
	const pendingDialog = useRef<ThingDialog | undefined>(undefined);

	const handleClose = () => {
		onClose();
		const next = pendingDialog.current;
		pendingDialog.current = undefined;
		if (next !== undefined) onOpenDialog(next);
	};

	const canToggleVisibility = (permissions.canHide || permissions.canShow) && onToggleHidden !== undefined;

	return (
		<RowSheet Icon={Icon} line={line} onClose={handleClose} onRename={onRename} title={row.name}>
			{({ close, rename }) => (
				<>
					<ErrorLine text={hideAction.error} />
					<RowList>
						<ActionRow
							Icon={OpenInNewIcon}
							label={t("open")}
							onChoose={() => {
								close();
								onOpen();
							}}
							plain
						/>
						<ActionRow
							Icon={SettingsIcon}
							label={t("openSettings")}
							onChoose={() => {
								close();
								onOpenSettings();
							}}
							plain
						/>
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
						{canToggleVisibility ? (
							<ActionRow
								disabled={hideAction.pending}
								Icon={row.hidden ? VisibilityIcon : VisibilityOffIcon}
								label={row.hidden ? t("showThing") : t("hideThing")}
								onChoose={() => {
									void hideAction.run(onToggleHidden).then((result) => {
										if (result.kind === "done") close();
									});
								}}
								plain
							/>
						) : null}
					</RowList>
					{permissions.canDelete ? (
						<RowList>
							<ActionRow
								danger
								Icon={DeleteIcon}
								label={t("delete")}
								onChoose={() => {
									pendingDialog.current = { kind: "delete" };
									close();
								}}
							/>
						</RowList>
					) : null}
				</>
			)}
		</RowSheet>
	);
}

function RenameThingDialog({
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
