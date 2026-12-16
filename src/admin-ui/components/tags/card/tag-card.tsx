import { useRef, useState } from "react";
import type { TagsAdminRow } from "../../../loaders/tags.js";
import { CrossIcon } from "../../shared/cross-icon.js";
import { ResourceCard } from "../../shared/resource-views/index.js";
import styles from "./tag-card.module.css";

const checkIcon = new URL("../../../assets/icons/check.svg", import.meta.url)
	.href;

type Props = {
	tag: TagsAdminRow;
	onEdit: (tag: TagsAdminRow) => void;
	onDelete: (tag: TagsAdminRow) => void;
	onColorSave: (tag: TagsAdminRow, color: string) => Promise<void>;
};

/** Owns the temporary color preview; the page owns persisted Tag data. */
export const TagCard = ({ tag, onEdit, onDelete, onColorSave }: Props) => {
	const [draftColor, setDraftColor] = useState(tag.color);
	const [isSaving, setIsSaving] = useState(false);
	const [error, setError] = useState<string>();
	const savingRef = useRef(false);
	const colorRef = useRef<HTMLInputElement>(null);
	const hasChanges = draftColor.toLowerCase() !== tag.color.toLowerCase();
	const cancel = () => {
		if (savingRef.current) return;
		setDraftColor(tag.color);
		setError(undefined);
		colorRef.current?.focus();
	};
	const save = async () => {
		if (savingRef.current || !hasChanges) return;
		savingRef.current = true;
		setIsSaving(true);
		setError(undefined);
		try {
			await onColorSave(tag, draftColor);
			window.requestAnimationFrame(() => colorRef.current?.focus());
		} catch (failure) {
			setError(
				failure instanceof Error
					? failure.message
					: "Tag color could not be saved.",
			);
		} finally {
			savingRef.current = false;
			setIsSaving(false);
		}
	};
	return (
		<ResourceCard
			label={`Tag ${tag.title}`}
			title={tag.title}
			busy={isSaving}
			backgroundColor={draftColor}
			trailing={
				<>
					<input
						ref={colorRef}
						type="color"
						value={draftColor}
						className={styles.swatch}
						aria-label={`Choose color for ${tag.title}`}
						disabled={isSaving}
						onChange={(event) => {
							setDraftColor(event.target.value);
							setError(undefined);
						}}
					/>
					<div className={styles.actions}>
						{hasChanges ? (
							<>
								<button
									type="button"
									aria-label={`Cancel color change for ${tag.title}`}
									title="Cancel color change"
									disabled={isSaving}
									onClick={cancel}
								>
									<CrossIcon size={20} />
								</button>
								<button
									type="button"
									aria-label={`Save color for ${tag.title}`}
									title="Save color"
									disabled={isSaving}
									onClick={save}
								>
									{isSaving ? (
										"…"
									) : (
										<img src={checkIcon} alt="" width="20" height="20" />
									)}
								</button>
							</>
						) : (
							<>
								<button
									type="button"
									aria-label={`Edit ${tag.title}`}
									disabled={isSaving}
									onClick={() => onEdit(tag)}
								>
									Edit
								</button>
								<button
									type="button"
									className={styles.deleteButton}
									aria-label={`Delete ${tag.title}`}
									disabled={isSaving}
									onClick={() => onDelete(tag)}
								>
									Delete
								</button>
							</>
						)}
					</div>
				</>
			}
			footer={
				error !== undefined && (
					<p className={styles.error} role="alert">
						{error}
					</p>
				)
			}
		/>
	);
};

/** Uses the same card-renderer interface as Shows and DJs. */
export const renderTagCard = (
	tag: TagsAdminRow,
	key: string | number,
	onEdit: Props["onEdit"],
	onDelete: Props["onDelete"],
	onColorSave: Props["onColorSave"],
) => (
	<TagCard
		key={key}
		tag={tag}
		onEdit={onEdit}
		onDelete={onDelete}
		onColorSave={onColorSave}
	/>
);
