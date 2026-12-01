import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	DeleteDJModal,
	type DJSortColumn,
	DJsTable,
	DJToolbar,
	EditDJModal,
	type EditDJModalValues,
	filterDJs,
	OnboardDJModal,
	renderDJCard,
	type SortDirection,
	sortDJs,
} from "../components/dj/index.js";
import { ToastModal } from "../components/shared/modal/index.js";
import type { ResourceViewMode } from "../components/shared/resource-views/index.js";
import {
	ResourceGrid,
	ResourceView,
} from "../components/shared/resource-views/index.js";
import { createDJ } from "../loaders/create-dj.js";
import { type DJsAdminRow, loadDJs } from "../loaders/djs.js";
import { modifyDJ } from "../loaders/modify-dj.js";
import { loadTags, type TagsAdminRow } from "../loaders/tags.js";
import { userPreferences } from "../user-preferences.js";

export const DJsPage = () => {
	const [djs, setDJs] = useState<DJsAdminRow[]>([]);
	const [tags, setTags] = useState<TagsAdminRow[]>([]);
	const [query, setQuery] = useState("");
	const [viewMode, setViewMode] = useState<ResourceViewMode>(() =>
		userPreferences.getResourceViewMode("djs"),
	);
	const [sortColumn, setSortColumn] = useState<DJSortColumn>("createdAt");
	const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
	const [isModalOpen, setIsModalOpen] = useState(false);
	const [deletingDJ, setDeletingDJ] = useState<DJsAdminRow>();
	const [deletedDJ, setDeletedDJ] = useState<DJsAdminRow>();
	const [reloadError, setReloadError] = useState<string>();
	const loadVersion = useRef(0);
	const resourceRef = useRef<HTMLDivElement>(null);
	const [editingDJ, setEditingDJ] = useState<DJsAdminRow>();
	const [isLoading, setIsLoading] = useState(true);
	const [error, setError] = useState<string>();

	const refreshDJs = useCallback((keepResults = false) => {
		const version = ++loadVersion.current;
		if (!keepResults) setIsLoading(true);
		setReloadError(undefined);
		setError(undefined);

		Promise.all([loadDJs(), loadTags()])
			.then(([loadedDJs, loadedTags]) => {
				if (version !== loadVersion.current) return;
				setDJs(loadedDJs);
				setTags(loadedTags);
			})
			.catch(() => {
				if (version !== loadVersion.current) return;
				if (keepResults)
					setReloadError(
						"DJ changes saved, but the latest resource lists could not be loaded.",
					);
				else setError("The DJs could not be loaded.");
			})
			.finally(() => {
				if (version === loadVersion.current) setIsLoading(false);
			});
	}, []);

	useEffect(() => {
		refreshDJs();
		return () => {
			loadVersion.current += 1;
		};
	}, [refreshDJs]);

	const visibleDJs = useMemo(
		() => sortDJs(filterDJs(djs, query, tags), sortColumn, sortDirection),
		[djs, query, sortColumn, sortDirection, tags],
	);
	const tagsById = useMemo(
		() => new Map(tags.map((tag) => [tag.id, tag])),
		[tags],
	);
	const handleSort = (column: DJSortColumn) => {
		if (column === sortColumn) {
			setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
			return;
		}
		setSortColumn(column);
		setSortDirection("asc");
	};
	const handleCreateDJ = async (request: Parameters<typeof createDJ>[0]) => {
		await createDJ(request);
		refreshDJs();
	};
	const handleViewModeChange = (mode: ResourceViewMode) => {
		userPreferences.setResourceViewMode("djs", mode);
		setViewMode(mode);
	};
	const handleEditDJ = (dj: DJsAdminRow) => setEditingDJ(dj);
	const handleModifyDJ = async (request: Parameters<typeof modifyDJ>[0]) => {
		await modifyDJ(request);
		refreshDJs();
	};
	const editModalDJ = useMemo<EditDJModalValues | undefined>(() => {
		if (editingDJ === undefined) return undefined;
		const directTags = editingDJ.directTags ?? [];
		const directTagIds = new Set(directTags);
		const tagTitle = (tagId: number) =>
			tagsById.get(tagId)?.title ?? `Tag #${tagId}`;
		const tagOption = (tagId: number) => {
			const tag = tagsById.get(tagId);
			return {
				id: tagId,
				title: tag?.title ?? `Tag #${tagId}`,
				color: tag?.color ?? "#fff",
			};
		};
		const image = editingDJ.image_large ?? editingDJ.image_small;

		return {
			id: editingDJ.id,
			title: editingDJ.title,
			...(editingDJ.alt_title === undefined
				? {}
				: { alt_title: editingDJ.alt_title }),
			bio: editingDJ.bio ?? "",
			...(editingDJ.socials === undefined
				? {}
				: { socials: editingDJ.socials }),
			...(editingDJ.showTitle === undefined
				? {}
				: { showTitle: editingDJ.showTitle }),
			...(editingDJ.showDescription === undefined
				? {}
				: { showDescription: editingDJ.showDescription }),
			...(image === undefined ? {} : { image }),
			directTagTitles: directTags.map(tagTitle),
			inheritedTags: editingDJ.tags
				.filter((tagId) => !directTagIds.has(tagId))
				.map(tagOption),
		};
	}, [editingDJ, tagsById]);

	return (
		<>
			<div
				className="dj-page"
				ref={resourceRef}
				inert={
					isModalOpen || editingDJ !== undefined || deletingDJ !== undefined
				}
			>
				<ResourceView
					title="DJs"
					isLoading={isLoading}
					error={error}
					onRetry={() => refreshDJs()}
					banner={
						reloadError && (
							<div role="status">
								<p>{reloadError}</p>
								<button type="button" onClick={() => refreshDJs(true)}>
									Reload lists
								</button>
							</div>
						)
					}
					isEmpty={djs.length === 0}
					emptyMessage="No DJs have been added yet."
					hasNoResults={djs.length > 0 && visibleDJs.length === 0}
					noResultsMessage="No DJs match your search."
					toolbar={
						<DJToolbar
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
							onAddDJ={() => setIsModalOpen(true)}
						/>
					}
				>
					{(() => {
						switch (viewMode) {
							case "grid":
								return (
									<ResourceGrid
										rows={visibleDJs}
										rowKey={(dj) => dj.id}
										renderCard={(dj, key) =>
											renderDJCard(
												dj,
												tagsById,
												key,
												handleEditDJ,
												setDeletingDJ,
											)
										}
									/>
								);
							case "table":
								return (
									<DJsTable
										djs={visibleDJs}
										sortColumn={sortColumn}
										sortDirection={sortDirection}
										onSort={handleSort}
										onEdit={handleEditDJ}
										onDelete={setDeletingDJ}
									/>
								);
						}
					})()}
				</ResourceView>
			</div>
			<OnboardDJModal
				isOpen={isModalOpen}
				onClose={() => setIsModalOpen(false)}
				onSubmit={handleCreateDJ}
			/>
			<EditDJModal
				isOpen={editingDJ !== undefined}
				dj={editModalDJ}
				onClose={() => setEditingDJ(undefined)}
				onSubmit={handleModifyDJ}
			/>
			{deletedDJ !== undefined && (
				<ToastModal
					key={deletedDJ.id}
					onDismiss={() => setDeletedDJ(undefined)}
					message={
						<>
							<strong>Successfully deleted DJ.</strong>
							<div>{deletedDJ.title}</div>
						</>
					}
				/>
			)}
			{deletingDJ !== undefined && (
				<DeleteDJModal
					key={deletingDJ.id}
					dj={deletingDJ}
					onClose={() => setDeletingDJ(undefined)}
					onDeleted={(id) => {
						setDeletedDJ(deletingDJ);
						setDeletingDJ(undefined);
						setDJs((items) => items.filter((dj) => dj.id !== id));
						refreshDJs(true);
						requestAnimationFrame(() =>
							resourceRef.current
								?.querySelector<HTMLButtonElement>("button")
								?.focus(),
						);
					}}
				/>
			)}
		</>
	);
};
