import { useEffect, useRef, useState } from "react";
import type {
	ModifyTagApiRequest,
	TagDeleteImpact,
} from "../../../../../admin/routes/tags/index.js";
import type { TagRenameResult } from "../../../../loaders/modify-tag.js";
import { loadTagDeleteImpact } from "../../../../loaders/remove-tag.js";
import type { TagsAdminRow } from "../../../../loaders/tags.js";
import {
	FormModal,
	hasFormChanges,
	MessageModal,
} from "../../../shared/modal/index.js";
import styles from "../../delete-modal/delete-tag-modal.module.css";
import { TagSyncFailures } from "../../tag-sync-failures/index.js";
import { TagMetadataFields } from "../tag-metadata-fields/index.js";
import editStyles from "./edit-tag-modal.module.css";
import { buildModifyTagRequest, type TagFormValues } from "./edit-tag-utils.js";

type Props = {
	tag: TagsAdminRow;
	onClose: () => void;
	onSubmit: (request: ModifyTagApiRequest) => Promise<TagRenameResult>;
};
export const EditTagModal = ({ tag, onClose, onSubmit }: Props) => {
	const baseline = useRef<TagFormValues>({
		title: tag.title,
		color: tag.color,
		mixcloud_key: tag.mixcloud_key ?? "",
		mixcloud_url: tag.mixcloud_url ?? "",
	});
	const [fields, setFields] = useState(baseline.current);
	const [showImpact, setShowImpact] = useState("Loading show impact…");
	const [impactedShows, setImpactedShows] = useState<TagDeleteImpact["shows"]>(
		[],
	);
	useEffect(() => {
		let active = true;
		setShowImpact("Loading show impact…");
		setImpactedShows([]);
		loadTagDeleteImpact(tag.id)
			.then(({ shows }) => {
				if (active) {
					setImpactedShows(shows);
					setShowImpact(
						`${shows.length} ${shows.length === 1 ? "show" : "shows"} will be impacted.`,
					);
				}
			})
			.catch(() => {
				if (active) {
					setShowImpact("Show impact unavailable. Reopen to retry.");
				}
			});
		return () => {
			active = false;
		};
	}, [tag.id]);
	const [followup, setFollowup] = useState<{
		request: ReturnType<typeof buildModifyTagRequest>;
		result: Extract<TagRenameResult, { status: "needs_attention" }>;
	}>();
	const saved = useRef(false);
	const submitting = useRef(false);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string>();
	const [now, setNow] = useState(Date.now);
	const retrySeconds = followup
		? Math.max(0, Math.ceil((followup.result.retryAt - now) / 1000))
		: 0;
	useEffect(() => {
		if (!followup || followup.result.retryAt <= Date.now()) return;
		const timer = window.setInterval(() => {
			setNow(Date.now());
			if (followup.result.retryAt <= Date.now()) window.clearInterval(timer);
		}, 1000);
		return () => window.clearInterval(timer);
	}, [followup]);
	const dismissRecovery = () => {
		if (!submitting.current) onClose();
	};
	// STEP 3: Retry the frozen edit, or explicitly save it locally without another provider request.
	const recover = async (action: "sync" | "rename_anyway") => {
		if (
			!followup ||
			submitting.current ||
			(action === "sync" && followup.result.retryAt > Date.now())
		)
			return;
		submitting.current = true;
		setPending(true);
		setError(undefined);
		try {
			const result = await onSubmit(
				action === "rename_anyway"
					? { ...followup.request, action }
					: { ...followup.request, retryToken: followup.result.retryToken },
			);
			if (result.status === "saved") {
				onClose();
			} else {
				setNow(Date.now());
				setFollowup({ request: followup.request, result });
			}
		} catch (failure) {
			setError(
				failure instanceof Error
					? failure.message
					: "Tag could not be saved. Please retry.",
			);
		} finally {
			submitting.current = false;
			setPending(false);
		}
	};
	return (
		<>
			<FormModal
				isOpen
				isCovered={followup !== undefined}
				title="Edit Tag"
				subtitle={`Renaming here will attempt to rename on mixcloud as well. ${showImpact}`}
				subheading={
					impactedShows.length > 0 ? (
						<ul
							className={editStyles.impactedShows}
							aria-label="Impacted shows"
							// biome-ignore lint/a11y/noNoninteractiveTabindex: The scrollable show list must be reachable by keyboard.
							tabIndex={0}
						>
							{impactedShows.map((show) => (
								<li key={show.id} title={show.title}>
									{show.mixcloud_key ? (
										<a
											href={`https://www.mixcloud.com${show.mixcloud_key}`}
											target="_blank"
											rel="noreferrer"
											aria-label={`${show.title} (opens Mixcloud in a new tab)`}
										>
											<span>{show.title}</span>
											<span aria-hidden="true">↗</span>
										</a>
									) : (
										show.title
									)}
								</li>
							))}
						</ul>
					) : undefined
				}
				onClose={onClose}
				onSubmit={async () => {
					// STEP 1: Capture the validated edit that retry and Rename anyway will reuse.
					const request = buildModifyTagRequest(tag.id, fields);
					const result = await onSubmit(request);
					// STEP 2: Cover the form after partial failure so retries keep exactly the submitted metadata.
					saved.current = result.status === "saved";
					if (result.status === "needs_attention") {
						setNow(Date.now());
						setFollowup({ request, result });
					}
				}}
				onSubmitted={() => {
					if (saved.current) onClose();
				}}
				hasUnsavedChanges={hasFormChanges(fields, baseline.current)}
				submitLabel="Save"
				submittingLabel="Saving…"
				cancelLabel="Cancel"
				actionHelper="Saving marks this tag reviewed"
			>
				<TagMetadataFields
					idPrefix="edit-tag"
					fields={fields}
					setFields={setFields}
				/>
			</FormModal>
			{followup && (
				<MessageModal
					title="Tag rename needs attention"
					message=""
					role="alertdialog"
					initialFocus="secondary"
					onDismiss={dismissRecovery}
					actionLayout="stacked"
					primaryAction={{
						label: pending ? "Saving…" : "Retry",
						onClick: () => {
							void recover("sync");
						},
						disabled: pending || retrySeconds > 0,
					}}
					secondaryAction={{
						label: "Cancel",
						onClick: dismissRecovery,
						disabled: pending,
					}}
					additionalActions={[
						{
							label: "Rename anyway",
							onClick: () => {
								void recover("rename_anyway");
							},
							disabled: pending,
						},
					]}
				>
					<TagSyncFailures
						operation="rename"
						failures={followup.result.failures}
						retrySeconds={retrySeconds}
					/>
					{error && (
						<p role="alert" className={styles.error}>
							{error}
						</p>
					)}
				</MessageModal>
			)}
		</>
	);
};
