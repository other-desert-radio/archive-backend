import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Kysely, Selectable, Transaction } from "kysely";
// Direct import avoids a cycle through the publication runner and its barrel.
import { readArchiveCheckoutPath } from "../publication/config.js";
import { sanitizeArchiveHtml } from "../utils/sanitize-html.js";
import {
	allocateArchiveVersions,
	type DatasetVersions,
	withArchiveExportLock,
} from "./archive-versions.js";
import { db } from "./db.js";
import type {
	Database,
	DJsTable,
	DjTagsTable,
	ShowDJsTable,
	ShowsTable,
	ShowTagsTable,
	SpecialsTable,
	TagsTable,
} from "./types.js";

/** Resolve exporter destinations without requiring publication/Git settings. */
export const archiveExportDirectories = ({
	environment = process.env,
	repositoryRoot = fileURLToPath(new URL("../../", import.meta.url)),
}: {
	environment?: NodeJS.ProcessEnv;
	repositoryRoot?: string;
} = {}): { resourceDirectory: string; assetDirectory: string } => {
	const checkoutPath = readArchiveCheckoutPath({
		environment,
		repositoryRoot,
	});
	return {
		resourceDirectory: path.join(checkoutPath, "public/resources"),
		assetDirectory: path.join(checkoutPath, "public/assets"),
	};
};

type ArchiveDJImage = {
	id: number;
	bytes: Buffer;
	variant: "small" | "large";
};

type ArchiveShow = {
	id: number;
	title: string;
	date: Date;
	duration: number;
	image_small: string;
	image_large: string;
	tagIds: number[];
	url: string;
};

type ArchiveShowDJ = {
	id: number;
	title: string;
	image_small?: string;
	image_large?: string;
};

export type ArchiveShowIndex = ArchiveShow & {
	djs: ArchiveShowDJ[];
};

export type ArchiveShowDetail = {
	id: number;
	description?: string;
	tracklist?: Array<
		({ artist: string; song: string } | { chapter: string }) & {
			start_time?: number;
		}
	>;
};

export type ArchiveDJBrief = {
	alt_title?: string;
	id: number;
	title: string;
	image_small?: string;
	image_large?: string;
	tagIds: number[];
};

export type ArchiveDJDetail = ArchiveDJBrief & {
	bio: string | null;
	socials?: string;
	showTitle?: string;
	showDescription?: string;
	shows: ArchiveShow[];
};

export type ArchiveTag = {
	id: number;
	title: string;
	color: string;
	mixcloud_key?: string;
	mixcloud_url?: string;
};

export type ArchiveSpecial = {
	description?: string | undefined;
	id: number;
	title: string;
	createdAt: string;
	showIds: number[];
};

export type ArchiveDocuments = {
	specials: ArchiveSpecial[];
	djsBrief: ArchiveDJBrief[];
	djs: ArchiveDJDetail[];
	shows: ArchiveShowIndex[];
	showDetails: ArchiveShowDetail[];
	tags: ArchiveTag[];
	images: ArchiveDJImage[];
};

export type ArchiveExportReporter = {
	log: (message: string) => void;
};

export type BuildArchiveDocumentsParams = {
	specials: Array<Selectable<SpecialsTable>>;
	djs: Array<Selectable<DJsTable>>;
	shows: Array<Selectable<ShowsTable>>;
	tags: Array<
		Pick<
			Selectable<TagsTable>,
			"id" | "title" | "color" | "mixcloud_key" | "mixcloud_url"
		>
	>;
	showDJs: Array<Pick<Selectable<ShowDJsTable>, "dj_id" | "show_id">>;
	djTags: Array<Pick<Selectable<DjTagsTable>, "dj_id" | "tag_id">>;
	showTags: Array<Pick<Selectable<ShowTagsTable>, "show_id" | "tag_id">>;
};

const groupIds = <T extends Record<Key, number>, Key extends string>(
	rows: T[],
	groupKey: Key,
	idKey: Key,
): Map<number, number[]> => {
	const groups = new Map<number, number[]>();
	for (const row of rows) {
		const ids = groups.get(row[groupKey]) ?? [];
		ids.push(row[idKey]);
		groups.set(row[groupKey], ids);
	}
	return groups;
};

const imagesForDJ = (dj: Selectable<DJsTable>): ArchiveDJImage[] => {
	if (dj.image_small === null && dj.image_large === null) {
		return [];
	}
	if (dj.image_small === null || dj.image_large === null) {
		throw new Error(`DJ ${dj.id} has an incomplete WebP image pair`);
	}

	return [
		{ id: dj.id, bytes: dj.image_small, variant: "small" },
		{ id: dj.id, bytes: dj.image_large, variant: "large" },
	];
};

