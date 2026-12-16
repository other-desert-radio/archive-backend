import type { SpecialsAdminRow } from "../../../loaders/specials.js";
import {
	ResourceCard,
	SanitizedHTML,
} from "../../shared/resource-views/index.js";
import cardActions from "../../shared/resource-views/resource-actions.module.css";

type Props = {
	special: SpecialsAdminRow;
	onEdit: (special: SpecialsAdminRow) => void;
	onDelete: (special: SpecialsAdminRow) => void;
};

export const SpecialCard = ({ special, onEdit, onDelete }: Props) => (
	<ResourceCard
		label={`Special ${special.title}`}
		title={special.title}
		description={
			special.description && <SanitizedHTML html={special.description} />
		}
		trailing={
			<>
				<button
					type="button"
					className={cardActions.edit}
					aria-label={`Edit ${special.title}`}
					onClick={() => onEdit(special)}
				>
					Edit
				</button>
				<button
					type="button"
					className={cardActions.delete}
					aria-label={`Delete ${special.title}`}
					onClick={() => onDelete(special)}
				>
					Delete
				</button>
			</>
		}
	/>
);
