import type { ReactNode } from "react";
import styles from "./labeled-form-control.module.css";

type LabeledFormControlProps = {
	id: string;
	name: string;
	label: ReactNode;
	value: string;
	placeholder?: string;
	onChange: (value: string) => void;
	onBlur?: () => void;
	type?: "text" | "url" | "date" | "number" | "email" | "password";
	autoComplete?: string;
	minLength?: number;
	maxLength?: number;
	min?: number;
	max?: number;
	step?: number;
	required?: boolean;
	textarea?: boolean;
	helper?: string;
	characterLimit?: number;
	trailingContent?: ReactNode;
	error?: string;
};

/** Renders a labeled text input or textarea for resource-specific forms. */
export const LabeledFormControl = ({
	id,
	name,
	label,
	value,
	placeholder,
	onChange,
	onBlur,
	type = "text",
	autoComplete,
	minLength,
	maxLength,
	min,
	max,
	step,
	required = false,
	textarea = false,
	helper,
	characterLimit,
	trailingContent,
	error,
}: LabeledFormControlProps) => (
	<div
		className={`${styles.field} ${textarea ? styles.multiline : ""} ${error === undefined ? "" : styles.invalid}`}
	>
		<label htmlFor={id}>{label}</label>
		<div>
			{textarea ? (
				<textarea
					maxLength={maxLength}
					minLength={minLength}
					id={id}
					name={name}
					placeholder={placeholder}
					value={value}
					onChange={(event) => onChange(event.target.value)}
					onBlur={onBlur}
					required={required}
					aria-describedby={
						helper === undefined && error === undefined
							? undefined
							: `${id}-help`
					}
				/>
			) : (
				<div
					className={`${styles.control} ${trailingContent === undefined ? "" : styles.withTrailing}`}
				>
					<input
						id={id}
						name={name}
						type={type}
						data-empty={type === "date" && value === "" ? true : undefined}
						autoComplete={autoComplete}
						minLength={minLength}
						maxLength={maxLength}
						min={min}
						max={max}
						step={step}
						placeholder={placeholder}
						value={value}
						onChange={(event) => onChange(event.target.value)}
						onBlur={onBlur}
						required={required}
						aria-describedby={
							helper === undefined && error === undefined
								? undefined
								: `${id}-help`
						}
					/>
					{trailingContent !== undefined && (
						<div className={styles.trailing}>{trailingContent}</div>
					)}
				</div>
			)}
			{characterLimit !== undefined && (
				<p
					className={`${styles.counter} ${value.length > characterLimit ? styles.fieldError : ""}`}
					aria-live="polite"
				>
					{value.length} / {characterLimit}
				</p>
			)}
			{(helper !== undefined || error !== undefined) && (
				<p
					id={`${id}-help`}
					className={
						error === undefined
							? styles.helper
							: `${styles.helper} ${styles.fieldError}`
					}
				>
					{error ?? helper}
				</p>
			)}
		</div>
	</div>
);
