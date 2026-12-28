import type { FastifyBaseLogger } from "fastify";
import type { PublicationRunner } from "./runner.js";
import type { PublicationStatus } from "./types.js";

export const createAutoPublishArchive =
	({
		readStatus,
		runner,
		log,
	}: {
		readStatus: () => Promise<PublicationStatus>;
		runner: PublicationRunner;
		log: Pick<FastifyBaseLogger, "info">;
	}): (() => Promise<void>) =>
	async () => {
		log.info("[Publication] nightly check started");
		const status = await readStatus();
		const outcome = status.latestJob?.outcome;
		if (
			outcome === "running" ||
			outcome === "failed" ||
			outcome === "interrupted"
		) {
			log.info(
				{ outcome },
				"[Publication] nightly check skipped -- job running or manual retry required",
			);
			return;
		}
		if (!status.pending) {
			log.info("[Publication] nightly check skipped -- no pending changes");
			return;
		}
		const request = { requestedBy: "nightly-publication" };
		const preview = await runner.preparePreview(request);
		const job = await runner.start({ ...request, previewId: preview.id });
		log.info(
			{ jobId: job.id },
			"[Publication] nightly publication started -- follow job history for result",
		);
	};
