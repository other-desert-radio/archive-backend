import { useCallback, useEffect, useRef, useState } from "react";
import { mixcloudReviewSource } from "../../../../../utils/index.js";
import { createDJ } from "../../../../loaders/create-dj.js";
import { createShow } from "../../../../loaders/create-show.js";
import { createSpecial } from "../../../../loaders/create-special.js";
import { createTag } from "../../../../loaders/create-tag.js";
import { loadDJs } from "../../../../loaders/djs.js";
import type { MixcloudImportAdminRow } from "../../../../loaders/mixcloud-imports.js";
import {
	reviewMixcloudImport,
	saveMixcloudImportExclusion,
} from "../../../../loaders/mixcloud-imports.js";
import type { ShowsAdminRow } from "../../../../loaders/shows.js";
import { resolveMixcloudTags } from "../../../../loaders/validate-tags.js";
import { OnboardDJModal } from "../../../dj/index.js";
import checkboxStyles from "../../../shared/modal/checkbox.module.css";
import { FormModal, useTagOptions } from "../../../shared/modal/index.js";
import {
	buildShowFormRequest,
	ShowDurationField,
	ShowRelationshipFields,
	ShowTitleDateFields,
	useShowFormState,
} from "../../../shows/index.js";
import { useSpecialOptions } from "../../../shows/onboarding-modal/show-special-field/index.js";
import { OnboardSpecialModal } from "../../../specials/index.js";
import { MixcloudSourceData } from "../mixcloud-source-data/index.js";
import styles from "./import-show-form.module.css";
import {
	buildImportTagRequests,
	initialImportValues,
	resolveImportDJs,
	resolveImportTags,
} from "./import-show-utils.js";

const restartIcon = new URL(
	"../../../../assets/icons/restart.svg?no-inline",
	import.meta.url,
).href;

export type ImportShowFormProps = {
	/** Source record for this form instance; remount the form when its ID changes. */
	row: MixcloudImportAdminRow;
	onBackToStart?: (() => void) | undefined;
	position?: string;
	/** Ends the import session after the modal's unsaved-change guard. */
	onClose: () => void;
	/** Advances without importing the current Show. */
	onSkip?: () => void;
	/** Returns to an earlier pending Show; omission disables Previous. */
	onPrevious?: (() => void) | undefined;
	/** Receives the saved or already-imported Show after successful submission. */
	onImported: (show: ShowsAdminRow, submittedTags: string[]) => void;
	onExcluded: () => void;
};

/**
 * Reviews one Mixcloud source record using the shared Show fields and modal shell.
 * Source relationships join the opening-value baseline as they resolve, while
 * the caller owns queue navigation and post-import updates.
 */
