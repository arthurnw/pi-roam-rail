// Web facet for `anw.rail`:
// 1. Serves extension registries (`RailModes`, `RailRowCustomizers`, `RailRowActions`, `RailAppOverrides`).
// 2. Replaces `pi.coding`'s `RailView` so Coding renders the unified rail.
// 3. Mounts `GlobalRailHold` so every other app gets the matching desktop collapsible sidebar and mobile swipe drawer.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import { RailView } from "@earendil-works/pi-roam/v1/web/coding";
import { CodingRailView } from "./coding-rail-bridge.tsx";
import {
	RailAppOpeners,
	RailAppOverrides,
	RailCollapsedSections,
	RailModes,
	RailRowActions,
	RailRowCustomizers,
} from "./contract.web.ts";
import { GlobalRailHold } from "./global-rail.tsx";
import { messages } from "./messages.ts";
import {
	composeAppOpeners,
	composeAppOverrides,
	composeCollapsedSections,
	composeModes,
	composeRowActions,
	composeRowCustomizers,
} from "./registries.ts";
import "./rail.css";

export default defineFacet((host, self) => {
	self.contribute(Translations, messages.translations);
	host.serve(RailModes, { compose: composeModes });
	host.serve(RailRowCustomizers, { compose: composeRowCustomizers });
	host.serve(RailRowActions, { compose: composeRowActions });
	host.serve(RailAppOverrides, { compose: composeAppOverrides });
	host.serve(RailAppOpeners, { compose: composeAppOpeners });
	host.serve(RailCollapsedSections, { compose: composeCollapsedSections });
	self.contribute(Components, [componentOf(RailView, CodingRailView, { replaces: true })]);
	pageHold(self, GlobalRailHold);
});
