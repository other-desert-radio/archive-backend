import { expect, test } from "bun:test";
import Fastify from "fastify";
import { Kysely, PostgresDialect } from "kysely";
import { adminRoutes } from "../../src/admin/admin.js";
import type { Database } from "../../src/db/types.js";

for (const role of [undefined, "user", "editor", "admin"] as const) {
	test(`linked refresh validates requests through shared authorization: ${role ?? "anonymous"}`, async () => {
		const database = new Kysely<Database>({
			dialect: new PostgresDialect({
				pool: {
					connect: async () => {
						throw new Error("Unexpected database connection");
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
					database,
				),
			);
			const response = await app.inject({
				method: "POST",
				url: "/api/admin/shows/refresh-mixcloud",
				payload: { id: -1 },
			});
			expect(response.statusCode).toBe(
				role === undefined ? 401 : role === "user" ? 403 : 400,
			);
		} finally {
			await app.close();
			await database.destroy();
		}
	});
}
