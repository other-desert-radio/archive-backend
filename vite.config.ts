import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	base: "/",
	plugins: [react()],
	root: "src/admin-ui",
	build: {
		outDir: "../../dist/admin",
		emptyOutDir: true,
		rolldownOptions: {
			output: {
				// p5 registers addons during initialization; preserve order across chunks.
				strictExecutionOrder: true,
				codeSplitting: {
					groups: [
						{
							name: "p5",
							test: /node_modules[\\/]p5[\\/]/,
							maxSize: 1_000_000,
						},
					],
				},
			},
		},
	},
});
