import { type Selectable, sql } from "kysely";
import type { TagsTable } from "../../../db/types.js";
import { transformTags } from "../../../json-transformers/index.js";
import {
	generateTagColor,
	validateTagColorRules,
} from "../../../utils/index.js";
import type { TypedDatabase } from "../types.js";
import {
	loadTagColorSettings,
	type TagColorSettings,
} from "./tag-color-settings.js";
import type {
	ApplyBulkTagEditResponse,
	BulkTagEditPreview,
	BulkTagEditRequest,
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
					request.color_rules = validateTagColorRules(request.color_rules);
				} catch (error) {
					throw new BulkTagEditError(
						400,
						error instanceof Error ? error.message : "Invalid color rules",
					);
				}
			}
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
						color:
							request.color_rules === undefined
								? tag.color
								: generateTagColor(request.color_rules),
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
		apply: async (_requestedBy, _previewId) => {
			throw new Error("Not implemented: applyBulkTagEdit");
		},
		close: () => {
			closed = true;
			clearInterval(timer);
			entries.clear();
			preparations.clear();
		},
	};
};
