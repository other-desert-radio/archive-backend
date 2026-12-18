import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ToastModal } from "../components/shared/modal/index.js";
import type { ResourceViewMode } from "../components/shared/resource-views/index.js";
import {
	ResourceGrid,
	ResourceView,
} from "../components/shared/resource-views/index.js";
import {
	DeleteShowModal,
	EditShowModal,
	filterShows,
	OnboardShowModal,
	PendingUploadsModal,
	renderShowCard,
	type ShowSortColumn,
	ShowsTable,
	ShowsToolbar,
	type SortDirection,
	sortShows,
} from "../components/shows/index.js";
import { type DJsAdminRow, loadDJs } from "../loaders/djs.js";
import { modifyShow } from "../loaders/modify-show.js";
import { loadShows, type ShowsAdminRow } from "../loaders/shows.js";
import { loadTags, type TagsAdminRow } from "../loaders/tags.js";
import {
	loadPendingUploads,
	type PendingUpload,
} from "../loaders/uploaded-show.js";
import { userPreferences } from "../user-preferences.js";

export const ShowsPage = ({
	onPendingCountChange,
}: {
	onPendingCountChange?: (count: number) => void;
}) => {
	const [shows, setShows] = useState<ShowsAdminRow[]>([]);
	const [djs, setDJs] = useState<DJsAdminRow[]>([]);
	const [tags, setTags] = useState<TagsAdminRow[]>([]);
	const [query, setQuery] = useState("");
	const [viewMode, setViewMode] = useState<ResourceViewMode>(() =>
		userPreferences.getResourceViewMode("shows"),
	);
	const [sortColumn, setSortColumn] = useState<ShowSortColumn>("createdAt");
	const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
	const [isLoading, setIsLoading] = useState(true);
	const [reloadError, setReloadError] = useState<string>();
	const [error, setError] = useState<string>();
	const [isDJsLoading, setIsDJsLoading] = useState(false);
	const [djsError, setDJsError] = useState<string>();
	const [isModalOpen, setIsModalOpen] = useState(
		() =>
			typeof window !== "undefined" &&
			new URLSearchParams(window.location.search).has("mixcloud"),
	);
	const [deletedShow, setDeletedShow] = useState<ShowsAdminRow>();
	const [deletingShow, setDeletingShow] = useState<ShowsAdminRow>();
	const [editingShow, setEditingShow] = useState<ShowsAdminRow>();
	const loadVersion = useRef(0);
	const resourceRef = useRef<HTMLDivElement>(null);
	const [pendingUploads, setPendingUploads] = useState<PendingUpload[]>([]);
	const [pendingLoaded, setPendingLoaded] = useState(false);
	const [pendingLoading, setPendingLoading] = useState(false);
	const [pendingError, setPendingError] = useState<string>();
	const [pendingOpen, setPendingOpen] = useState(false);
	const pendingVersion = useRef(0);
	const refreshPending = useCallback(() => {
		const version = ++pendingVersion.current;
		setPendingLoading(true);
		setPendingError(undefined);
		loadPendingUploads()
			.then((items) => {
				if (version !== pendingVersion.current) return;
				setPendingUploads(items);
				setPendingLoaded(true);
			})
			.catch(() => {
				if (version === pendingVersion.current)
					setPendingError("Pending uploads could not be loaded.");
			})
			.finally(() => {
				if (version === pendingVersion.current) setPendingLoading(false);
			});
	}, []);
	useEffect(() => {
		refreshPending();
		return () => {
			pendingVersion.current += 1;
		};
	}, [refreshPending]);

	useEffect(() => {
		if (pendingLoaded) {
			onPendingCountChange?.(pendingUploads.length);
		}
	}, [pendingLoaded, pendingUploads.length, onPendingCountChange]);

	const refreshShows = useCallback((keepResults = false) => {
		const version = ++loadVersion.current;
		if (!keepResults) setIsLoading(true);
		setReloadError(undefined);
		setError(undefined);

		Promise.all([loadShows(), loadDJs(), loadTags()])
			.then(([loadedShows, loadedDJs, loadedTags]) => {
				if (version !== loadVersion.current) return;
				setShows(loadedShows);
				setDJs(loadedDJs);
				setTags(loadedTags);
			})
			.catch(() => {
				if (version === loadVersion.current) {
					if (keepResults)
						setReloadError(
							"Show changes saved, but the latest resource lists could not be loaded.",
						);
					else setError("The shows could not be loaded.");
				}
			})
			.finally(() => {
				if (version === loadVersion.current) setIsLoading(false);
			});
	}, []);
	const refreshDJs = useCallback(() => {
		setIsDJsLoading(true);
		setDJsError(undefined);
		loadDJs()
			.then(setDJs)
			.catch(() => setDJsError("DJs could not be loaded."))
			.finally(() => setIsDJsLoading(false));
	}, []);

	useEffect(() => {
		refreshShows();
		return () => {
			loadVersion.current += 1;
		};
	}, [refreshShows]);

	const djTitlesById = useMemo(
		() => new Map(djs.map((dj) => [dj.id, dj.title])),
		[djs],
	);
	const djsById = useMemo(() => new Map(djs.map((dj) => [dj.id, dj])), [djs]);
	const tagTitlesById = useMemo(
		() => new Map(tags.map((tag) => [tag.id, tag.title])),
		[tags],
	);
	const tagsById = useMemo(
		() => new Map(tags.map((tag) => [tag.id, tag])),
		[tags],
	);
	const visibleShows = useMemo(
		() =>
			sortShows(
				filterShows(shows, query, djTitlesById, tagTitlesById),
				sortColumn,
				sortDirection,
			),
		[shows, query, djTitlesById, tagTitlesById, sortColumn, sortDirection],
	);
	const handleSort = (column: ShowSortColumn) => {
		if (column === sortColumn) {
			setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
			return;
		}
		setSortColumn(column);
		setSortDirection("asc");
	};
	const handleEditShow = (show: ShowsAdminRow) => setEditingShow(show);
	const handleModifyShow = async (
		request: Parameters<typeof modifyShow>[0],
	) => {
		await modifyShow(request);
		refreshShows();
	};
	const handleViewModeChange = (mode: ResourceViewMode) => {
		userPreferences.setResourceViewMode("shows", mode);
		setViewMode(mode);
	};

	return (
		<>
			<div
				ref={resourceRef}
				inert={
					isModalOpen ||
					pendingOpen ||
					editingShow !== undefined ||
					deletingShow !== undefined
				}
			>
				<ResourceView
					title="SHOWS"
					isLoading={isLoading}
					error={error}
					onRetry={() => refreshShows()}
					banner={
						(pendingError || reloadError) && (
							<>
								{pendingError && (
									<p role="alert">
										{pendingError}{" "}
										<button type="button" onClick={refreshPending}>
											Retry pending uploads
										</button>
									</p>
								)}
								{reloadError && (
									<div role="status">
										<p>{reloadError}</p>
										<button type="button" onClick={() => refreshShows(true)}>
											Reload lists
										</button>
									</div>
								)}
							</>
						)
					}
					isEmpty={shows.length === 0}
					emptyMessage="No shows have been added yet."
					hasNoResults={shows.length > 0 && visibleShows.length === 0}
					noResultsMessage="No Shows match your search."
					toolbar={
						<ShowsToolbar
							sortColumn={sortColumn}
							sortDirection={sortDirection}
							onSortChange={(column, direction) => {
								setSortColumn(column);
								setSortDirection(direction);
							}}
							query={query}
							onQueryChange={setQuery}
							viewMode={viewMode}
							onViewModeChange={handleViewModeChange}
							onAddShow={() => setIsModalOpen(true)}
							pendingCount={pendingLoaded ? pendingUploads.length : undefined}
							onPendingUploads={() => {
								setPendingOpen(true);
								refreshPending();
							}}
						/>
					}
				>
					{(() => {
						switch (viewMode) {
							case "grid":
								return (
									<ResourceGrid
										rows={visibleShows}
										rowKey={(show) => show.id}
										renderCard={(show, key) =>
											renderShowCard(
												show,
												tagsById,
												djsById,
												key,
												handleEditShow,
												setDeletingShow,
											)
										}
									/>
								);
							case "table":
								return (
									<ShowsTable
										shows={visibleShows}
										tagsById={tagsById}
										sortColumn={sortColumn}
										sortDirection={sortDirection}
										onSort={handleSort}
										onEdit={handleEditShow}
										onDelete={setDeletingShow}
									/>
								);
						}
					})()}
				</ResourceView>
			</div>
			<OnboardShowModal
				isOpen={isModalOpen}
				djs={djs}
				isDJsLoading={isDJsLoading}
				{...(djsError === undefined ? {} : { djsError })}
				onRetryDJs={refreshDJs}
				onClose={() => {
					setIsModalOpen(false);
					refreshPending();
				}}
				tags={tags}
				onSaved={(show) => {
					refreshPending();
					setShows((current) => [
						show,
						...current.filter((item) => item.id !== show.id),
					]);
					refreshShows(true);
				}}
			/>
			{pendingOpen && (
				<PendingUploadsModal
					items={pendingUploads}
					isLoading={pendingLoading}
					error={pendingError}
					onRefresh={refreshPending}
					onRemoved={(uploadId) => {
						pendingVersion.current += 1;
						setPendingLoading(false);
						setPendingUploads((items) =>
							items.filter((item) => item.uploadId !== uploadId),
						);
					}}
					djs={djs}
					tags={tags}
					isDJsLoading={isDJsLoading}
					{...(djsError === undefined ? {} : { djsError })}
					onRetryDJs={refreshDJs}
					onClose={() => {
						setPendingOpen(false);
						refreshPending();
					}}
					onSaved={(uploadId, show) => {
						pendingVersion.current += 1;
						setPendingLoading(false);
						setPendingUploads((items) =>
							items.filter((item) => item.uploadId !== uploadId),
						);
						setShows((items) => [
							show,
							...items.filter((item) => item.id !== show.id),
						]);
						refreshShows(true);
					}}
				/>
			)}
			{deletedShow !== undefined && (
				<ToastModal
					key={deletedShow.id}
					onDismiss={() => setDeletedShow(undefined)}
					message={
						<>
							<strong>Successfully deleted show.</strong>
							<div>{deletedShow.title}</div>
						</>
					}
				/>
			)}
			{deletingShow !== undefined && (
				<DeleteShowModal
					key={deletingShow.id}
					show={deletingShow}
					onClose={() => setDeletingShow(undefined)}
					onDeleted={(id) => {
						setDeletedShow(deletingShow);
						setDeletingShow(undefined);
						requestAnimationFrame(() =>
							resourceRef.current
								?.querySelector<HTMLButtonElement>("button")
								?.focus(),
						);
						setShows((items) => items.filter((show) => show.id !== id));
						refreshShows(true);
						refreshPending();
					}}
				/>
			)}
			{editingShow !== undefined && (
				<EditShowModal
					key={editingShow.id}
					show={editingShow}
					tags={tags}
					djs={djs}
					isDJsLoading={isDJsLoading}
					{...(djsError === undefined ? {} : { djsError })}
					onRetryDJs={refreshDJs}
					onClose={() => setEditingShow(undefined)}
					onSubmit={handleModifyShow}
					onReviewed={refreshShows}
				/>
			)}
		</>
	);
};