/** Builds the public static-archive documents without writing to disk. */
export const buildArchiveDocuments = ({
	specials,
	djs,
	shows,
	tags,
	showDJs,
	djTags,
	showTags,
}: BuildArchiveDocumentsParams): ArchiveDocuments => {
	const images = djs.flatMap(imagesForDJ);
	const imagePaths = new Map(
		images.map((image) => [
			`${image.id}-${image.variant}`,
			`assets/djs/${image.id}_${image.variant}.webp`,
		]),
	);
	const imageVariantsForDJ = (id: number) => {
		const image_small = imagePaths.get(`${id}-small`);
		const image_large = imagePaths.get(`${id}-large`);
		return image_small === undefined || image_large === undefined
			? {}
			: { image_small, image_large };
	};
	const showsById = new Map(shows.map((show) => [show.id, show]));
	const djsById = new Map(djs.map((dj) => [dj.id, dj]));
	const showIdsByDJ = groupIds(showDJs, "dj_id", "show_id");
	const djIdsByShow = groupIds(showDJs, "show_id", "dj_id");
	const directTagIdsByDJ = groupIds(djTags, "dj_id", "tag_id");
	const tagIdsByShow = groupIds(showTags, "show_id", "tag_id");
	const showIdsBySpecial = groupIds(
		shows.flatMap((show) =>
			show.special_id == null
				? []
				: [{ special_id: show.special_id, show_id: show.id }],
		),
		"special_id",
		"show_id",
	);

	const djsWithTags = djs.map((dj) => {
		const showIds = showIdsByDJ.get(dj.id) ?? [];
		const showTagIds = showIds.flatMap(
			(showId) => tagIdsByShow.get(showId) ?? [],
		);
		const tagIds = [
			...new Set([...(directTagIdsByDJ.get(dj.id) ?? []), ...showTagIds]),
		].sort((first, second) => first - second);
		const showsForDJ = showIds
			.map((showId) => showsById.get(showId))
			.filter((show): show is Selectable<ShowsTable> => show !== undefined)
			.sort((first, second) => {
				const dateDifference = second.date.getTime() - first.date.getTime();
				return dateDifference === 0 ? first.id - second.id : dateDifference;
			})
			.map(
				(show): ArchiveShow => ({
					id: show.id,
					title: show.title,
					date: show.date,
					duration: show.duration,
					image_small: show.mixcloud_image_small,
					image_large: show.mixcloud_image_large,
					tagIds: tagIdsByShow.get(show.id) ?? [],
					url: show.url,
				}),
			);

		return { dj, tagIds, shows: showsForDJ };
	});

	const djsBrief = djsWithTags.map(({ dj, tagIds }) => {
		return {
			id: dj.id,
			title: dj.title,
			...(dj.alt_title == null ? {} : { alt_title: dj.alt_title }),
			...imageVariantsForDJ(dj.id),
			tagIds,
		};
	});
	const archiveDJs = djsWithTags.map(({ dj, tagIds, shows: djShows }) => {
		return {
			id: dj.id,
			title: dj.title,
			...(dj.alt_title == null ? {} : { alt_title: dj.alt_title }),
			...imageVariantsForDJ(dj.id),
			bio: dj.bio === null ? null : sanitizeArchiveHtml(dj.bio),
			...(dj.socials === null
				? {}
				: { socials: sanitizeArchiveHtml(dj.socials) }),
			...(dj.showTitle === null ? {} : { showTitle: dj.showTitle }),
			...(dj.showDescription === null
				? {}
				: { showDescription: dj.showDescription }),
			shows: djShows,
			tagIds,
		};
	});
	const archiveShows = shows.map((show) => ({
		id: show.id,
		title: show.title,
		date: show.date,
		duration: show.duration,
		image_small: show.mixcloud_image_small,
		image_large: show.mixcloud_image_large,
		djs: (djIdsByShow.get(show.id) ?? []).flatMap((djId) => {
			const dj = djsById.get(djId);
			if (dj === undefined) {
				return [];
			}
			return [
				{
					id: dj.id,
					title: dj.title,
					...imageVariantsForDJ(dj.id),
				},
			];
		}),
		tagIds: tagIdsByShow.get(show.id) ?? [],
		url: show.url,
	}));

	const showDetails = shows.map(
		(show): ArchiveShowDetail => ({
			id: show.id,
			...(show.description == null
				? {}
				: { description: sanitizeArchiveHtml(show.description) }),
			...(show.tracklist?.length
				? {
						tracklist: show.tracklist.map(({ start_time, ...entry }) => ({
							...entry,
							...(start_time === null ? {} : { start_time }),
						})),
					}
				: {}),
		}),
	);

	return {
		specials: [...specials]
			.sort((a, b) => a.id - b.id)
			.map((special) => ({
				id: special.id,
				title: special.title,
				description: special.description
					? sanitizeArchiveHtml(special.description)
					: undefined,
				createdAt: special.createdAt.toISOString(),
				showIds: (showIdsBySpecial.get(special.id) ?? []).sort((a, b) => a - b),
			})),
		djsBrief,
		djs: archiveDJs,
		shows: archiveShows,
		showDetails,
		tags: tags.map((tag) => ({
			id: tag.id,
			title: tag.title,
			color: tag.color,
			...(tag.mixcloud_key === null ? {} : { mixcloud_key: tag.mixcloud_key }),
			...(tag.mixcloud_url === null ? {} : { mixcloud_url: tag.mixcloud_url }),
		})),
		images,
	};
};

