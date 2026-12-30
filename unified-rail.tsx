// Shared rail body rendered identically inside pi.coding's RailView, the global desktop sidebar,
// and the global mobile swipe drawer.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	AddThing,
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	CalendarMonthIcon,
	CheckIcon,
	FolderIcon,
	HistoryIcon,
	Menu,
	MenuIcon,
	RestartAltIcon,
	TitleIcon,
	useMessages,
	useMessageText,
	usePopup,
	useRegistry,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useMemo, useRef, useState } from "react";
import { ExpandedAppSwitcher } from "./collapsed-dock.tsx";
import { ALL_RAIL_MODE_ID, type RailAppOverride, type RailModeEntry, RailModes } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { ArchiveSection } from "./rail-archive.tsx";
import { RailFootSearchPortal } from "./rail-shared-ui.tsx";
import { type RailSortField, SORT_FIELDS } from "./rail-sort.ts";
import {
	dispatchRailNewAction,
	type RailNewThingRequest,
	resolveRailNewAction,
	useManualOrders,
	useRailMode,
	useRailSort,
} from "./rail-state.ts";
import { AllWorkspacesTree } from "./rail-tree.tsx";

const PI_READ = ["info"] as const;

export type { RailNewThingRequest };

/** Shared AddThing host rendered above unmounting rail containers (e.g. mobile drawer, collapsed sidebar). */
export function RailNewThingDialog({
	request,
	onClose,
}: {
	readonly request: RailNewThingRequest | undefined;
	readonly onClose: () => void;
}) {
	if (request === undefined) return null;
	return (
		<AddThing
			onAdded={onClose}
			onClose={onClose}
			opens
			start={request.startKind !== undefined ? { kind: request.startKind } : undefined}
			workspace={request.workspace}
		/>
	);
}

function SortArrowsIcon() {
	return (
		<svg aria-hidden="true" fill="none" height="16" viewBox="0 0 16 16" width="16">
			<title>Sort</title>
			<path
				d="M5.25 3.25v9.5m0-9.5L3 5.5m2.25-2.25L7.5 5.5M10.75 12.75v-9.5m0 9.5L8.5 10.5m2.25 2.25L13 10.5"
				stroke="currentColor"
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth="1.35"
			/>
		</svg>
	);
}

function RailSortMenu() {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const { sort, pickSort, setPlacesFirst } = useRailSort();
	const { orders, clearManualOrders } = useManualOrders();
	const hasManualOrders = Object.keys(orders).length > 0;

	const labelOf = (field: RailSortField): string => {
		switch (field) {
			case "updated":
				return t("sortUpdated");
			case "created":
				return t("sortCreated");
			case "name":
				return t("sortName");
			case "manual":
				return t("sortManual");
		}
	};

	const iconOf = (field: RailSortField) => {
		switch (field) {
			case "updated":
				return <HistoryIcon />;
			case "created":
				return <CalendarMonthIcon />;
			case "name":
				return <TitleIcon />;
			case "manual":
				return <MenuIcon />;
		}
	};

	const activeLabel = `${t("sortBy")}: ${labelOf(sort.field)}`;

	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={activeLabel}
						className="anw-rail-sort-btn"
						data-anw-rail-sort=""
						data-sort-field={sort.field}
						density="compact"
						hierarchy="tertiary"
						onClick={(event) => event.stopPropagation()}
						title={activeLabel}
					/>
				}
			>
				<SortArrowsIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup className="anw-rail-menu">
						{SORT_FIELDS.map(({ field, directional }) => {
							const active = sort.field === field;
							const endAdornment = active ? (
								directional ? (
									sort.direction === "ascending" ? (
										<ArrowUpwardIcon />
									) : (
										<ArrowDownwardIcon />
									)
								) : (
									<CheckIcon />
								)
							) : undefined;
							return (
								<Menu.Item
									closeOnClick={false}
									endAdornment={endAdornment}
									icon={iconOf(field)}
									key={field}
									onClick={() => pickSort(field)}
								>
									{labelOf(field)}
								</Menu.Item>
							);
						})}
						<Menu.Separator />
						<Menu.Item
							closeOnClick={false}
							disabled={sort.field === "manual"}
							endAdornment={sort.placesFirst ? <CheckIcon /> : undefined}
							icon={<FolderIcon />}
							onClick={() => setPlacesFirst(!sort.placesFirst)}
						>
							{t("placesFirst")}
						</Menu.Item>
						{sort.field === "manual" && hasManualOrders ? (
							<>
								<Menu.Separator />
								<Menu.Item icon={<RestartAltIcon />} onClick={clearManualOrders}>
									{t("resetManualOrder")}
								</Menu.Item>
							</>
						) : null}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

