import { useCallback, useEffect, useRef, useState } from "react";
import type { ShowTracklistEntry } from "../../../../../db/types.js";
import {
	hasFormChanges,
	type SelectedTag,
	uniqueSelectedTags,
} from "../../../shared/modal/index.js";
import { buildCreateShowRequest } from "../onboard-show-modal/onboard-show-utils.js";

/** Editable Show values shared by creation, editing, and Mixcloud import forms. */
export type ShowFormValues = {
	special_id?: number | null;
	tracklist?: ShowTracklistEntry[];
	title: string;
	description?: string;
	/** UTC calendar date in YYYY-MM-DD input format, or empty before selection. */
	date: string;
	/** Duration in m:ss or h:mm:ss input format until request validation. */
	duration: string;
	mixcloud_image_small: string;
	mixcloud_image_large: string;
	tags: SelectedTag[];
	/** Uncommitted tag input; included in dirty checks and submission. */
	tagDraft: string;
	url: string;
	/** Selected archive DJ IDs in selection order. */
	selected: number[];
};

// JSONB object key order does not affect equality; entry order does.
const tracklistSnapshot = (entries: ShowTracklistEntry[] | undefined) =>
	JSON.stringify(
		entries?.map((entry) =>
			entry.chapter !== undefined
				? [entry.chapter, entry.start_time]
				: [entry.artist, entry.song, entry.start_time],
		),
	);

// Compare tag titles: source metadata is retained for import, not dirty state.
const comparableFields = (fields: ShowFormValues) => ({
	...fields,
	description: fields.description,
	special_id: String(fields.special_id ?? ""),
	tracklist: tracklistSnapshot(fields.tracklist),
	tags: fields.tags.map(({ title }) => title),
});

/**
 * Keeps editable values and the opening baseline together for every Show form.
 * Initial values are captured on mount; remount to start a different Show draft.
 * Reverting edits clears dirty state, including relationship and tag-draft edits.
 */
export const useShowFormState = (
	initialValues: ShowFormValues,
	reviewedValues?: ShowFormValues,
) => {
	const baseline = useRef(initialValues);
	const [fields, setFields] = useState(initialValues);
	useEffect(() => {
		if (reviewedValues === undefined) {
			return;
		}
		const previous = comparableFields(baseline.current);
		baseline.current = reviewedValues;
		setFields((draft) => {
			const current = comparableFields(draft);
			const merged = { ...reviewedValues };
			for (const key of Object.keys(current) as (keyof ShowFormValues)[]) {
				if (hasFormChanges({ [key]: current[key] }, { [key]: previous[key] })) {
					Object.assign(merged, { [key]: draft[key] });
				}
			}
			return merged;
		});
	}, [reviewedValues]);
	/**
	 * Adds asynchronously resolved opening relationships to both the draft and its
	 * baseline, preserving other edits. Repeated additions deduplicate selections.
	 */
	const addOpeningRelationships = useCallback(
		(relationships: { tags?: SelectedTag[]; selected?: number[] }) => {
			const append = (values: ShowFormValues): ShowFormValues => ({
				...values,
				tags: uniqueSelectedTags([
					...values.tags,
					...(relationships.tags ?? []),
				]),
				selected: [
					...new Set([...values.selected, ...(relationships.selected ?? [])]),
				],
			});
			baseline.current = append(baseline.current);
			setFields(append);
		},
		[],
	);
	return {
		addOpeningRelationships,
		fields,
		setFields,
		hasUnsavedChanges: hasFormChanges(
			comparableFields(fields),
			comparableFields(baseline.current),
		),
	};
};

/**
 * Builds the ordinary Show payload, including an uncommitted tag draft.
 * Requires DJs or a special and a nonblank title, then delegates remaining normalization and
 * validation to the creation request builder. Tag metadata stays out of this
 * payload; Mixcloud import handles source-tag onboarding separately.
 * @throws When required fields or the delegated payload validation fail.
 */
export const buildShowFormRequest = (fields: ShowFormValues) => {
	if (fields.selected.length === 0 && fields.special_id == null)
		throw new Error("Select at least one DJ or a special.");
	if (fields.title.trim() === "") throw new Error("Title is required.");
	return {
		...(fields.tracklist === undefined ? {} : { tracklist: fields.tracklist }),
		...buildCreateShowRequest({
			...fields,
			tags: [...fields.tags.map(({ title }) => title), fields.tagDraft].join(
				",",
			),
			djs: fields.selected,
		}),
	};
};
