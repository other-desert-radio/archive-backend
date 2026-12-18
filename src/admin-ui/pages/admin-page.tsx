import { useEffect, useState } from "react";
import { ManagementShell } from "../components/layout/management-shell.js";
import type { AccountUser } from "../loaders/auth.js";
import {
	loadMixcloudImportStatus,
	type MixcloudImportStatus,
} from "../loaders/mixcloud-imports.js";
import { loadPendingUploads } from "../loaders/uploaded-show.js";
import { DJsPage } from "./djs-page.js";
import { MixcloudPage } from "./mixcloud-page.js";
import { ShowsPage } from "./shows-page.js";
import { SpecialsPage } from "./specials-page.js";
import { TagsPage } from "./tags-page.js";
import { UsersPage } from "./users-page.js";

type AdminResource =
	| "shows"
	| "djs"
	| "tags"
	| "specials"
	| "mixcloud"
	| "users";

const getResourceFromHash = (): AdminResource => {
	if (window.location.hash === "#specials") return "specials";
	if (window.location.hash === "#users") return "users";
	if (window.location.hash === "#djs") {
		return "djs";
	}

	if (window.location.hash === "#mixcloud") return "mixcloud";

	if (window.location.hash === "#tags") {
		return "tags";
	}

	return "shows";
};

export const AdminPage = ({
	user,
	onLogout,
}: {
	user: AccountUser;
	onLogout: () => Promise<void>;
}) => {
	const [resource, setResource] = useState<AdminResource>(getResourceFromHash);

	useEffect(() => {
		const titles: Record<AdminResource, string> = {
			shows: "Shows",
			djs: "DJs",
			tags: "Tags",
			specials: "Specials",
			mixcloud: "Import",
			users: "Users",
		};
		document.title = `${titles[resource]} | ODR Admin`;
	}, [resource]);

	const [pendingUploadCount, setPendingUploadCount] = useState<number>();
	useEffect(() => {
		if (resource === "shows") return;
		let cancelled = false;
		loadPendingUploads()
			.then((items) => {
				if (!cancelled) setPendingUploadCount(items.length);
			})
			.catch(() => {
				if (!cancelled) setPendingUploadCount(undefined);
			});
		return () => {
			cancelled = true;
		};
	}, [resource]);

	const [mixcloudStatus, setMixcloudStatus] = useState<MixcloudImportStatus>();
	useEffect(() => {
		if (resource === "mixcloud") return;
		let cancelled = false;
		loadMixcloudImportStatus()
			.then((status) => {
				if (!cancelled) setMixcloudStatus(status);
			})
			.catch(() => {
				if (!cancelled) setMixcloudStatus(undefined);
			});
		return () => {
			cancelled = true;
		};
	}, [resource]);

	useEffect(() => {
		const handleHashChange = () => {
			setResource(getResourceFromHash());
		};
		window.addEventListener("hashchange", handleHashChange);
		return () => window.removeEventListener("hashchange", handleHashChange);
	}, []);

	return (
		<ManagementShell
			activeResource={resource}
			user={user}
			onLogout={onLogout}
			mixcloudReviewCount={mixcloudStatus?.unparsable}
			pendingUploadCount={pendingUploadCount}
		>
			{resource === "users" ? (
				user.role === "admin" ? (
					<UsersPage currentUser={user} />
				) : (
					<p role="alert">Administrator access is required.</p>
				)
			) : resource === "shows" ? (
				<ShowsPage onPendingCountChange={setPendingUploadCount} />
			) : resource === "djs" ? (
				<DJsPage />
			) : resource === "specials" ? (
				<SpecialsPage />
			) : resource === "mixcloud" ? (
				<MixcloudPage status={mixcloudStatus} setStatus={setMixcloudStatus} />
			) : (
				<TagsPage />
			)}
		</ManagementShell>
	);
};
