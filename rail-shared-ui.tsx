// Shared UI primitives and hooks used across `anw.rail` views:
// - `useActiveTarget`: extracts active workspace/path/thing from the current route
// - `useLongPress`: touch long-press gesture handler for mobile row menus
// - `RenameDialog`: shared rename modal for workspaces and things
// - `RailFootSearchPortal`: mounts `CommandMenuButton` in `[data-coding-rail-foot]` next to Inbox

import { Button, Input } from "@earendil-works/elanor-react";
import { type Context, NAME_MAX, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type Menu, SheetFrame, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { CommandMenuButton } from "@earendil-works/pi-roam/v1/web/commands";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { type FormEvent, type TouchEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { messages } from "./messages.ts";

export type MenuParts = Pick<typeof Menu, "Item" | "Separator">;

export type EntityDialog = { readonly kind: "rename" } | { readonly kind: "move" } | { readonly kind: "delete" };

const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_PX = 10;

/** Extracts the active workspace path, workspace ID, and thing ID from the current Pi Roam route. */
export function useActiveTarget(): {
	readonly activePath: readonly WorkspaceId[];
	readonly activeWorkspace: WorkspaceId | undefined;
	readonly activeThing: ThingId | undefined;
} {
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

/**
 * Touch long-press handler for rail rows. Cancels if the finger moves beyond `LONG_PRESS_MOVE_PX`,
 * and exposes `consumeFired()` so click handlers can suppress navigation after a long-press fires.
 */
export function useLongPress({
	enabled = true,
	onLongPress,
}: {
	readonly enabled?: boolean;
	readonly onLongPress: () => void;
}) {
	const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const originRef = useRef<{ x: number; y: number } | null>(null);
	const firedRef = useRef(false);
	const callbackRef = useRef(onLongPress);
	callbackRef.current = onLongPress;

	const clear = useCallback(() => {
		if (timerRef.current !== null) {
			clearTimeout(timerRef.current);
			timerRef.current = null;
		}
		originRef.current = null;
	}, []);

	useEffect(() => clear, [clear]);

	const onTouchStart = useCallback(
		(event: TouchEvent<HTMLElement>) => {
			if (!enabled || event.touches.length !== 1) return;
			const touch = event.touches[0];
			if (!touch) return;
			clear();
			firedRef.current = false;
			originRef.current = { x: touch.clientX, y: touch.clientY };
			timerRef.current = setTimeout(() => {
				timerRef.current = null;
				firedRef.current = true;
				callbackRef.current();
			}, LONG_PRESS_MS);
		},
		[clear, enabled],
	);

	const onTouchMove = useCallback(
		(event: TouchEvent<HTMLElement>) => {
			const origin = originRef.current;
			if (!origin || event.touches.length !== 1) {
				if (origin) clear();
				return;
			}
			const touch = event.touches[0];
			if (!touch) return;
			if (
				Math.abs(touch.clientX - origin.x) > LONG_PRESS_MOVE_PX ||
				Math.abs(touch.clientY - origin.y) > LONG_PRESS_MOVE_PX
			) {
				clear();
			}
		},
		[clear],
	);

	const consumeFired = useCallback((): boolean => {
		if (!firedRef.current) return false;
		firedRef.current = false;
		return true;
	}, []);

	return { onTouchStart, onTouchMove, clear, consumeFired };
}

/** Shared rename dialog for both workspace rows and thing rows. */
export function RenameDialog({
	initialName,
	onRename,
	onClose,
}: {
	readonly initialName: string;
	readonly onRename: (name: string, ctx: Context) => Promise<void>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [draft, setDraft] = useState(initialName);
	const inputRef = useRef<HTMLInputElement>(null);

	useLayoutEffect(() => {
		inputRef.current?.focus();
		inputRef.current?.select();
	}, []);

	const trimmed = draft.trim();
	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (action.pending || trimmed === "") return;
		if (trimmed === initialName.trim()) {
			onClose();
			return;
		}
		void action
			.run((ctx) => onRename(trimmed, ctx))
			.then((result) => {
				if (result.kind === "done") onClose();
			});
	};

	return (
		<SheetFrame onClose={onClose} title={t("renameTitle", initialName)}>
			<form className="anw-rail-rename-form" onSubmit={onSubmit}>
				<Input
					aria-label={t("rename")}
					autoComplete="off"
					maxLength={NAME_MAX}
					onValueChange={setDraft}
					placeholder={t("renamePlaceholder")}
					readOnly={action.pending}
					ref={inputRef}
					value={draft}
				/>
				<ErrorLine text={action.error} />
				<div className="anw-rail-rename-actions">
					<Button disabled={action.pending} hierarchy="secondary" onClick={onClose} type="button">
						{t("cancel")}
					</Button>
					<Button disabled={action.pending || trimmed === ""} type="submit">
						{t("save")}
					</Button>
				</div>
			</form>
		</SheetFrame>
	);
}

const RAIL_HOST_SELECTOR =
	"[data-coding-sidebar], [data-anw-rail-sidebar], [data-coding-drawer-kept], [data-anw-rail-drawer-kept]";
const FOOT_ANCHOR_SELECTORS = [
	"[data-coding-inbox-entry]",
	"[data-coding-things-switch]",
	"[data-coding-pi-settings]",
] as const;

function findFootInsertBefore(foot: HTMLElement): Element | null {
	for (const selector of FOOT_ANCHOR_SELECTORS) {
		const found: Element | null = foot.querySelector(selector);
		if (!found) continue;
		let child: Element = found;
		while (child.parentElement !== null && child.parentElement !== foot) {
			child = child.parentElement;
		}
		if (child.parentElement === foot) return child;
	}
	return null;
}

/**
 * Portals `CommandMenuButton` into the enclosing sidebar/drawer's `[data-coding-rail-foot]` row right next to
 * the Inbox button, keeping full compatibility with both Pi Roam's default `RailFootView` and `svx.look`'s
 * custom footer without conflicting over the `RailFootView` component token.
 */
export function RailFootSearchPortal({ onPress }: { readonly onPress?: () => void }) {
	const probeRef = useRef<HTMLSpanElement>(null);
	const [slot, setSlot] = useState<HTMLSpanElement | null>(null);

	useLayoutEffect(() => {
		const probe = probeRef.current;
		if (!probe) return;
		const container = probe.closest<HTMLElement>(RAIL_HOST_SELECTOR);
		if (!container) return;

		const host = document.createElement("span");
		host.className = "anw-rail-foot-search";
		host.setAttribute("data-anw-rail-foot-search", "");

		const sync = () => {
			const foot = container.querySelector<HTMLElement>("[data-coding-rail-foot]");
			if (!foot) {
				if (host.parentNode !== null) host.remove();
				setSlot(null);
				return;
			}
			const before = findFootInsertBefore(foot);
			if (host.parentElement !== foot || host.nextElementSibling !== before) {
				if (before !== null) foot.insertBefore(host, before);
				else foot.appendChild(host);
			}
			setSlot(host);
		};

		sync();
		const observer = new MutationObserver(sync);
		observer.observe(container, { childList: true, subtree: true });

		return () => {
			observer.disconnect();
			host.remove();
			setSlot(null);
		};
	}, []);

	return (
		<>
			<span aria-hidden hidden ref={probeRef} />
			{slot !== null ? createPortal(<CommandMenuButton onPress={onPress} tipSide="top" />, slot) : null}
		</>
	);
}
