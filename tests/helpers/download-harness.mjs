import { build } from "esbuild";
import path from "node:path";
let serial = 0;
/** Bundle the real queue with only platform I/O replaced; no production hooks. */
export async function queueHarness(
  filename = "src/core/downloads.ts",
  online = false,
) {
  const values = new Map(),
    writes = [];
  const previous = Object.fromEntries(
    ["window", "localStorage", "navigator", "__mochiQueueIO", "fetch"].map(
      (k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)],
    ),
  );
  Object.defineProperties(globalThis, {
    window: { value: new EventTarget(), configurable: true },
    navigator: { value: { onLine: online }, configurable: true },
    localStorage: {
      value: {
        getItem: (k) => values.get(k) || null,
        setItem: (k, v) => {
          values.set(k, v);
          writes.push(v.length);
        },
      },
      configurable: true,
    },
    __mochiQueueIO: {
      value: {
        saved: [],
        saveFile: async (id, blob) =>
          globalThis.__mochiQueueIO.saved.push({ id, blob }),
      },
      configurable: true,
    },
  });
  const bundled = await build({
    entryPoints: [path.resolve(filename)],
    bundle: true,
    write: false,
    format: "esm",
    plugins: [
      {
        name: "queue-io",
        setup(b) {
          b.onResolve(
            { filter: /^(react|\.\/storage|\.\.\/providers\/manga)$/ },
            (args) => ({ path: args.path, namespace: "queue-test" }),
          );
          b.onLoad({ filter: /.*/, namespace: "queue-test" }, (args) => ({
            contents:
              args.path === "react"
                ? "export const useSyncExternalStore=(_,get)=>get();"
                : args.path === "./storage"
                  ? "export const storedBlob=value=>value; export const database=()=>{throw Error('not used')}; export const saveFile=(...args)=>globalThis.__mochiQueueIO.saveFile(...args);"
                  : "export const mangaApi=()=>{throw Error('not used')};export const downloadChapter=()=>{throw Error('not used')};export const readerImageQuality=()=>'auto';",
          }));
        },
      },
    ],
  });
  const queue = await import(
    "data:text/javascript;base64," +
      Buffer.from(bundled.outputFiles[0].text + `\n// ${serial++}`).toString(
        "base64",
      )
  );
  return {
    queue,
    writes,
    values,
    io: globalThis.__mochiQueueIO,
    close() {
      for (const [k, descriptor] of Object.entries(previous)) {
        if (descriptor) Object.defineProperty(globalThis, k, descriptor);
        else delete globalThis[k];
      }
    },
  };
}
