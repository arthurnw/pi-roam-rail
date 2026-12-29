// Session status mark (working comet, failed, or unread dot) matching pi.coding.

import { messages as sessionsMessages } from "@earendil-works/pi-roam/v1/sessions";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { SessionMark, type SessionStatus } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";

export function SessionStatusMark({ status }: { readonly status: SessionStatus }) {
	const { t } = useMessages(sessionsMessages);
	if (status !== "working") return <SessionMark reason={undefined} status={status} />;
	return (
		<span aria-label={t("markWorking")} className="anw-rail-working" data-session-mark="working" role="img">
			<WorkingMark working />
		</span>
	);
}
