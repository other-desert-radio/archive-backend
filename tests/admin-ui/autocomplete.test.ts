import { expect, test } from "bun:test";
import {
	findAutocompleteMatches,
	getAutocompleteCompletion,
} from "../../src/admin-ui/components/shared/modal/autocomplete/index.js";

test("search metadata matches aliases while labels control ranking and completion", () => {
	const options = [
		{ label: "Zulu", searchText: "Hidden Alias 42" },
		{ label: "Hidden Artist", searchText: "" },
	];
	const matches = findAutocompleteMatches(
		"HIDDEN",
		options,
		(option) => option.label,
		(option) => `${option.label} ${option.searchText}`,
	);
	expect(matches).toEqual([options[1], options[0]]);
	expect(getAutocompleteCompletion("HIDDEN", matches[0]?.label)).toBe(
		" Artist",
	);
	expect(
		getAutocompleteCompletion("HIDDEN", matches[1]?.label),
	).toBeUndefined();
	expect(
		findAutocompleteMatches(
			"42",
			options,
			(option) => option.label,
			(option) => option.searchText,
		),
	).toEqual([options[0]]);
	expect(
		findAutocompleteMatches("hidden", options, (option) => option.label),
	).toEqual([options[1]]);
});
