import { useEffect, useState } from "react";
import {
	loadMixcloudImportForReview,
	type MixcloudImportAdminRow,
	refreshShowMixcloud,
} from "../../../../loaders/mixcloud-imports.js";
import { FormModal } from "../../../shared/modal/index.js";
import {
	ImportShowForm,
	type ImportShowFormProps,
} from "../import-show-form/index.js";

const RefreshingReview = (props: ImportShowFormProps & { showId: number }) => {
	const { row, showId } = props;
	const [source, setSource] = useState<MixcloudImportAdminRow>();
	useEffect(() => {
		const request = new AbortController();
		const refresh = async () => {
			try {
				const result = await refreshShowMixcloud(showId, request.signal);
				if (
					result.status === "linked" &&
					result.importId === row.id &&
					result.dataChanged
				) {
					return await loadMixcloudImportForReview(row.id, request.signal);
				}
			} catch {
				// The review endpoint still validates the stored source before applying it.
			}
			return row;
		};
		void refresh().then((current) => {
			if (!request.signal.aborted) {
				setSource(current);
			}
		});
		return () => request.abort();
	}, [row, showId]);

	if (source) {
		return <ImportShowForm {...props} row={source} />;
	}
	return (
		<FormModal
			isOpen
			title="Review changed data"
			cancelLabel="Cancel"
			onClose={props.onClose}
			onSubmit={async () => {}}
			isSubmitDisabled
		>
			<p role="status">Refreshing Mixcloud details…</p>
		</FormModal>
	);
};

/** Reset form values and pending requests when queue navigation changes the source. */
export const ImportShowModal = (props: ImportShowFormProps) =>
	props.row.show_id !== undefined && props.onSkip !== undefined ? (
		<RefreshingReview
			key={props.row.id}
			{...props}
			showId={props.row.show_id}
		/>
	) : (
		<ImportShowForm key={props.row.id} {...props} />
	);
