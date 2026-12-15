import { useEffect, useMemo, useState } from "react";
import type {
	BulkTagEditPreview,
	BulkTagEditRequest,
} from "../../../../admin/routes/tags/index.js";
import type { TagColorRules } from "../../../../utils/tag-color-rules.js";
import {
	applyBulkTagEdit,
	BulkTagEditSaveError,
	loadTagColorSettings,
	previewBulkTagEdit,
} from "../../../loaders/bulk-tag-edit.js";
import type { TagsAdminRow } from "../../../loaders/tags.js";
import { FormModal, LabeledFormControl } from "../../shared/modal/index.js";
import styles from "./bulk-edit-modal.module.css";
import { colorRuleGradient } from "./color-preview.js";

const numericGroups = [
	["saturation (%)", ["saturation_min", "saturation_max"]],
	["lightness (%)", ["lightness_min", "lightness_max"]],
	["preferred lightness (%)", ["preferred_lightness"]],
	["HSV brightness (%)", ["brightness_min", "brightness_max"]],
] as const;
const numericSections = [
	["Saturation", [numericGroups[0]]],
	["Lightness", [numericGroups[1], numericGroups[2]]],
	["HSV brightness", [numericGroups[3]]],
] as const;
type Numbers = { [Key in Exclude<keyof TagColorRules, "hue_ranges">]: string };
type Props = {
	tags: TagsAdminRow[];
	onClose: () => void;
	onSaved: (tags: TagsAdminRow[]) => void;
};

