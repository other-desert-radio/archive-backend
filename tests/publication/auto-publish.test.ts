import { expect, mock, test } from "bun:test";
import { createAutoPublishArchive } from "../../src/publication/index.js";
import type {
	PublicationJob,
	PublicationPreview,
	PublicationStatus,
} from "../../src/publication/types.js";

const setup = () => {
	const target = {
		mode: "remote",
		checkoutPath: "/archive-site",
		repository: "test",
		branch: "main",
	} as const;
	const status: PublicationStatus = {
		mode: "remote",
		target,
		revision: "1",
		publishedRevision: "1",
		pending: false,
	};
	const baseJob = {
		id: "job",
		requestedBy: "nightly-publication",
		createdAt: "2026-12-28T00:00:00Z",
		target,
		stage: "queued",
	} as const;
	const readStatus = mock(async () => status);
	const preparePreview = mock(
		async (): Promise<PublicationPreview> => ({
			id: "preview",
			expiresAt: "2026-12-28T00:00:00Z",
			revision: "1",
			changes: {
				tags: { added: [], changed: [], removed: [] },
				shows: { added: [], changed: [], removed: [] },
				djs: { added: [], changed: [], removed: [] },
				specials: { added: [], changed: [], removed: [] },
			},
		}),
	);
	const start = mock(
		async (): Promise<PublicationJob> => ({ ...baseJob, outcome: "running" }),
	);
	const log = { info: mock(() => {}), error: mock(() => {}) };
	const run = createAutoPublishArchive({
		readStatus,
		runner: { preparePreview, start, close: async () => {} },
		log,
	});
	return { status, baseJob, readStatus, preparePreview, start, log, run };
};

test("unchanged archive creates no preview or job and logs the skip", async () => {
	const job = setup();
	await job.run();
	expect(job.preparePreview).not.toHaveBeenCalled();
	expect(job.start).not.toHaveBeenCalled();
	expect(job.log.info).toHaveBeenCalledWith(
		expect.stringContaining("no pending changes"),
	);
});

test("pending archive uses the existing preview and publication runner", async () => {
	const job = setup();
	job.status.pending = true;
	await job.run();
	expect(job.start).toHaveBeenCalledWith({
		requestedBy: "nightly-publication",
		previewId: "preview",
	});
});

for (const outcome of ["running", "failed", "interrupted"] as const) {
	test(`leaves ${outcome} jobs alone`, async () => {
		const job = setup();
		job.status.pending = true;
		job.status.latestJob =
			outcome === "running"
				? { ...job.baseJob, outcome }
				: { ...job.baseJob, outcome, completedAt: "2026-12-28T00:00:00Z" };
		await job.run();
		expect(job.preparePreview).not.toHaveBeenCalled();
		expect(job.start).not.toHaveBeenCalled();
	});
}

for (const stage of ["readStatus", "preparePreview", "start"] as const) {
	test(`${stage} errors reach scheduler failure logging`, async () => {
		const job = setup();
		job.status.pending = true;
		job[stage].mockRejectedValue(new Error("blocked"));
		await expect(job.run()).rejects.toThrow("blocked");
	});
}
