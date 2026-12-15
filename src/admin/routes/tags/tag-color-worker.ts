import { parentPort, workerData } from "node:worker_threads";
import { compileTagColors } from "../../../utils/generate-tag-color.js";
import { validateTagColorRuleShape } from "../../../utils/tag-color-rules.js";

try {
	parentPort?.postMessage({
		colors: compileTagColors(validateTagColorRuleShape(workerData)),
	});
} catch (error) {
	parentPort?.postMessage({
		error: error instanceof Error ? error.message : "Invalid color rules",
	});
}
