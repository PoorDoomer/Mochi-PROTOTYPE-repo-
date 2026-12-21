import assert from "node:assert/strict";
import { test } from "node:test";
import { recommendations } from "../src/core/discovery.ts";
import { discussionWork } from "../shared/media-identity.ts";
import {
  MOOD_LENSES,
  cosine,
  entrySignal,
  moodScore,
  vibeVector,
} from "../src/core/taste-engine.ts";

const media = (id, extra = {}) => ({
  id,
  title: id,
  creator: "Studio " + id,
  kind: "manga",
  source: "demo",
  tags: [],
  cover: "/assets/test.jpg",
  description: "A carefully written description with enough words to feel real.",
  total: 100,
  unit: "%",
  mangaSource: "reader",
  sourceId: id,
  ...extra,
});
const entry = (m, extra = {}) => ({
  media: m,
  progress: 0,
  shelf: "Planned",
  favorite: false,
  addedAt: "2026-01-01T00:00:00Z",
  ...extra,
});

test("mood lenses work from zero user history and tag the reason", () => {
  assert.ok(MOOD_LENSES.length >= 6);
  const pool = [
    media("CozyTea", { tags: ["Cozy", "Slice of life"], description: "A gentle healing cafe story with found family and warm tea." }),
    media("Battle", { tags: ["Action", "War"], description: "A brutal high-stakes battle tournament." }),
    media("QuietGarden", { tags: ["Cozy", "Garden"], description: "A quiet garden and everyday friendship." }),
  ];
  const quiet = recommendations(pool, [], "seed", "", { mood: "quiet" });
  assert.match(quiet[0].media.id, /CozyTea|QuietGarden/);
  assert.match(quiet[0].reason, /Mood · Quiet & healing/);
  const battle = recommendations(pool, [], "seed", "", { mood: "thrill" });
  assert.equal(battle[0].media.id, "Battle");
  assert.ok(
    moodScore(vibeVector(pool[0]), "quiet") >
      moodScore(vibeVector(pool[1]), "quiet"),
  );
});

test("low ratings and On hold titles repel similar picks instead of boosting them", () => {
  const disliked = media("DislikedHorror", {
    tags: ["Horror", "Gore"],
    description: "A brutal dark horror survival story.",
  });
  const cozy = media("LovedCozy", {
    tags: ["Cozy", "Healing"],
    description: "A warm gentle healing story about friendship.",
  });
  const pool = [
    media("MoreHorror", {
      tags: ["Horror", "Gore"],
      description: "A brutal dark horror survival story.",
      kind: "movie",
    }),
    media("MoreCozy", {
      tags: ["Cozy", "Healing"],
      description: "A warm gentle healing story about friendship.",
      kind: "book",
    }),
  ];
  const ranked = recommendations(
    pool,
    [
      entry(disliked, { rating: 1, shelf: "On hold", progress: 2 }),
      entry(cozy, { rating: 5, favorite: true, shelf: "Completed", progress: 100 }),
    ],
    "seed",
  );
  assert.equal(ranked[0].media.id, "MoreCozy");
  assert.ok(entrySignal(entry(disliked, { rating: 1, shelf: "On hold" })) < 0);
  assert.ok(entrySignal(entry(cozy, { rating: 5, favorite: true })) > 4);
});

test("rare shared tags outweigh generic tags and liked creators surface", () => {
  const liked = media("Liked", { tags: ["Action", "Time loop"], creator: "Auteur" });
  const pool = [
    media("CommonAction", { tags: ["Action", "Drama"] }),
    media("RareLoop", { tags: ["Time loop", "Action"] }),
    media("Other", { tags: ["Romance"] }),
    media("Generic1", { tags: ["Action"] }),
    media("Generic2", { tags: ["Action"] }),
  ];
  const ranked = recommendations(pool, [entry(liked, { rating: 5 })], "seed");
  assert.equal(ranked[0].media.id, "RareLoop");
  const creator = recommendations(
    [media("FromAuteur", { creator: "Auteur", tags: [] }), media("Nobody", { tags: [] })],
    [entry(liked, { rating: 5 })],
    "seed",
  );
  assert.equal(creator[0].media.id, "FromAuteur");
  assert.match(creator[0].reason, /More from Auteur/);
});

test("More like this, Not for me and quality prior steer the shelf", () => {
  const seedMedia = media("CozySeed", {
    tags: ["Cozy", "Fantasy"],
    description: "A gentle cozy fantasy in a magical garden.",
  });
  const pool = [
    media("Similar", {
      tags: ["Cozy", "Fantasy"],
      description: "A gentle cozy fantasy in a magical garden.",
    }),
    media("Mismatch", {
      tags: ["Gore", "War"],
      description: "A brutal war horror story.",
    }),
    media("Rated", {
      tags: ["Gore", "War"],
      description: "A brutal war horror story.",
      score: "9.4",
    }),
    media("Rejected", {
      tags: ["Cozy", "Fantasy"],
      description: "A gentle cozy fantasy in a magical garden.",
    }),
  ];
  const seeded = recommendations(pool, [], "seed", "", { seedMedia });
  assert.equal(seeded[0].media.id, "Similar");
  assert.match(seeded[0].reason, /More like CozySeed/);
  const filtered = recommendations(pool, [], "seed", "", {
    rejected: [discussionWork(seeded[0].media)],
  });
  assert.ok(!filtered.some((pick) => pick.media.id === "Similar"));
  const rated = recommendations(
    [media("Unrated", { tags: ["Action"] }), media("Great", { tags: ["Action"], score: "9.4" })],
    [],
    "seed",
  );
  assert.equal(rated[0].media.id, "Great");
  assert.match(rated[0].reason, /Critically loved/);
});

test("MMR and 70/20/10 lanes add format variety and wildcard picks", () => {
  const pool = Array.from({ length: 16 }, (_, i) =>
    media("Cozy" + i, {
      kind: i % 3 === 0 ? "book" : "manga",
      tags: i < 14 ? ["Cozy", "Fantasy"] : ["Sci-fi", "Space"],
      description:
        i < 14
          ? "A gentle cozy fantasy garden story."
          : "A strange speculative space mystery.",
      score: i < 14 ? "8.8" : "8.6",
    }),
  );
  const ranked = recommendations(pool, [], "seed");
  assert.equal(ranked.length, pool.length);
  assert.ok(ranked.some((pick) => /Cross-format pick/.test(pick.reason)));
  assert.ok(ranked.some((pick) => /Wildcard gem/.test(pick.reason)));
  const diverse = ranked
    .slice(0, 6)
    .filter((pick) => pick.media.kind === "book").length;
  assert.ok(diverse >= 1, "first page includes multiple formats");
});

test("vibe vectors are deterministic and bounded", () => {
  const a = media("A", { tags: ["Fantasy", "Cozy"] });
  const b = media("B", { tags: ["Cozy", "Fantasy"] });
  assert.ok(cosine(vibeVector(a), vibeVector(b)) > 0.99);
  assert.ok(vibeVector(a).every((value) => value >= 0 && value <= 1));
});
