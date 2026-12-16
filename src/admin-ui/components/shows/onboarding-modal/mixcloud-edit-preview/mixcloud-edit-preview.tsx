import { useRef, useState } from "react";
import type {
	ConfirmShowMixcloudEditResponse,
	MixcloudObservedFields,
	ModifyShowRequest,
	RefreshShowMixcloudResponse,
} from "../../../../../admin/routes/shows/index.js";
import type { ShowTracklistEntry } from "../../../../../db/types.js";
import { safeHtmlToPlainText } from "../../../../../utils/index.js";
import {
	confirmShowMixcloudEdit,
	retryShowMixcloudEdit,
} from "../../../../loaders/modify-show.js";
import type { ShowsAdminRow } from "../../../../loaders/shows.js";
import { FormModal, LabeledFormControl } from "../../../shared/modal/index.js";
import actionStyles from "../../../shared/modal/text-action.module.css";
import { TracklistPreview } from "../../tracklist-preview/index.js";
import styles from "./mixcloud-edit-preview.module.css";

export type ShowMixcloudPreview = {
	draft: ModifyShowRequest;
	remote: Extract<RefreshShowMixcloudResponse, { status: "linked" }>;
	suggestion: string;
};

type Props = ShowMixcloudPreview & {
	show: ShowsAdminRow;
	openingTags: string[];
	onBack: () => void;
	onSaveArchive: () => Promise<void>;
	onSaved: () => void;
	onArchiveCommitted: () => void;
};

const sameTags = (left: string[], right: string[]) => {
	const names = new Set(left.map((tag) => tag.toLowerCase()));
	const other = new Set(right.map((tag) => tag.toLowerCase()));
	return names.size === other.size && [...names].every((tag) => other.has(tag));
};

const sameTracklist = (
	left: ShowTracklistEntry[],
	right: ShowTracklistEntry[],
) =>
	left.length === right.length &&
	left.every((entry, index) => {
		const other = right[index];
		return (
			other?.start_time === entry.start_time &&
			other.chapter === entry.chapter &&
			other.artist === entry.artist &&
			other.song === entry.song
		);
	});

const unavailable = "Current Mixcloud value unavailable.";
const clearUnavailable =
	"Clearing this field is available for archive saves only.";