export const ImportShowForm = ({
	row,
	onBackToStart,
	position,
	onClose,
	onSkip,
	onPrevious,
	onImported,
	onExcluded,
}: ImportShowFormProps) => {
	const reviewing = row.show_id !== undefined;
	const { fields, setFields, hasUnsavedChanges, addOpeningRelationships } =
		useShowFormState(initialImportValues(row));
	const [excluded, setExcluded] = useState(
		!reviewing && (row.excluded_from_import ?? false),
	);
	const onboardingOpener = useRef<HTMLButtonElement | null>(null);
	const closeOnboarding = () => {
		setOnboarding(undefined);
		window.setTimeout(() => onboardingOpener.current?.focus());
	};
	const [onboarding, setOnboarding] = useState<"dj" | "special">();
	const specialOptions = useSpecialOptions();
	const { tagOptions, isTagsLoading, tagsError, loadTagOptions } =
		useTagOptions(true);
	const [djs, setDJs] = useState<
		{ id: number; title: string; alt_title?: string }[]
	>([]);
	const [unmatchedDJs, setUnmatchedDJs] = useState<string[]>([]);
	const [isResolving, setIsResolving] = useState(true);
	const [pendingTags, setPendingTags] = useState<{
		valid: string[];
		invalid: string[];
	}>();
	const [initialized, setInitialized] = useState(false);
	const [dateEdited, setDateEdited] = useState(false);
	const [resolutionError, setResolutionError] = useState<string>();
	// Retries and effect cleanup invalidate responses from earlier resolution runs.
	const versionRef = useRef(0);
	// Bridge the async mutation to the modal's separate committed-success callback.
	const savedRef = useRef<{ show: ShowsAdminRow; tags: string[] } | undefined>(
		undefined,
	);
	const initialize = useCallback(() => {
		const version = ++versionRef.current;
		setIsResolving(true);
		setResolutionError(undefined);
		Promise.all([
			loadDJs(),
			resolveMixcloudTags(row.mixcloud_tags?.map(({ key }) => key) ?? []),
		])
			.then(([loadedDJs, resolvedTags]) => {
				if (version !== versionRef.current) return;
				const resolvedDJs = resolveImportDJs(row.decoded_djs ?? [], loadedDJs);
				setDJs(loadedDJs);
				setUnmatchedDJs(resolvedDJs.unmatched);
				addOpeningRelationships({
					selected: resolvedDJs.selected,
					tags: resolvedTags.valid.map(({ tag }) => ({ title: tag.title })),
				});
				setPendingTags({
					valid: resolvedTags.valid.map(({ tag }) => tag.title),
					invalid: resolvedTags.invalid,
				});
			})
			.catch(() => {
				if (version === versionRef.current)
					setResolutionError(
						"Mixcloud DJs or tags could not be resolved. Retry before saving.",
					);
			})
			.finally(() => {
				if (version === versionRef.current) setIsResolving(false);
			});
	}, [row.mixcloud_tags, row.decoded_djs, addOpeningRelationships]);
	useEffect(() => {
		initialize();
		return () => {
			versionRef.current += 1;
		};
	}, [initialize]);
	useEffect(() => {
		// Resolve unknown source keys by name only after the archive tag options load.
		if (!pendingTags || isTagsLoading || tagsError !== undefined) return;
		try {
			addOpeningRelationships({
				tags: resolveImportTags(
					pendingTags.valid,
					pendingTags.invalid,
					tagOptions,
					row.mixcloud_tags,
				),
			});
			setPendingTags(undefined);
			setInitialized(true);
		} catch (error) {
			setResolutionError(
				error instanceof Error
					? error.message
					: "Unable to read source tag names.",
			);
		}
	}, [
		pendingTags,
		isTagsLoading,
		tagsError,
		tagOptions,
		row.mixcloud_tags,
		addOpeningRelationships,
	]);

	// Partial or failed source resolution must not silently omit suggested relationships.
	const canSave =
		initialized &&
		!isResolving &&
		!isTagsLoading &&
		tagsError === undefined &&
		resolutionError === undefined;
	return (
		<>
			<FormModal
				isCovered={onboarding !== undefined}
				isOpen
				title={reviewing ? "Review changed data" : "Import Show"}
				{...(reviewing
					? {
							subtitle:
								"This show has been updated on mixcloud. Clicking save updates the show in ODR's archive",
						}
					: {})}
				titleSuffix={
					position === undefined ? undefined : (
						<span className={styles.position}> {position}</span>
					)
				}
				submitLabel={reviewing ? "Save changes" : excluded ? "Save" : "Import"}
				submittingLabel={reviewing || excluded ? "Saving…" : "Importing…"}
				cancelLabel="Cancel"
				onClose={onClose}
				hasUnsavedChanges={
					hasUnsavedChanges ||
					(!reviewing && excluded !== (row.excluded_from_import ?? false))
				}
				allowUnchangedSubmit
				headerAction={
					onBackToStart === undefined
						? undefined
						: {
								label: "Back to start",
								iconSrc: `${restartIcon}#restart`,
								onClick: onBackToStart,
							}
				}
				{...(onSkip === undefined
					? {}
					: {
							previousNavigationAction: {
								label: "Previous Show",
								onClick: onPrevious ?? (() => {}),
								disabled: onPrevious === undefined,
							},
							navigationAction: { label: "Next Show", onClick: onSkip },
						})}
				isSubmitDisabled={!excluded && !canSave}
				onSubmit={async () => {
					if (excluded) {
						await saveMixcloudImportExclusion(row.id);
						return;
					}
					if (!canSave)
						throw new Error(
							"Source suggestions must finish loading before saving.",
						);
					specialOptions.validate(fields.special_id);
					const request = buildShowFormRequest(fields);
					const tagRequests = buildImportTagRequests(fields.tags, tagOptions);
					// These tag writes precede Show creation and can persist if a later write fails.
					for (const tagRequest of tagRequests) await createTag(tagRequest);
					const show =
						row.show_id !== undefined
							? (
									await reviewMixcloudImport({
										id: row.id,
										action: "apply",
										source: mixcloudReviewSource({
											...row,
											show_id: row.show_id,
										}),
										show: request,
									})
								).show
							: await createShow({
									...request,
									mixcloud_import_id: row.id,
								});
					savedRef.current = { show, tags: request.tags ?? [] };
				}}
				onSubmitted={() => {
					if (excluded) onExcluded();
					else if (savedRef.current)
						onImported(savedRef.current.show, savedRef.current.tags);
				}}
			>
				<MixcloudSourceData row={row} />
				{reviewing && row.name !== undefined && (
					<button
						type="button"
						className={`${styles.addResource} ${styles.aliasAction}`}
						onClick={() =>
							setFields((current) => ({
								...current,
								title: row.name ?? current.title,
							}))
						}
					>
						Use Mixcloud title
					</button>
				)}

				<fieldset
					className={styles.importFields}
					disabled={excluded}
					data-excluded={excluded}
				>
					{(isResolving || resolutionError !== undefined) && (
						<div
							className={styles.status}
							role={resolutionError === undefined ? "status" : "alert"}
						>
							{resolutionError ?? "Resolving source DJs and tags…"}
							{resolutionError !== undefined && (
								<button type="button" onClick={initialize}>
									Retry source suggestions
								</button>
							)}
						</div>
					)}
					<ShowTitleDateFields
						fields={fields}
						setFields={setFields}
						idPrefix="import-show"
						onDateChange={() => setDateEdited(true)}
						dateError={
							(row.date_source !== "title" || row.derived_date === undefined) &&
							(!dateEdited || !fields.date)
								? "Unable to parse date automatically"
								: undefined
						}
					/>
					<ShowRelationshipFields
						groupRelationships
						hideInstructions
						specialOptions={specialOptions}
						highlightEmptyDJs
						fields={fields}
						setFields={setFields}
						idPrefix="import-show"
						djs={djs}
						isDJsLoading={isResolving}
						onRetryDJs={initialize}
						tagOptions={tagOptions}
						isTagsLoading={isTagsLoading}
						tagError={tagsError}
						loadTagOptions={loadTagOptions}
						specialAction={
							<button
								type="button"
								className={styles.addResource}
								aria-label="Add Special"
								disabled={specialOptions.isLoading}
								onClick={(event) => {
									onboardingOpener.current = event.currentTarget;
									setOnboarding("special");
								}}
							>
								+ Add
							</button>
						}
						djAction={
							<button
								type="button"
								className={styles.addResource}
								disabled={isResolving}
								aria-label="Add DJ"
								onClick={(event) => {
									onboardingOpener.current = event.currentTarget;
									setOnboarding("dj");
								}}
							>
								+ Add
							</button>
						}
						djHelper={
							unmatchedDJs.length > 0 ? (
								<span
									className={styles.unmatchedDJs}
									data-special-selected={fields.special_id != null}
								>
									<strong>Unmatched DJs: {unmatchedDJs.join(", ")}</strong>
								</span>
							) : undefined
						}
					/>
					<ShowDurationField
						fields={fields}
						setFields={setFields}
						idPrefix="import-show"
					/>
				</fieldset>
				{!reviewing && (
					<label className={checkboxStyles.checkbox}>
						<input
							type="checkbox"
							checked={excluded}
							onChange={(event) => setExcluded(event.target.checked)}
							aria-labelledby="import-exclusion-title"
							aria-describedby="import-exclusion-help"
						/>
						<span>
							<span id="import-exclusion-title">Don't import</span>
							<span id="import-exclusion-help" className={styles.exclusionHelp}>
								Mark this show as one that won't be imported into the archive
								(this can be changed later)
							</span>
						</span>
					</label>
				)}
			</FormModal>
			{onboarding === "dj" && (
				<OnboardDJModal
					isOpen
					onClose={closeOnboarding}
					onSubmit={async (request) => {
						const saved = await createDJ(request);
						setDJs((current) => [...current, saved]);
						setFields((current) => ({
							...current,
							selected: [...current.selected, saved.id],
						}));
						setUnmatchedDJs(
							(current) => resolveImportDJs(current, [saved]).unmatched,
						);
					}}
				/>
			)}
			{onboarding === "special" && (
				<OnboardSpecialModal
					onClose={closeOnboarding}
					onSubmit={async (request) => {
						const saved = await createSpecial(request);
						specialOptions.addSpecial(saved);
						setFields((current) => ({ ...current, special_id: saved.id }));
					}}
				/>
			)}
		</>
	);
};
