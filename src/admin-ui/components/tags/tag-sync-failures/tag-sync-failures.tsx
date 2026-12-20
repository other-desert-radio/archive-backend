import type { TagRenameNeedsAttentionResponse } from "../../../../admin/routes/tags/index.js";
import styles from "./tag-sync-failures.module.css";

type Props = {
	operation: "rename" | "delete";
	failures: TagRenameNeedsAttentionResponse["failures"];
	retrySeconds: number;
};

/** Shared remote failure details; each modal owns its mutation, retry state and actions. */
export const TagSyncFailures = ({
	operation,
	failures,
	retrySeconds,
}: Props) => (
	<section
		className={styles.failures}
		aria-label="Mixcloud updates needing attention"
	>
		<p role="alert">
			{operation === "rename"
				? "The archive tag has not been renamed."
				: "The archive tag is still present."}{" "}
			Successful Mixcloud changes are already visible.
		</p>
		<p>
			Retry the remaining Shows, or{" "}
			{operation === "rename" ? "rename" : "delete"} the archive tag anyway
			without another Mixcloud request. Cancelling keeps the archive unchanged
			and does not undo successful Mixcloud changes.
		</p>
		<ul>
			{failures.map((failure) => (
				<li key={failure.showId}>
					<a href={failure.url} target="_blank" rel="noreferrer">
						{failure.url} ↗
					</a>
				</li>
			))}
		</ul>
		{retrySeconds > 0 && (
			<p role="status">
				Mixcloud rate limit: Retry available in {retrySeconds}s.
			</p>
		)}
	</section>
);
