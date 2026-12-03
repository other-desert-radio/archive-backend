import type { Dispatch, ReactNode, SetStateAction } from "react";
import { SearchableMultiSelect } from "../../../shared/modal/index.js";
import type { ShowFormValues } from "../show-form-state/index.js";
import type { useSpecialOptions } from "./use-special-options.js";

export const ShowSpecialField = ({
	fields,
	setFields,
	idPrefix,
	options,
	helper,
}: {
	fields: ShowFormValues;
	setFields: Dispatch<SetStateAction<ShowFormValues>>;
	idPrefix: string;
	helper?: ReactNode;
	options: ReturnType<typeof useSpecialOptions>;
}) => {
	const missing =
		fields.special_id != null &&
		!options.isLoading &&
		!options.error &&
		!options.specials.some((special) => special.id === fields.special_id);
	return (
		<SearchableMultiSelect
			singleSelection
			muted={fields.selected.length > 0 && fields.special_id == null}
			id={`${idPrefix}-special`}
			label="Special"
			emptyMessage="No specials available."
			options={[
				...options.specials.map((special) => ({
					id: special.id,
					label: special.title,
					searchText: `${special.title} ${special.id}`,
				})),
				...(missing && fields.special_id != null
					? [
							{
								id: fields.special_id,
								label: `Missing special #${fields.special_id}`,
								searchText: "",
							},
						]
					: []),
			]}
			selectedIds={fields.special_id == null ? [] : [fields.special_id]}
			onChange={(ids) =>
				setFields((current) => ({ ...current, special_id: ids[0] ?? null }))
			}
			isLoading={options.isLoading}
			{...(options.error === undefined ? {} : { error: options.error })}
			onRetry={options.reload}
			helper={
				missing || helper ? (
					<>
						{missing && (
							<span>
								Selected special no longer exists. Remove it or choose another.
							</span>
						)}
						{helper}
					</>
				) : undefined
			}
		/>
	);
};