const writeJSON = async (file: string, value: unknown): Promise<void> => {
	await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
};

/** Replaces exporter-owned DJ assets while preserving unrelated archive files. */
export const writeArchiveDocuments = async (
	documents: ArchiveDocuments,
	resourceDirectory: string,
	assetDirectory: string,
	reporter: ArchiveExportReporter = { log: console.log },
	versions: DatasetVersions,
): Promise<void> => {
	if (!versions) throw new Error("Archive dataset versions are required");
	const envelope = (dataset: keyof DatasetVersions, data: unknown) => ({
		version: versions[dataset].id,
		updatedAt: versions[dataset].updatedAt,
		data,
	});
	if (!path.isAbsolute(resourceDirectory) || !path.isAbsolute(assetDirectory)) {
		throw new Error("Archive output directories must be absolute paths");
	}

	reporter.log("├─ Refreshing managed JSON output");
	await fs.mkdir(resourceDirectory, { recursive: true });
	for (const relativePath of [
		"djs",
		"djs_brief.json",
		"shows.json",
		"show_details.json",
		"tags.json",
		"specials.json",
	]) {
		await fs.rm(path.join(resourceDirectory, relativePath), {
			recursive: true,
			force: true,
		});
		reporter.log(`│  ├─ Removed ${relativePath}`);
	}
	reporter.log("│  └─ Preserved unrelated JSON resources");
	reporter.log("├─ Refreshing managed image output");
	await fs.mkdir(assetDirectory, { recursive: true });
	await fs.rm(path.join(assetDirectory, "djs"), {
		recursive: true,
		force: true,
	});
	reporter.log("│  ├─ Removed djs/");
	reporter.log("│  └─ Preserved unrelated image assets");

	reporter.log("├─ Writing JSON");
	await fs.mkdir(path.join(resourceDirectory, "djs"), { recursive: true });
	await writeJSON(
		path.join(resourceDirectory, "djs_brief.json"),
		envelope("djs", documents.djsBrief),
	);
	reporter.log(`│  ├─ djs_brief.json: ${documents.djsBrief.length} DJs`);
	for (const dj of documents.djs) {
		await writeJSON(
			path.join(resourceDirectory, "djs", `${dj.id}.json`),
			envelope("djs", dj),
		);
		reporter.log(`│  ├─ djs/${dj.id}.json`);
	}
	await writeJSON(
		path.join(resourceDirectory, "shows.json"),
		envelope("shows", documents.shows),
	);
	reporter.log(`│  ├─ shows.json: ${documents.shows.length} shows`);
	await writeJSON(
		path.join(resourceDirectory, "show_details.json"),
		envelope("show_details", documents.showDetails),
	);
	reporter.log(
		`│  ├─ show_details.json: ${documents.showDetails.length} show details`,
	);
	await writeJSON(
		path.join(resourceDirectory, "tags.json"),
		envelope("tags", documents.tags),
	);
	await writeJSON(
		path.join(resourceDirectory, "specials.json"),
		envelope("specials", documents.specials),
	);
	reporter.log(`│  ├─ specials.json: ${documents.specials.length} Specials`);
	reporter.log(`│  └─ tags.json: ${documents.tags.length} tags`);

	reporter.log("├─ Writing image assets");
	if (documents.images.length === 0) {
		reporter.log("│  └─ No DJ images");
	} else {
		await fs.mkdir(path.join(assetDirectory, "djs"), {
			recursive: true,
		});
		for (const [index, image] of documents.images.entries()) {
			const relativePath = `assets/djs/${image.id}_${image.variant}.webp`;
			await fs.writeFile(
				path.join(assetDirectory, "djs", `${image.id}_${image.variant}.webp`),
				image.bytes,
			);
			const branch = index === documents.images.length - 1 ? "└─" : "├─";
			reporter.log(`│  ${branch} ${relativePath}`);
		}
	}
	// Advertise the versions only after every data and image file has been written.
	// Rename replaces the destination itself, preserving any existing symlink target.
	const temporaryDirectory = await fs.mkdtemp(
		path.join(resourceDirectory, ".data-versions-"),
	);
	try {
		const manifest = path.join(temporaryDirectory, "data_versions.json");
		await writeJSON(manifest, versions);
		await fs.rename(
			manifest,
			path.join(resourceDirectory, "data_versions.json"),
		);
	} finally {
		await fs.rm(temporaryDirectory, { recursive: true, force: true });
	}
	reporter.log("├─ data_versions.json");
	reporter.log(
		`└─ Complete: ${documents.djs.length} DJs, ${documents.shows.length} shows, ${documents.tags.length} tags, ${documents.images.length} images`,
	);
};

