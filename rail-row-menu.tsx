// Context menu, mobile action sheet, and action resolver for workspace/session rows in `anw.rail`.

import { ContextMenu as BaseContextMenu } from "@base-ui/react/context-menu";
import { Menu as ElanorMenu } from "@earendil-works/elanor-react";
import type { Context, ViewId } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	AppsIcon,
	ArchiveIcon,
	AutoAwesomeIcon,
	CheckIcon,
	ChevronRightIcon,
	ChoiceRow,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	KeepIcon,
	KeepOffIcon,
	type Links,
	MoveUpIcon,
	OpenInNewIcon,
	type RegisteredApp,
	RowHeading,
	RowList,
	RowSheet,
	SettingsIcon,
	useAction,
	useLinks,
	useMessages,
	useMessageText,
} from "@earendil-works/pi-roam/v1/web";
import type { RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { type ComponentType, useEffect, useMemo, useRef } from "react";
import type { RailAppOpener, RailRowAction, RailRowContext } from "./contract.web.ts";
import { messages } from "./messages.ts";
import type { EntityDialog, MenuParts } from "./rail-shared-ui.tsx";
import type { RowManagementPermissions } from "./rail-state.ts";
import { SETTINGS_FACE } from "./rail-things.ts";

export type CodingActionLike = {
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
};

export type SharedRowMenuProps = {
	readonly rowContext: RailRowContext;
	readonly codingRailRow: RailRow;
	readonly customizerActions: readonly RailRowAction[] | undefined;
	readonly globalActions: readonly RailRowAction[] | undefined;
	readonly codingRowActions: readonly CodingActionLike[] | undefined;
	readonly codingActions: readonly CodingActionLike[] | undefined;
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
	readonly onOpenDialog: (dialog: EntityDialog) => void;
};

type ResolvedAction = {
	readonly id: string;
	readonly title: string;
	readonly icon?: ComponentType;
	readonly order: number;
	readonly run: () => Promise<void>;
};

function openWorkspaceInApp(
	app: RegisteredApp,
	rowContext: RailRowContext,
	appOpeners: ReadonlyMap<ViewId, RailAppOpener> | undefined,
	links: Pick<Links, "open">,
	onNavigate?: () => void,
): void {
	onNavigate?.();
	const opener = appOpeners?.get(app.id);
	if (opener?.open) {
		opener.open(rowContext, links);
		return;
	}
	links.open({ kind: "workspace", workspace: rowContext.workspace }, { kind: "app", app: app.id });
}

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

		const addCodingAction = (action: CodingActionLike) => {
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

export function RowMenuContent({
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
											<ElanorMenu.Item
												icon={<Icon />}
												key={`open:${app.id}`}
												onClick={() => openWorkspaceInApp(app, rowContext, appOpeners, links, onNavigate)}
											>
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

export function RowMenuSheet({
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
	const pendingDialog = useRef<EntityDialog | undefined>(undefined);
	const customItems = useResolvedRowActions({
		rowContext,
		codingRailRow,
		customizerActions,
		globalActions,
		codingRowActions,
		codingActions,
	});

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
												onChoose={() => {
													close();
													openWorkspaceInApp(app, rowContext, appOpeners, links, onNavigate);
												}}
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
