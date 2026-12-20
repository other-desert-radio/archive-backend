import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MixcloudEditPreview } from "../../src/admin-ui/components/shows/onboarding-modal/mixcloud-edit-preview/index.js";

const show = {
	id: 1,
	title: "archive title",
	date: "2026-01-01",
	createdAt: "2026-01-01",
	duration: 60,
	url: "https://example.test/show",
	mixcloud_image_small: "https://example.test/small.jpg",
	mixcloud_image_large: "https://example.test/large.jpg",
	djs: [],
	tags: [],
	tracklist: [],
};
const renderPreview = (alias: string, tags: string[] = []) =>
	renderToStaticMarkup(
		<MixcloudEditPreview
			show={show}
			draft={{ ...show, tags }}
			remote={{
				status: "linked",
				dataChanged: false,
				importId: 2,
				alias,
				tags: [],
			}}
			generatedTitle="a Mixcloud title"
			openingTags={[]}
			tagOptions={[
				{ id: 3, title: "Ambient", color: "#aabbcc", reviewed: true },
			]}
			onBack={() => {}}
			onSaveArchive={async () => {}}
			onSaved={() => {}}
			onArchiveCommitted={() => {}}
		/>,
	);

test("ignores only first-letter title case when comparing the preview", () => {
	for (const title of ["a Mixcloud title", "A Mixcloud title"]) {
		expect(renderPreview(title)).not.toContain("New mixcloud title");
	}
	for (const title of ["A mixcloud title", "another title", ""]) {
		expect(renderPreview(title)).toContain("New mixcloud title");
	}
});

test("renders proposed tags as colored chips and retains empty-tag feedback", () => {
	const markup = renderPreview("A Mixcloud title", ["Ambient", "New tag"]);
	expect(markup).toContain('aria-label="Proposed Mixcloud tags"');
	expect(markup).toContain('style="background-color:#aabbcc">Ambient</li>');
	expect(markup).toContain(">New tag</li>");
	expect(renderPreview("A Mixcloud title")).not.toContain(
		"Proposed Mixcloud tags",
	);
});
