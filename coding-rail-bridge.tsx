// Replacement for pi.coding's `RailView` component token: renders the exact same `UnifiedRail`
// inside Coding's AppFrame (both desktop sidebar and mobile drawer).

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import type { RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { RailAppOverrides } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { UnifiedRail } from "./unified-rail.tsx";

export function CodingRailView({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const route = useRoute();
	const overrides = useRegistry(RailAppOverrides);
	const override = overrides?.get(CodingApp);

	const activePath: readonly WorkspaceId[] = route.kind === "target" ? route.path : [];
	const activeWorkspace: WorkspaceId | undefined =
		route.kind === "target" && (route.target.kind === "workspace" || route.target.kind === "thing")
			? route.target.workspace
			: undefined;

	return (
		<nav
			aria-label={t("rail")}
			className="anw-rail-nav anw-rail-in-coding"
			data-anw-rail=""
			data-coding-rail={model.root}
		>
			<UnifiedRail
				activePath={activePath}
				activeWorkspace={activeWorkspace}
				currentAppId={CodingApp}
				customOverride={override}
				inCoding
				root={model.root}
			/>
		</nav>
	);
}
