// Shared rail body rendered identically inside pi.coding's RailView, the global desktop sidebar,
// and the global mobile swipe drawer.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { type KindName, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	AddThing,
	useMessages,
	useMessageText,
	useRegistry,
	useSheet,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { ALL_RAIL_MODE_ID, type RailAppOverride, type RailModeEntry, RailModes } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { useRailMode } from "./rail-state.ts";
import { AllWorkspacesTree } from "./rail-tree.tsx";

const NEW_SHEET = "anw-rail-new";
const PI_READ = ["info"] as const;

export function UnifiedRail({
	root = PI_WORKSPACE,
	activeWorkspace,
	activePath,
	currentAppId,
	customOverride,
	inCoding = false,
	onNavigate,
}: {
	readonly root?: WorkspaceId;
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activePath: readonly WorkspaceId[];
	readonly currentAppId: string | undefined;
	readonly customOverride?: RailAppOverride;
	readonly inCoding?: boolean;
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const registeredModes = useRegistry(RailModes) ?? [];
	const piHold = useWorkspace(PI_WORKSPACE, PI_READ);
	const piWorkspace =
		piHold.kind === "ready" && piHold.held.data.info.present ? piHold.held.data.info.workspace : undefined;
	const sheet = useSheet();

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

	const newStartKind: KindName | undefined = activeMode?.onNew?.workspaceKind;
	const newLabel = activeMode?.onNew ? text(activeMode.onNew.label) : t("newItem");

	const handleNew = () => {
		if (activeMode?.onNew?.run) {
			onNavigate?.();
			activeMode.onNew.run();
			return;
		}
		onNavigate?.();
		sheet.open(NEW_SHEET);
	};

	const canMakeNew = activeMode?.onNew?.run !== undefined || piWorkspace !== undefined;
	const CustomAppView = customOverride?.mode === "custom" ? customOverride.component : undefined;

	return (
		<div className="anw-rail-body" data-anw-rail-mode={effectiveModeId}>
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
						) : canMakeNew ? (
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
								activeWorkspace={activeWorkspace}
								inCoding={inCoding}
								onNavigate={onNavigate}
								root={root}
							/>
						)}
					</div>
				</>
			)}
			{sheet.isOpen(NEW_SHEET) && piWorkspace !== undefined ? (
				<AddThing
					onAdded={sheet.close}
					onClose={sheet.close}
					opens
					start={newStartKind ? { kind: newStartKind } : undefined}
					workspace={piWorkspace}
				/>
			) : null}
		</div>
	);
}
