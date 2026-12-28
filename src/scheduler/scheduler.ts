import type { FastifyBaseLogger } from "fastify";

export type ScheduledTask = {
	name: string;
	entryPoint: () => void | Promise<void>;
	frequency: "daily";
	time: "midnight";
	timeZone: string;
};

const prepareMidnightSchedule = (timeZone: string) => {
	const calendar = new Intl.DateTimeFormat("en-CA", {
		timeZone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	});
	return (after: Date): Date => {
		const today = calendar.format(after);
		let before = after.getTime();
		let afterMidnight = before + 48 * 60 * 60 * 1000;
		// Find the next local date boundary, including 23- and 25-hour days.
		while (afterMidnight - before > 1) {
			const middle = Math.floor((before + afterMidnight) / 2);
			if (calendar.format(middle) === today) {
				before = middle;
			} else {
				afterMidnight = middle;
			}
		}
		return new Date(afterMidnight);
	};
};

export const startScheduler = (
	tasks: ScheduledTask[],
	{
		log,
		now = () => new Date(),
	}: {
		log: Pick<FastifyBaseLogger, "info" | "error">;
		now?: () => Date;
	},
): { close: () => Promise<void> } => {
	const schedules = tasks.map((task) => ({
		task,
		nextRun: prepareMidnightSchedule(task.timeZone),
	}));
	let closed = false;
	const states = schedules.map(({ task, nextRun }) => {
		let timer: ReturnType<typeof setTimeout>;
		let active: Promise<void> | undefined;
		const arm = () => {
			if (closed) {
				return;
			}
			const current = now();
			const due = nextRun(current);
			log.info(
				{ task: task.name, nextRun: due.toISOString() },
				"[Scheduler] task scheduled",
			);
			timer = setTimeout(() => {
				if (closed) {
					return;
				}
				const lateness = now().getTime() - due.getTime();
				if (lateness < 0 || lateness >= 60_000) {
					log.info(
						{ task: task.name },
						"[Scheduler] occurrence skipped -- outside scheduled minute",
					);
					arm();
					return;
				}
				active = (async () => {
					try {
						log.info({ task: task.name }, "[Scheduler] task started");
						await task.entryPoint();
						log.info({ task: task.name }, "[Scheduler] task completed");
					} catch {
						log.error(
							{ task: task.name },
							"[Scheduler] task failed -- no retry this occurrence",
						);
					}
				})().finally(() => {
					active = undefined;
					arm();
				});
			}, due.getTime() - current.getTime());
		};
		arm();
		return {
			close: async () => {
				clearTimeout(timer);
				await active;
			},
		};
	});
	return {
		close: async () => {
			closed = true;
			await Promise.all(states.map((state) => state.close()));
		},
	};
};
