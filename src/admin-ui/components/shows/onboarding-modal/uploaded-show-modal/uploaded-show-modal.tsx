import { useEffect, useRef, useState } from "react";
import type { UploadedShowConfirmation } from "../../../../../admin/routes/mixcloud/index.js";
import type { ShowsAdminRow } from "../../../../loaders/shows.js";
import {
	prepareUploadedShow,
	saveUploadedShow,
	type UploadedShowReview,
} from "../../../../loaders/uploaded-show.js";
import sourceStyles from "../../../mixcloud/onboarding-modal/mixcloud-source-data/mixcloud-source-data.module.css";
import {
	FormModal,
	LabeledFormControl,
	MessageModal,
	TagsInput,
	useTagOptions,
} from "../../../shared/modal/index.js";
import { formatDuration } from "../../../shared/resource-views/index.js";
import {
	formatTrackTime,
	TracklistEditorModal,
} from "../../tracklist-editor-modal/index.js";
import { TracklistPreview } from "../../tracklist-preview/index.js";
import type { ShowFormOptions } from "../show-form-modal/index.js";
import tracklistStyles from "../show-form-modal/show-form-modal.module.css";
import {
	buildShowFormRequest,
	useShowFormState,
} from "../show-form-state/index.js";
import { ShowAssignmentFields } from "../show-relationship-fields/index.js";
import { useSpecialOptions } from "../show-special-field/index.js";
import { ShowTitleDateFields } from "../show-title-date-fields/index.js";
import styles from "./uploaded-show-modal.module.css";

export type UploadedShowModalProps = ShowFormOptions & {
	upload: UploadedShowConfirmation;
	onSaved: (show: ShowsAdminRow) => void;
};

/** Announce provider success, then prepare the review without repeating the upload. */
export const UploadedShowModal = (props: UploadedShowModalProps) => {
	const [review, setReview] = useState<UploadedShowReview>();
	const [error, setError] = useState<string>();
	const [request, setRequest] = useState({ uploadId: props.upload.uploadId });
	useEffect(() => {
		let active = true;
		setError(undefined);
		prepareUploadedShow(request.uploadId)
			.then((result) => {
				if (active) setReview(result);
			})
			.catch((error: unknown) => {
				if (active)
					setError(
						error instanceof Error
							? error.message
							: "Unable to load show details.",
					);
			});
		return () => {
			active = false;
		};
	}, [request]);
	if (review) return <ReviewForm {...props} review={review} />;
	return (
		<MessageModal
			title="Uploaded to Mixcloud"
			message={
				'Upload to mixcloud succeeded. Mixcloud needs to process the audio and that will take a minute or two. This show will be available under "pending uploads" to verify later'
			}
			panelClassName={styles.preparationPanel}
			initialFocus="secondary"
			onDismiss={props.onClose}
			primaryAction={{
				label: error ? "Retry loading details" : "Loading show details…",
				disabled: !error,
				onClick: () => setRequest({ uploadId: props.upload.uploadId }),
			}}
			secondaryAction={{ label: "Close", onClick: props.onClose }}
		>
			<p className={styles.notice}>
				<a href={props.upload.url} target="_blank" rel="noreferrer">
					{props.upload.key}
				</a>
			</p>
			{error && (
				<p role="alert" className={styles.notice}>
					{error}
				</p>
			)}
		</MessageModal>
	);
};

