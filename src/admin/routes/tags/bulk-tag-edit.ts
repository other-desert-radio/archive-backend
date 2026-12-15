import { type Selectable, sql } from "kysely";
import type { TagsTable } from "../../../db/types.js";
import { transformTags } from "../../../json-transformers/index.js";
import type { TypedDatabase } from "../types.js";
import {
	createTagColorGenerator,
	prepareTagColorRules,
	TagColorCompilationUnavailableError,
} from "./compile-color-rules.js";
import {
	loadTagColorSettings,
	type TagColorSettings,
} from "./tag-color-settings.js";
import type {
	ApplyBulkTagEditResponse,
	BulkTagEditPreview,
	BulkTagEditRequest,
	TagColorSettingsResponse,
} from "./types.js";

export type BulkTagEditService = {
	prepare: (
		requestedBy: string,
		request: BulkTagEditRequest,
	) => Promise<BulkTagEditPreview>;
	apply: (
		requestedBy: string,
		previewId: string,
	) => Promise<ApplyBulkTagEditResponse>;
	close: () => void;
};

/** Expected request/state failures; unexpected storage errors remain generic 500s. */
export class BulkTagEditError extends Error {
	constructor(
		readonly status: 400 | 409,
		message: string,
	) {
		super(message);
	}
}

type PreparedBulkTagEdit = {
	requestedBy: string;
	originals: Selectable<TagsTable>[];
	settings: TagColorSettings;
	request: BulkTagEditRequest;
	preview: BulkTagEditPreview;
};

