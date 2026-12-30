// Global desktop collapsible sidebar + mobile swipeable drawer (`pageHold`) for every non-Coding app.
// Steps aside when CodingApp is active (Coding renders `UnifiedRail` via our `RailView` replacement),
// when an app opts out via `RailAppOverrides`, or on bare/loading screens.

import { Drawer, IconButton, Sidebar, Stack, Tooltip } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	AddIcon,
	DockToRightIcon,
	homePath,
	MenuIcon,
	navigate,
	useLinks,
	useMe,
	useMessages,
	useNarrowViewport,
	usePageSlot,
	usePageView,
	useRegistry,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem, usePhoneNavigation, useSharedPhoneBar } from "@earendil-works/pi-roam/v1/web/chrome";
import { type RailFootModel, RailFootView, useDrawerSwipe } from "@earendil-works/pi-roam/v1/web/coding";
import { CommandMenuButton } from "@earendil-works/pi-roam/v1/web/commands";
import { useDrawnPage, useModalRouteView, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import {
	type CSSProperties,
	type KeyboardEvent,
	type PointerEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { CodingRailWidth, CodingSidebarCollapsed, CodingSidebarSwitches } from "./coding-slots.ts";
import { CollapsedRailDock } from "./collapsed-dock.tsx";
import { type RailAppOverride, RailAppOverrides } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { railPlugin } from "./plugin.ts";
import { clampDesktopWidth, DEFAULT_DESKTOP_WIDTH, formatDesktopOffset, MIN_DESKTOP_WIDTH } from "./rail-state.ts";
import { RailNewThingDialog, type RailNewThingRequest, UnifiedRail } from "./unified-rail.tsx";
import { useWaitingCount } from "./waiting-count.ts";

const INFO = ["info"] as const;
const SETTINGS_FACE = { kind: "settings" } as const;
const KEY_STEP = 16;

/** Explicit user dismissal reasons accepted from Base UI's Drawer.Root onOpenChange. */
const DISMISS_REASONS = new Set(["outside-press", "escape-key", "swipe", "close-press", "close-watcher"]);

/** Page-level hold mounting the unified desktop sidebar / mobile drawer outside CodingApp. */
export function GlobalRailHold() {
	const narrow = useNarrowViewport();
	const me = useMe();
	const page = useDrawnPage(usePageView());
	const overrides = useRegistry(RailAppOverrides);
	const [signedIn, setSignedIn] = useState(false);
	if (!signedIn && me !== undefined) setSignedIn(true);

	const currentAppId = page.kind === "app" ? page.app.id : undefined;
	const inCoding = currentAppId === CodingApp;
	const bare = page.kind === "loading" || (page.kind === "app" && page.app.chrome === "app");
	const override = currentAppId !== undefined ? overrides?.get(currentAppId) : undefined;
	const optedOut = override?.mode === "opt-out";
	const active = !inCoding && !bare && !optedOut;

	if (!signedIn) return null;

	if (narrow) {
		return <MobileRailDrawer active={active} currentAppId={currentAppId} customOverride={override} />;
	}

	if (!active) return null;

	return <DesktopRailSidebar currentAppId={currentAppId} customOverride={override} />;
}

function useActiveTarget() {
	const route = useRoute();
	const activePath: readonly WorkspaceId[] = route.kind === "target" ? route.path : [];
	const activeWorkspace: WorkspaceId | undefined =
		route.kind === "target" && (route.target.kind === "workspace" || route.target.kind === "thing")
			? route.target.workspace
			: undefined;
	const activeThing: ThingId | undefined =
		route.kind === "target" && route.target.kind === "thing" ? route.target.thing : undefined;
	return { activePath, activeWorkspace, activeThing };
}

function useRailFootModel(frame: RailFootModel["frame"], onBeforeNavigate?: () => void): RailFootModel {
	const { t } = useMessages(messages);
	const links = useLinks();
	const me = useMe();
	const shared = useSharedPhoneBar();
	const [switches, setSwitches] = usePageSlot(CodingSidebarSwitches);
	const piHold = useWorkspace(PI_WORKSPACE, INFO);
	const piInfo = piHold.kind === "ready" ? piHold.held.data.info : undefined;
	const waitingCount = useWaitingCount();
	const isPerson = me?.kind === "person";

	return useMemo((): RailFootModel => {
		const settings =
			piInfo?.present === true
				? {
						pressed: false,
						toggle: () => {
							onBeforeNavigate?.();
							links.open({ kind: "workspace", workspace: piInfo.workspace }, SETTINGS_FACE);
						},
					}
				: undefined;
		const inbox =
			!isPerson || (frame.kind === "drawer" && shared)
				? undefined
				: {
						pressed: false,
						toggle: () => {
							onBeforeNavigate?.();
							navigate(homePath(["~inbox"], CodingApp));
						},
						label: waitingCount > 0 ? t("inboxCount", waitingCount) : t("inbox"),
						tip: t("inbox"),
						waiting: waitingCount > 0,
					};
		return {
			frame,
			settings,
			inbox,
			things: { shown: switches.things, show: (things) => setSwitches({ things }) },
		};
	}, [frame, isPerson, links, onBeforeNavigate, piInfo, setSwitches, shared, switches.things, t, waitingCount]);
}

function DesktopRailSidebar({
	currentAppId,
	customOverride,
}: {
	readonly currentAppId: string | undefined;
	readonly customOverride: RailAppOverride | undefined;
}) {
	const { t } = useMessages(messages);
	const { activePath, activeWorkspace, activeThing } = useActiveTarget();
	const [collapsed, setCollapsed] = usePageSlot(CodingSidebarCollapsed);
	const [storedWidth, setStoredWidth] = usePageSlot(CodingRailWidth);
	const [draggedWidth, setDraggedWidth] = useState<number | undefined>(undefined);
	const [measuredWidth, setMeasuredWidth] = useState(DEFAULT_DESKTOP_WIDTH);
	const sidebarRef = useRef<HTMLElement>(null);
	const [newThing, setNewThing] = useState<RailNewThingRequest | undefined>(undefined);
	const closeNewThing = useCallback(() => setNewThing(undefined), []);
	const piHold = useWorkspace(PI_WORKSPACE, INFO);
	const piWorkspace =
		piHold.kind === "ready" && piHold.held.data.info.present ? piHold.held.data.info.workspace : undefined;

	const activeWidth = draggedWidth ?? storedWidth ?? undefined;

	// Track the laid-out width for the splitter's ARIA value (including default and CSS-clamped widths).
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-measure laid-out width when activeWidth changes.
	useLayoutEffect(() => {
		if (collapsed) return;
		const element = sidebarRef.current;
		if (element !== null) setMeasuredWidth(Math.round(element.getBoundingClientRect().width));
	}, [collapsed, activeWidth]);

	// Shift pi.chrome's <main> cleanly beside the fixed sidebar using the exact same CSS clamp as the shell.
	useLayoutEffect(() => {
		const root = document.documentElement;
		root.setAttribute("data-anw-rail-desktop", collapsed ? "collapsed" : "expanded");
		root.style.setProperty("--anw-rail-desktop-offset", formatDesktopOffset(collapsed, activeWidth));
		return () => {
			root.removeAttribute("data-anw-rail-desktop");
			root.style.removeProperty("--anw-rail-desktop-offset");
		};
	}, [collapsed, activeWidth]);

	const frame = useMemo((): RailFootModel["frame"] => ({ kind: "sidebar", collapsed }), [collapsed]);
	const footModel = useRailFootModel(frame);

	const dragCleanupRef = useRef<(() => void) | null>(null);
	useEffect(() => () => dragCleanupRef.current?.(), []);

	const onSplitterPointerDown = useCallback(
		(event: PointerEvent<HTMLElement>) => {
			const element = sidebarRef.current;
			if (event.button !== 0 || element === null) return;
			event.preventDefault();
			dragCleanupRef.current?.();
			const handle = event.currentTarget;
			handle.setPointerCapture(event.pointerId);
			const from = event.clientX;
			const start = element.getBoundingClientRect().width;
			let rafId: number | undefined;
			let latestClientX = from;
			const cleanup = () => {
				if (rafId !== undefined) {
					cancelAnimationFrame(rafId);
					rafId = undefined;
				}
				handle.removeEventListener("pointermove", onMove);
				handle.removeEventListener("pointerup", onEnd);
				handle.removeEventListener("pointercancel", onEnd);
				if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
			};
			const onMove = (moved: globalThis.PointerEvent) => {
				latestClientX = moved.clientX;
				if (rafId !== undefined) return;
				rafId = requestAnimationFrame(() => {
					rafId = undefined;
					setDraggedWidth(clampDesktopWidth(start + (latestClientX - from)));
				});
			};
			const onEnd = (ended: globalThis.PointerEvent) => {
				cleanup();
				setStoredWidth(clampDesktopWidth(start + (ended.clientX - from)));
				setDraggedWidth(undefined);
			};
			dragCleanupRef.current = cleanup;
			handle.addEventListener("pointermove", onMove);
			handle.addEventListener("pointerup", onEnd);
			handle.addEventListener("pointercancel", onEnd);
		},
		[setStoredWidth],
	);

	const onSplitterKeyDown = useCallback(
		(event: KeyboardEvent<HTMLElement>) => {
			const step = event.key === "ArrowLeft" ? -KEY_STEP : event.key === "ArrowRight" ? KEY_STEP : undefined;
			const element = sidebarRef.current;
			if (step === undefined || element === null) return;
			event.preventDefault();
			setStoredWidth(clampDesktopWidth(element.getBoundingClientRect().width + step));
		},
		[setStoredWidth],
	);

	return (
		<div
			className="anw-rail-desktop-shell"
			data-collapsed={collapsed ? "" : undefined}
			style={
				collapsed || activeWidth === undefined
					? undefined
					: ({ "--anw-rail-width": `${activeWidth}px` } as CSSProperties)
			}
		>
			<Sidebar.Root
				className="anw-rail-desktop-sidebar"
				collapsed={collapsed}
				onCollapsedChange={setCollapsed}
				render={<aside aria-label={t("rail")} data-anw-rail-sidebar="" ref={sidebarRef} />}
			>
				{collapsed ? (
					<>
						<Stack align="center" className="anw-rail-compact-top" direction="column" gap="small">
							{piWorkspace !== undefined ? (
								<Tooltip.Root>
									<Tooltip.Trigger
										render={
											<IconButton
												aria-label={t("newItem")}
												density="compact"
												hierarchy="tertiary"
												onClick={() => setNewThing({ workspace: piWorkspace })}
											/>
										}
									>
										<AddIcon />
									</Tooltip.Trigger>
									<Tooltip.Portal>
										<Tooltip.Positioner side="inline-end">
											<Tooltip.Popup data-coding-tip="">{t("newItem")}</Tooltip.Popup>
										</Tooltip.Positioner>
									</Tooltip.Portal>
								</Tooltip.Root>
							) : null}
							<CommandMenuButton tipSide="inline-end" />
						</Stack>
						<CollapsedRailDock
							activePath={activePath}
							activeWorkspace={activeWorkspace}
							currentAppId={currentAppId}
						/>
					</>
				) : null}
				<div className="anw-rail-desktop-content">
					<nav aria-label={t("rail")} className="anw-rail-nav" data-anw-rail="" data-coding-rail={PI_WORKSPACE}>
						{collapsed ? null : (
							<UnifiedRail
								activePath={activePath}
								activeThing={activeThing}
								activeWorkspace={activeWorkspace}
								currentAppId={currentAppId}
								customOverride={customOverride}
								onNewThing={setNewThing}
							/>
						)}
					</nav>
				</div>
				<Sidebar.Footer>
					<RailFootView model={footModel} />
				</Sidebar.Footer>
			</Sidebar.Root>
			{collapsed ? null : (
				// biome-ignore lint/a11y/useSemanticElements: focusable vertical splitter follows ARIA separator pattern.
				<div
					aria-label={t("resizeRail")}
					aria-orientation="vertical"
					aria-valuemin={MIN_DESKTOP_WIDTH}
					aria-valuenow={measuredWidth}
					className="anw-rail-splitter"
					onKeyDown={onSplitterKeyDown}
					onPointerDown={onSplitterPointerDown}
					role="separator"
					tabIndex={0}
				/>
			)}
			<RailNewThingDialog onClose={closeNewThing} request={newThing} />
		</div>
	);
}

function MobileRailDrawer({
	active,
	currentAppId,
	customOverride,
}: {
	readonly active: boolean;
	readonly currentAppId: string | undefined;
	readonly customOverride: RailAppOverride | undefined;
}) {
	const { t } = useMessages(messages);
	const { activePath, activeWorkspace, activeThing } = useActiveTarget();
	const modal = useModalRouteView();
	const shared = useSharedPhoneBar();

	// Keep drawer open state in synchronous React state (not useSheet()) so iOS Safari never auto-closes it.
	const [drawerOpen, setDrawerOpen] = useState(false);
	const openDrawer = useCallback(() => setDrawerOpen(true), []);
	const closeDrawer = useCallback(() => setDrawerOpen(false), []);
	// Hoist AddThing above the drawer body so closing the drawer on `+` does not unmount the dialog.
	const [newThing, setNewThing] = useState<RailNewThingRequest | undefined>(undefined);
	const closeNewThing = useCallback(() => setNewThing(undefined), []);

	useEffect(() => {
		if (!active) setDrawerOpen(false);
	}, [active]);

	const mainRef = useRef<HTMLElement | null>(null);
	useEffect(() => {
		const root = document.documentElement;
		if (!active) {
			root.removeAttribute("data-anw-rail-mobile-swipe");
			mainRef.current?.removeAttribute("data-anw-rail-mobile-swipe");
			mainRef.current = null;
			return;
		}
		const attach = () => {
			const el = document.querySelector("main");
			if (mainRef.current && mainRef.current !== el) {
				mainRef.current.removeAttribute("data-anw-rail-mobile-swipe");
			}
			mainRef.current = el;
			if (el) {
				el.setAttribute("data-anw-rail-mobile-swipe", "");
				root.setAttribute("data-anw-rail-mobile-swipe", "");
			}
			return el !== null;
		};
		let observer: MutationObserver | undefined;
		if (!attach()) {
			observer = new MutationObserver(() => {
				if (attach()) observer?.disconnect();
			});
			observer.observe(document.body, { childList: true, subtree: true });
		}
		return () => {
			observer?.disconnect();
			root.removeAttribute("data-anw-rail-mobile-swipe");
			mainRef.current?.removeAttribute("data-anw-rail-mobile-swipe");
			mainRef.current = null;
		};
	}, [active]);

	const swipeEnabled = active && modal.kind === "none";
	const swipe = useDrawerSwipe({
		side: "start",
		within: mainRef,
		enabled: swipeEnabled,
		open: drawerOpen,
		onOpen: openDrawer,
	});

	const opening = active && (drawerOpen || swipe.swiping);
	useEffect(() => {
		const focused = document.activeElement;
		if (opening && focused instanceof HTMLElement && mainRef.current?.contains(focused)) {
			focused.blur();
		}
	}, [opening]);

	const button = useMemo(
		() => (
			<IconButton
				aria-label={t("openRail")}
				className={shared ? undefined : "anw-rail-open-btn"}
				data-anw-rail-open=""
				density={shared ? "default" : "compact"}
				hierarchy="tertiary"
				onClick={openDrawer}
			>
				{shared ? <DockToRightIcon /> : <MenuIcon />}
			</IconButton>
		),
		[openDrawer, shared, t],
	);

	const frame = useMemo((): RailFootModel["frame"] => ({ kind: "drawer", close: closeDrawer }), [closeDrawer]);
	const footModel = useRailFootModel(frame, closeDrawer);
	const belowBar = shared ? "anw-rail-below-bar" : undefined;

	return (
		<>
			{active ? (
				shared ? (
					<SharedPhoneRailButton rail={button} />
				) : (
					<TitleBarItem id={railPlugin.id("rail-open")}>{button}</TitleBarItem>
				)
			) : null}
			<Drawer.Root
				onOpenChange={(nextOpen, details) => {
					if (!nextOpen && DISMISS_REASONS.has(details?.reason ?? "")) closeDrawer();
				}}
				open={opening}
				swipeDirection="left"
			>
				<Drawer.Portal keepMounted>
					<Drawer.Backdrop className={belowBar} ref={swipe.backdrop} />
					<Drawer.Viewport className={belowBar}>
						<Drawer.Popup
							className="anw-rail-drawer"
							data-anw-rail-drawer={opening ? "" : undefined}
							data-anw-rail-drawer-kept=""
							initialFocus={swipe.swiping ? false : undefined}
							ref={swipe.popup}
						>
							<Drawer.Title className="anw-rail-sr-only">{t("rail")}</Drawer.Title>
							<nav
								aria-label={t("rail")}
								className="anw-rail-nav"
								data-anw-rail=""
								data-coding-rail={PI_WORKSPACE}
							>
								{opening ? (
									<UnifiedRail
										activePath={activePath}
										activeThing={activeThing}
										activeWorkspace={activeWorkspace}
										currentAppId={currentAppId}
										customOverride={customOverride}
										onNavigate={closeDrawer}
										onNewThing={setNewThing}
									/>
								) : null}
							</nav>
							<RailFootView model={footModel} />
						</Drawer.Popup>
					</Drawer.Viewport>
				</Drawer.Portal>
			</Drawer.Root>
			<RailNewThingDialog onClose={closeNewThing} request={newThing} />
		</>
	);
}

function SharedPhoneRailButton({ rail }: { readonly rail: ReactNode }) {
	usePhoneNavigation({ rail, row: null, notice: undefined });
	return null;
}
