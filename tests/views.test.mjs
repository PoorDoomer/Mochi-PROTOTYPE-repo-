import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { parseHTML } from "linkedom";

test("guest, night theme, returning reader and title screen render real controls", async () => {
  globalThis.location = new URL("https://mochi.test/");
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.window = Object.assign(new EventTarget(), { matchMedia });
  globalThis.history = {
    state: {},
    replaceState(s) {
      this.state = s;
    },
  };
  const values = new Map();
  globalThis.localStorage = {
    getItem: (k) => values.get(k) ?? null,
    setItem: (k, v) => values.set(k, v),
  };
  const result = await build({
    stdin: {
      contents: `
 import {renderToStaticMarkup} from "react-dom/server";
 import {Store} from "./src/core/Store";
 import {Shell} from "./src/components/Shell";
 import {Home} from "./src/features/Home";
 import {Details} from "./src/features/Details";
 import {delivery} from "./src/core/originals";
 export {delivery};
 export function render(details=false){return renderToStaticMarkup(<Store><Shell>{details?<Details onClose={()=>{}} media={delivery}/>:<Home/>}</Shell></Store>)}
 `,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    jsx: "automatic",
    platform: "node",
    format: "cjs",
    packages: "external",
    write: false,
    define: { "import.meta.env.PROD": "false" },
  });
  const module = { exports: {} };
  Function(
    "module",
    "exports",
    "require",
    result.outputFiles[0].text,
  )(module, module.exports, createRequire(import.meta.url));
  const { render, delivery } = module.exports;
  const view = (details = false) =>
    parseHTML("<html><body>" + render(details) + "</body></html>").document;
  const home = view();
  assert.ok(home.querySelector('input[aria-label="Search all media"]'));
  assert.ok(home.querySelector('button[aria-label="Switch to night theme"]'));
  assert.equal(home.querySelectorAll(".home-resume").length, 0);
  assert.match(
    home.querySelector(".spotlight").textContent,
    /The Last Delivery/,
  );
  assert.ok(
    home.querySelector('.spotlight img[src="/assets/mochi-journey.webp"]'),
  );
  assert.ok(
    home.querySelector(
      '.spotlight button[aria-label="Read now The Last Delivery"]',
    ),
  );
  assert.equal(home.querySelectorAll(".story-dots button").length, 3);
  assert.equal(home.querySelectorAll(".format-rail button img").length, 4);
  assert.ok(
    [...home.querySelectorAll(".format-rail button")].some(
      (b) => b.textContent.includes("Manhwa") && b.dataset.format === "manhwa",
    ),
  );
  assert.equal(home.querySelectorAll(".station-nav button").length, 4);
  assert.equal(home.querySelectorAll(".new-shelf .media-card").length, 6);
  assert.ok(home.querySelector(".sidebar[inert]"));
  assert.ok(home.querySelector('.station-nav [aria-current="page"]'));
  values.set(
    "mochi.preferences",
    JSON.stringify({ hero: false, hiddenHome: ["community", "sources"] }),
  );
  const minimal = view();
  assert.equal(minimal.querySelector(".spotlight"), null);
  assert.equal(minimal.querySelector(".postcard"), null);
  assert.ok(
    minimal.querySelector(
      '.new-shelf [aria-label="Read now The Last Delivery"]',
    ),
  );
  values.set("mochi.preferences", JSON.stringify({ theme: "midnight" }));
  values.set(
    "mochi.library",
    JSON.stringify([
      {
        media: delivery,
        shelf: "In progress",
        progress: 35,
        reader: {
          source: "mochi",
          mangaId: "delivery",
          chapterId: "train",
          page: 1,
        },
        addedAt: "2026-01-01",
      },
    ]),
  );
  const returning = view();
  assert.ok(
    returning.querySelector(
      '.spotlight [aria-label="Continue The Last Delivery"]',
    ),
  );
  assert.ok(
    returning.querySelector('.spotlight img[src="/assets/mochi-night.webp"]'),
  );
  assert.match(
    returning.querySelector(".home-resume").textContent,
    /Pick up where you left off/,
  );
  assert.equal(
    returning.querySelectorAll(".home-resume [data-title-id]").length,
    1,
  );
  globalThis.matchMedia = (query) => ({
    matches: query === "(max-width:760px)",
  });
  const phone = view();
  assert.equal(phone.querySelectorAll(".pocket-nav a").length, 5);
  assert.equal(
    phone.querySelector(".pocket-nav a[aria-current]").getAttribute("href"),
    "/",
  );
  assert.equal(phone.querySelectorAll(".format-rail button").length, 4);
  location.pathname = "/title/mochi%3Adelivery";
  const details = view(true);
  assert.ok(details.querySelector("button.title-return"));
  assert.match(details.body.textContent, /The Last Delivery/);
  assert.equal(details.querySelector('[role="dialog"]'), null);
});
