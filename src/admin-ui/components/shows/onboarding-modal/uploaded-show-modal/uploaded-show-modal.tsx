import { useEffect, useRef, useState } from "react";
import type { UploadedShowConfirmation } from "../../../../../admin/routes/mixcloud/index.js";
import type { ShowsAdminRow } from "../../../../loaders/shows.js";
import {
	prepareUploadedShow,
	saveUploadedShow,
	type UploadedShowReview,
} from "../../../../loaders/uploaded-show.js";
import sourceStyles from "../../../mixcloud/onboarding-modal/mixcloud-source-data/mixcloud-source-data.module.css";
import { MessageModal, useTagOptions } from "../../../shared/modal/index.js";
import {
	formatDuration,
	formatUTCDateTime,
	Tag,
	TagsContainer,
} from "../../../shared/resource-views/index.js";
import { TracklistPreview } from "../../tracklist-preview/index.js";
import type { ShowFormOptions } from "../show-form-modal/index.js";
import styles from "./uploaded-show-modal.module.css";

export type UploadedShowModalProps = ShowFormOptions & {
	upload: UploadedShowConfirmation;
	onSaved: (show: ShowsAdminRow) => void;
};

/** Fetch once, save the recorded upload, and keep its read-only confirmation open. */
export const UploadedShowModal = (props: UploadedShowModalProps) => {
	const [review, setReview] = useState<UploadedShowReview>();
	const [saved, setSaved] = useState<ShowsAdminRow>();
	const [error, setError] = useState<string>();
	const [saving, setSaving] = useState(false);
	const { tagOptions, tagsError, isTagsLoading } = useTagOptions(
		saved !== undefined,
	);
	const submitting = useRef(false);
	const onSaved = useRef(props.onSaved);
	onSaved.current = props.onSaved;
	useEffect(() => {
		let active = true;
		setError(undefined);
		const load = async () => {
			try {
				const result = await prepareUploadedShow(props.upload.uploadId);
				if (!active) return;
				setReview(result);
				submitting.current = true;
				setSaving(true);
				const show = await saveUploadedShow(result.uploadId, {
					...result.editorial,
					...(result.tracklist === undefined
						? {}
						: { tracklist: result.tracklist }),
				});
				if (active) {
					setSaved(show);
					onSaved.current(show);
				}
			} catch (error) {
				if (active)
					setError(
						error instanceof Error
							? error.message
							: "Unable to load show details.",
					);
			} finally {
				submitting.current = false;
				if (active) setSaving(false);
			}
		};
		void load();
		return () => {
			active = false;
		};
	}, [props.upload.uploadId]);
	const dismiss = () => {
		if (!submitting.current) props.onClose();
	};
	if (!review)
		return (
			<MessageModal
				title="Show Uploaded to Mixcloud"
				message={
					'Upload succeeded but mixcloud needs a few minutes to process the show.\n\nThis show will be available under "Unprocessed Shows"'
				}
				panelClassName={styles.preparationPanel}
				initialFocus="close"
				showCloseButton
				actionLayout="stacked"
				onDismiss={dismiss}
				primaryAction={{ label: "Close", appearance: "text", onClick: dismiss }}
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
	const { mixcloud, editorial } = review;
	const tracklist =
		mixcloud.sections?.map((section) =>
			section.section_type === "chapter"
				? { chapter: section.chapter, start_time: section.start_time }
				: {
						artist: section.track.artist.name,
						song: section.track.name,
						start_time: section.start_time,
					},
		) ?? [];
	const assignedDJs = (saved?.djs ?? editorial.djs).map((id) => ({
		id,
		title: props.djs.find((dj) => dj.id === id)?.title ?? `DJ #${id}`,
	}));
	const special =
		saved?.special?.title ??
		(editorial.special_id == null ? undefined : `ID ${editorial.special_id}`);
	const tags: { title: string; color?: string }[] = saved
		? saved.tags.map(
				(id) =>
					tagOptions.find((tag) => tag.id === id) ?? {
						id,
						title: `Tag #${id}`,
					},
			)
		: mixcloud.tags.map((tag) => ({ title: tag.name }));
	return (
		<MessageModal
			title="Show Imported"
			message="Successfully fetched from Mixcloud. Any edits that need to occur should be done the normal way (through edit on the show page)"
			panelClassName={styles.successPanel}
			showCloseButton
			initialFocus="close"
			actionLayout="stacked"
			onDismiss={dismiss}
			primaryAction={{
				label: "Close",
				appearance: "text",
				onClick: dismiss,
				disabled: saving,
			}}
		>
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
				</dl>
			</section>
			<dl className={styles.details}>
				<div>
					<dt>title</dt>
					<dd>{mixcloud.name}</dd>
				</div>
				{mixcloud.description?.trim() && (
					<div>
						<dt>description</dt>
						<dd className={styles.description}>{mixcloud.description}</dd>
					</div>
				)}
				<div>
					<dt>duration</dt>
					<dd>{formatDuration(mixcloud.audio_length)}</dd>
				</div>
				<div>
					<dt>published</dt>
					<dd>{formatUTCDateTime(mixcloud.created_time)}</dd>
				</div>
				<div>
					<dt>DJs</dt>
					<dd>
						{assignedDJs.length ? (
							<TagsContainer label="Show DJs">
								{assignedDJs.map((dj) => (
									<Tag key={dj.id}>{dj.title}</Tag>
								))}
							</TagsContainer>
						) : (
							"None"
						)}
					</dd>
				</div>
				{special && (
					<div>
						<dt>Special</dt>
						<dd>
							<TagsContainer label="Show Special">
								<Tag>{special}</Tag>
							</TagsContainer>
						</dd>
					</div>
				)}
				<div>
					<dt>tags</dt>
					<dd>
						{isTagsLoading ? (
							"Loading tags…"
						) : tags.length ? (
							<TagsContainer label="Show tags">
								{tags.map((tag) => (
									<Tag
										key={tag.title}
										{...(tag.color === undefined ? {} : { color: tag.color })}
									>
										{tag.title}
									</Tag>
								))}
							</TagsContainer>
						) : (
							"None"
						)}
						{tagsError && <p role="alert">{tagsError}</p>}
					</dd>
				</div>
				<div>
					<dt id="uploaded-show-tracklist-label">tracklist</dt>
					<dd>
						{tracklist.length ? (
							<TracklistPreview
								entries={tracklist}
								labelledBy="uploaded-show-tracklist-label"
							/>
						) : (
							"None"
						)}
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

			{saving && (
				<p role="status" className={styles.notice}>
					Adding show to the archive…
				</p>
			)}
			{error && (
				<p role="alert" className={styles.notice}>
					{error}
				</p>
			)}
			<p className={`${styles.notice} ${styles.helper}`}>
				{saved
					? "This show has been added to the archive."
					: "This show has not been added to the archive. You can resume from Unprocessed Shows on the Shows page."}
			</p>
		</MessageModal>
	);
};