export const BulkEditTagModal = ({ tags, onClose, onSaved }: Props) => {
	const [exclude, setExclude] = useState(true);
	const [lowercase, setLowercase] = useState(false);
	const [recolor, setRecolor] = useState(false);
	const [numbers, setNumbers] = useState<Numbers>();
	const [ranges, setRanges] = useState<[string, string, string][]>([]);
	const [dirty, setDirty] = useState(false);
	const [settingsRequest, setSettingsRequest] = useState(() =>
		loadTagColorSettings(),
	);
	const [loadError, setLoadError] = useState<string>();
	const [refresh, setRefresh] = useState(0);
	const [preview, setPreview] = useState<{
		key: string;
		value: BulkTagEditPreview;
	}>();
	const [previewError, setPreviewError] = useState<string>();
	const [pending, setPending] = useState(false);
	useEffect(() => {
		let active = true;
		setLoadError(undefined);
		settingsRequest
			.then((settings) => {
				if (!active) return;
				setNumbers({
					saturation_min: String(settings.saturation_min),
					saturation_max: String(settings.saturation_max),
					lightness_min: String(settings.lightness_min),
					lightness_max: String(settings.lightness_max),
					preferred_lightness: String(settings.preferred_lightness),
					brightness_min: String(settings.brightness_min),
					brightness_max: String(settings.brightness_max),
				});
				setRanges(
					settings.hue_ranges.map(([start, end]) => [
						String(start),
						String(end),
						crypto.randomUUID(),
					]),
				);
			})
			.catch((error) => {
				if (active)
					setLoadError(
						error instanceof Error ? error.message : "Could not load settings.",
					);
			});
		return () => {
			active = false;
		};
	}, [settingsRequest]);
	const request = useMemo((): BulkTagEditRequest | undefined => {
		if (!lowercase && !recolor) return undefined;
		const base: BulkTagEditRequest = {
			exclude_reviewed: exclude,
			text_transform: lowercase ? "lowercase" : "none",
		};
		if (!recolor) return base;
		if (
			!numbers ||
			ranges.length === 0 ||
			Object.values(numbers).some(
				(value) => value.trim() === "" || !Number.isFinite(Number(value)),
			) ||
			ranges.some((range) =>
				range
					.slice(0, 2)
					.some(
						(value) => value.trim() === "" || !Number.isFinite(Number(value)),
					),
			)
		)
			return undefined;
		const rules: TagColorRules = {
			hue_ranges: ranges.map(([start, end]) => [Number(start), Number(end)]),
			saturation_min: Number(numbers.saturation_min),
			saturation_max: Number(numbers.saturation_max),
			lightness_min: Number(numbers.lightness_min),
			lightness_max: Number(numbers.lightness_max),
			preferred_lightness: Number(numbers.preferred_lightness),
			brightness_min: Number(numbers.brightness_min),
			brightness_max: Number(numbers.brightness_max),
		};
		return { ...base, color_rules: rules };
	}, [exclude, lowercase, recolor, numbers, ranges]);
	const key = JSON.stringify([request, refresh]);
	useEffect(() => {
		let active = true;
		setPreview(undefined);
		setPreviewError(undefined);
		if (!request) {
			setPending(false);
			return;
		}
		setPending(true);
		const timer = window.setTimeout(() => {
			previewBulkTagEdit(request)
				.then((value) => {
					if (active) setPreview({ key, value });
				})
				.catch((error) => {
					if (active)
						setPreviewError(
							error instanceof Error
								? error.message
								: "Could not preview changes.",
						);
				})
				.finally(() => {
					if (active) setPending(false);
				});
		}, 350);
		return () => {
			active = false;
			window.clearTimeout(timer);
		};
	}, [request, key]);
	const current = preview?.key === key ? preview.value : undefined;
	useEffect(() => {
		if (!current) return;
		const timer = window.setTimeout(
			() => {
				setPreview(undefined);
				setRefresh((value) => value + 1);
			},
			Math.max(0, Date.parse(current.expires_at) - Date.now()),
		);
		return () => window.clearTimeout(timer);
	}, [current]);
	const rows =
		current?.tags ??
		tags.map((after) => ({ after, excluded: exclude && after.reviewed }));
	return (
		<FormModal
			isOpen
			title="Bulk edit tags"
			onClose={onClose}
			hasUnsavedChanges={dirty}
			allowUnchangedSubmit
			isSubmitDisabled={
				!current ||
				pending ||
				(current.counts.changed === 0 && !current.saves_color_rules)
			}
			submitLabel="Perform bulk update"
			submittingLabel="Updating…"
			cancelLabel="Cancel"
			actionHelper="Applies to all tags. Review status stays unchanged. Color rules are saved for future automatic tags."
			onSubmit={async () => {
				if (!current) return;
				try {
					const saved = await applyBulkTagEdit(current.preview_id);
					onSaved(saved.tags);
				} catch (error) {
					if (error instanceof BulkTagEditSaveError && error.status === 409) {
						setPreview(undefined);
						setRefresh((value) => value + 1);
					}
					throw error;
				}
			}}
		>
			<div className={styles.content}>
				<label className={styles.control}>
					text transformation
					<select
						value={lowercase ? "lowercase" : "none"}
						onChange={(event) => {
							setLowercase(event.target.value === "lowercase");
							setDirty(true);
						}}
					>
						<option value="none">none</option>
						<option value="lowercase">lowercase</option>
					</select>
				</label>
				<section aria-labelledby="bulk-colors-title">
					<h3 id="bulk-colors-title">color generation</h3>
					<label className={styles.check}>
						<input
							type="checkbox"
							checked={recolor}
							onChange={(event) => {
								setRecolor(event.target.checked);
								setDirty(true);
							}}
						/>
						regenerate colors and save rules
					</label>
					{loadError ? (
						<div role="alert">
							{loadError}
							<button
								type="button"
								onClick={() => setSettingsRequest(loadTagColorSettings())}
							>
								Retry loading settings
							</button>
						</div>
					) : !numbers ? (
						<p role="status">Loading color rules…</p>
					) : (
						<fieldset disabled={!recolor} className={styles.rules}>
							<legend>HSL rules and HSV brightness</legend>
							<details className={styles.ruleSection}>
								<summary>Hue (degrees)</summary>
								<div className={styles.ranges}>
									{ranges.map(([start, end, id], index) => (
										<div className={styles.range} key={id}>
											<label>
												hue {index + 1} start
												<input
													type="number"
													min="0"
													max="359"
													step="any"
													required
													value={start}
													onChange={(event) => {
														setRanges((values) =>
															values.map((range, position) =>
																position === index
																	? [event.target.value, range[1], range[2]]
																	: range,
															),
														);
														setDirty(true);
													}}
												/>
											</label>
											<label>
												hue {index + 1} end
												<input
													type="number"
													min="0"
													max="359"
													step="any"
													required
													value={end}
													onChange={(event) => {
														setRanges((values) =>
															values.map((range, position) =>
																position === index
																	? [range[0], event.target.value, range[2]]
																	: range,
															),
														);
														setDirty(true);
													}}
												/>
											</label>
											<button
												type="button"
												disabled={ranges.length === 1}
												aria-label={`Remove hue range ${index + 1}`}
												onClick={() => {
													setRanges((values) =>
														values.filter((_, position) => position !== index),
													);
													setDirty(true);
												}}
											>
												remove
											</button>
										</div>
									))}
									<button
										type="button"
										onClick={() => {
											setRanges((values) => [
												...values,
												["", "", crypto.randomUUID()],
											]);
											setDirty(true);
										}}
									>
										add hue range
									</button>
								</div>
							</details>
							{numericSections.map(([title, groups]) => (
								<details className={styles.ruleSection} key={title}>
									<summary>{title}</summary>
									<div className={styles.sectionFields}>
										{groups.map(([label, names]) => (
											<fieldset className={styles.pair} key={label}>
												<legend>{label}</legend>
												<div className={styles.sliders}>
													<div
														className={styles.colorBar}
														aria-hidden="true"
														style={{
															background: colorRuleGradient(
																names[0] === "saturation_min"
																	? "saturation"
																	: names[0] === "brightness_min"
																		? "brightness"
																		: "lightness",
																Number(ranges[0]?.[0] || 0),
																Number(numbers.saturation_min),
																Number(numbers.preferred_lightness),
															),
														}}
													/>
													{names.map((name, index) => (
														<input
															key={name}
															type="range"
															min="0"
															max="100"
															step="0.1"
															aria-label={`${label} ${names.length === 1 ? "preferred" : index === 0 ? "minimum" : "maximum"} slider`}
															value={numbers[name] || 0}
															style={{
																zIndex:
																	index === 0 && Number(numbers[name]) >= 50
																		? 3
																		: 2,
															}}
															onChange={(event) => {
																const other = names[index === 0 ? 1 : 0];
																const value = Number(event.target.value);
																const next =
																	other === undefined
																		? value
																		: index === 0
																			? Math.min(value, Number(numbers[other]))
																			: Math.max(value, Number(numbers[other]));
																setNumbers({
																	...numbers,
																	[name]: String(next),
																});
																setDirty(true);
															}}
														/>
													))}
												</div>
												{names.map((name, index) => (
													<div className={styles.pairField} key={name}>
														<LabeledFormControl
															id={`bulk-${name}`}
															name={name}
															label={
																names.length === 1
																	? "preferred"
																	: index === 0
																		? "minimum"
																		: "maximum"
															}
															type="number"
															min={0}
															max={100}
															step={0.01}
															required
															value={numbers[name]}
															onChange={(value) => {
																setNumbers({ ...numbers, [name]: value });
																setDirty(true);
															}}
														/>
													</div>
												))}
											</fieldset>
										))}
									</div>
								</details>
							))}
						</fieldset>
					)}
				</section>
				<section aria-labelledby="bulk-preview-title">
					<h3 id="bulk-preview-title">preview</h3>
					<label className={styles.check}>
						<input
							type="checkbox"
							checked={exclude}
							onChange={(event) => {
								setExclude(event.target.checked);
								setDirty(true);
							}}
						/>
						exclude already reviewed tags
					</label>
					<p role="status">
						{pending
							? "Preparing preview…"
							: current
								? `${current.counts.changed} changed · ${current.counts.excluded} excluded · ${current.counts.total} total`
								: "Choose a transformation to preview changes."}
					</p>
					{previewError && <p role="alert">{previewError}</p>}
					<section
						className={styles.preview}
						// biome-ignore lint/a11y/noNoninteractiveTabindex: Scrollable previews must be keyboard accessible.
						tabIndex={0}
						aria-label="Tag color previews"
					>
						{rows.map(({ after }) => (
							<div className={styles.row} key={after.id}>
								<span style={{ backgroundColor: after.color, color: "#000" }}>
									{after.title}
								</span>
								<span style={{ backgroundColor: after.color, color: "#fff" }}>
									{after.title}
								</span>
							</div>
						))}
						{rows.length === 0 && (
							<p>No tags yet. You can still save color rules.</p>
						)}
					</section>
				</section>
			</div>
		</FormModal>
	);
};
