import { expect, test } from "bun:test";
import Fastify from "fastify";
import { Kysely, PostgresDialect } from "kysely";
import { adminRoutes } from "../../src/admin/admin.js";
import type { Database } from "../../src/db/types.js";

for (const role of [undefined, "user", "editor", "admin"] as const) {
	test(`review uses shared authorization and validates input: ${role ?? "anonymous"}`, async () => {
		const db = new Kysely<Database>({
			dialect: new PostgresDialect({
				pool: {
					connect: async () => {
						throw new Error("Invalid requests must not query the database");
					},
					end: async () => {},
				} as never,
			}),
		});
		const app = Fastify();
		try {
			await app.register(
				adminRoutes(
					{
						api: { getSession: async () => (role ? { user: { role } } : null) },
					} as never,
					db,
				),
			);
			for (const payload of [
				{},
				{ id: 1, action: "keep", source: {} },
				{ id: -1, action: "apply" },
				{
					id: 1,
					action: "apply",
					source: { key: "/source/", show_id: 1 },
					show: { title: 7 },
				},
			]) {
				const response = await app.inject({
					method: "POST",
					url: "/api/admin/mixcloud-imports/review",
					payload,
				});
				expect(response.statusCode).toBe(
					role === undefined ? 401 : role === "user" ? 403 : 400,
				);
			}
		} finally {
			await app.close();
			await db.destroy();
		}
	});
}
