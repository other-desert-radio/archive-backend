import { useId, useRef, useState } from "react";
import { match } from "ts-pattern";
import type { ShowTracklistEntry } from "../../../../db/types.js";
import {
	FormModal,
	LabeledFormControl,
	MessageModal,
} from "../../shared/modal/index.js";
import { SegmentedPicker } from "../../shared/resource-views/index.js";
import styles from "./tracklist-editor-modal.module.css";
import {
	defaultTracklistDivider,
	defaultTracklistParser,
	parseTracklist,
	tracklistParsers,
} from "./tracklist-parser.js";
import { formatTrackTime, parseTrackTime } from "./tracklist-utils.js";

type DraftRow = {
	id: number;
	type: "song" | "chapter";
	artist: string;
	title: string;
	time: string;
};
const draftRow = (entry: ShowTracklistEntry, id: number): DraftRow => ({
	id,
	type: entry.chapter === undefined ? "song" : "chapter",
	artist: entry.artist ?? "",
	title: entry.chapter ?? entry.song ?? "",
	time: formatTrackTime(entry.start_time),
});

type Props = {
	entries: ShowTracklistEntry[];
	onSave: (entries: ShowTracklistEntry[]) => void;
	onClose: () => void;
};

/** Edits an ordered local draft; its caller owns persistence. */
export const TracklistEditorModal = ({ entries, onSave, onClose }: Props) => {
	const prefix = useId();
	const [mode, setMode] = useState<"automatic" | "manual">(
		entries.length === 0 ? "automatic" : "manual",
	);
	const [confirmAutomatic, setConfirmAutomatic] = useState(false);
	const [source, setSource] = useState("");
	const [divider, setDivider] = useState(defaultTracklistDivider);
	const [parser, setParser] = useState(defaultTracklistParser);
	const lineNumbersRef = useRef<HTMLPreElement>(null);
	const lineCount = source.split("\n").length;
	const [opening] = useState(() => entries.map(draftRow));
	const [rows, setRows] = useState(opening);
	const nextId = useRef(opening.length);
	const update = (id: number, changes: Partial<DraftRow>) => {
		setRows((current) =>
			current.map((row) => (row.id === id ? { ...row, ...changes } : row)),
		);
	};
	const values = (draft: DraftRow[]) =>
		match(draft)
			.with([{ type: "song", artist: "", title: "", time: "" }], () => [])
			.otherwise(() => draft.map(({ id: _id, ...value }) => value));
	const parsed = parseTracklist(source, parser, divider);
	const showTimestamps = mode === "manual" || parser.hasTimestamps;
	const replaceFromSource = (
		text = source,
		selected = parser,
		separator = divider,
	) => {
		setRows(
			parseTracklist(text, selected, separator).entries.map((entry) =>
				draftRow(entry, nextId.current++),
			),
		);
	};
	const timeErrors = rows.map((row) => {
		try {
			parseTrackTime(row.time);
			return undefined;
		} catch (error) {
			return error instanceof Error ? error.message : "Invalid timestamp.";
		}
	});
	const switchToAutomatic = () => {
		replaceFromSource();
		setMode("automatic");
		setConfirmAutomatic(false);
	};
	return (
		<>
			<FormModal
				isOpen
				panelWidth={1080}
				title={entries.length === 0 ? "Add tracklist" : "Edit Tracklist"}
				{...(mode === "manual"
					? { subtitle: "Enter timestamp as m:ss or h:mm:ss" }
					: {})}
				isCovered={confirmAutomatic}
				headerContent={({ isSubmitting }) => (
					<div className={styles.mode}>
						<SegmentedPicker
							label="Tracklist input mode"
							value={mode}
							options={[
								{ value: "automatic", label: "Automatic" },
								{ value: "manual", label: "Manual" },
							]}
							appearance="muted"
							disabled={isSubmitting}
							onChange={(nextMode) => {
								if (nextMode === mode) return;
								if (nextMode === "automatic") {
									if (
										JSON.stringify(values(rows)) !==
										JSON.stringify(values(parsed.entries.map(draftRow)))
									)
										setConfirmAutomatic(true);
									else switchToAutomatic();
								} else {
									if (rows.length === 0) {
										setRows([
											{
												id: nextId.current++,
												type: "song",
												artist: "",
												title: "",
												time: "",
											},
										]);
									}
									setMode("manual");
								}
							}}
						/>
					</div>
				)}
				isSubmitDisabled={
					(mode === "automatic" &&
						(parsed.errors.length > 0 || rows.length === 0)) ||
					timeErrors.some((error) => error !== undefined)
				}
				onClose={onClose}
				submitLabel="Save"
				cancelLabel="Cancel"
				hasUnsavedChanges={
					source !== "" ||
					divider !== defaultTracklistDivider ||
					JSON.stringify(values(rows)) !== JSON.stringify(values(opening))
				}
				onSubmit={async () => {
					const result = rows.map((row, index): ShowTracklistEntry => {
						if (
							!row.title.trim() ||
							(row.type === "song" && !row.artist.trim())
						)
							throw new Error(
								`Row ${index + 1}: ${row.type === "song" ? "Artist and song are" : "Chapter is"} required.`,
							);
						let start_time: number | null;
						try {
							start_time = parseTrackTime(row.time);
						} catch (error) {
							throw new Error(
								`Row ${index + 1}: ${error instanceof Error ? error.message : "Invalid timestamp."}`,
							);
						}
						return row.type === "song"
							? {
									artist: row.artist.trim(),
									song: row.title.trim(),
									start_time,
								}
							: { chapter: row.title.trim(), start_time };
					});
					onSave(result);
				}}
			>
				{mode === "automatic" && (
					<div className={styles.paste}>
						<div className={styles.pasteHeader}>
							<label htmlFor={`${prefix}-source`}>Paste tracklist below</label>
							<div className={styles.pasteSettings}>
								<div className={styles.divider}>
									<LabeledFormControl
										id={`${prefix}-divider`}
										name="divider"
										label="Divider"
										value={divider}
										onChange={(value) => {
											setDivider(value);
											replaceFromSource(source, parser, value);
										}}
										required
									/>
								</div>
								<div className={styles.format}>
									<label htmlFor={`${prefix}-format`}>Format</label>
									<select
										id={`${prefix}-format`}
										className={styles.select}
										value={parser.title}
										onChange={(event) => {
											const selected = tracklistParsers.find(
												(item) => item.title === event.target.value,
											);
											if (selected) {
												setParser(selected);
												replaceFromSource(source, selected);
											}
										}}
									>
										{tracklistParsers.map((item) => (
											<option key={item.title} value={item.title}>
												{item.title.replace(" - ", () => divider)}
											</option>
										))}
									</select>
								</div>
							</div>
						</div>
						<div className={styles.sourceEditor}>
							<pre
								ref={lineNumbersRef}
								className={styles.lineNumbers}
								aria-hidden="true"
								style={{ width: `calc(${String(lineCount).length}ch + 24px)` }}
							>
								{Array.from(
									{ length: lineCount },
									(_, index) => index + 1,
								).join("\n")}
							</pre>
							<textarea
								id={`${prefix}-source`}
								value={source}
								onChange={(event) => {
									setSource(event.target.value);
									replaceFromSource(event.target.value);
								}}
								aria-invalid={parsed.errors.length > 0}
								aria-describedby={
									parsed.errors.length > 0
										? `${prefix}-parse-errors`
										: undefined
								}
								spellCheck={false}
								wrap="off"
								style={{
									paddingLeft: `calc(${String(lineCount).length}ch + 36px)`,
								}}
								onScroll={(event) => {
									if (lineNumbersRef.current)
										lineNumbersRef.current.scrollTop =
											event.currentTarget.scrollTop;
								}}
							/>
						</div>
						{parsed.errors.length > 0 && (
							<ul
								id={`${prefix}-parse-errors`}
								className={styles.parseErrors}
								role="alert"
								aria-label="Tracklist parsing errors"
								// biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable parsing errors must be keyboard accessible
								tabIndex={0}
							>
								{parsed.errors.map((error) => (
									<li key={error.line}>
										Line {error.line}: {error.message}
									</li>
								))}
							</ul>
						)}
					</div>
				)}
				{(mode === "manual" || rows.length > 0) && (
					<div
						className={`${styles.editor} ${mode === "automatic" ? styles.automatic : ""}`}
					>
						<div className={styles.tracks}>
							{rows.map((row, index) => (
								<fieldset
									key={row.id}
									className={styles.row}
									data-continuation={rows[index - 1]?.type === row.type}
									aria-label={`Tracklist row ${index + 1}`}
								>
									<span className={styles.number}>{index + 1}</span>
									<div
										className={`${styles.text} ${row.type === "chapter" ? styles.chapter : ""}`}
									>
										{row.type === "song" && (
											<LabeledFormControl
												id={`${prefix}-${row.id}-artist`}
												name="artist"
												label="artist"
												value={row.artist}
												onChange={(artist) => update(row.id, { artist })}
												required
											/>
										)}
										<LabeledFormControl
											id={`${prefix}-${row.id}-title`}
											name={row.type}
											label={row.type}
											value={row.title}
											onChange={(title) => update(row.id, { title })}
											required
										/>
									</div>
									{showTimestamps && (
										<div className={styles.timestamp}>
											<LabeledFormControl
												id={`${prefix}-${row.id}-time`}
												name="timestamp"
												label="timestamp"
												placeholder="optional"
												value={row.time}
												onChange={(time) => update(row.id, { time })}
												{...(timeErrors[index] === undefined
													? {}
													: { error: timeErrors[index] })}
											/>
										</div>
									)}
									<div className={styles.type}>
										<label htmlFor={`${prefix}-${row.id}-type`}>type</label>
										<select
											id={`${prefix}-${row.id}-type`}
											value={row.type}
											onChange={(event) =>
												update(row.id, {
													type:
														event.target.value === "chapter"
															? "chapter"
															: "song",
													artist: "",
													title: "",
												})
											}
										>
											<option value="song">song</option>
											<option value="chapter">chapter</option>
										</select>
									</div>
									{mode === "manual" && (
										<button
											className={styles.remove}
											type="button"
											aria-label={`Remove row ${index + 1}`}
											onClick={() =>
												setRows((current) =>
													current.filter((item) => item.id !== row.id),
												)
											}
										>
											<svg
												width="16"
												height="16"
												viewBox="0 0 24 24"
												aria-hidden="true"
											>
												<path d="M5 5 19 19M19 5 5 19" />
											</svg>
										</button>
									)}
								</fieldset>
							))}
						</div>
						{mode === "manual" && (
							<button
								className={styles.add}
								type="button"
								onClick={() => {
									const id = nextId.current++;
									setRows((current) => [
										...current,
										{
											id,
											type: "song",
											artist: "",
											title: "",
											time: "",
										},
									]);
								}}
							>
								+ Add track
							</button>
						)}
					</div>
				)}
			</FormModal>
			{confirmAutomatic && (
				<MessageModal
					title="Discard manual changes?"
					message="Changes made in Manual won’t persist if you return to Automatic. In Automatic mode, the pasted tracklist is the source of truth."
					role="alertdialog"
					initialFocus="secondary"
					restoreFocus
					onDismiss={() => setConfirmAutomatic(false)}
					primaryAction={{
						label: "Discard changes",
						onClick: switchToAutomatic,
					}}
					secondaryAction={{
						label: "Keep editing",
						onClick: () => setConfirmAutomatic(false),
					}}
				/>
			)}
		</>
	);
};
