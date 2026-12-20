import { useRef, useState } from "react";
import type { ModifyTagApiRequest } from "../../../../../admin/routes/tags/index.js";
import type { TagRenameResult } from "../../../../loaders/modify-tag.js";
import type { TagsAdminRow } from "../../../../loaders/tags.js";
import { FormModal, hasFormChanges } from "../../../shared/modal/index.js";
import { TagMetadataFields } from "../tag-metadata-fields/index.js";
import { buildModifyTagRequest, type TagFormValues } from "./edit-tag-utils.js";

type Props = {
	tag: TagsAdminRow;
	onClose: () => void;
	onSubmit: (request: ModifyTagApiRequest) => Promise<TagRenameResult>;
};
export const EditTagModal = ({ tag, onClose, onSubmit }: Props) => {
	const baseline = useRef<TagFormValues>({
		title: tag.title,
		color: tag.color,
		mixcloud_key: tag.mixcloud_key ?? "",
		mixcloud_url: tag.mixcloud_url ?? "",
	});
	const [fields, setFields] = useState(baseline.current);
	return (
		<FormModal
			isOpen
			title="Edit Tag"
			onClose={onClose}
			onSubmit={async () => {
				// STEP 1: Capture the validated edit that retry and Rename anyway will reuse.
				const request = buildModifyTagRequest(tag.id, fields);
				const result = await onSubmit(request);
				// STEP 2: Recovery must be implemented before partial results can close this form.
				if (result.status === "needs_attention") {
					throw new Error("Tag rename recovery is not implemented");
				}
				// STEP 3: The existing FormModal lifecycle closes after an actual local save.
			}}
			hasUnsavedChanges={hasFormChanges(fields, baseline.current)}
			submitLabel="Save"
			submittingLabel="Saving…"
			cancelLabel="Cancel"
			actionHelper="Saving marks this tag reviewed"
		>
			<TagMetadataFields
				idPrefix="edit-tag"
				fields={fields}
				setFields={setFields}
			/>
		</FormModal>
	);
};
