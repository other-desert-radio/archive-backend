import type { ReactNode } from "react";
import styles from "./resource-card.module.css";

type Props = {
	label: string;
	title: string;
	description?: ReactNode;
	trailing: ReactNode;
	backgroundColor?: string;
	busy?: boolean;
	footer?: ReactNode;
};

export const ResourceCard = ({
	label,
	title,
	description,
	trailing,
	backgroundColor,
	busy,
	footer,
}: Props) => (
	<article className={styles.card} aria-label={label} aria-busy={busy}>
		<div className={styles.body} style={{ backgroundColor }}>
			<div className={styles.name}>
				<span>{title}</span>
				{description}
			</div>
			<div className={styles.trailing}>{trailing}</div>
		</div>
		{footer}
	</article>
);