/** Read within the caller's snapshot; no filesystem work occurs in the transaction. */
export const loadArchiveDocuments = async (
	transaction: Transaction<Database>,
	reporter: ArchiveExportReporter = { log: console.log },
): Promise<ArchiveDocuments> => {
	reporter.log("├─ Reading database");
	const djs = await transaction
		.selectFrom("djs")
		.selectAll()
		.orderBy("title")
		.orderBy("id")
		.execute();
	const specials = await transaction
		.selectFrom("specials")
		.selectAll()
		.orderBy("id")
		.execute();
	const shows = await transaction
		.selectFrom("shows")
		.selectAll()
		.orderBy("date", "desc")
		.orderBy("id")
		.execute();
	const tags = await transaction
		.selectFrom("tags")
		.select(["id", "title", "color", "mixcloud_key", "mixcloud_url"])
		.orderBy("id")
		.execute();
	const showDJs = await transaction
		.selectFrom("show_djs")
		.select(["dj_id", "show_id"])
		.orderBy("dj_id")
		.orderBy("show_id")
		.execute();
	const djTags = await transaction
		.selectFrom("dj_tags")
		.select(["dj_id", "tag_id"])
		.orderBy("dj_id")
		.orderBy("tag_id")
		.execute();
	const showTags = await transaction
		.selectFrom("show_tags")
		.select(["show_id", "tag_id"])
		.orderBy("show_id")
		.orderBy("tag_id")
		.execute();
	reporter.log(`│  ├─ DJs: ${djs.length}`);
	reporter.log(`│  ├─ Tags: ${tags.length}`);
	reporter.log(`│  ├─ DJ/show relationships: ${showDJs.length}`);
	reporter.log(`│  ├─ Direct DJ tags: ${djTags.length}`);
	reporter.log(`│  └─ Show tags: ${showTags.length}`);
	reporter.log("├─ Building archive documents");
	const documents = buildArchiveDocuments({
		specials,
		djs,
		shows,
		tags,
		showDJs,
		djTags,
		showTags,
	});
	reporter.log(`│  ├─ DJ details: ${documents.djs.length}`);
	reporter.log(`│  ├─ DJ briefs: ${documents.djsBrief.length}`);
	reporter.log(`│  ├─ Shows: ${documents.shows.length}`);
	reporter.log(`│  ├─ Tags: ${documents.tags.length}`);
	reporter.log(`│  └─ Images: ${documents.images.length}`);
	return documents;
};

/** Loads one consistent archive snapshot, then writes its files after commit. */
export const exportArchive = async (
	database: Kysely<Database> = db,
	resourceDirectory: string = archiveExportDirectories().resourceDirectory,
	assetDirectory: string = archiveExportDirectories().assetDirectory,
	reporter: ArchiveExportReporter = { log: console.log },
): Promise<void> => {
	reporter.log("Archive export");
	reporter.log(`├─ JSON destination: ${resourceDirectory}`);
	reporter.log(`├─ Image destination: ${assetDirectory}`);
	await withArchiveExportLock(database, async (connection) => {
		const snapshot = await allocateArchiveVersions(
			connection,
			async (transaction) => ({
				documents: await loadArchiveDocuments(transaction, reporter),
			}),
		);
		await writeArchiveDocuments(
			snapshot.documents,
			resourceDirectory,
			assetDirectory,
			reporter,
			snapshot.versions,
		);
	});
};

if (import.meta.main) {
	try {
		await exportArchive();
	} catch (error) {
		console.error("└─ Archive export failed", error);
		process.exitCode = 1;
	} finally {
		await db.destroy();
	}
}
