import { useEffect, useRef, useState } from "react";
import {
	FormModal,
	hasFormChanges,
	ImageCropModal,
	ImageDropzone,
	TagsInput,
	type TagsInputValue,
	useImageSelection,
	useTagOptions,
} from "../../../shared/modal/index.js";
import { DJMetadataFields } from "../dj-metadata-fields/index.js";
import { GenerateDJImageModal } from "../generate-dj-image-modal/index.js";
import { buildCreateDJRequest, type CreateDJForm } from "./onboard-dj-utils.js";

type OnboardDJModalProps = {
	isOpen: boolean;
	onClose: () => void;
	onSubmit: (request: CreateDJForm) => Promise<void>;
};

/** Supplies DJ-specific values and validation to the shared onboarding modal. */
export const OnboardDJModal = ({
	isOpen,
	onClose,
	onSubmit,
}: OnboardDJModalProps) => {
	const { tagOptions, isTagsLoading, tagsError, loadTagOptions } =
		useTagOptions(isOpen);
	const {
		image,
		imageCandidate,
		imageError,
		setImageError,
		imageDropzoneKey,
		selectImageCandidate,
		cancelImageCandidate,
		confirmImageCandidate,
	} = useImageSelection(isOpen);
	const initialValues = useRef({
		title: "",
		alt_title: "",
		bio: "",
		socials: "",
		showTitle: "",
		showDescription: "",
		tags: [] as string[],
		tagDraft: "",
		image: undefined as File | undefined,
	});
	const [generatorMode, setGeneratorMode] = useState<"manual" | "submit">();
	const generationPending = useRef(false);
	const [title, setTitle] = useState("");
	const [altTitle, setAltTitle] = useState("");
	const [tags, setTags] = useState<TagsInputValue>({ tags: [], draft: "" });
	const [showTitle, setShowTitle] = useState("");
	const [showDescription, setShowDescription] = useState("");
	const [socials, setSocials] = useState("");
	const [bio, setBio] = useState("");

	useEffect(() => {
		if (!isOpen) return;
		setGeneratorMode(undefined);
		generationPending.current = false;
		initialValues.current = {
			title: "",
			alt_title: "",
			bio: "",
			socials: "",
			showTitle: "",
			showDescription: "",
			tags: [] as string[],
			tagDraft: "",
			image: undefined as File | undefined,
		};
		setTitle("");
		setAltTitle("");
		setTags({ tags: [], draft: "" });
		setShowTitle("");
		setShowDescription("");
		setSocials("");
		setBio("");
	}, [isOpen]);

	const submit = async (generatedImage?: File) => {
		if (title.trim() === "") {
			throw new Error("Title is required.");
		}
		if (imageError !== undefined) throw new Error(imageError);
		if (generatedImage === undefined && image === undefined) {
			generationPending.current = true;
			setGeneratorMode("submit");
			return;
		}
		const selectedImage = generatedImage ?? image;
		await onSubmit(
			buildCreateDJRequest({
				title,
				alt_title: altTitle,
				showTitle,
				showDescription,
				tags: tags.tags.map(({ title }) => title),
				tagDraft: tags.draft,
				socials,
				bio,
				...(selectedImage === undefined ? {} : { image: selectedImage }),
			}),
		);
	};

	return (
		<>
			<FormModal
				isOpen={isOpen}
				hasUnsavedChanges={hasFormChanges(
					{
						title,
						alt_title: altTitle,
						bio,
						socials,
						showTitle,
						showDescription,
						tags: tags.tags.map(({ title }) => title),
						tagDraft: tags.draft,
						image,
					},
					initialValues.current,
				)}
				isCovered={imageCandidate !== undefined || generatorMode !== undefined}
				title="Onboard DJ"
				onClose={onClose}
				onSubmit={() => submit()}
				onSubmitted={() => {
					if (!generationPending.current) onClose();
				}}
				cancelLabel="Cancel"
			>
				<DJMetadataFields
					idPrefix="onboard-dj"
					title={{ value: title, onChange: setTitle }}
					altTitle={{ value: altTitle, onChange: setAltTitle }}
					showTitle={{ value: showTitle, onChange: setShowTitle }}
					showDescription={{
						value: showDescription,
						onChange: setShowDescription,
					}}
					socials={{ value: socials, onChange: setSocials }}
					bio={{ value: bio, onChange: setBio }}
				>
					<div className="dj-image-generation-field">
						<label htmlFor="onboard-dj-image-input">image</label>
						<div className="dj-image-controls">
							<ImageDropzone
								showLabel={false}
								id="onboard-dj-image-input"
								name="image"
								key={imageDropzoneKey}
								{...(image === undefined ? {} : { file: image })}
								onFileSelected={selectImageCandidate}
								onError={setImageError}
							/>
							<button
								className="dj-generate-image-button"
								type="button"
								onClick={() => setGeneratorMode("manual")}
							>
								generate image
							</button>
						</div>
					</div>
					{imageError !== undefined && (
						<p
							className="form-modal-helper form-modal-field-error"
							role="alert"
						>
							{imageError}
						</p>
					)}
					<TagsInput
						id="onboard-dj-tags-input"
						value={tags}
						onChange={setTags}
						options={tagOptions}
						isLoading={isTagsLoading}
						{...(tagsError === undefined ? {} : { error: tagsError })}
						onRetry={loadTagOptions}
					/>
				</DJMetadataFields>
			</FormModal>
			{generatorMode !== undefined && (
				<GenerateDJImageModal
					onClose={() => {
						generationPending.current = false;
						setGeneratorMode(undefined);
					}}
					onSave={async (file) => {
						if (generatorMode === "submit") {
							await submit(file);
							onClose();
						} else {
							setImageError(undefined);
							confirmImageCandidate(file);
						}
					}}
				/>
			)}
			{imageCandidate !== undefined && (
				<ImageCropModal
					file={imageCandidate}
					onCancel={cancelImageCandidate}
					onConfirm={confirmImageCandidate}
				/>
			)}
		</>
	);
};
