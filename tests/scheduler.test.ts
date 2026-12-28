import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { type ScheduledTask, startScheduler } from "../src/scheduler/index.js";

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
	await close?.();
	mock.restore();
});

const setup = (initial: string, tasks?: ScheduledTask[]) => {
	let time = new Date(initial);
	let sequence = 0;
	const timers = new Map<number, { callback: () => void; delay: number }>();
	spyOn(globalThis, "setTimeout").mockImplementation((callback, delay) => {
		const id = ++sequence;
		timers.set(id, { callback: callback as () => void, delay: Number(delay) });
		return id as unknown as ReturnType<typeof setTimeout>;
	});
	spyOn(globalThis, "clearTimeout").mockImplementation((timer) => {
		timers.delete(Number(timer));
	});
	const entryPoint = mock(async () => {});
	const log = { info: mock(() => {}), error: mock(() => {}) };
	const scheduler = startScheduler(
		tasks ?? [
			{
				name: "test",
				entryPoint,
				frequency: "daily",
				time: "midnight",
				timeZone: "America/Los_Angeles",
			},
		],
		{ log, now: () => time },
	);
	close = scheduler.close;
	return {
		timers,
		entryPoint,
		log,
		close: scheduler.close,
		fire: async (at: string, id = timers.keys().next().value) => {
			time = new Date(at);
			const timer = id === undefined ? undefined : timers.get(id);
			if (!timer || id === undefined) throw new Error("No scheduled timer");
			timers.delete(id);
			timer.callback();
			await new Promise<void>((resolve) => setImmediate(resolve));
		},
	};
};

test("arms one timeout, runs at LA midnight, and schedules the next day", async () => {
	const job = setup("2026-12-29T07:59:59Z");
	expect([...job.timers.values()].map((timer) => timer.delay)).toEqual([1000]);
	await job.fire("2026-12-29T08:00:00Z");
	expect(job.entryPoint).toHaveBeenCalledTimes(1);
	expect([...job.timers.values()].map((timer) => timer.delay)).toEqual([
		86_400_000,
	]);
	expect(job.log.info).toHaveBeenCalledWith(
		{ task: "test" },
		"[Scheduler] task completed",
	);
});

for (const [initial, due, hours] of [
	["2026-03-08T08:00:00Z", "2026-03-09T07:00:00Z", 23],
	["2026-11-01T07:00:00Z", "2026-11-02T08:00:00Z", 25],
] as const) {
	test(`LA midnight follows DST across a ${hours}-hour day`, async () => {
		const job = setup(initial);
		expect([...job.timers.values()][0]?.delay).toBe(hours * 3_600_000);
		await job.fire(due);
		expect(job.entryPoint).toHaveBeenCalledTimes(1);
	});
}

test("startup after midnight schedules tomorrow without catch-up", () => {
	const job = setup("2026-12-29T08:00:10Z");
	expect([...job.timers.values()][0]?.delay).toBe(86_390_000);
	expect(job.entryPoint).not.toHaveBeenCalled();
});

test("late timers skip missed occurrences and schedule the next future run", async () => {
	const job = setup("2026-12-29T07:59:59Z");
	await job.fire("2026-12-30T08:01:00Z");
	expect(job.entryPoint).not.toHaveBeenCalled();
	expect([...job.timers.values()][0]?.delay).toBe(86_340_000);
});

test("allows execution within the scheduled minute", async () => {
	const job = setup("2026-12-29T07:59:59Z");
	await job.fire("2026-12-29T08:00:59Z");
	expect(job.entryPoint).toHaveBeenCalledTimes(1);
});

test("an early timer after a backwards clock change is rearmed", async () => {
	const job = setup("2026-12-29T07:59:59Z");
	await job.fire("2026-12-29T07:00:00Z");
	expect(job.entryPoint).not.toHaveBeenCalled();
	expect([...job.timers.values()][0]?.delay).toBe(3_600_000);
});

for (const asyncFailure of [false, true]) {
	test(`logs ${asyncFailure ? "async" : "sync"} task failure and schedules tomorrow`, async () => {
		const job = setup("2026-12-29T07:59:59Z");
		job.entryPoint.mockImplementation(() => {
			if (asyncFailure) return Promise.reject(new Error("failed"));
			throw new Error("failed");
		});
		await job.fire("2026-12-29T08:00:00Z");
		expect(job.log.error).toHaveBeenCalledTimes(1);
		expect(job.timers.size).toBe(1);
	});
}

test("close cancels timers and waits for active tasks without rescheduling", async () => {
	const job = setup("2026-12-29T07:59:59Z");
	let finish = () => {};
	job.entryPoint.mockImplementation(
		() =>
			new Promise<void>((resolve) => {
				finish = resolve;
			}),
	);
	await job.fire("2026-12-29T08:00:00Z");
	expect(job.timers.size).toBe(0);
	let closed = false;
	const closing = job.close().then(() => {
		closed = true;
	});
	await Promise.resolve();
	expect(closed).toBe(false);
	finish();
	await closing;
	expect(closed).toBe(true);
	expect(job.timers.size).toBe(0);
});

test("close cancels a pending timeout", async () => {
	const job = setup("2026-12-29T07:59:59Z");
	await job.close();
	expect(job.timers.size).toBe(0);
	expect(job.entryPoint).not.toHaveBeenCalled();
});

test("tasks have independent times and synchronous entry points work", async () => {
	const first = mock(() => {});
	const second = mock(() => {});
	const job = setup("2026-12-29T07:59:59Z", [
		{
			name: "first",
			entryPoint: first,
			frequency: "daily",
			time: "midnight",
			timeZone: "America/Los_Angeles",
		},
		{
			name: "second",
			entryPoint: second,
			frequency: "daily",
			time: "midnight",
			timeZone: "UTC",
		},
	]);
	expect(job.timers.size).toBe(2);
	await job.fire("2026-12-29T08:00:00Z", 1);
	expect(first).toHaveBeenCalledTimes(1);
	expect(second).not.toHaveBeenCalled();
	await job.fire("2026-12-30T00:00:00Z", 2);
	expect(second).toHaveBeenCalledTimes(1);
});

test("invalid timezone fails before arming any tasks", () => {
	const job = setup("2026-12-29T07:59:59Z", []);
	expect(() =>
		startScheduler(
			[
				{
					name: "valid",
					entryPoint: () => {},
					frequency: "daily",
					time: "midnight",
					timeZone: "UTC",
				},
				{
					name: "invalid",
					entryPoint: () => {},
					frequency: "daily",
					time: "midnight",
					timeZone: "Invalid/Zone",
				},
			],
			{ log: job.log },
		),
	).toThrow();
	expect(job.timers.size).toBe(0);
});
