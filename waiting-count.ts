// Actionable Inbox request count for the rail footer badge outside Coding.

import { RequestInbox, type RequestView } from "@earendil-works/pi-roam/v1";
import { PageConnection, useAction, useHeld, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";

const READ = ["revision"] as const;
const PAGE = 100;
const PAGES_MAX = 5;

export function useWaitingCount(): number {
	const hold = useHeld(RequestInbox, {}, READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const connection = useRegistry(PageConnection);
	const connected = connection === undefined || connection === "connected";
	const { overlap } = useAction(held);
	const [count, setCount] = useState(0);

	useEffect(() => {
		if (held === undefined || !connected || revision === undefined) return;
		let current = true;
		void overlap(async (ctx) => {
			let total = 0;
			let after: RequestView["request"] | undefined;
			for (let page = 0; page < PAGES_MAX; page++) {
				const read = await held.plain.actionablePage(
					{ limit: PAGE, ...(after === undefined ? {} : { after }) },
					ctx,
				);
				total += read.rows.length;
				after = read.next;
				if (after === undefined) break;
			}
			return total;
		}).then((read) => {
			if (current && read.kind === "done") setCount(read.value);
		});
		return () => {
			current = false;
		};
	}, [held, connected, revision, overlap]);

	return count;
}
