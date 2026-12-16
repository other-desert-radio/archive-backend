const crossIcon = new URL(
	"../../assets/icons/cross.svg?no-inline",
	import.meta.url,
).href;

export const CrossIcon = ({ size }: { size: number }) => (
	<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
		<use href={`${crossIcon}#cross`} />
	</svg>
);
