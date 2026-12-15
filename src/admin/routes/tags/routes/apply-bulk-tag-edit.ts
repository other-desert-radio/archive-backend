import type { FastifyReply, FastifyRequest } from "fastify";
import type { ArchiveAuth } from "../../../../auth/auth.js";
import type { BulkTagEditService } from "../bulk-tag-edit.js";
import type { ApplyBulkTagEditRoute } from "../types.js";

/** POST /tags/bulk-edit/apply; map expired/stale previews to 409, rollbacks to 500. */
export const applyBulkTagEditHandler =
	(_auth: ArchiveAuth, _service: BulkTagEditService) =>
	async (
		_request: FastifyRequest<ApplyBulkTagEditRoute>,
		_reply: FastifyReply<ApplyBulkTagEditRoute>,
	): Promise<void> => {
		throw new Error("Not implemented: applyBulkTagEditHandler");
	};
