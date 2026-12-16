import {
	type CSSProperties,
	type FormEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import { useDialogFocus } from "../dialog-focus/index.js";
import { MessageModal } from "../message-modal/index.js";
import { useModalScrollLock } from "../scroll-lock/index.js";
import styles from "./form-modal.module.css";

type ModalAction = {
	label: string;
	iconSrc?: string;
	onClick: () => void;
	disabled?: boolean;
};

type HeaderContentRenderer = (state: { isSubmitting: boolean }) => ReactNode;

const renderHeaderContent = (
	renderer: HeaderContentRenderer,
	state: { isSubmitting: boolean },
): ReactNode => {
	return renderer(state);
};

type FormModalProps = {
	isOpen: boolean;
	panelWidth?: number;
	/** Keep the panel bounds stable as multi-value fields wrap. */
	fillAvailableHeight?: boolean;
	isCovered?: boolean;
	hasUnsavedChanges?: boolean;
	allowUnchangedSubmit?: boolean;
	title: string;
	subtitle?: string;
	subheading?: ReactNode;
	titleSuffix?: ReactNode;
	headerAction?: ModalAction | undefined;
	onClose: () => void;
	onSubmit: () => Promise<void>;
	submitLabel?: string;
	alternateSubmit?: { label: string; onSubmit: () => Promise<void> };
	submittingLabel?: string;
	cancelLabel: string;
	actionHelper?: string;
	headerContent?: ReactNode | HeaderContentRenderer;
	navigationAction?: ModalAction;
	previousNavigationAction?: ModalAction;
	secondaryAction?: ModalAction;
	/** Replaces automatic closure after a successful submit; owns any follow-up errors. */
	onSubmitted?: () => void;
	isSubmitDisabled?: boolean;
	hideActions?: boolean;
	children: ReactNode;
};
/** Provides the common accessible shell and submission lifecycle for forms. */
export const FormModal = ({
	isOpen,
	panelWidth,
	fillAvailableHeight = false,
	isCovered = false,
	hasUnsavedChanges = false,
	allowUnchangedSubmit = false,
	title,
	subtitle,
	subheading,
	titleSuffix,
	headerAction,
	onClose,
	onSubmit,
	submitLabel = "Submit",
	alternateSubmit,
	submittingLabel = "Submitting…",
	cancelLabel,
	actionHelper,
	headerContent,
	navigationAction,
	previousNavigationAction,
	secondaryAction,
	onSubmitted,
	isSubmitDisabled = false,
	hideActions = false,
	children,
}: FormModalProps) => {
	const titleId = useId();
	useModalScrollLock(isOpen);
	const panelRef = useRef<HTMLDivElement>(null);
	const [isConfirming, setIsConfirming] = useState(false);
	const dismissalOpenerRef = useRef<HTMLElement | undefined>(undefined);
	const [error, setError] = useState<string>();
	const [isSubmitting, setIsSubmitting] = useState(false);
	const pendingActionRef = useRef<(() => void) | undefined>(undefined);
	const submittingRef = useRef(false);
	const requestAction = useCallback(
		(action: () => void) => {
			if (submittingRef.current || isCovered || isConfirming) return;
			if (!hasUnsavedChanges) {
				action();
				return;
			}
			pendingActionRef.current = action;
			dismissalOpenerRef.current =
				document.activeElement instanceof HTMLElement
					? document.activeElement
					: undefined;
			setIsConfirming(true);
		},
		[isCovered, isConfirming, hasUnsavedChanges],
	);
	const dismiss = useCallback(
		() => requestAction(onClose),
		[requestAction, onClose],
	);
	const keepEditing = () => {
		pendingActionRef.current = undefined;
		setIsConfirming(false);
		window.setTimeout(() => {
			const opener = dismissalOpenerRef.current;
			if (opener?.isConnected && panelRef.current?.contains(opener))
				opener.focus();
			else panelRef.current?.focus();
		});
	};
	useEffect(() => {
		setIsConfirming(false);
		if (!isOpen) return;
		setError(undefined);
		setIsSubmitting(false);
	}, [isOpen]);
	useDialogFocus({
		panelRef,
		isOpen,
		isCovered: isCovered || isConfirming,
		onEscape: isSubmitting ? undefined : dismiss,
	});
	if (!isOpen) return null;
	const isUnchangedSubmitDisabled = !hasUnsavedChanges && !allowUnchangedSubmit;
	const submit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const submitter =
			event.nativeEvent instanceof SubmitEvent
				? event.nativeEvent.submitter
				: null;
		const alternative = submitter?.hasAttribute("data-alternate-submit")
			? alternateSubmit
			: undefined;
		if (
			isCovered ||
			isConfirming ||
			submittingRef.current ||
			(alternative === undefined && isSubmitDisabled) ||
			hideActions ||
			isUnchangedSubmitDisabled
		)
			return;
		setError(undefined);
		submittingRef.current = true;
		setIsSubmitting(true);
		try {
			await (alternative?.onSubmit ?? onSubmit)();
		} catch (submissionError) {
			setError(
				submissionError instanceof Error
					? submissionError.message
					: `${title} could not be created.`,
			);
			return;
		} finally {
			submittingRef.current = false;
			setIsSubmitting(false);
		}
		// Mutation errors belong above; committed-success follow-up belongs to the caller.
		(onSubmitted ?? onClose)();
	};
	return (
		<>
			<div
				className={styles.overlay}
				inert={isCovered || isConfirming || undefined}
				aria-hidden={isCovered || isConfirming || undefined}
			>
				<button
					type="button"
					className={styles.backdrop}
					tabIndex={-1}
					aria-label="Cancel form"
					data-modal-dismiss
					disabled={isSubmitting || isCovered || isConfirming}
					onClick={dismiss}
				/>
				<div
					ref={panelRef}
					tabIndex={-1}
					style={
						panelWidth === undefined
							? undefined
							: ({ "--form-modal-width": `${panelWidth}px` } as CSSProperties)
					}
					className={`${styles.frame} ${navigationAction === undefined ? "" : styles.withNavigation}`}
					role="dialog"
					aria-modal="true"
					aria-hidden={isCovered || isConfirming || undefined}
					aria-labelledby={titleId}
					inert={isCovered || isConfirming || undefined}
				>
					<div
						className={`${styles.panel} ${fillAvailableHeight ? styles.stableHeight : ""}`}
					>
						<div className={styles.header}>
							<h2 id={titleId}>
								{title}
								{titleSuffix}
							</h2>
							<div className={styles.headerActions}>
								{typeof headerContent === "function"
									? renderHeaderContent(headerContent, { isSubmitting })
									: headerContent}
								{headerAction !== undefined && (
									<button
										type="button"
										className={`${styles.cancel} ${styles.headerAction} ${headerAction.iconSrc ? styles.iconAction : ""}`}
										aria-label={headerAction.label}
										disabled={
											headerAction.disabled || isSubmitting || isCovered
										}
										onClick={() => requestAction(headerAction.onClick)}
									>
										<span
											className={
												headerAction.iconSrc ? styles.actionLabel : undefined
											}
										>
											{headerAction.label}
										</span>
										{headerAction.iconSrc && (
											<svg
												className={styles.actionIcon}
												width="24"
												height="24"
												viewBox="0 0 24 24"
												aria-hidden="true"
											>
												<use href={headerAction.iconSrc} />
											</svg>
										)}
									</button>
								)}
								<button
									type="button"
									className={styles.close}
									aria-label="Close"
									data-modal-dismiss
									onClick={dismiss}
									disabled={isSubmitting || isCovered}
								>
									<svg
										width="24"
										height="24"
										viewBox="0 0 24 24"
										aria-hidden="true"
									>
										<path d="M5 5 19 19M19 5 5 19" />
									</svg>
								</button>
							</div>
						</div>
						{subtitle !== undefined && (
							<p className={styles.subtitle}>{subtitle}</p>
						)}
						<form onSubmit={submit}>
							{subheading !== undefined && (
								<fieldset
									className={styles.subheading}
									disabled={isSubmitting || isCovered}
								>
									{subheading}
								</fieldset>
							)}
							<fieldset
								disabled={isSubmitting || isCovered}
								className={styles.form}
							>
								{children}
							</fieldset>
							{error !== undefined && (
								<p className={styles.error} role="alert">
									{error}
								</p>
							)}
							{actionHelper !== undefined && (
								<p className={styles.actionHelper}>{actionHelper}</p>
							)}
							{!hideActions && (
								<>
									<button
										type="submit"
										className={styles.submit}
										disabled={
											isSubmitting ||
											isCovered ||
											isSubmitDisabled ||
											isUnchangedSubmitDisabled
										}
									>
										{isSubmitting ? submittingLabel : submitLabel}
									</button>
									{alternateSubmit && (
										<button
											type="submit"
											data-alternate-submit
											className={styles.cancel}
											disabled={
												isSubmitting || isCovered || isUnchangedSubmitDisabled
											}
										>
											{alternateSubmit.label}
										</button>
									)}
									<button
										type="button"
										className={`${styles.cancel} ${secondaryAction === undefined ? "" : styles.secondary}`}
										data-modal-dismiss
										onClick={() =>
											requestAction(secondaryAction?.onClick ?? onClose)
										}
										disabled={
											isSubmitting || isCovered || secondaryAction?.disabled
										}
									>
										{secondaryAction?.label ?? cancelLabel}
									</button>{" "}
								</>
							)}
						</form>
					</div>
					{previousNavigationAction !== undefined && (
						<button
							type="button"
							className={`${styles.navigation} ${styles.previousNavigation}`}
							aria-label={previousNavigationAction.label}
							data-modal-dismiss
							disabled={
								isSubmitting || isCovered || previousNavigationAction.disabled
							}
							onClick={() => requestAction(previousNavigationAction.onClick)}
						>
							<svg
								width="24"
								height="24"
								viewBox="0 0 24 24"
								aria-hidden="true"
							>
								<path d="M4 12h16M13 5l7 7-7 7" />
							</svg>
						</button>
					)}
					{navigationAction !== undefined && (
						<button
							type="button"
							className={styles.navigation}
							aria-label={navigationAction.label}
							data-modal-dismiss
							disabled={isSubmitting || isCovered || navigationAction.disabled}
							onClick={() => requestAction(navigationAction.onClick)}
						>
							<svg
								width="24"
								height="24"
								viewBox="0 0 24 24"
								aria-hidden="true"
							>
								<path d="M4 12h16M13 5l7 7-7 7" />
							</svg>
						</button>
					)}
				</div>
			</div>
			{isConfirming && (
				<MessageModal
					title="Discard unsaved changes?"
					message={
						pendingActionRef.current === onClose
							? "Your changes will be lost if you close this form."
							: "Your changes will be lost if you continue."
					}
					primaryAction={{
						label: "Discard changes",
						onClick: () => {
							const action = pendingActionRef.current;
							pendingActionRef.current = undefined;
							setIsConfirming(false);
							action?.();
							window.setTimeout(() => panelRef.current?.focus());
						},
					}}
					secondaryAction={{ label: "Keep editing", onClick: keepEditing }}
					onDismiss={keepEditing}
					initialFocus="secondary"
					role="alertdialog"
				/>
			)}
		</>
	);
};