export const MixcloudEditPreview = ({
	draft,
	remote,
	suggestion,
	show,
	openingTags,
	onBack,
	onSaveArchive,
	onSaved,
	onArchiveCommitted,
}: Props) => {
	// Mixcloud has its own public title, so keep the alias separate from the archive draft.
	const [alias, setAlias] = useState(remote.alias);
	const [observed, setObserved] = useState<MixcloudObservedFields>({
		title: remote.alias,
		tags: remote.tags,
		...(remote.description === undefined
			? {}
			: { description: remote.description }),
		...(remote.tracklist === undefined ? {} : { tracklist: remote.tracklist }),
	});
	const [conflicts, setConflicts] = useState<(keyof MixcloudObservedFields)[]>(
		[],
	);
	const [result, setResult] =
		useState<Extract<ConfirmShowMixcloudEditResponse, { status: "saved" }>>();
	const [retryStale, setRetryStale] = useState(false);
	const [acceptUnavailable, setAcceptUnavailable] = useState(false);
	const archiveOnlySaved = useRef(false);
	const openingDescription =
		show.description === undefined ? "" : safeHtmlToPlainText(show.description);
	const description = draft.description;
	const tags = draft.tags ?? [];
	const tracklist = draft.tracklist;
	const descriptionChanged =
		description !== undefined &&
		description !== openingDescription &&
		description !== observed.description;
	const tagsChanged =
		!sameTags(tags, openingTags) && !sameTags(tags, observed.tags);
	const tracklistChanged =
		tracklist !== undefined &&
		!sameTracklist(tracklist, show.tracklist) &&
		(observed.tracklist === undefined ||
			!sameTracklist(tracklist, observed.tracklist));
	const titleInputsChanged =
		draft.title !== show.title ||
		draft.date !== show.date.slice(0, 10) ||
		(draft.special_id ?? null) !== (show.special?.id ?? null) ||
		draft.djs.length !== show.djs.length ||
		draft.djs.some((id) => !show.djs.includes(id));
	const offersSuggestion =
		titleInputsChanged && suggestion !== "" && suggestion !== alias;

	const changes = {
		...(alias.trim() === observed.title ? {} : { title: alias.trim() }),
		...(descriptionChanged && description !== ""
			? { description: true as const }
			: {}),
		...(tagsChanged && tags.length > 0 && tags.length <= 5
			? { tags: true as const }
			: {}),
		...(tracklistChanged && tracklist.length > 0
			? { tracklist: true as const }
			: {}),
	};
	const canSend = Object.keys(changes).length > 0;
	const hasUnavailable =
		(changes.description === true && observed.description === undefined) ||
		(changes.tracklist === true && observed.tracklist === undefined);
	const saveArchive = async () => {
		await onSaveArchive();
		archiveOnlySaved.current = true;
	};
	const confirm = async () => {
		archiveOnlySaved.current = false;
		const response = await confirmShowMixcloudEdit({
			draft,
			importId: remote.importId,
			observed,
			changes,
			...(acceptUnavailable ? { replaceUnavailable: true } : {}),
		});
		if (response.status === "conflict") {
			setObserved(response.current);
			setConflicts(response.fields);
			setAcceptUnavailable(false);
			return;
		}
		onArchiveCommitted();
		setResult(response);
	};
	if (result) {
		const retryToken =
			result.mixcloud.status !== "confirmed" && !retryStale
				? result.mixcloud.retryToken
				: undefined;
		return (
			<FormModal
				key={`mixcloud-edit-result-${result.mixcloud.status}-${retryStale}`}
				isOpen
				title="Archive saved"
				cancelLabel="Close"
				hideActions={retryToken === undefined}
				allowUnchangedSubmit
				submitLabel="Retry"
				submittingLabel="Retrying…"
				onClose={onSaved}
				onSubmit={async () => {
					if (!retryToken) {
						return;
					}
					const retry = await retryShowMixcloudEdit(retryToken);
					if (retry.status === "confirmed") {
						setResult({ status: "saved", mixcloud: { status: "confirmed" } });
					} else if (retry.status === "stale") {
						setRetryStale(true);
					} else if (
						retry.status === "unconfirmed" &&
						result.mixcloud.status !== "confirmed"
					) {
						setResult({
							...result,
							mixcloud: { ...result.mixcloud, status: "unconfirmed" },
						});
					}
				}}
				onSubmitted={() => {}}
			>
				<p className={styles.change} role="status">
					{result.mixcloud.status === "confirmed"
						? "Mixcloud changes confirmed."
						: retryStale
							? "This retry is no longer current. Reopen Edit Show to review the changes."
							: result.mixcloud.status === "unconfirmed"
								? "The Mixcloud changes haven’t been confirmed yet."
								: "Couldn’t save changes to Mixcloud."}
				</p>
				{result.mixcloud.status !== "confirmed" && (
					<a
						className={styles.change}
						href={result.mixcloud.url}
						target="_blank"
						rel="noreferrer"
					>
						Open show on Mixcloud ↗
					</a>
				)}
			</FormModal>
		);
	}

	return (
		<FormModal
			isOpen
			title="Preview Mixcloud changes"
			cancelLabel="Cancel"
			submitLabel={canSend ? "Save archive and Mixcloud" : "Save archive only"}
			isSubmitDisabled={
				canSend &&
				(alias.trim() === "" || (hasUnavailable && !acceptUnavailable))
			}
			{...(canSend
				? {
						alternateSubmit: {
							label: "Save archive only",
							onSubmit: saveArchive,
						},
					}
				: {})}
			submittingLabel="Saving…"
			allowUnchangedSubmit
			onClose={onBack}
			onSubmit={canSend ? confirm : saveArchive}
			onSubmitted={() => {
				if (archiveOnlySaved.current) {
					onSaved();
				}
			}}
		>
			{conflicts.length > 0 && (
				<div className={styles.change} role="alert">
					<p>
						Mixcloud changed after the preview opened. Review the current values
						before saving again.
					</p>
					{conflicts.map((field) => (
						<div key={field}>
							<strong id={`mixcloud-current-${field}`}>Current {field}</strong>
							{field === "tracklist" &&
							observed.tracklist &&
							observed.tracklist.length > 0 ? (
								<TracklistPreview
									entries={observed.tracklist}
									labelledBy={`mixcloud-current-${field}`}
								/>
							) : (
								<p>
									{field === "tags"
										? observed.tags.join(", ") || "Empty"
										: field === "tracklist"
											? observed.tracklist
												? "Empty"
												: unavailable
											: observed[field] === undefined
												? unavailable
												: observed[field] || "Empty"}
								</p>
							)}
						</div>
					))}
				</div>
			)}
			<LabeledFormControl
				label="Mixcloud title"
				id="mixcloud-preview-alias"
				name="mixcloud-title"
				value={alias}
				onChange={setAlias}
			/>
			{offersSuggestion && (
				<button
					className={`${actionStyles.textAction} ${styles.suggestion}`}
					type="button"
					onClick={() => setAlias(suggestion)}
				>
					Use suggested title: {suggestion}
				</button>
			)}
			{descriptionChanged && (
				<section
					className={styles.change}
					aria-labelledby="mixcloud-preview-description"
				>
					<h3 id="mixcloud-preview-description">Description</h3>
					{observed.description === undefined && <p>{unavailable}</p>}
					<p>{description === "" ? clearUnavailable : description}</p>
				</section>
			)}
			{tagsChanged && (
				<section
					className={styles.change}
					aria-labelledby="mixcloud-preview-tags"
				>
					<h3 id="mixcloud-preview-tags">Tags</h3>
					<p>{tags.length === 0 ? clearUnavailable : tags.join(", ")}</p>
					{tags.length > 5 && (
						<p>
							These tags will be saved in the archive only. Mixcloud accepts up
							to five tags.
						</p>
					)}
				</section>
			)}
			{tracklistChanged && (
				<section
					className={styles.change}
					aria-labelledby="mixcloud-preview-tracklist"
				>
					<h3 id="mixcloud-preview-tracklist">Tracklist</h3>
					{observed.tracklist === undefined && <p>{unavailable}</p>}
					{tracklist.length === 0 ? (
						<p>{clearUnavailable}</p>
					) : (
						<TracklistPreview
							entries={tracklist}
							labelledBy="mixcloud-preview-tracklist"
						/>
					)}
				</section>
			)}
			{hasUnavailable && (
				<label className={styles.change}>
					<input
						type="checkbox"
						checked={acceptUnavailable}
						onChange={(event) =>
							setAcceptUnavailable(event.currentTarget.checked)
						}
					/>
					{" Replace Mixcloud values that are unavailable to review"}
				</label>
			)}
		</FormModal>
	);
};
