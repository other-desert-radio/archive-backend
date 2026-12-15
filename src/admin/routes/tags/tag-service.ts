import { type Kysely, type Selectable, sql, type Transaction } from "kysely";
import { isMatching, P } from "ts-pattern";
import type { Database, TagsTable } from "../../../db/types.js";
import { undefinedOrEmpty } from "../../../utils/index.js";
import { createTagColorGenerator } from "./compile-color-rules.js";
import { loadTagColorSettings } from "./tag-color-settings.js";

type TagDatabase = Kysely<Database> | Transaction<Database>;

export type CreateTagInput = {
	title: string;
	color?: string | undefined;
	mixcloud_key?: string | undefined;
	mixcloud_url?: string | undefined;
};

type TagRow = Pick<
	Selectable<TagsTable>,
	"id" | "title" | "color" | "reviewed" | "mixcloud_key" | "mixcloud_url"
>;

export type CreatedTag = Omit<TagRow, "mixcloud_key" | "mixcloud_url"> & {
	mixcloud_key?: string;
	mixcloud_url?: string;
};

const toCreatedTag = (tag: TagRow): CreatedTag => ({
	id: tag.id,
	title: tag.title,
	color: tag.color,
	reviewed: tag.reviewed,
	...(tag.mixcloud_key === null ? {} : { mixcloud_key: tag.mixcloud_key }),
	...(tag.mixcloud_url === null ? {} : { mixcloud_url: tag.mixcloud_url }),
});

/**
 * Creates or reuses one tag within the supplied database context.
 *
 * Explicit colors mark the tag reviewed. Automatically colored tags are
 * unreviewed and receive a six-digit hexadecimal color generated from saved rules.
 * Existing tags and explicit colors do not require a settings lookup.
 *
 * @param database - A database or transaction context.
 * @param input - The tag title and optional display color or Mixcloud metadata.
 * @returns The existing or newly inserted tag.
 */
export const createTag = async (
	database: TagDatabase,
	input: CreateTagInput,
): Promise<CreatedTag> => {
	const normalized = {
		title: input.title.trim(),
		color: input.color?.trim(),
		mixcloud_key: input.mixcloud_key?.trim(),
		mixcloud_url: input.mixcloud_url?.trim(),
	};

	if (!isMatching({ title: P.string.minLength(1) }, normalized)) {
		throw new Error("Tag title is required");
	}

	const { title } = normalized;

	const existingTags = await database
		.selectFrom("tags")
		.select([
			"id",
			"title",
			"color",
			"reviewed",
			"mixcloud_key",
			"mixcloud_url",
		])
		.execute();
	const existingTag = existingTags.find(
		(tag) => tag.title.trim().toLowerCase() === title.toLowerCase(),
	);

	if (existingTag !== undefined) return toCreatedTag(existingTag);

	const reviewed = !undefinedOrEmpty(normalized.color);
	const color = undefinedOrEmpty(normalized.color)
		? (await createTagColorGenerator(await loadTagColorSettings(database)))()
		: normalized.color;

	// A standalone insert commits before the lookup; retry only if its winner was deleted.
	for (let attempt = 0; attempt < 3; attempt++) {
		const createdTag = await database
			.insertInto("tags")
			.values({
				title,
				color,
				reviewed,
				mixcloud_key: undefinedOrEmpty(normalized.mixcloud_key)
					? null
					: normalized.mixcloud_key,
				mixcloud_url: undefinedOrEmpty(normalized.mixcloud_url)
					? null
					: normalized.mixcloud_url,
			})
			.onConflict((conflict) =>
				conflict.expression(sql`lower(title)`).doNothing(),
			)
			.returning([
				"id",
				"title",
				"color",
				"reviewed",
				"mixcloud_key",
				"mixcloud_url",
			])
			.executeTakeFirst();

		if (createdTag !== undefined) return toCreatedTag(createdTag);
		const winner = await database
			.selectFrom("tags")
			.select([
				"id",
				"title",
				"color",
				"reviewed",
				"mixcloud_key",
				"mixcloud_url",
			])
			.where(sql<string>`lower(title)`, "=", sql<string>`lower(${title})`)
			.executeTakeFirst();
		if (winner !== undefined) return toCreatedTag(winner);
	}
	throw new Error("Tag was repeatedly deleted during creation");
};

/**
 * Creates or reuses a list of tags by delegating each item to `createTag`.
 *
 * @param database - A database or transaction context.
 * @param inputs - Tag titles with optional explicit colors.
 * @returns Unique existing or newly inserted tags in input order.
 */
export const createTags = async (
	database: TagDatabase,
	inputs: CreateTagInput[],
): Promise<CreatedTag[]> => {
	const createdTags: CreatedTag[] = [];
	const seenTitles = new Set<string>();

	for (const input of inputs) {
		const titleKey = input.title.trim().toLowerCase();
		if (seenTitles.has(titleKey)) continue;

		seenTitles.add(titleKey);
		createdTags.push(await createTag(database, input));
	}

	return createdTags;
};
