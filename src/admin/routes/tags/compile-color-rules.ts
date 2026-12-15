import { Worker } from "node:worker_threads";
import { isMatching, P } from "ts-pattern";
import {
	type CompiledTagColors,
	cachedTagColors,
	cacheTagColors,
	hasCachedTagColors,
	sampleCompiledTagColor,
	tagColorRulesKey,
} from "../../../utils/generate-tag-color.js";
import {
	type TagColorRules,
	validateTagColorRuleShape,
} from "../../../utils/tag-color-rules.js";

export class TagColorCompilationUnavailableError extends Error {}
const pending = new Map<string, Promise<CompiledTagColors>>();
let tail: Promise<void> = Promise.resolve();

/** Cold rules compile serially off-thread, with at most eight queued jobs and a 2s execution deadline. */
const compileAsync = async (input: unknown): Promise<CompiledTagColors> => {
	const rules = validateTagColorRuleShape(input);
	const key = tagColorRulesKey(rules);
	if (hasCachedTagColors(key)) {
		const colors = cachedTagColors(key);
		if (!colors)
			throw new Error("Color rules cannot produce a valid six-digit hex color");
		return colors;
	}
	let task = pending.get(key);
	if (!task) {
		if (pending.size >= 8)
			throw new TagColorCompilationUnavailableError(
				"Color compiler is busy. Try again shortly.",
			);
		task = tail.then(
			() =>
				new Promise<CompiledTagColors>((resolve, reject) => {
					const worker = new Worker(
						new URL("./tag-color-worker.ts", import.meta.url),
						{ workerData: rules },
					);
					const timer = setTimeout(() => {
						reject(
							new TagColorCompilationUnavailableError(
								"Color compilation timed out. Try again.",
							),
						);
						void worker.terminate();
					}, 2000);
					worker.once(
						"message",
						(message: { colors: CompiledTagColors } | { error: string }) => {
							clearTimeout(timer);
							if (isMatching({ error: P.string }, message)) {
								cacheTagColors(key, undefined);
								reject(new Error(message.error));
							} else {
								cacheTagColors(key, message.colors);
								resolve(message.colors);
							}
							void worker.terminate();
						},
					);
					worker.once("error", () => {
						clearTimeout(timer);
						reject(
							new TagColorCompilationUnavailableError(
								"Color compiler failed. Try again.",
							),
						);
						void worker.terminate();
					});
					worker.once("exit", () => {
						clearTimeout(timer);
						reject(
							new TagColorCompilationUnavailableError(
								"Color compiler stopped. Try again.",
							),
						);
					});
				}),
		);
		pending.set(key, task);
		tail = task.then(
			() => {},
			() => {},
		);
		void task.finally(() => pending.delete(key)).catch(() => {});
	}
	return await task;
};

export const prepareTagColorRules = async (
	input: unknown,
): Promise<TagColorRules> => {
	const rules = validateTagColorRuleShape(input);
	await compileAsync(rules);
	return rules;
};

/** Retain compiled spans for the whole operation, independent of cache eviction. */
export const createTagColorGenerator = async (
	rules: TagColorRules,
): Promise<() => string> => {
	const colors = await compileAsync(rules);
	return () => sampleCompiledTagColor(colors);
};
