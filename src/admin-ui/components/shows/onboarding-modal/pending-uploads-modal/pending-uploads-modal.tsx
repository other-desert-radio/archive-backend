import { useEffect, useRef, useState } from "react";
import type { ShowsAdminRow } from "../../../../loaders/shows.js";
import {
	type PendingUpload,
	removePendingUpload,
} from "../../../../loaders/uploaded-show.js";
import { MessageModal } from "../../../shared/modal/index.js";
import type { ShowFormOptions } from "../show-form-modal/index.js";
import { UploadedShowModal } from "../uploaded-show-modal/index.js";
import styles from "./pending-uploads-modal.module.css";

type Props = ShowFormOptions & {
	items: PendingUpload[];
	isLoading: boolean;
	error: string | undefined;
	onRefresh: () => void;
	onSaved: (uploadId: number, show: ShowsAdminRow) => void;
	onRemoved: (uploadId: number) => void;
	tags: { id: number; title: string }[];
};

/** Resume durable confirmations through the existing fetch/review/save flow. */
export const PendingUploadsModal = (props: Props) => {
	const [selected, setSelected] = useState<PendingUpload>();
	const [removal, setRemoval] = useState<PendingUpload>();
	const submitting = useRef(false);
	const removalOpener = useRef<number | undefined>(undefined);
	useEffect(() => {
		if (removal || removalOpener.current === undefined) return;
		const timer = window.setTimeout(() => {
			document
				.querySelector<HTMLButtonElement>(
					`button[data-remove-upload="${removalOpener.current}"]`,
				)
				?.focus();
			removalOpener.current = undefined;
		});
		return () => window.clearTimeout(timer);
	}, [removal]);
	const [removingId, setRemovingId] = useState<number>();
	const [removeError, setRemoveError] = useState<string>();
	const remove = async (uploadId: number) => {
		if (submitting.current) return;
		submitting.current = true;
		setRemovingId(uploadId);
		setRemoveError(undefined);
		try {
			await removePendingUpload(uploadId);
			props.onRemoved(uploadId);
			setRemoval(undefined);
		} catch {
			setRemoveError("Pending upload could not be removed.");
		} finally {
			submitting.current = false;
			setRemovingId(undefined);
		}
	};
	const opener = useRef(
		document.activeElement instanceof HTMLElement
			? document.activeElement
			: undefined,
	);
	const close = () => {
		props.onClose();
		window.setTimeout(() => {
			if (opener.current?.isConnected) opener.current.focus();
			else
				document
					.querySelector<HTMLInputElement>('input[aria-label="Search Shows"]')
					?.focus();
		});
	};
	if (removal) {
		const cancel = () => {
			if (submitting.current) return;
			removalOpener.current = removal.uploadId;
			setRemoval(undefined);
			setRemoveError(undefined);
		};
		return (
			<MessageModal
				title="Remove pending upload?"
				message={`Remove “${removal.title}” from this list? The show on Mixcloud will remain unchanged.`}
				role="alertdialog"
				initialFocus="secondary"
				onDismiss={cancel}
				secondaryAction={{
					label: "Cancel",
					onClick: cancel,
					disabled: removingId !== undefined,
				}}
				primaryAction={{
					label: removingId !== undefined ? "Removing…" : "Remove",
					destructive: true,
					disabled: removingId !== undefined,
					onClick: () => {
						void remove(removal.uploadId);
					},
				}}
			>
				{removeError && (
					<p role="alert" className={styles.error}>
						{removeError}
					</p>
				)}
			</MessageModal>
		);
	}
	if (selected)
		return (
			<UploadedShowModal
				{...props}
				key={selected.uploadId}
				upload={selected}
				onClose={() => setSelected(undefined)}
				onSaved={(show) => {
					props.onSaved(selected.uploadId, show);
				}}
			/>
		);
	return (
		<MessageModal
			title="Unprocessed Shows"
			message="These shows may still be undergoing processing on Mixcloud's side. Click 'Refetch' to see if import is available"
			onDismiss={close}
			panelClassName={styles.panel}
			showCloseButton
			initialFocus="close"
			actionLayout="stacked"
			primaryAction={{
				label: "Refresh",
				onClick: props.onRefresh,
				disabled: props.isLoading || removingId !== undefined,
			}}
		>
			{props.isLoading && <p role="status">Loading pending uploads…</p>}
			{props.error && (
				<p role="alert" className={styles.error}>
					{props.error}
				</p>
			)}
			{removeError && (
				<p role="alert" className={styles.error}>
					{removeError}
				</p>
			)}
			{!props.isLoading && !props.error && props.items.length === 0 && (
				<p>No pending uploads.</p>
			)}
			<ul className={styles.list}>
				{props.items.map((upload) => (
					<li key={upload.uploadId}>
						<div className={styles.details}>
							<strong>{upload.title}</strong>
							<span>{upload.date}</span>
							<a href={upload.url} target="_blank" rel="noreferrer">
								{upload.key}
							</a>
						</div>
						<div className={styles.actions}>
							<button
								type="button"
								disabled={props.isLoading || removingId !== undefined}
								onClick={() => setSelected(upload)}
								aria-label={`Refetch ${upload.title}`}
							>
								Refetch
							</button>
							<button
								type="button"
								disabled={props.isLoading || removingId !== undefined}
								onClick={() => {
									setRemoveError(undefined);
									setRemoval(upload);
								}}
								data-remove-upload={upload.uploadId}
								aria-label={`Remove ${upload.title}`}
								className={styles.remove}
								title="Remove this pending record only; the Mixcloud upload is unchanged."
							>
								{removingId === upload.uploadId ? "Removing…" : "Remove"}
							</button>
						</div>
					</li>
				))}
			</ul>
		</MessageModal>
	);
};
