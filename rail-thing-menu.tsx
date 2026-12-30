// Context menu and mobile action sheet for Thing rows in `anw.rail`.

import type { Context } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	MoveUpIcon,
	OpenInNewIcon,
	RowList,
	RowSheet,
	SettingsIcon,
	useAction,
	useMessages,
	VisibilityIcon,
	VisibilityOffIcon,
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, useEffect, useRef } from "react";
import { messages } from "./messages.ts";
import type { EntityDialog, MenuParts } from "./rail-shared-ui.tsx";
import type { ClassifiedThingRow, ThingManagementPermissions } from "./rail-things.ts";

export type SharedThingMenuProps = {
	readonly row: ClassifiedThingRow;
	readonly permissions: ThingManagementPermissions;
	readonly onOpen: () => void;
	readonly onOpenSettings: () => void;
	readonly onRename: ((name: string, ctx: Context) => Promise<void>) | undefined;
	readonly onToggleHidden: ((ctx: Context) => Promise<void>) | undefined;
	readonly onOpenDialog: (dialog: EntityDialog) => void;
};

export function ThingMenuContent({
	parts,
	onCloseMenu,
	row,
	permissions,
	onOpen,
	onOpenSettings,
	onToggleHidden,
	onOpenDialog,
}: SharedThingMenuProps & {
	readonly parts: MenuParts;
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

export function ThingMenuSheet({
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
	const pendingDialog = useRef<EntityDialog | undefined>(undefined);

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
