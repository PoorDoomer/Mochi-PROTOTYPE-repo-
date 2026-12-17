# Mochi Manga Addon SDK v1

Run `npm run validate`, then `npm start`. Deploy behind public HTTPS and install `/manifest.json` in Mochi → Library tools. This is a source adapter template: implement pages before advertising a readable source.

Resources: `/search?q=&offset=` → `{items:[{id,title,cover,description,creator,tags}],next:number|null}`; `/details?id=` → `{media:{id,title,...}}`; `/chapters?id=&language=&offset=` → `{chapters:[{id,number,title,language,group,volume?}],next:number|null}`; `/pages?id=&quality=saver|original` → `{pages:[{index,url}]}`.

Preserve source IDs and order chapter numbers ascending. Pages must use declared exact HTTPS `imageHosts` and path prefixes. No arbitrary JavaScript runs inside Mochi. All resources are size-limited, redirects are rejected, and private addresses are prohibited. Change semantic version when updating; schemaVersion remains 1 unless the protocol changes. Updates require explicit user selection in Library tools. Never include site passwords in a manifest.

For a Tachiyomi/Mihon port, implement its Source contract over HTTP. Android APKs cannot run in a browser. Respect the upstream source implementation’s license; these independently implemented adapters do not relicense GPL code. See Mochi’s developer guide and source references.
