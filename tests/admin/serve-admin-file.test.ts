import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import { serveAdminFile } from "../../src/admin/routes/ui/serve-admin-file.js";

test("missing assets stay quiet at info while missing application shell logs an error", async () => {
	const directory = await mkdtemp(join(tmpdir(), "archive-assets-test-"));
	const lines: string[] = [];
	const app = Fastify({
		disableRequestLogging: true,
		logger: {
			level: "info",
			stream: { write: (line: string) => lines.push(line) },
		},
	});
	app.get("/", (request, reply) => serveAdminFile(directory, request, reply));
	app.get("/*", (request, reply) => serveAdminFile(directory, request, reply));
	try {
		expect((await app.inject("/.env")).statusCode).toBe(404);
		expect(lines).toHaveLength(0);
		expect((await app.inject("/")).statusCode).toBe(503);
		expect(lines.some((line) => JSON.parse(line).level === 50)).toBe(true);
	} finally {
		await app.close();
		await rm(directory, { recursive: true, force: true });
	}
});