const ReviewForm = ({
	review,
	djs,
	isDJsLoading,
	djsError,
	onRetryDJs,
	onClose,
	onSaved,
}: UploadedShowModalProps & { review: UploadedShowReview }) => {
	const { editorial, mixcloud } = review;
	const specialOptions = useSpecialOptions();
	const [tracklist, setTracklist] = useState(review.tracklist ?? []);
	const [isTracklistOpen, setTracklistOpen] = useState(false);
	const tracklistOpener = useRef<HTMLButtonElement>(null);
	const { fields, setFields } = useShowFormState({
		title: editorial.title,
		date: editorial.date,
		selected: editorial.djs,
		special_id: editorial.special_id ?? null,
		duration: formatTrackTime(mixcloud.audio_length),
		mixcloud_image_small: mixcloud.pictures.large,
		mixcloud_image_large: mixcloud.pictures["1024wx1024h"],
		url: mixcloud.url,
		tags: mixcloud.tags.map(({ name }) => ({ title: name.toLowerCase() })),
		tagDraft: "",
	});
	const [description, setDescription] = useState(editorial.description);
	const { tagOptions, isTagsLoading, tagsError, loadTagOptions } =
		useTagOptions(true);
	const saved = useRef<ShowsAdminRow | undefined>(undefined);
	useEffect(() => {
		onRetryDJs();
	}, [onRetryDJs]);
	const submit = async () => {
		specialOptions.validate(fields.special_id);
		if (isDJsLoading || djsError)
			throw new Error("DJs must finish loading before saving.");
		if (isTagsLoading || tagsError)
			throw new Error("Tags must finish loading before saving.");
		if (!fields.title.trim()) throw new Error("Title is required.");
		if (
			(fields.selected.length === 0 && fields.special_id == null) ||
			fields.selected.some((id) => !djs.some((dj) => dj.id === id))
		)
			throw new Error("Select existing DJs or a special.");
		saved.current = await saveUploadedShow(review.uploadId, {
			title: fields.title.trim(),
			description,
			tracklist,
			date: fields.date,
			djs: fields.selected,
			special_id: fields.special_id ?? null,
			tags: buildShowFormRequest(fields).tags ?? [],
		});
	};
	return (
		<>
			<FormModal
				isOpen
				isCovered={isTracklistOpen}
				title="Review Show"
				onClose={onClose}
				onSubmit={submit}
				onSubmitted={() => {
					if (saved.current) onSaved(saved.current);
				}}
				hasUnsavedChanges
				allowUnchangedSubmit
				submitLabel="Save Show"
				submittingLabel="Saving…"
				cancelLabel="Close"
				isSubmitDisabled={
					isDJsLoading ||
					djsError !== undefined ||
					isTagsLoading ||
					tagsError !== undefined ||
					(fields.selected.length === 0 && fields.special_id == null)
				}
			>
				<p role="status" className={styles.notice}>
					Uploaded to Mixcloud. Review the details, then save this show to the
					archive.
				</p>
				<ShowTitleDateFields
					fields={fields}
					setFields={setFields}
					idPrefix="uploaded-show"
				>
					<ShowAssignmentFields
						groupRelationships
						fields={fields}
						setFields={setFields}
						idPrefix="uploaded-show"
						djs={djs}
						isDJsLoading={isDJsLoading}
						{...(djsError === undefined ? {} : { djsError })}
						onRetryDJs={onRetryDJs}
						specialOptions={specialOptions}
					/>
				</ShowTitleDateFields>
				<LabeledFormControl
					id="uploaded-show-description"
					name="description"
					label="description"
					value={description}
					onChange={setDescription}
					textarea
					maxLength={1000}
					helper="Changes here affect the archive; your Mixcloud upload stays as uploaded."
				/>
				<div className={tracklistStyles.tracklistField}>
					<span id="uploaded-show-tracklist-label">tracklist</span>
					<div>
						{tracklist.length > 0 && (
							<TracklistPreview
								entries={tracklist}
								labelledBy="uploaded-show-tracklist-label"
							/>
						)}
						<button
							type="button"
							ref={tracklistOpener}
							className={`${tracklistStyles.editTracklist} ${tracklist.length === 0 ? tracklistStyles.addTracklist : ""}`}
							onClick={() => setTracklistOpen(true)}
						>
							{tracklist.length === 0 ? "Add tracklist" : "edit"}
						</button>
					</div>
				</div>
				<TagsInput
					id="uploaded-show-tags"
					value={{ tags: fields.tags, draft: fields.tagDraft }}
					onChange={({ tags, draft }) =>
						setFields({ ...fields, tags, tagDraft: draft })
					}
					options={tagOptions}
					isLoading={isTagsLoading}
					{...(tagsError === undefined ? {} : { error: tagsError })}
					onRetry={loadTagOptions}
				/>
				<section
					className={sourceStyles.section}
					aria-labelledby="uploaded-show-provider-heading"
				>
					<h3 id="uploaded-show-provider-heading">MIXCLOUD DATA</h3>
					<dl>
						<div>
							<dt>Mixcloud title</dt>
							<dd>{mixcloud.name}</dd>
						</div>
						<div>
							<dt>duration</dt>
							<dd>{formatDuration(mixcloud.audio_length)}</dd>
						</div>
						<div>
							<dt>show URL</dt>
							<dd>
								<a href={mixcloud.url} target="_blank" rel="noreferrer">
									{mixcloud.url}
								</a>
							</dd>
						</div>
						<div>
							<dt>small image URL</dt>
							<dd>
								<a
									href={mixcloud.pictures.large}
									target="_blank"
									rel="noreferrer"
								>
									{mixcloud.pictures.large}
								</a>
							</dd>
						</div>
						<div>
							<dt>large image URL</dt>
							<dd>
								<a
									href={mixcloud.pictures["1024wx1024h"]}
									target="_blank"
									rel="noreferrer"
								>
									{mixcloud.pictures["1024wx1024h"]}
								</a>
							</dd>
						</div>
						<div>
							<dt>cover</dt>
							<dd>
								<img
									className={styles.preview}
									src={mixcloud.pictures.large}
									alt="Uploaded show cover"
								/>
							</dd>
						</div>
					</dl>
				</section>
				<p className={`${styles.notice} ${styles.helper}`}>
					Closing leaves this show unsaved in the archive. You can resume from
					Pending uploads on the Shows page.
				</p>
			</FormModal>
			{isTracklistOpen && (
				<TracklistEditorModal
					entries={tracklist}
					onSave={setTracklist}
					onClose={() => {
						setTracklistOpen(false);
						window.setTimeout(() => tracklistOpener.current?.focus());
					}}
				/>
			)}
		</>
	);
};
