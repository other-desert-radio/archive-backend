import type { Selectable } from "kysely";
import type {
	DJsTable,
	DjTagsTable,
	ShowDJsTable,
	ShowTagsTable,
} from "../../db/types.js";

export type DJJSON = {
	id: number;
	createdAt: Date;
	title: string;
	alt_title?: string;
	bio: string | null;
	image_small?: string;
	image_large?: string;
	socials?: string;
	showTitle?: string;
	showDescription?: string;
	shows: number[];
	tags: number[];
};

export type TransformDJsParams = {
	djs: Array<
		Pick<
			Selectable<DJsTable>,
			| "id"
			| "createdAt"
			| "title"
			| "alt_title"
			| "bio"
			| "image_small"
			| "image_large"
			| "socials"
			| "showTitle"
			| "showDescription"
		>
	>;
	showDJs: Array<Pick<Selectable<ShowDJsTable>, "dj_id" | "show_id">>;
	djTags: Array<Pick<Selectable<DjTagsTable>, "dj_id" | "tag_id">>;
	showTags: Array<
		Pick<Selectable<ShowDJsTable>, "dj_id"> &
			Pick<Selectable<ShowTagsTable>, "tag_id">
	>;
};
