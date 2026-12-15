import type { FastifyPluginAsync } from "fastify";
import type { ArchiveAuth } from "../../../auth/auth.js";
import type { TypedDatabase } from "../types.js";
import { createBulkTagEdits } from "./bulk-tag-edit.js";
import { applyBulkTagEditHandler } from "./routes/apply-bulk-tag-edit.js";
import { createTagHandler } from "./routes/create-tag.js";
import { createTagsHandler } from "./routes/create-tags.js";
import { getTagColorSettingsHandler } from "./routes/get-tag-color-settings.js";
import { getTagDeleteImpactHandler } from "./routes/get-tag-delete-impact.js";
import { listTagsHandler } from "./routes/list-tags.js";
import { modifyTagHandler } from "./routes/modify-tag.js";
import { previewBulkTagEditHandler } from "./routes/preview-bulk-tag-edit.js";
import { removeTagHandler } from "./routes/remove-tag.js";
import { validateTagsHandler } from "./routes/validate-tags.js";
import type {
	ApplyBulkTagEditRoute,
	CreateTagRoute,
	CreateTagsRoute,
	GetTagColorSettingsRoute,
	GetTagDeleteImpactRoute,
	ListTagsRoute,
	ModifyTagRoute,
	PreviewBulkTagEditRoute,
	RemoveTagRoute,
	ValidateTagsRoute,
} from "./types.js";

/** Registers authenticated Tags API routes. */
export const tagRoutes =
	(database: TypedDatabase, auth: ArchiveAuth): FastifyPluginAsync =>
	async (app) => {
		const bulkEdits = createBulkTagEdits(database);
		app.addHook("onClose", async () => bulkEdits.close());
		app.get<GetTagColorSettingsRoute>(
			"/tags/color-settings",
			getTagColorSettingsHandler(database),
		);
		app.post<PreviewBulkTagEditRoute>(
			"/tags/bulk-edit/preview",
			previewBulkTagEditHandler(auth, bulkEdits),
		);
		app.post<ApplyBulkTagEditRoute>(
			"/tags/bulk-edit/apply",
			applyBulkTagEditHandler(auth, bulkEdits),
		);
		app.get<ListTagsRoute>("/tags", listTagsHandler(database));

		app.post<ValidateTagsRoute>(
			"/validate-tags",
			validateTagsHandler(database),
		);

		// input: { title: string } | { title: string, color: string }
		app.post<CreateTagRoute>("/create-tag", createTagHandler(database));
		// input: [{ title: string } | { title: string, color: string }]
		app.post<CreateTagsRoute>("/create-tags", createTagsHandler(database));

		app.post<ModifyTagRoute>("/modify-tag", modifyTagHandler(database));

		app.get<GetTagDeleteImpactRoute>(
			"/tags/:id/delete-impact",
			getTagDeleteImpactHandler(database),
		);
		app.post<RemoveTagRoute>("/remove-tag", removeTagHandler(database));
	};
