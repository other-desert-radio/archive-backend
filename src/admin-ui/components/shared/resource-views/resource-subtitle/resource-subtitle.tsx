import type { ReactNode } from "react";
import styles from "./resource-subtitle.module.css";

export const ResourceSubtitle = ({ children }: { children: ReactNode }) => (
	<p className={styles.subtitle}>{children}</p>
);
