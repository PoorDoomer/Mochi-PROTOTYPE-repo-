import http from "node:http";
import { readFileSync } from "node:fs";
const manifest = JSON.parse(
  readFileSync(new URL("./manifest.json", import.meta.url)),
);
// Replace this original demonstration catalog with your source adapter.
const media = {
  id: "demo",
  title: "My first source",
  creator: "Your addon",
  description: "Implement source-specific parsing in each resource.",
  tags: [],
};
http
  .createServer((req, res) => {
    const u = new URL(req.url, "http://localhost");
    let data;
    if (u.pathname === "/manifest.json") data = manifest;
    else if (u.pathname === "/search")
      data = {
        items: media.title
          .toLowerCase()
          .includes((u.searchParams.get("q") || "").toLowerCase())
          ? [media]
          : [],
        next: null,
      };
    else if (u.pathname === "/details") data = { media };
    else if (u.pathname === "/chapters")
      data = {
        chapters: [
          {
            id: "chapter-1",
            number: "1",
            title: "Demo",
            language: "en",
            group: "My source",
          },
        ],
        next: null,
      };
    else if (u.pathname === "/pages") data = { pages: [] };
    else {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
    });
    res.end(JSON.stringify(data));
  })
  .listen(7001, "127.0.0.1", () =>
    console.log(
      "Deploy behind public HTTPS, then install /manifest.json. Demo pages are empty until you implement the adapter.",
    ),
  );
