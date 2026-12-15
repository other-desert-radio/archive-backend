import type { TypedDatabase } from "../types.js";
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

/**
 * One service per Tags plugin: own 15-minute, user-scoped previews and the private
 * original snapshot. Apply exact values atomically, rejecting stale snapshots.
 * Route registration and lifecycle wiring follow after implementation.
 */
export const createBulkTagEdits = (
	_database: TypedDatabase,
): BulkTagEditService => ({
	prepare: async (_requestedBy, _request) => {
		throw new Error("Not implemented: prepareBulkTagEdit");
	},
	apply: async (_requestedBy, _previewId) => {
		throw new Error("Not implemented: applyBulkTagEdit");
	},
	close: () => {
		throw new Error("Not implemented: closeBulkTagEdits");
	},
});
