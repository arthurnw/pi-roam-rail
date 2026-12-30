// Shared 52px collapsed desktop rail dock rendered inside both Coding's collapsed sidebar and
// the global collapsed sidebar for all other apps. Renders plugin-contributed dock sections
// (`RailCollapsedSections`), manually pinned places/sessions, and a built-in 1-click App switcher.

import { Tooltip } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	Apps,
	FolderIcon,
	homePath,
	useKindIcon,
	useLinkHref,
	useLinks,
	useMessages,
	useMessageText,
	useRegistry,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, type RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { type MouseEvent, useMemo } from "react";
import { RailAppOpeners, RailCollapsedSections, type RailRowContext, RailRowCustomizers } from "./contract.web.ts";
import { messages } from "./messages.ts";
import {
	COORDINATOR_DOCK_SECTION_ID,
	monogramOf,
	resolveDefaultApp,
	selectDockApps,
	shouldSkipInCollapsedPinnedDock,
	usePinnedWorkspaces,
	useWorkspaceDefaultApps,
} from "./rail-state.ts";

/** Built-in App switcher sort order (plugin sections with order < 100 render above it, > 100 below). */
const APP_SWITCHER_ORDER = 100;
const INFO_ACTIVITY_READ = ["info", "activity"] as const;

export function CollapsedRailDock({
	activePath,
	activeWorkspace,
	currentAppId,
}: {
	readonly activePath: readonly WorkspaceId[];
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly currentAppId: string | undefined;
}) {
	const sections = useRegistry(RailCollapsedSections) ?? [];

	const beforeApps = useMemo(() => sections.filter((section) => section.order < APP_SWITCHER_ORDER), [sections]);
	const afterApps = useMemo(() => sections.filter((section) => section.order >= APP_SWITCHER_ORDER), [sections]);
	const hasCoordinatorDock = useMemo(
		() => sections.some((section) => section.id === COORDINATOR_DOCK_SECTION_ID),
		[sections],
	);

	return (
		<div className="anw-rail-collapsed-dock" data-anw-rail-collapsed-dock="">
			{beforeApps.map((section) => {
				const Section = section.component;
				return (
					<div
						className="anw-rail-collapsed-section"
						data-anw-rail-collapsed-section={section.id}
						key={section.id}
					>
						<Section activePath={activePath} activeWorkspace={activeWorkspace} currentAppId={currentAppId} />
					</div>
				);
			})}
			<CollapsedPinnedDock
				activePath={activePath}
				activeWorkspace={activeWorkspace}
				hasCoordinatorDock={hasCoordinatorDock}
			/>
			<CollapsedAppSwitcher currentAppId={currentAppId} />
			{afterApps.map((section) => {
				const Section = section.component;
				return (
					<div
						className="anw-rail-collapsed-section"
						data-anw-rail-collapsed-section={section.id}
						key={section.id}
					>
						<Section activePath={activePath} activeWorkspace={activeWorkspace} currentAppId={currentAppId} />
					</div>
				);
			})}
		</div>
	);
}

function CollapsedPinnedDock({
	activePath,
	activeWorkspace,
	hasCoordinatorDock,
}: {
	readonly activePath: readonly WorkspaceId[];
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly hasCoordinatorDock: boolean;
}) {
	const { t } = useMessages(messages);
	const { pinnedIds } = usePinnedWorkspaces();
	const activeSet = useMemo(() => new Set<WorkspaceId>(activePath), [activePath]);

	if (pinnedIds.length === 0) return null;

	return (
		// biome-ignore lint/a11y/useSemanticElements: compact pinned workspace icon group inside collapsed rail.
		<div
			aria-label={t("pinned")}
			className="anw-rail-collapsed-pinned"
			data-anw-rail-collapsed-pinned=""
			role="group"
		>
			{pinnedIds.map((workspace) => (
				<CollapsedPinnedItem
					active={activeWorkspace === workspace || activeSet.has(workspace)}
					hasCoordinatorDock={hasCoordinatorDock}
					key={workspace}
					workspace={workspace}
				/>
			))}
		</div>
	);
}

