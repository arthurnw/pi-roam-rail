// Shared 52px collapsed desktop rail dock rendered inside both Coding's collapsed sidebar and
// the global collapsed sidebar for all other apps. Renders plugin-contributed dock sections
// (`RailCollapsedSections`) alongside a built-in 1-click App switcher.

import { Tooltip } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Apps, homePath, useLinkHref, useMessages, useMessageText, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { RailCollapsedSections } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { selectDockApps } from "./rail-state.ts";

/** Built-in App switcher sort order (plugin sections with order < 100 render above it, > 100 below). */
const APP_SWITCHER_ORDER = 100;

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
