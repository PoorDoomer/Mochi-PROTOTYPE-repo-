import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import {
  buildDomTextMap,
  chapterText,
  findNthQuoteMatch,
  findQuoteMatch,
  plainOffsetAtPoint,
  plainRangeToNodeRanges,
  wordRangeAt,
} from "../src/core/reader/epub-text.ts";

test("chapterText and the DOM projection agree across blocks and inline tags", () => {
  const html =
    "<h1>The Lantern</h1><p>Alpha <b>beta</b> gamma.</p><p>Second <i>paragraph</i>&nbsp;here &mdash; same space.</p>";
  const { document } = parseHTML(
    "<html><body>" + html + "</body></html>",
  );
  const map = buildDomTextMap(document.body);
  assert.equal(
    map.text,
    "The Lantern Alpha beta gamma. Second paragraph here \u2014 same space.",
  );
  assert.equal(map.text, chapterText(html));
  assert.equal(chapterText("<p>Hello&nbsp;<b>world</b></p>"), "Hello world");
});

test("repeated quotes use the saved offset and tolerate case/whitespace changes", () => {
  const text = "One lantern glows. Another lantern glows by the sea.";
  const quote = "lantern glows";
  const first = text.indexOf(quote);
  const second = text.indexOf(quote, first + 1);
  assert.deepEqual(findQuoteMatch(text, quote), {
    start: first,
    end: first + quote.length,
  });
  assert.deepEqual(findQuoteMatch(text, quote, second), {
    start: second,
    end: second + quote.length,
  });
  assert.deepEqual(findQuoteMatch(text, "LANTERN   glows", second - 1), {
    start: second,
    end: second + quote.length,
  });
  assert.deepEqual(findNthQuoteMatch(text, quote, 1), {
    start: second,
    end: second + quote.length,
  });
  assert.equal(findQuoteMatch(text, "missing passage"), null);
});

test("cross-block quotes and TTS character offsets map back to exact text nodes", () => {
  const { document } = parseHTML(
    "<html><body><p>Alpha beta</p><p>gamma delta</p></body></html>",
  );
  const paragraphs = document.querySelectorAll("p");
  const map = buildDomTextMap(document.body);
  assert.equal(map.text, "Alpha beta gamma delta");

  const match = findQuoteMatch(map.text, "beta gamma");
  assert.deepEqual(match, { start: 6, end: 16 });
  const ranges = plainRangeToNodeRanges(map, match.start, match.end);
  assert.equal(ranges.length, 2);
  assert.equal(ranges[0].node, paragraphs[0].firstChild);
  assert.deepEqual(
    { start: ranges[0].start, end: ranges[0].end },
    { start: 6, end: 10 },
  );
  assert.equal(ranges[1].node, paragraphs[1].firstChild);
  assert.deepEqual(
    { start: ranges[1].start, end: ranges[1].end },
    { start: 0, end: 5 },
  );

  // A TTS boundary event reports an index in the plain chapter text; the word
  // must map to the second paragraph rather than drifting into the first.
  const ttsIndex = map.text.indexOf("gamma");
  const word = wordRangeAt(map.text, ttsIndex);
  assert.deepEqual(word, { start: ttsIndex, end: ttsIndex + 5 });
  const ttsRanges = plainRangeToNodeRanges(map, word.start, word.end);
  assert.equal(ttsRanges.length, 1);
  assert.equal(ttsRanges[0].node, paragraphs[1].firstChild);
  assert.deepEqual(
    { start: ttsRanges[0].start, end: ttsRanges[0].end },
    { start: 0, end: 5 },
  );

  // DOM selection points use the same approximation before exact quote lookup.
  const approximate = plainOffsetAtPoint(document.body, paragraphs[1], 0);
  assert.deepEqual(findQuoteMatch(map.text, "gamma delta", approximate), {
    start: map.text.indexOf("gamma delta"),
    end: map.text.length,
  });
});
