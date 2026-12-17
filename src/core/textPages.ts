// Keep roughly the old 5k page size. Store offsets only, so long books
// do not need a second full copy. Chapter headings always start a page.
export function paginate(text: string) {
  const starts: number[] = [];
  const chapters: { page: number; title: string }[] = [];
  const headings = [
    ...text.matchAll(/^chapter (?:[IVXLCDM]+|\d+)\.?\]?[ \t]*\r?$/gim),
  ];
  let cursor = 0,
    chapter = 0;
  while (cursor < text.length) {
    const heading = headings[chapter];
    if (heading?.index === cursor) {
      chapters.push({
        page: starts.length,
        title: heading[0].trim().replace(/\]$/, ""),
      });
      chapter++;
    }
    starts.push(cursor);
    const boundary = headings[chapter]?.index ?? text.length;
    if (boundary <= cursor + 5000) {
      cursor = boundary;
      continue;
    }
    const slice = text.slice(cursor + 4000, cursor + 5000);
    const paragraph = Math.max(
      slice.lastIndexOf("\n\n"),
      slice.lastIndexOf("\n\r\n"),
    );
    const gap =
      paragraph >= 0
        ? paragraph
        : Math.max(slice.lastIndexOf(" "), slice.lastIndexOf("\n"));
    cursor += gap >= 0 ? 4001 + gap : 5000;
    if (/[\uDC00-\uDFFF]/.test(text[cursor])) cursor--;
    while (cursor < boundary && /[\r\n]/.test(text[cursor])) cursor++;
  }
  return { starts, chapters };
}

// Older readers used fixed blocks of 5,000 UTF-16 code units.
export function pageForOffset(starts: number[], offset: number) {
  let lo = 0,
    hi = starts.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid;
  }
  return lo;
}
