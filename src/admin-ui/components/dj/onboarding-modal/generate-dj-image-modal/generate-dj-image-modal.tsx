import { useEffect, useRef, useState } from "react";
import { validateImageFile } from "../../../shared/modal/image/utils/index.js";
import { FormModal } from "../../../shared/modal/index.js";
import { djImageSketch } from "./dj-image-sketch.js";
import styles from "./generate-dj-image-modal.module.css";

type Props = {
	onSave: (file: File) => Promise<void>;
	onClose: () => void;
};

export const GenerateDJImageModal = ({ onSave, onClose }: Props) => {
	const container = useRef<HTMLDivElement>(null);
	const [ready, setReady] = useState(false);
	const [error, setError] = useState<string>();
	useEffect(() => {
		let disposed = false;
		let remove: (() => void) | undefined;
		const start = async () => {
			try {
				const { default: P5 } = await import("p5");
				if (disposed || !container.current) return;
				const instance = new P5((p) => {
					djImageSketch(p);
					const setup = p.setup;
					const draw = p.draw;
					p.setup = () => {
						try {
							setup();
						} catch {
							if (!disposed)
								setError("Image could not be rendered. Close and try again.");
						}
					};
					p.draw = () => {
						try {
							draw();
							container.current
								?.querySelector("canvas")
								?.removeAttribute("style");
							if (!disposed) setReady(true);
						} catch {
							if (!disposed)
								setError("Image could not be rendered. Close and try again.");
						}
					};
				}, container.current);
				remove = () => {
					void instance.remove();
				};
			} catch {
				if (!disposed)
					setError("Image generator could not be loaded. Close and try again.");
			}
		};
		void start();
		return () => {
			disposed = true;
			remove?.();
		};
	}, []);
	const save = async () => {
		const canvas = container.current?.querySelector("canvas");
		if (!canvas) throw new Error("Image is not ready.");
		const blob = await new Promise<Blob>((resolve, reject) => {
			canvas.toBlob(
				(result) => {
					if (result?.type !== "image/webp") {
						reject(new Error("Image could not be converted to WebP."));
						return;
					}
					resolve(result);
				},
				"image/webp",
				0.9,
			);
		});
		const validation = validateImageFile(
			new File([blob], "generated-dj.webp", { type: "image/webp" }),
		);
		if (!validation.valid) throw new Error(validation.error);
		await onSave(validation.file);
	};
	return (
		<FormModal
			isOpen
			title="Generate DJ image"
			panelWidth={560}
			allowUnchangedSubmit
			isSubmitDisabled={!ready || error !== undefined}
			onSubmit={save}
			onClose={onClose}
			submitLabel="Save"
			submittingLabel="Saving…"
			cancelLabel="Cancel"
		>
			<div
				className={styles.preview}
				ref={container}
				role="img"
				aria-label="White square with a centered black rectangle"
			/>
			{!ready && !error && <p role="status">Loading generator…</p>}
			{error && <p role="alert">{error}</p>}
		</FormModal>
	);
};
