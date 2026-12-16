import { useState } from "react";
import type {
	ModifyShowRequest,
	RefreshShowMixcloudResponse,
} from "../../../../../admin/routes/shows/index.js";
import type { ShowTracklistEntry } from "../../../../../db/types.js";
import { safeHtmlToPlainText } from "../../../../../utils/index.js";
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
}: Props) => {
	// Mixcloud has its own public title, so keep the alias separate from the archive draft.
	const [alias, setAlias] = useState(remote.alias);
	const openingDescription =
		show.description === undefined ? "" : safeHtmlToPlainText(show.description);
	const description = draft.description;
	const tags = draft.tags ?? [];
	const tracklist = draft.tracklist;
	const descriptionChanged =
		description !== undefined &&
		description !== openingDescription &&
		description !== remote.description;
	const tagsChanged =
		!sameTags(tags, openingTags) && !sameTags(tags, remote.tags);
	const tracklistChanged =
		tracklist !== undefined &&
		!sameTracklist(tracklist, show.tracklist) &&
		(remote.tracklist === undefined ||
			!sameTracklist(tracklist, remote.tracklist));
	const titleInputsChanged =
		draft.title !== show.title ||
		draft.date !== show.date.slice(0, 10) ||
		(draft.special_id ?? null) !== (show.special?.id ?? null) ||
		draft.djs.length !== show.djs.length ||
		draft.djs.some((id) => !show.djs.includes(id));
	const offersSuggestion =
		titleInputsChanged && suggestion !== "" && suggestion !== alias;

	return (
		<FormModal
			isOpen
			title="Preview Mixcloud changes"
			cancelLabel="Cancel"
			submitLabel="Save archive only"
			submittingLabel="Saving…"
			allowUnchangedSubmit
			onClose={onBack}
			onSubmit={onSaveArchive}
			onSubmitted={onSaved}
		>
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
					{remote.description === undefined && <p>{unavailable}</p>}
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
					{tags.length > 5 && <p>Mixcloud accepts up to five tags.</p>}
				</section>
			)}
			{tracklistChanged && (
				<section
					className={styles.change}
					aria-labelledby="mixcloud-preview-tracklist"
				>
					<h3 id="mixcloud-preview-tracklist">Tracklist</h3>
					{remote.tracklist === undefined && <p>{unavailable}</p>}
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
		</FormModal>
	);
};
