// Collapsible Archive section, archived rows, and restore/delete menus for `anw.rail`.

import { IconButton } from "@earendil-works/elanor-react";
import type { ArchivedRow, Context, EpochMs, ViewId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ActionRow,
	Apps,
	ArchiveIcon,
	ConfirmSheet,
	ContextMenu,
	DeleteIcon,
	ErrorLine,
	FolderIcon,
	homePath,
	KeyboardArrowDownIcon,
	Menu,
	MoreHorizIcon,
	RowList,
	RowSheet,
	UnarchiveIcon,
	useAction,
	useArchived,
	useHeld,
	useKindIcon,
	useLinkHref,
	useLinks,
	useMessages,
	useNames,
	useNarrowViewport,
	usePopup,
	useRegistry,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComponentType, type CSSProperties, memo, useEffect, useMemo, useRef, useState } from "react";
import { messages } from "./messages.ts";
import {
	ARCHIVE_APP_ID,
	ARCHIVE_PREVIEW_LIMIT_EVENT,
	ARCHIVE_PREVIEW_LIMIT_PREF_KEY,
	ARCHIVE_PREVIEW_LIMIT_STORAGE_KEY,
	clampArchivePreviewLimit,
	DEFAULT_ARCHIVE_PREVIEW_LIMIT,
	effectiveArchivePreviewTimestamp,
	selectArchivePreviewRows,
} from "./rail-archive-preview.ts";
import { type MenuParts, useLongPress } from "./rail-shared-ui.tsx";
import { resolveArchivedRowPermissions, useArchiveOpen } from "./rail-state.ts";

const INFO_READ = ["info"] as const;
const PREF_CURRENT = ["current"] as const;
const ARCHIVE_SCREEN = { screen: "anw.rail" } as const;

function readStoredArchivePreviewLimit(): number {
	try {
		if (typeof localStorage === "undefined") return DEFAULT_ARCHIVE_PREVIEW_LIMIT;
		const raw = localStorage.getItem(ARCHIVE_PREVIEW_LIMIT_STORAGE_KEY);
		if (raw === null) return DEFAULT_ARCHIVE_PREVIEW_LIMIT;
		return clampArchivePreviewLimit(raw);
	} catch {
		return DEFAULT_ARCHIVE_PREVIEW_LIMIT;
	}
}

/**
 * Reads the user's configured rail archive preview limit (`N`, default `5`),
 * preferring the server-synced `pi.preferences` value when `anw.archive` is loaded
 * and mirroring/falling back to `localStorage` for immediate cross-view updates.
 */
function useArchivePreviewLimit(): number {
	const [localLimit, setLocalLimit] = useState<number>(readStoredArchivePreviewLimit);
	const prefHold = useHeld(MyPreferences, { key: ARCHIVE_PREVIEW_LIMIT_PREF_KEY }, PREF_CURRENT);
	const prefCurrent = prefHold.kind === "ready" ? prefHold.held.data.current : undefined;
	const serverLimit =
		prefCurrent !== undefined && prefCurrent.version > 0 && typeof prefCurrent.value === "number"
			? clampArchivePreviewLimit(prefCurrent.value)
			: undefined;

	useEffect(() => {
		if (typeof window === "undefined") return;
		const onStorage = (event: StorageEvent) => {
			if (event.key === ARCHIVE_PREVIEW_LIMIT_STORAGE_KEY) {
				setLocalLimit(readStoredArchivePreviewLimit());
			}
		};
		const onCustom = (event: Event) => {
			const detail = (event as CustomEvent<unknown>).detail;
			setLocalLimit(clampArchivePreviewLimit(detail));
		};
		window.addEventListener("storage", onStorage);
		window.addEventListener(ARCHIVE_PREVIEW_LIMIT_EVENT, onCustom);
		return () => {
			window.removeEventListener("storage", onStorage);
			window.removeEventListener(ARCHIVE_PREVIEW_LIMIT_EVENT, onCustom);
		};
	}, []);

	return serverLimit ?? localLimit;
}

/** Discovers `anw.archive.app` dynamically via Pi Roam's `Apps` registry (zero hard coupling). */
function useArchiveAppId(): ViewId | undefined {
	const registered = useRegistry(Apps);
	return useMemo(() => {
		const entry = registered?.byId.get(ARCHIVE_APP_ID as ViewId);
		return entry?.value.id;
	}, [registered]);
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
	const archiveAppId = useArchiveAppId();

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
					<ArchivedRows archiveAppId={archiveAppId} onNavigate={onNavigate} root={root} />
				</div>
			) : null}
		</section>
	);
});

function ArchiveViewAllItem({
	archiveAppId,
	onNavigate,
}: {
	readonly archiveAppId: ViewId;
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const based = useLinkHref();

	return (
		<li>
			<a
				className="anw-rail-row anw-rail-archive-view-all"
				data-anw-rail-archive-view-all=""
				href={based(homePath([], archiveAppId))}
				onClick={onNavigate ? () => onNavigate() : undefined}
				style={{ "--rail-depth": 1 } as CSSProperties}
			>
				{t("viewAllInArchive")}
			</a>
		</li>
	);
}

function ArchivedRows({
	root,
	archiveAppId,
	onNavigate,
}: {
	readonly root: WorkspaceId;
	readonly archiveAppId: ViewId | undefined;
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const archived = useArchived(root, ARCHIVE_SCREEN);
	const previewLimit = useArchivePreviewLimit();

	const selection = useMemo(() => {
		if (archived.kind !== "ready") return undefined;
		return selectArchivePreviewRows(archived.rows, previewLimit, archived.moreAfter);
	}, [archived, previewLimit]);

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
	if (selection === undefined) return null;
	if (archived.rows.length === 0) {
		return (
			<>
				<div className="anw-rail-quiet anw-rail-archive-note" data-anw-rail-archive-note="">
					{t("nothingArchived")}
				</div>
				{archiveAppId !== undefined ? (
					<ul className="anw-rail-tree anw-rail-archive-list" data-anw-rail-archived={root}>
						<ArchiveViewAllItem archiveAppId={archiveAppId} onNavigate={onNavigate} />
					</ul>
				) : null}
			</>
		);
	}

	return (
		<ul className="anw-rail-tree anw-rail-archive-list" data-anw-rail-archived={root}>
			{selection.rows.map((row) => (
				<ArchivedRowItem key={row.workspace} onNavigate={onNavigate} root={root} row={row} />
			))}
			{archiveAppId !== undefined ? (
				<ArchiveViewAllItem archiveAppId={archiveAppId} onNavigate={onNavigate} />
			) : archived.moreAfter ? (
				<ArchivedMoreItem more={archived.more} />
			) : null}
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

	const longPress = useLongPress({
		enabled: narrow && canManage,
		onLongPress: () => setSheetOpen(true),
	});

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

	const displayAt = effectiveArchivePreviewTimestamp(row);
	const timeEl =
		displayAt > 0 ? (
			<span className="anw-rail-archived-time">
				<TimeAgo at={displayAt as EpochMs} />
			</span>
		) : null;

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
				onClick={() => {
					if (longPress.consumeFired()) return;
					void action.run(restoreAndOpen);
				}}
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
						onTouchCancel={longPress.clear}
						onTouchEnd={longPress.clear}
						onTouchMove={longPress.onTouchMove}
						onTouchStart={longPress.onTouchStart}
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
