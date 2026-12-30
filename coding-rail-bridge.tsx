// Replacement for pi.coding's `RailView` component token: renders the exact same `UnifiedRail`
// inside Coding's AppFrame (both desktop sidebar and mobile drawer), plus `CollapsedRailDock`
// when Coding's desktop sidebar is collapsed.

import { Drawer } from "@earendil-works/elanor-react";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { useMessages, useNarrowViewport, usePageSlot, useRegistry } from "@earendil-works/pi-roam/v1/web";
import type { RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useCallback, useRef, useState } from "react";
import { CodingSidebarCollapsed } from "./coding-slots.ts";
import { CollapsedRailDock } from "./collapsed-dock.tsx";
import { RailAppOverrides } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { RailNewThingDialog, type RailNewThingRequest, UnifiedRail } from "./unified-rail.tsx";

export function CodingRailView({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const route = useRoute();
	const narrow = useNarrowViewport();
	const [collapsed] = usePageSlot(CodingSidebarCollapsed);
	const overrides = useRegistry(RailAppOverrides);
	const override = overrides?.get(CodingApp);
	const showCollapsedDock = !narrow && collapsed;
	const [newThing, setNewThing] = useState<RailNewThingRequest | undefined>(undefined);
	const closeNewThing = useCallback(() => setNewThing(undefined), []);
	const drawerCloseRef = useRef<HTMLButtonElement>(null);
	const closeCodingDrawer = useCallback(() => {
		drawerCloseRef.current?.click();
	}, []);

	const activePath: readonly WorkspaceId[] = route.kind === "target" ? route.path : [];
	const activeWorkspace: WorkspaceId | undefined =
		route.kind === "target" && (route.target.kind === "workspace" || route.target.kind === "thing")
			? route.target.workspace
			: undefined;
	const activeThing: ThingId | undefined =
		route.kind === "target" && route.target.kind === "thing" ? route.target.thing : undefined;

	return (
		<nav
			aria-label={t("rail")}
			className="anw-rail-nav anw-rail-in-coding"
			data-anw-rail=""
			data-coding-rail={model.root}
			data-collapsed={showCollapsedDock ? "" : undefined}
		>
			{showCollapsedDock ? (
				<CollapsedRailDock activePath={activePath} activeWorkspace={activeWorkspace} currentAppId={CodingApp} />
			) : null}
			<div className="anw-rail-expanded-host" data-hidden={showCollapsedDock ? "" : undefined}>
				{showCollapsedDock ? null : (
					<UnifiedRail
						activePath={activePath}
						activeThing={activeThing}
						activeWorkspace={activeWorkspace}
						currentAppId={CodingApp}
						customOverride={override}
						inCoding
						onCloseDrawer={narrow ? closeCodingDrawer : undefined}
						onNewThing={setNewThing}
						root={model.root}
					/>
				)}
			</div>
			{narrow ? (
				<Drawer.Close
					aria-hidden="true"
					className="anw-rail-sr-only"
					ref={drawerCloseRef}
					tabIndex={-1}
					type="button"
				/>
			) : null}
			<RailNewThingDialog onClose={closeNewThing} request={newThing} />
		</nav>
	);
}
