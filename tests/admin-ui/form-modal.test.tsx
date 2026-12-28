import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
	FormModal,
	LabeledFormControl,
	SearchableMultiSelect,
	TagsInput,
} from "../../src/admin-ui/components/shared/modal/index.js";
import { ShowFormModal } from "../../src/admin-ui/components/shows/onboarding-modal/show-form-modal/index.js";

const defaults = {
	isOpen: true,
	title: "Form",
	onClose: () => undefined,
	onSubmit: async () => undefined,
	cancelLabel: "Cancel",
};
test("ordinary forms retain Submit, Cancel, Close, and no navigation", () => {
	const markup = renderToStaticMarkup(
		<FormModal {...defaults}>
			<input aria-label="title" />
		</FormModal>,
	);
	expect(markup).toContain('role="dialog"');
	expect(markup).toContain('aria-label="Close"');
	expect(markup).toContain(">Cancel</button>");
	expect(markup).toContain(">Submit</button>");
	expect(markup).not.toContain('aria-label="Next Show"');
});
test("unchanged submission is opt-in and still respects other submission locks", () => {
	for (const props of [
		{},
		{ allowUnchangedSubmit: true },
		{ allowUnchangedSubmit: true, isSubmitDisabled: true },
		{ hasUnsavedChanges: true },
	]) {
		const markup = renderToStaticMarkup(
			<FormModal {...defaults} {...props}>
				<input aria-label="title" />
			</FormModal>,
		);
		const submit = markup.match(/<button\b[^>]*type="submit"[^>]*>/)?.[0];
		expect(submit).toBeDefined();
		expect(submit?.includes('disabled=""')).toBe(
			props.isSubmitDisabled === true ||
				(!props.hasUnsavedChanges && !props.allowUnchangedSubmit),
		);
	}
});
test("header content and guarded optional actions render inside the dialog", () => {
	const markup = renderToStaticMarkup(
		<FormModal
			{...defaults}
			headerContent={<span>29 remaining</span>}
			secondaryAction={{
				label: "Skip",
				onClick: () => undefined,
				disabled: true,
			}}
			navigationAction={{
				label: "Next Show",
				onClick: () => undefined,
				disabled: true,
			}}
		>
			<input aria-label="title" />
		</FormModal>,
	);
	expect(markup).toContain("29 remaining");
	expect(markup).toContain(
		'aria-label="Next Show" data-modal-dismiss="true" disabled=""',
	);
	expect(markup).toMatch(/disabled="">Skip<\/button>/);
	expect(markup).not.toContain(">Cancel</button>");
});
test("DJ and tag helpers describe their controls while preserving built-in tag guidance", () => {
	const markup = renderToStaticMarkup(
		<>
			<SearchableMultiSelect
				id="djs"
				label="DJs"
				options={[{ id: 1, label: "DJ", searchText: "DJ" }]}
				selectedIds={[]}
				onChange={() => undefined}
				helper="Unmatched DJs"
			/>
			<TagsInput
				id="tags"
				value={{ tags: [], draft: "" }}
				options={[]}
				onChange={() => undefined}
				helper="Unresolved keys"
			/>
		</>,
	);
	expect(markup).toContain('aria-describedby="djs-help"');
	expect(markup).toContain('id="djs-help"');
	expect(markup).toContain('aria-describedby="tags-extra-help"');
	expect(markup).toContain('id="tags-extra-help"');
	expect(markup).not.toContain("Type to search.");
});

test("Disconnected new shows hide upload fields and retain disabled submission", () => {
	const markup = renderToStaticMarkup(
		<ShowFormModal
			title="Upload Show"
			idPrefix="show"
			djs={[]}
			isDJsLoading={false}
			onRetryDJs={() => undefined}
			onClose={() => undefined}
			onUploaded={() => undefined}
			initialValues={{
				title: "",
				date: "",
				duration: "",
				mixcloud_image_small: "",
				mixcloud_image_large: "",
				tags: [],
				tagDraft: "",
				url: "",
				selected: [],
			}}
		/>,
	);
	expect(markup).not.toContain("sign into mixcloud to upload");
	expect(markup).not.toContain('id="show-title"');
	expect(markup).not.toContain("existing show");
	expect(markup).not.toContain("Show mode");
	expect(markup.match(/<button\b[^>]*type="submit"[^>]*>/)?.[0]).toContain(
		"disabled",
	);
	expect(markup).toContain('aria-label="Close"');
	expect(markup).toContain(">Cancel</button>");
});

test("hidden form actions retain Close but omit Save and Cancel", () => {
	const markup = renderToStaticMarkup(
		<FormModal {...defaults} hideActions submitLabel="Save">
			<input aria-label="title" />
		</FormModal>,
	);
	expect(markup).toContain('aria-label="Close"');
	expect(markup).not.toContain('type="submit"');
	expect(markup).not.toContain(">Cancel</button>");
});

test("description counter supports over-limit text and footer validation", () => {
	for (const length of [1000, 1001]) {
		const markup = renderToStaticMarkup(
			<LabeledFormControl
				id="description"
				name="description"
				label="description"
				value={"a".repeat(length)}
				onChange={() => undefined}
				textarea
				characterLimit={1000}
			/>,
		);
		expect(markup).toContain(`${length} / 1000`);
		expect(markup).not.toContain("maxLength");
	}
	const markup = renderToStaticMarkup(
		<FormModal
			{...defaults}
			validationError="The description is too long."
			isSubmitDisabled
		>
			<input />
		</FormModal>,
	);
	expect(markup).toContain('role="alert">The description is too long.');
	expect(markup.indexOf("The description is too long.")).toBeLessThan(
		markup.indexOf('type="submit"'),
	);
});
