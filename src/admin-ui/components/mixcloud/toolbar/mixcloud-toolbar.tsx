import type { MixcloudImportQueueCategory } from "../../../../utils/mixcloud-import-status.js";
import type { MixcloudImportStatus } from "../../../loaders/mixcloud-imports.js";
import {
	CountButton,
	ResourceToolbar,
} from "../../shared/resource-views/index.js";
import styles from "./mixcloud-toolbar.module.css";

type Props = {
	query: string;
	onQueryChange: (query: string) => void;
	onRefresh: () => void;
	isRefreshing: boolean;
	refreshMessage?: string | undefined;
	refreshFailed: boolean;
	status?: MixcloudImportStatus | undefined;
	isImportOpen?: boolean;
	onOpenImport?: (category: MixcloudImportQueueCategory) => void;
	statusError?: string | undefined;
	onRetryStatus?: () => void;
};
export const MixcloudToolbar = ({
	query,
	onQueryChange,
	onRefresh,
	isRefreshing,
	refreshMessage,
	refreshFailed,
	status,
	isImportOpen = false,
	onOpenImport,
	statusError,
	onRetryStatus,
}: Props) => (
	<>
		<ResourceToolbar
			query={query}
			onQueryChange={onQueryChange}
			searchLabel="Search Mixcloud"
			showViewControls={false}
			createLabel={isRefreshing ? "Refreshing Mixcloud…" : "Refresh Mixcloud"}
			createTitle="Fetch the latest shows from Mixcloud and update their import status."
			onCreate={onRefresh}
			createDisabled={isRefreshing || isImportOpen}
			actionsBeforeCreate={(
				[
					["data_changed", "data changed"],
					["auto_parsed", "ready for import"],
					["unparsable", "needs review"],
				] as const
			).map(([value, label]) => (
				<CountButton
					key={value}
					label={label}
					count={status?.[value]}
					ready={value === "auto_parsed"}
					changed={value === "data_changed"}
					title={
						value === "data_changed"
							? "Imported Shows whose Mixcloud data has changed. Review and save the latest values."
							: value === "unparsable"
								? "These shows couldn't be automatically parsed, or their DJs haven't been onboarded to the platform yet."
								: "These shows were automatically parsed and their DJs are onboarded. They're ready to review and import."
					}
					disabled={
						!status || status[value] === 0 || isRefreshing || isImportOpen
					}
					onClick={() => onOpenImport?.(value)}
				/>
			))}
		/>
		{statusError && (
			<p role="alert">
				{statusError}{" "}
				<button type="button" onClick={onRetryStatus}>
					Try again
				</button>
			</p>
		)}
		{refreshMessage && (
			<p className={styles.message} role={refreshFailed ? "alert" : "status"}>
				{refreshMessage}
			</p>
		)}
	</>
);