/** One active 15-minute preview per user; original values never leave this service. */
export const createBulkTagEdits = (
	database: TypedDatabase,
): BulkTagEditService => {
	const entries = new Map<string, PreparedBulkTagEdit>();
	const preparations = new Map<string, string>();
	const applying = new Set<string>();
	let closed = false;
	const prune = () => {
		for (const [owner, entry] of entries) {
			if (Date.now() >= Date.parse(entry.preview.expires_at))
				entries.delete(owner);
		}
	};
	const timer = setInterval(prune, 60_000);
	timer.unref();
	return {
		prepare: async (requestedBy, input) => {
			if (closed)
				throw new BulkTagEditError(
					409,
					"Tag previews are closed. Reload and try again.",
				);
			if (input.text_transform === "none" && input.color_rules === undefined)
				throw new BulkTagEditError(
					400,
					"Choose a text transformation or enable color generation.",
				);
			const request = structuredClone(input);
			if (request.color_rules !== undefined) {
				try {
					request.color_rules = await prepareTagColorRules(request.color_rules);
				} catch (error) {
					throw new BulkTagEditError(
						error instanceof TagColorCompilationUnavailableError ? 409 : 400,
						error instanceof Error ? error.message : "Invalid color rules",
					);
				}
			}
			const generateColor =
				request.color_rules === undefined
					? undefined
					: await createTagColorGenerator(request.color_rules);
			prune();
			const id = crypto.randomUUID();
			preparations.set(requestedBy, id);
			try {
				const snapshot = await database
					.transaction()
					.setIsolationLevel("repeatable read")
					.setAccessMode("read only")
					.execute(async (transaction) => ({
						settings: await loadTagColorSettings(transaction),
						tags: await transaction
							.selectFrom("tags")
							.selectAll()
							.select(sql<string>`lower(title)`.as("lowercase_title"))
							.orderBy("id")
							.execute(),
					}));
				const originals = snapshot.tags.map(
					({ lowercase_title: _lowercase, ...tag }) => tag,
				);
				const proposed = snapshot.tags.map(({ lowercase_title, ...tag }) => {
					if (request.exclude_reviewed && tag.reviewed) return tag;
					return {
						...tag,
						title:
							request.text_transform === "lowercase"
								? lowercase_title
								: tag.title,
						color: generateColor === undefined ? tag.color : generateColor(),
					};
				});
				const tags = transformTags({ tags: proposed }).map((after) => ({
					after,
					excluded: request.exclude_reviewed && after.reviewed,
				}));
				const excluded = tags.filter((tag) => tag.excluded).length;
				const preview: BulkTagEditPreview = {
					preview_id: id,
					expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
					saves_color_rules: request.color_rules !== undefined,
					counts: {
						total: tags.length,
						eligible: tags.length - excluded,
						excluded,
						changed: proposed.filter(
							(tag, index) =>
								tag.title !== originals[index]?.title ||
								tag.color !== originals[index]?.color,
						).length,
					},
					tags,
				};
				if (closed || preparations.get(requestedBy) !== id)
					throw new BulkTagEditError(
						409,
						"A newer preview was requested. Use the latest preview.",
					);
				entries.set(requestedBy, {
					requestedBy,
					originals,
					settings: snapshot.settings,
					request,
					preview,
				});
				return structuredClone(preview);
			} finally {
				if (preparations.get(requestedBy) === id)
					preparations.delete(requestedBy);
			}
		},
		apply: async (requestedBy, previewId) => {
			const entry = entries.get(requestedBy);
			const check = () => {
				if (
					closed ||
					entry === undefined ||
					entries.get(requestedBy) !== entry ||
					entry.preview.preview_id !== previewId ||
					Date.now() >= Date.parse(entry.preview.expires_at)
				)
					throw new BulkTagEditError(
						409,
						"Preview expired or unavailable. Generate a new preview.",
					);
			};
			check();
			if (entry === undefined)
				throw new BulkTagEditError(409, "Preview unavailable.");
			if (applying.has(requestedBy))
				throw new BulkTagEditError(
					409,
					"This preview is already being applied.",
				);
			applying.add(requestedBy);
			try {
				const result = await database
					.transaction()
					.execute(async (transaction) => {
						// Tag triggers update this row; lock it first to avoid deadlocks with concurrent imports.
						await transaction
							.selectFrom("archive_publication_state")
							.select("id")
							.where("id", "=", 1)
							.forUpdate()
							.executeTakeFirstOrThrow();
						await transaction
							.selectFrom("tag_color_settings")
							.select("id")
							.where("id", "=", 1)
							.forUpdate()
							.executeTakeFirstOrThrow();
						const settings = await loadTagColorSettings(transaction);
						const tags = await transaction
							.selectFrom("tags")
							.selectAll()
							.orderBy("id")
							.forUpdate()
							.execute();
						check();
						if (
							JSON.stringify(tags) !== JSON.stringify(entry.originals) ||
							JSON.stringify(settings) !== JSON.stringify(entry.settings)
						)
							throw new BulkTagEditError(
								409,
								"Tags or color settings changed. Generate a new preview.",
							);
						for (const { after, excluded } of entry.preview.tags) {
							const original = entry.originals.find(
								(tag) => tag.id === after.id,
							);
							if (
								excluded ||
								(original?.title === after.title &&
									original.color === after.color)
							)
								continue;
							await transaction
								.updateTable("tags")
								.set({ title: after.title, color: after.color })
								.where("id", "=", after.id)
								.execute();
						}
						const rules = entry.request.color_rules;
						let colorSettings: TagColorSettingsResponse | undefined;
						if (rules !== undefined) {
							const updated = await transaction
								.updateTable("tag_color_settings")
								.set({
									hue_ranges: JSON.stringify(rules.hue_ranges),
									saturation_min: rules.saturation_min,
									saturation_max: rules.saturation_max,
									lightness_min: rules.lightness_min,
									lightness_max: rules.lightness_max,
									preferred_lightness: rules.preferred_lightness,
									brightness_min: rules.brightness_min,
									brightness_max: rules.brightness_max,
									updated_at: new Date(),
								})
								.where("id", "=", 1)
								.returning("updated_at")
								.executeTakeFirstOrThrow();
							colorSettings = {
								...rules,
								updated_at: updated.updated_at.toISOString(),
							};
						}
						return {
							tags: entry.preview.tags.map((tag) => tag.after),
							counts: entry.preview.counts,
							...(colorSettings === undefined
								? {}
								: { color_settings: colorSettings }),
						};
					});
				if (entries.get(requestedBy) === entry) entries.delete(requestedBy);
				return structuredClone(result);
			} finally {
				applying.delete(requestedBy);
			}
		},
		close: () => {
			closed = true;
			clearInterval(timer);
			entries.clear();
			preparations.clear();
		},
	};
};
