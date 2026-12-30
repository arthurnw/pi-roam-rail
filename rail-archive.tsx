// Collapsible Archive section, archived rows, and restore/delete menus for `anw.rail`.

import { IconButton } from "@earendil-works/elanor-react";
import type { ArchivedRow, Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ActionRow,
	ArchiveIcon,
	ConfirmSheet,
	ContextMenu,
	DeleteIcon,
	ErrorLine,
	FolderIcon,
	KeyboardArrowDownIcon,
	Menu,
	MoreHorizIcon,
	RowList,
	RowSheet,
	UnarchiveIcon,
	useAction,
	useArchived,
	useKindIcon,
	useLinks,
	useMessages,
	useNames,
	useNarrowViewport,
	usePopup,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComponentType, type CSSProperties, memo, useRef, useState } from "react";
import { messages } from "./messages.ts";
import { type MenuParts, useLongPress } from "./rail-shared-ui.tsx";
import { resolveArchivedRowPermissions, useArchiveOpen } from "./rail-state.ts";

const INFO_READ = ["info"] as const;
const ARCHIVE_SCREEN = { screen: "anw.rail" } as const;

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
