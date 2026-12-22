import { cp, mkdir, writeFile, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
await mkdir("public/api-docs", { recursive: true });
for (const name of ["swagger-ui.css", "swagger-ui-bundle.js"])
  await cp("node_modules/swagger-ui-dist/" + name, "public/api-docs/" + name);
await writeFile(
  "public/api-docs/index.html",
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Mochi API · Swagger</title><link rel="stylesheet" href="/api-docs/swagger-ui.css"></head><body><div id="swagger-ui"></div><script src="/api-docs/swagger-ui-bundle.js"></script><script src="/api-docs/init.js"></script></body></html>',
);
await writeFile(
  "public/api-docs/init.js",
  'window.addEventListener("load",()=>SwaggerUIBundle({url:"/api/openapi.json",dom_id:"#swagger-ui",deepLinking:true,validatorUrl:null,persistAuthorization:false}));',
);
const manifest = {
  id: "org.example.open-cinema",
  version: "1.0.0",
  name: "My Open Cinema",
  types: ["movie"],
  resources: ["catalog", "meta", "stream"],
  catalogs: [
    {
      id: "favorites",
      type: "movie",
      name: "Favorites",
      extra: [{ name: "search" }],
    },
  ],
};
const starter = {
  "package.json": JSON.stringify(
    {
      name: "mochi-addon-starter",
      version: "1.0.0",
      type: "module",
      license: "MIT",
      scripts: { start: "node index.mjs" },
    },
    null,
    2,
  ),
  "manifest.json": JSON.stringify(manifest, null, 2),
  "index.mjs": `import http from 'node:http';\nimport {readFileSync} from 'node:fs';\nconst manifest=JSON.parse(readFileSync(new URL('./manifest.json',import.meta.url)));\nconst meta={id:'tt1254207',type:'movie',name:'Big Buck Bunny',description:'Blender Foundation · CC BY 3.0',website:'https://peach.blender.org/'};\nhttp.createServer((req,res)=>{\n const url=new URL(req.url,'http://127.0.0.1');\n let data;\n if(url.pathname==='/manifest.json')data=manifest;\n else if(url.pathname.startsWith('/catalog/movie/favorites')){const extra=url.pathname.split('/')[4]?.replace(/\\.json$/,'')||'';const q=new URLSearchParams(extra).get('search')||'';data={metas:meta.name.toLowerCase().includes(q.toLowerCase())?[meta]:[]};}\n else if(url.pathname==='/meta/movie/tt1254207.json')data={meta};\n else if(url.pathname==='/stream/movie/tt1254207.json')data={streams:[{name:'Open film',url:'https://archive.org/download/BigBuckBunny_328/BigBuckBunny_512kb.mp4'}]};\n else{res.writeHead(404);res.end('{}');return;}\n res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'});res.end(JSON.stringify(data));\n}).listen(7000,'127.0.0.1',()=>console.log('Addon: http://127.0.0.1:7000/manifest.json — put it behind public HTTPS to install in Mochi'));\n`,
  "README.md":
    "# Mochi addon starter\n\nNode 24+. Run npm start. Change manifest.json and resource handlers. Deploy behind public HTTPS, then install its /manifest.json URL in Mochi. Canonical IMDb IDs let other addons supply streams and discussions for the same film. No dependencies, secret credentials or arbitrary plugin execution. App code MIT; the example film is CC BY 3.0, Blender Foundation.\n",
  LICENSE: await readFile("LICENSE", "utf8"),
};
await writeFile(
  "public/addon-starter.zip",
  zipSync(
    Object.fromEntries(
      Object.entries(starter).map(([name, value]) => [name, strToU8(value)]),
    ),
    { level: 9 },
  ),
);
const mangaSdk = {};
for (const file of [
  "manifest.json",
  "index.mjs",
  "validate.mjs",
  "package.json",
  "README.md",
])
  mangaSdk[file] = new Uint8Array(await readFile("sdk/manga-addon/" + file));
mangaSdk["validate.mjs"] = strToU8(
  new TextDecoder()
    .decode(mangaSdk["validate.mjs"])
    .replace("../../server/manga-addons.mjs", "./validator.mjs"),
);
mangaSdk["validator.mjs"] = new Uint8Array(
  await readFile("server/manga-addons.mjs"),
);
mangaSdk["security.mjs"] = new Uint8Array(
  await readFile("server/security.mjs"),
);
mangaSdk["LICENSE"] = new Uint8Array(await readFile("LICENSE"));
await writeFile("public/manga-addon-sdk.zip", zipSync(mangaSdk, { level: 9 }));
const source = {};
const skip = new Set([
  "node_modules",
  ".git",
  "dist",
  "releases",
  ".wrangler",
  ".sites-runtime",
  ".mochi",
  "test-results",
  "player-results",
  "media-results",
  "experience-results",
  "storage-results",
  "player-generated",
  ".player-bench",
  "playwright-report",
  "audit-reports",
  ".openai",
  ".gradle",
  "build",
  "Pods",
  "DerivedData",
  "MochiStreamCore.xcframework",
  ".idea",
  ".vscode",
  ".swiftpm",
  ".DS_Store",
]);
async function collect(dir = "") {
  for (const entry of await readdir(dir || ".", { withFileTypes: true })) {
    const sensitiveName =
      /^(?:identity-desu|data|backups?|\.ssh|\.aws|\.gnupg)$/i.test(entry.name) ||
      /^(?:local|key|signing)\.properties$|^\.(?:npmrc|netrc)|^google-services\.json$|^GoogleService-Info\.plist$|\.(?:jks|keystore|p12|pfx|pem|key|crt|p8|mobileprovision|apk|aab|ipa|dmg|exe|sqlite|sqlite-shm|sqlite-wal|db|zip|gpg|bak)$/i.test(entry.name) ||
      /^(?:integration-key|owner-setup\.txt|identity-secret)$/i.test(entry.name) ||
      /^(?:id_rsa|id_dsa|id_ecdsa|id_ed25519)(?:\.pub)?$/i.test(entry.name) ||
      /\.mochi-backup$/i.test(entry.name);
    if (
      skip.has(entry.name) ||
      sensitiveName ||
      entry.name.startsWith(".env") ||
      entry.name === "mochi-source.zip" ||
      entry.name.endsWith(".log") ||
      (!dir && entry.name.endsWith(".png"))
    )
      continue;
    if (entry.isSymbolicLink())
      throw Error("Refusing to package symlink: " + path.posix.join(dir, entry.name));
    const name = path.posix.join(dir, entry.name);
    if (
      name.startsWith("desktop/server") ||
      name.startsWith("desktop/shared") ||
      name.startsWith("desktop/drizzle") ||
      name.startsWith("desktop/dist") ||
      name.startsWith("desktop/native") ||
      name.startsWith("desktop/vendor") ||
      name.startsWith("android/app/src/main/jniLibs") ||
      name.startsWith("public/api-docs") ||
      name.startsWith("android/app/src/main/assets/public") ||
      name.startsWith("ios/App/App/public")
    )
      continue;
    if (entry.isDirectory()) await collect(name);
    else if (entry.isFile())
      source[name] = new Uint8Array(await readFile(name));
  }
}
await collect();
// Hosting identity is not needed for an independent local build.
source[".openai/hosting.json"] = strToU8(
  JSON.stringify({ project_id: null, d1: "DB", r2: null }),
);
await writeFile("public/mochi-source.zip", zipSync(source, { level: 6 }));
console.log(
  "Prepared Swagger, addon starter and portable MIT source download.",
);
