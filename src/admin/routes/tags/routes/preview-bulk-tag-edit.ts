import type { FastifyReply, FastifyRequest } from "fastify";
import type { ArchiveAuth } from "../../../../auth/auth.js";
import type { BulkTagEditService } from "../bulk-tag-edit.js";
import type { PreviewBulkTagEditRoute } from "../types.js";

/** POST /tags/bulk-edit/preview; derive ownership from the archive session. */
export const previewBulkTagEditHandler =
	(_auth: ArchiveAuth, _service: BulkTagEditService) =>
	async (
		_request: FastifyRequest<PreviewBulkTagEditRoute>,
		_reply: FastifyReply<PreviewBulkTagEditRoute>,
	): Promise<void> => {
		throw new Error("Not implemented: previewBulkTagEditHandler");
	};
