import { isMatching, P } from "ts-pattern";
import type { ShowTracklistEntry } from "../../../db/types.js";
import { isDatabaseId, isHttpUrl } from "../../../utils/index.js";
import type { CreateShowRequest, ModifyShowRequest } from "./types.js";

export type NormalizedCreateShowRequest = {
	tracklist?: ShowTracklistEntry[];
	special_id?: number | null;
	title: string;
	description?: string;
	date: Date;
	duration: number;
	url: string;
	djs: number[];
	mixcloud_image_small: string;
	mixcloud_image_large: string;
	tags: string[];
};

const parseCalendarDate = (value: string): Date | undefined => {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (match === null) return undefined;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const date = new Date(Date.UTC(year, month - 1, day));
	return date.getUTCFullYear() === year &&
		date.getUTCMonth() === month - 1 &&
		date.getUTCDate() === day
		? date
		: undefined;
};

// Match the cloudcast URL accepted by the generated shows.mixcloud_key column.
const mixcloudShowUrl =
	/^https?:\/\/(?:www\.)?mixcloud\.com\/[A-Za-z0-9_-]+\/(?:[A-Za-z0-9_-]|%[89A-F][0-9A-F])+\/?(?:[?#]\S*)?$/i;

/** Normalizes and semantically validates editable Show fields for creation or replacement. */
export const normalizeCreateShowRequest = (
	request: CreateShowRequest,
): NormalizedCreateShowRequest => {
	const title = request.title.trim();
	const date = parseCalendarDate(request.date);
	const url = request.url.trim();
	const mixcloud_image_small = request.mixcloud_image_small.trim();
	const mixcloud_image_large = request.mixcloud_image_large.trim();
	const djs = [...new Set(request.djs)];
	const tags = request.tags?.map((tag) => tag.trim()).filter(Boolean) ?? [];
	if (
		!isMatching({ title: P.string.minLength(1) }, { title }) ||
		date === undefined ||
		!Number.isInteger(request.duration) ||
		request.duration < 1 ||
		request.duration > 2_147_483_647 ||
		!mixcloudShowUrl.test(url) ||
		(request.special_id != null && !isDatabaseId(request.special_id)) ||
		djs.some((id) => !Number.isSafeInteger(id) || id < 1) ||
		!isHttpUrl(mixcloud_image_small) ||
		!isHttpUrl(mixcloud_image_large)
	) {
		throw new Error("Validation error");
	}
	return {
		...(request.special_id === undefined
			? {}
			: { special_id: request.special_id }),
		title,
		...(request.description === undefined
			? {}
			: { description: request.description.replace(/\r\n/g, "\n") }),
		date,
		duration: request.duration,
		url,
		djs,
		mixcloud_image_small,
		mixcloud_image_large,
		tags,
	};
};

export const normalizeModifyShowRequest = (
	request: ModifyShowRequest,
): NormalizedCreateShowRequest => ({
	...normalizeCreateShowRequest(request),
	...(request.tracklist === undefined
		? {}
		: {
				tracklist: request.tracklist.map((entry) =>
					entry.chapter !== undefined
						? { chapter: entry.chapter.trim(), start_time: entry.start_time }
						: {
								artist: entry.artist.trim(),
								song: entry.song.trim(),
								start_time: entry.start_time,
							},
				),
			}),
});
