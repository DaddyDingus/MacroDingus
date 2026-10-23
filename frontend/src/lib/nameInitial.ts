const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// Keep emoji, combining marks and joined glyphs intact in account avatars.
export function nameInitial(name: string): string {
  return segments.segment(name.trim())[Symbol.iterator]().next().value?.segment.toLocaleUpperCase() || "?";
}