function CollapsedPinnedItem({
	workspace,
	active,
	hasCoordinatorDock,
}: {
	readonly workspace: WorkspaceId;
	readonly active: boolean;
	readonly hasCoordinatorDock: boolean;
}) {
	const hold = useWorkspace(workspace, INFO_ACTIVITY_READ);
	const links = useLinks();
	const appsRegistry = useRegistry(Apps);
	const appOpeners = useRegistry(RailAppOpeners);
	const customizers = useRegistry(RailRowCustomizers);
	const codingRows = useRegistry(CodingRailRows);
	const iconOf = useKindIcon();
	const { defaults } = useWorkspaceDefaultApps();

	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	const activity = hold.kind === "ready" ? hold.held.data.activity : undefined;

	const installedAppIds = useMemo(
		() => (appsRegistry === undefined ? undefined : new Set(appsRegistry.byId.keys())),
		[appsRegistry],
	);

	if (!info?.present || activity === undefined) return null;
	if (shouldSkipInCollapsedPinnedDock(info.kind, hasCoordinatorDock)) return null;

	const isSession = info.kind === SessionWorkspace.name;
	const customizer = customizers?.get(info.kind);
	const codingRow = codingRows?.get(info.kind);

	const rowContext: RailRowContext = {
		workspace: info.workspace,
		workspaceKind: info.kind,
		name: info.name,
		path: info.parent !== null ? [info.parent, info.workspace] : [info.workspace],
		depth: 0,
		open: false,
		active,
		parentKind: info.kind,
		parentSummary: null,
		summary: activity.summary,
	};

	const codingRailRow: RailRow = {
		kind: "workspace",
		workspace: info.workspace,
		workspaceKind: info.kind,
		name: info.name,
		path: rowContext.path,
		presence: {
			kind: "present",
			touchedAt: activity.touchedAt,
			attention: activity.attention,
			summary: activity.summary,
			marks: {},
		},
		access: undefined,
	};

	const defaultApp = resolveDefaultApp({
		userDefault: defaults[info.workspace],
		ownOpensWith: info.opensWith,
		customizerApp: customizer?.app,
		parentOpensWith: undefined,
		installedAppIds,
		fallbackApp: CodingApp,
	});

	const href = links.href({ kind: "workspace", workspace: info.workspace }, { kind: "app", app: defaultApp });

	const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
		const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0;
		if (modified) return;
		if (customizer?.onOpen?.(rowContext, links) === true) {
			event.preventDefault();
			return;
		}
		const opener = appOpeners?.get(defaultApp);
		if (opener?.open) {
			event.preventDefault();
			opener.open(rowContext, links);
		}
	};

	const CustomIcon = customizer?.icon;
	const CodingIcon = !CustomIcon && !isSession ? codingRow?.icon : undefined;
	const BaseKindIcon = !CustomIcon && !CodingIcon && !isSession ? iconOf(info.kind) : undefined;
	const useMonogram = !CustomIcon && !CodingIcon && (isSession || !BaseKindIcon || BaseKindIcon === FolderIcon);

	const attention =
		isSession && activity.attention !== "none"
			? activity.attention === "working"
				? "working"
				: activity.attention === "failed"
					? "failed"
					: "unread"
			: undefined;

	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					// biome-ignore lint/a11y/useAnchorContent: tooltip trigger renders the icon or monogram inside the link.
					<a
						aria-current={active ? "page" : undefined}
						aria-label={info.name}
						className="anw-rail-collapsed-pin-btn"
						data-active={active ? "true" : undefined}
						data-anw-rail-pinned-item={info.workspace}
						href={href}
						onClick={onClick}
					/>
				}
			>
				{CustomIcon ? (
					<span aria-hidden className="anw-rail-collapsed-pin-icon">
						<CustomIcon row={rowContext} />
					</span>
				) : CodingIcon ? (
					<span aria-hidden className="anw-rail-collapsed-pin-icon">
						<CodingIcon row={codingRailRow} />
					</span>
				) : useMonogram ? (
					<span aria-hidden className="anw-rail-collapsed-pin-badge">
						{monogramOf(info.name)}
					</span>
				) : BaseKindIcon ? (
					<span aria-hidden className="anw-rail-collapsed-pin-icon">
						<BaseKindIcon />
					</span>
				) : null}
				{attention ? <span aria-hidden className="anw-rail-collapsed-pin-dot" data-status={attention} /> : null}
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner side="inline-end">
					<Tooltip.Popup data-coding-tip="">{info.name}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

