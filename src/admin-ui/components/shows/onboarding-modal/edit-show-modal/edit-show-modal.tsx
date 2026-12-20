import { useEffect, useRef, useState } from "react";
import type {
	ModifyShowRequest,
	RefreshShowMixcloudResponse,
} from "../../../../../admin/routes/shows/index.js";
import { safeHtmlToPlainText } from "../../../../../utils/index.js";
import {
	loadMixcloudImportForReview,
	type MixcloudImportAdminRow,
	refreshShowMixcloud,
} from "../../../../loaders/mixcloud-imports.js";
import type { ShowsAdminRow } from "../../../../loaders/shows.js";
import type { TagsAdminRow } from "../../../../loaders/tags.js";
import { ImportShowModal } from "../../../mixcloud/onboarding-modal/import-show-modal/index.js";
import { formatTrackTime } from "../../tracklist-editor-modal/index.js";
import {
	MixcloudEditPreview,
	type ShowMixcloudPreview,
} from "../mixcloud-edit-preview/index.js";
import {
	ShowFormModal,
	type ShowFormOptions,
	type ShowFormValues,
} from "../show-form-modal/index.js";

type Props = ShowFormOptions & {
	show: ShowsAdminRow;
	tags: TagsAdminRow[];
	onReviewed: () => void;
	onSubmit: (request: ModifyShowRequest) => Promise<void>;
};
const showFormValues = (
	show: ShowsAdminRow,
	tags: string[],
): ShowFormValues => ({
	tracklist: show.tracklist,
	title: show.title,
	...(show.description === undefined
		? {}
		: { description: safeHtmlToPlainText(show.description) }),
	date: show.date.slice(0, 10),
	duration: formatTrackTime(show.duration),
	mixcloud_image_small: show.mixcloud_image_small,
	mixcloud_image_large: show.mixcloud_image_large,
	url: show.url,
	selected: show.djs,
	special_id: show.special?.id ?? null,
	tagDraft: "",
	tags: tags.map((title) => ({ title })),
});

/** Prefills existing Show metadata and relationships for replacement editing. */
export const EditShowModal = ({
	show,
	tags,
	onSubmit,
	onReviewed,
	...props
}: Props) => {
	const [mixcloud, setMixcloud] = useState<RefreshShowMixcloudResponse>();
	const [preview, setPreview] = useState<ShowMixcloudPreview>();
	const openingRead = useRef<Promise<RefreshShowMixcloudResponse>>(null);
	const previewOpener = useRef<HTMLElement>(null);
	const [reviewed, setReviewed] = useState<{
		show: ShowsAdminRow;
		values: ShowFormValues;
		tags: string[];
	}>();
	const [review, setReview] = useState<MixcloudImportAdminRow>();
	const [reviewError, setReviewError] = useState<string>();
	const [isLoadingReview, setLoadingReview] = useState(false);
	const reviewRequest = useRef<AbortController>(null);
	const reviewButton = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		const request = new AbortController();
		const read = refreshShowMixcloud(show.id, request.signal).catch(
			(): RefreshShowMixcloudResponse => ({ status: "unavailable" }),
		);
		openingRead.current = read;
		void read.then((result) => {
			if (!request.signal.aborted) {
				setMixcloud(result);
			}
		});
		return () => {
			request.abort();
			reviewRequest.current?.abort();
		};
	}, [show.id]);

	const openReview = async () => {
		if (mixcloud?.status !== "linked") {
			return;
		}
		const request = new AbortController();
		reviewRequest.current = request;
		setLoadingReview(true);
		setReviewError(undefined);
		try {
			const row = await loadMixcloudImportForReview(
				mixcloud.importId,
				request.signal,
			);
			if (!request.signal.aborted && row.show_id === show.id) {
				setReview(row);
			}
		} catch {
			if (!request.signal.aborted) {
				setReviewError("Unable to open Mixcloud review. Try again.");
			}
		} finally {
			if (!request.signal.aborted) {
				setLoadingReview(false);
			}
		}
	};
	const closeReview = () => {
		setReview(undefined);
		requestAnimationFrame(() => reviewButton.current?.focus());
	};
	const tagsById = new Map(tags.map((tag) => [tag.id, tag.title]));
	const openingTags = show.tags.flatMap((id) => {
		const title = tagsById.get(id);
		return title === undefined ? [] : [title];
	});
	return (
		<>
			<ShowFormModal
				{...props}
				isCovered={review !== undefined || preview !== undefined}
				subheading={
					mixcloud?.status === "linked" && mixcloud.dataChanged ? (
						<div>
							<button
								type="button"
								ref={reviewButton}
								disabled={isLoadingReview}
								onClick={openReview}
							>
								Review Mixcloud changes
							</button>
							{reviewError && <div role="alert">{reviewError}</div>}
						</div>
					) : undefined
				}
				title="Edit Show"
				idPrefix="edit-show"
				submitLabel="Save"
				submittingLabel="Saving…"
				initialValues={showFormValues(show, openingTags)}
				{...(reviewed === undefined ? {} : { reviewedValues: reviewed.values })}
				unresolvedTagIds={show.tags.filter((id) => !tagsById.has(id))}
				onSubmit={async (request, generatedTitle) => {
					const draft = { ...request, id: show.id };
					const opener = document.activeElement;
					const remote = mixcloud ?? (await openingRead.current);
					if (remote?.status !== "linked") {
						await onSubmit(draft);
						return "saved";
					}
					previewOpener.current = opener instanceof HTMLElement ? opener : null;
					setPreview({ draft, remote, generatedTitle });
					return "preview";
				}}
			/>
			{preview && (
				<MixcloudEditPreview
					{...preview}
					show={reviewed?.show ?? show}
					openingTags={reviewed?.tags ?? openingTags}
					tagOptions={tags}
					onBack={() => {
						setPreview(undefined);
						requestAnimationFrame(() => previewOpener.current?.focus());
					}}
					onSaveArchive={() => onSubmit(preview.draft)}
					onSaved={props.onClose}
					onArchiveCommitted={onReviewed}
				/>
			)}
			{review && (
				<ImportShowModal
					row={review}
					onClose={closeReview}
					onImported={(saved, tags) => {
						setReviewed({
							show: saved,
							values: showFormValues(saved, tags),
							tags,
						});
						setMixcloud((current) =>
							current?.status === "linked"
								? { ...current, dataChanged: false }
								: current,
						);
						setReview(undefined);
						requestAnimationFrame(() =>
							document.getElementById("edit-show-title")?.focus(),
						);
						onReviewed();
					}}
					onExcluded={closeReview}
				/>
			)}
		</>
	);
};