export function UnifiedRail({
	root = PI_WORKSPACE,
	activeWorkspace,
	activeThing,
	activePath,
	currentAppId,
	customOverride,
	inCoding = false,
	onNavigate,
	onCloseDrawer,
	onNewThing,
}: {
	readonly root?: WorkspaceId;
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activeThing?: ThingId;
	readonly activePath: readonly WorkspaceId[];
	readonly currentAppId: string | undefined;
	readonly customOverride?: RailAppOverride;
	readonly inCoding?: boolean;
	readonly onNavigate?: () => void;
	/** Optional mobile drawer closer for overlays like the command palette when `onNavigate` is omitted. */
	readonly onCloseDrawer?: () => void;
	/** Optional hoisted AddThing opener so closing an unmounting drawer does not kill the dialog. */
	readonly onNewThing?: (request: RailNewThingRequest) => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const bodyRef = useRef<HTMLDivElement>(null);
	const registeredModes = useRegistry(RailModes) ?? [];
	const piHold = useWorkspace(PI_WORKSPACE, PI_READ);
	const piWorkspace =
		piHold.kind === "ready" && piHold.held.data.info.present ? piHold.held.data.info.workspace : undefined;
	const [localNewThing, setLocalNewThing] = useState<RailNewThingRequest | undefined>(undefined);
	const closeLocalNewThing = useCallback(() => setLocalNewThing(undefined), []);

	const defaultModeId = useMemo(() => {
		if (currentAppId !== undefined) {
			const match = registeredModes.find((m) => m.defaultForApps?.includes(currentAppId));
			if (match) return match.id;
		}
		return ALL_RAIL_MODE_ID;
	}, [currentAppId, registeredModes]);

	const [rawModeId, setModeId] = useRailMode(defaultModeId);
	const activeMode: RailModeEntry | undefined = useMemo(
		() => registeredModes.find((m) => m.id === rawModeId),
		[registeredModes, rawModeId],
	);
	const effectiveModeId = activeMode ? activeMode.id : ALL_RAIL_MODE_ID;

	const newLabel = activeMode?.onNew ? text(activeMode.onNew.label) : t("newItem");
	const newAction = resolveRailNewAction(activeMode, piWorkspace);

	const handleNew = () => {
		dispatchRailNewAction(newAction, {
			onNavigate,
			onNewThing,
			onLocalNewThing: setLocalNewThing,
		});
	};

	const canMakeNew = newAction !== undefined;
	const closeDrawerForMenu = onCloseDrawer ?? onNavigate;
	const CustomAppView = customOverride?.mode === "custom" ? customOverride.component : undefined;

	return (
		<div className="anw-rail-body" data-anw-rail-mode={effectiveModeId} ref={bodyRef}>
			{CustomAppView ? (
				<div className="anw-rail-scroll">
					<CustomAppView activePath={activePath} activeWorkspace={activeWorkspace} onNavigate={onNavigate} />
				</div>
			) : (
				<>
					<div className="anw-rail-header">
						{registeredModes.length > 0 ? (
							<div className="anw-rail-toggle-bar">
								<div
									aria-label={t("railView")}
									className="anw-rail-segmented"
									data-anw-rail-mode-toggle=""
									role="tablist"
								>
									{registeredModes.map((mode) => (
										<button
											aria-selected={effectiveModeId === mode.id}
											className="anw-rail-segment"
											data-anw-rail-mode-btn={mode.id}
											key={mode.id}
											onClick={(event) => {
												event.stopPropagation();
												setModeId(mode.id);
											}}
											role="tab"
											type="button"
										>
											{text(mode.label)}
										</button>
									))}
									<button
										aria-selected={effectiveModeId === ALL_RAIL_MODE_ID}
										className="anw-rail-segment"
										data-anw-rail-mode-btn={ALL_RAIL_MODE_ID}
										onClick={(event) => {
											event.stopPropagation();
											setModeId(ALL_RAIL_MODE_ID);
										}}
										role="tab"
										type="button"
									>
										{t("all")}
									</button>
								</div>
								<div className="anw-rail-header-actions">
									{activeMode === undefined ? <RailSortMenu /> : null}
									{canMakeNew ? (
										<IconButton
											aria-label={newLabel}
											className="anw-rail-new-icon"
											data-anw-rail-new=""
											density="compact"
											hierarchy="tertiary"
											onClick={(event) => {
												event.stopPropagation();
												handleNew();
											}}
										>
											<AddIcon />
										</IconButton>
									) : null}
								</div>
							</div>
						) : (
							<div className="anw-rail-toggle-bar">
								{canMakeNew ? (
									<Button
										className="anw-rail-new-btn"
										data-anw-rail-new=""
										density="compact"
										hierarchy="tertiary"
										iconStart={<AddIcon />}
										onClick={handleNew}
									>
										{newLabel}
									</Button>
								) : null}
								<div className="anw-rail-header-actions">
									<RailSortMenu />
								</div>
							</div>
						)}
					</div>
					<div className="anw-rail-scroll">
						{activeMode ? (
							<activeMode.component
								activePath={activePath}
								activeWorkspace={activeWorkspace}
								onNavigate={onNavigate}
							/>
						) : (
							<AllWorkspacesTree
								activePath={activePath}
								activeThing={activeThing}
								activeWorkspace={activeWorkspace}
								inCoding={inCoding}
								onNavigate={onNavigate}
								root={root}
							/>
						)}
					</div>
					{activeMode === undefined ? <ArchiveSection onNavigate={onNavigate} root={root} /> : null}
				</>
			)}
			<ExpandedAppSwitcher currentAppId={currentAppId} onNavigate={onNavigate} />
			<RailFootSearchPortal anchorRef={bodyRef} onPress={closeDrawerForMenu} />
			<RailNewThingDialog onClose={closeLocalNewThing} request={localNewThing} />
		</div>
	);
}
