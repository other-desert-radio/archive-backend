import { useCallback, useEffect, useRef, useState } from "react";
import type { TagDeleteImpact } from "../../../../admin/routes/tags/index.js";
import {
	loadTagDeleteImpact,
	removeTag,
	type TagDeletionResult,
} from "../../../loaders/remove-tag.js";
import type { TagsAdminRow } from "../../../loaders/tags.js";
import { MessageModal } from "../../shared/modal/index.js";
import styles from "./delete-tag-modal.module.css";

type Props = {
	tag: TagsAdminRow;
	onClose: () => void;
	onDeleted: (id: number) => void;
};
const assignmentLabels = {
	direct: "direct",
	inherited: "inherited through Shows",
	both: "direct and inherited through Shows",
};

/** Loads affected resources before allowing permanent tag deletion. */
export const DeleteTagModal = ({ tag, onClose, onDeleted }: Props) => {
	const [impact, setImpact] = useState<TagDeleteImpact>();
	const [followup, setFollowup] =
		useState<Extract<TagDeletionResult, { status: "needs_attention" }>>();
	const [retrySeconds, setRetrySeconds] = useState(0);
	const [loadError, setLoadError] = useState<string>();
	const [deleteError, setDeleteError] = useState<string>();
	const loadVersion = useRef(0);
	const [pending, setPending] = useState(false);
	const submitting = useRef(false);
	useEffect(() => {
		if (!followup || followup.retryAt <= Date.now()) return;
		const timer = window.setInterval(() => {
			const seconds = Math.max(
				0,
				Math.ceil((followup.retryAt - Date.now()) / 1000),
			);
			setRetrySeconds(seconds);
			if (seconds === 0) window.clearInterval(timer);
		}, 1000);
		return () => window.clearInterval(timer);
	}, [followup]);
	const refreshImpact = useCallback(() => {
		const version = ++loadVersion.current;
		setImpact(undefined);
		setLoadError(undefined);
		loadTagDeleteImpact(tag.id)
			.then((result) => {
				if (version === loadVersion.current) setImpact(result);
			})
			.catch((error: unknown) => {
				if (version === loadVersion.current)
					setLoadError(
						error instanceof Error
							? error.message
							: "Tag impact could not be loaded. Please retry.",
					);
			});
	}, [tag.id]);
	useEffect(() => {
		refreshImpact();
		return () => {
			loadVersion.current += 1;
		};
	}, [refreshImpact]);
	const dismiss = () => {
		if (!submitting.current) onClose();
	};
	const confirm = async (action: "sync" | "delete_anyway" = "sync") => {
		if (submitting.current || impact === undefined) return;
		if (action === "sync" && followup && followup.retryAt > Date.now()) return;
		submitting.current = true;
		setPending(true);
		setDeleteError(undefined);
		try {
			const result = await removeTag(
				action === "delete_anyway"
					? { id: tag.id, action }
					: {
							id: tag.id,
							...(followup ? { retryToken: followup.retryToken } : {}),
						},
			);
			if (result.status === "deleted") {
				onDeleted(result.id);
			} else {
				setFollowup(result);
				setRetrySeconds(
					Math.max(0, Math.ceil((result.retryAt - Date.now()) / 1000)),
				);
			}
		} catch (error) {
			setDeleteError(
				error instanceof Error
					? error.message
					: "Tag could not be deleted. Please retry.",
			);
		} finally {
			submitting.current = false;
			setPending(false);
		}
	};
	return (
		<MessageModal
			title="Delete Tag?"
			message={`Permanently delete “${impact?.tag.title ?? tag.title}”? This removes its assignments from Shows and DJs. The Shows and DJs will be kept. This cannot be undone.`}
			role="alertdialog"
			initialFocus="secondary"
			restoreFocus
			onDismiss={dismiss}
			secondaryAction={{ label: "Cancel", onClick: dismiss, disabled: pending }}
			additionalActions={
				followup
					? [
							{
								label: "Delete anyway",
								onClick: () => {
									void confirm("delete_anyway");
								},
								disabled: pending,
								destructive: true,
							},
						]
					: []
			}
			actionLayout={followup ? "stacked" : "row"}
			primaryAction={{
				label: pending ? "Deleting…" : followup ? "Retry" : "Delete",
				onClick: () => {
					void confirm();
				},
				disabled:
					pending ||
					impact === undefined ||
					(followup !== undefined && retrySeconds > 0),
				destructive: true,
			}}
		>
			{impact === undefined && loadError === undefined && (
				<p role="status">Loading affected Shows and DJs…</p>
			)}
			{loadError && (
				<div className={styles.error}>
					<p role="alert">{loadError}</p>
					<button type="button" onClick={refreshImpact}>
						Retry
					</button>
				</div>
			)}
			{impact && (
				<div className={styles.impact}>
					<section aria-label="Affected Shows">
						<h3>Shows ({impact.shows.length})</h3>
						{impact.shows.length === 0 ? (
							<p>No Shows affected</p>
						) : (
							<ul>
								{impact.shows.map((show) => (
									<li key={show.id}>
										{show.title} (#{show.id})
										{show.mixcloud_key !== undefined && (
											<>
												{" "}
												<a
													className={styles.mixcloudLink}
													href={`https://www.mixcloud.com${show.mixcloud_key}`}
													target="_blank"
													rel="noreferrer"
													aria-label={`Open ${show.title} on Mixcloud`}
												>
													↗
												</a>
											</>
										)}
									</li>
								))}
							</ul>
						)}
					</section>
					<section aria-label="Affected DJs">
						<h3>DJs ({impact.djs.length})</h3>
						{impact.djs.length === 0 ? (
							<p>No DJs affected</p>
						) : (
							<ul>
								{impact.djs.map((dj) => (
									<li key={dj.id}>
										{dj.title} (#{dj.id}) — {assignmentLabels[dj.assignment]}
									</li>
								))}
							</ul>
						)}
					</section>
					<p className={styles.note}>
						Assignments may change before deletion. Linked Shows (↗) also
						receive a Mixcloud edit. Completed remote changes remain visible if
						archive deletion fails.
					</p>
				</div>
			)}
			{followup && (
				<section
					className={styles.impact}
					aria-label="Mixcloud updates needing attention"
				>
					<p role="alert">
						The archive tag is still present. Successful Mixcloud changes are
						already visible.
					</p>
					<p>
						Retry the remaining Shows, or delete the archive tag anyway without
						another Mixcloud request.
					</p>
					<ul>
						{followup.failures.map((failure) => (
							<li key={failure.showId}>
								<a href={failure.url} target="_blank" rel="noreferrer">
									{failure.url} ↗
								</a>
							</li>
						))}
					</ul>
					{retrySeconds > 0 && (
						<p role="status">
							Mixcloud rate limit: Retry available in {retrySeconds}s.
						</p>
					)}
				</section>
			)}
			{deleteError && (
				<div className={styles.error}>
					<p role="alert">{deleteError}</p>
					{followup && (
						<button
							type="button"
							disabled={pending}
							onClick={() => {
								setFollowup(undefined);
								setRetrySeconds(0);
								setDeleteError(undefined);
								refreshImpact();
							}}
						>
							Reload impact
						</button>
					)}
				</div>
			)}
		</MessageModal>
	);
};