function useDockApps() {
	const registered = useRegistry(Apps);
	return useMemo(() => {
		if (registered === undefined) return [];
		const all = [...registered.byId.values()].map(({ value }) => value);
		return selectDockApps(all);
	}, [registered]);
}

function CollapsedAppSwitcher({ currentAppId }: { readonly currentAppId: string | undefined }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const based = useLinkHref();
	const apps = useDockApps();

	if (apps.length === 0) return null;

	return (
		// biome-ignore lint/a11y/useSemanticElements: compact icon group inside navigation rail.
		<div aria-label={t("apps")} className="anw-rail-collapsed-apps" data-anw-rail-collapsed-apps="" role="group">
			{apps.map((app) => {
				const title = text(app.title);
				const active = app.id === currentAppId;
				const Icon = app.icon;
				return (
					<Tooltip.Root key={app.id}>
						<Tooltip.Trigger
							render={
								// biome-ignore lint/a11y/useAnchorContent: tooltip trigger renders the icon inside the link.
								<a
									aria-current={active ? "page" : undefined}
									aria-label={title}
									className="anw-rail-collapsed-app-btn"
									data-active={active ? "true" : undefined}
									data-anw-rail-app={app.id}
									href={based(homePath([], app.id))}
								/>
							}
						>
							<span aria-hidden className="anw-rail-collapsed-app-icon">
								<Icon />
							</span>
						</Tooltip.Trigger>
						<Tooltip.Portal>
							<Tooltip.Positioner side="inline-end">
								<Tooltip.Popup data-coding-tip="">{title}</Tooltip.Popup>
							</Tooltip.Positioner>
						</Tooltip.Portal>
					</Tooltip.Root>
				);
			})}
		</div>
	);
}

/** Compact horizontal app switcher strip rendered at the bottom of the expanded rail (desktop + mobile). */
export function ExpandedAppSwitcher({
	currentAppId,
	onNavigate,
}: {
	readonly currentAppId: string | undefined;
	readonly onNavigate?: () => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const based = useLinkHref();
	const apps = useDockApps();

	if (apps.length === 0) return null;

	return (
		// biome-ignore lint/a11y/useSemanticElements: compact horizontal app switcher strip inside navigation rail.
		<div aria-label={t("apps")} className="anw-rail-expanded-apps" data-anw-rail-expanded-apps="" role="group">
			{apps.map((app) => {
				const title = text(app.title);
				const active = app.id === currentAppId;
				const Icon = app.icon;
				return (
					<Tooltip.Root key={app.id}>
						<Tooltip.Trigger
							render={
								// biome-ignore lint/a11y/useAnchorContent: tooltip trigger renders the icon inside the link.
								<a
									aria-current={active ? "page" : undefined}
									aria-label={title}
									className="anw-rail-expanded-app-btn"
									data-active={active ? "true" : undefined}
									data-anw-rail-app={app.id}
									href={based(homePath([], app.id))}
									onClick={() => onNavigate?.()}
								/>
							}
						>
							<span aria-hidden className="anw-rail-expanded-app-icon">
								<Icon />
							</span>
						</Tooltip.Trigger>
						<Tooltip.Portal>
							<Tooltip.Positioner side="top">
								<Tooltip.Popup data-coding-tip="">{title}</Tooltip.Popup>
							</Tooltip.Positioner>
						</Tooltip.Portal>
					</Tooltip.Root>
				);
			})}
		</div>
	);
}
