import { useEffect, useState } from "react";
import type { MixcloudImportQueueCategory } from "../../../../../utils/mixcloud-import-status.js";
import type { MixcloudImportAdminRow } from "../../../../loaders/mixcloud-imports.js";
import type { ShowsAdminRow } from "../../../../loaders/shows.js";
import { userPreferences } from "../../../../user-preferences.js";
import { ImportShowModal } from "../import-show-modal/index.js";

type Props = {
	category?: MixcloudImportQueueCategory | undefined;
	/** Ordered pending rows captured when the parent opens this import session. */
	items: MixcloudImportAdminRow[];
	/** Ends the session; the parent owns dismissal and launcher focus restoration. */
	onClose: () => void;
	/** Reports a committed import so the parent can update rows/counts and reload. */
	onImported: (rowId: number, show: ShowsAdminRow) => void;
	onExcluded: (rowId: number) => void;
};

/**
 * Navigates a session snapshot without changing its order as parent data reloads.
 * Skip only moves the cursor: skipped rows remain pending and can be revisited
 * with Previous or in a new session. Successful imports and exclusions are excluded from both
 * navigation directions for the rest of this mounted session.
 *
 * ImportShowModal owns saving and dirty-edit confirmation. Changing its source
 * row remounts the keyed form, so each visit starts from that row's source data.
 */
export const MixcloudImportQueue = ({
	items,
	category,
	onClose,
	onImported,
	onExcluded,
}: Props) => {
	const [index, setIndex] = useState(() => {
		const savedId =
			category === undefined
				? undefined
				: userPreferences.getMixcloudPosition(category);
		const savedIndex =
			savedId === undefined ? 0 : items.findIndex((item) => item.id >= savedId);
		return savedIndex < 0 ? 0 : savedIndex;
	});
	// Track committed rows locally because the session snapshot retains them.
	const [completedIds, setCompletedIds] = useState<number[]>([]);
	// Retain the last eligible index before the cursor, including skipped rows.
	const previousIndex = items.reduce(
		(previous, item, itemIndex) =>
			itemIndex < index && !completedIds.includes(item.id)
				? itemIndex
				: previous,
		-1,
	);
	const row = items[index];
	useEffect(() => {
		if (category !== undefined && row !== undefined)
			userPreferences.setMixcloudPosition(category, row.id);
	}, [category, row]);
	if (row === undefined) return null;
	// Only scan forward; reaching the end closes even if skipped rows remain.
	const advance = () => {
		const nextIndex = items.findIndex(
			(item, itemIndex) => itemIndex > index && !completedIds.includes(item.id),
		);
		if (nextIndex === -1) {
			if (category !== undefined)
				userPreferences.setMixcloudPosition(category, undefined);
			onClose();
		} else setIndex(nextIndex);
	};
	return (
		<ImportShowModal
			row={row}
			position={`${index + 1}/${items.length}`}
			onBackToStart={
				previousIndex === -1
					? undefined
					: () =>
							setIndex(
								items.findIndex((item) => !completedIds.includes(item.id)),
							)
			}
			onClose={onClose}
			onSkip={advance}
			onPrevious={
				previousIndex === -1 ? undefined : () => setIndex(previousIndex)
			}
			onExcluded={() => {
				setCompletedIds((ids) => [...ids, row.id]);
				onExcluded(row.id);
				advance();
			}}
			onImported={(show) => {
				// The modal calls this after success, including an already-imported
				// response. Mark it complete before notifying the parent and moving on.
				setCompletedIds((ids) => [...ids, row.id]);
				onImported(row.id, show);
				// advance uses this render's completedIds, which is safe because it
				// searches strictly after the current row, never the newly imported one.
				advance();
			}}
		/>
	);
};
