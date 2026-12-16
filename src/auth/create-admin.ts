import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { db } from "../db/db.js";
import { AccountError } from "./access.js";
import { normalizeAccountEmail, validatePassword } from "./accounts.js";
import { createAuth } from "./auth.js";
import { lockAccountManagement } from "./security.js";

const readPassword = (prompt: string): Promise<string> => {
	if (!stdin.isTTY || !stdout.isTTY)
		throw new Error("Run scripts/create-admin in an interactive terminal");
	stdout.write(prompt);
	stdin.setRawMode(true);
	stdin.resume();
	stdin.setEncoding("utf8");
	return new Promise((resolve, reject) => {
		let value = "";
		const finish = () => {
			stdin.off("data", onData);
			stdin.setRawMode(false);
			stdin.pause();
			stdout.write("\n");
		};
		const onData = (chunk: string) => {
			for (const character of chunk) {
				if (character === "\u0003") {
					finish();
					reject(new Error("Cancelled"));
					return;
				}
				if (character === "\r" || character === "\n") {
					finish();
					resolve(value);
					return;
				}
				if (character === "\u007f" || character === "\b")
					value = Array.from(value).slice(0, -1).join("");
				else if (character >= " ") value += character;
			}
		};
		stdin.on("data", onData);
	});
};

try {
	const args = process.argv.slice(2);
	const reset = args.length === 1 && args[0] === "--reset-password";
	if (args.length > 0 && !reset) {
		throw new Error("Usage: scripts/create-admin [--reset-password]");
	}
	if (!stdin.isTTY || !stdout.isTTY) {
		throw new Error("Run scripts/create-admin in an interactive terminal");
	}
	if (!reset) {
		const existing = await db
			.selectFrom("user")
			.select("id")
			.where("role", "=", "admin")
			.executeTakeFirst();
		if (existing) {
			throw new Error(
				"An administrator already exists. Use account management to add accounts or --reset-password to recover access",
			);
		}
	}
	const terminal = createInterface({ input: stdin, output: stdout });
	const email = normalizeAccountEmail(
		await terminal.question("Administrator email: "),
	);
	terminal.close();
	const password = validatePassword(
		await readPassword(
			reset
				? "New password (8–128 characters; hidden): "
				: "Password (8–128 characters; hidden): ",
		),
	);
	const confirmation = await readPassword("Confirm password (hidden): ");
	if (password !== confirmation) throw new Error("Passwords do not match");
	await db.transaction().execute(async (transaction) => {
		await lockAccountManagement(transaction);
		if (reset) {
			const admin = await transaction
				.selectFrom("user")
				.select("id")
				.where("email", "=", email)
				.where("role", "=", "admin")
				.executeTakeFirst();
			if (!admin) {
				throw new AccountError(404, "Administrator not found");
			}
			const auth = await createAuth(transaction).$context;
			const hash = await auth.password.hash(password);
			if (await auth.internalAdapter.findCredentialAccount(admin.id)) {
				await auth.internalAdapter.updatePassword(admin.id, hash);
			} else {
				await auth.internalAdapter.createAccount({
					userId: admin.id,
					accountId: admin.id,
					providerId: "credential",
					password: hash,
				});
			}
			await transaction
				.updateTable("user")
				.set({ mustChangePassword: true, updatedAt: new Date() })
				.where("id", "=", admin.id)
				.execute();
			await auth.internalAdapter.deleteUserSessions(admin.id);
			return;
		}
		const existing = await transaction
			.selectFrom("user")
			.select("id")
			.where("role", "=", "admin")
			.executeTakeFirst();
		if (existing)
			throw new AccountError(409, "An administrator already exists");
		await createAuth(transaction).api.createUser({
			body: {
				email,
				password,
				name: email,
				role: "admin",
				data: { mustChangePassword: false },
			},
		});
	});
	console.log(
		reset
			? "Administrator password reset. Sign in through /admin and change the temporary password."
			: "Administrator created. Sign in through /admin.",
	);
} catch (error) {
	console.error(
		error instanceof Error
			? error.message
			: "Unable to complete administrator account operation",
	);
	process.exitCode = 1;
} finally {
	await db.destroy();
}
