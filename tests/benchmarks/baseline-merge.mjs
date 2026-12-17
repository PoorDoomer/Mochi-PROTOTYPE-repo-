// Frozen benchmark-only reference from 042e10437fa1680a3df09567f3c2572fb54a7bcd.
// Never imported by the application; retained so source-ZIP users can reproduce comparisons.
const stamp = (e) =>
  e.updatedAt || e.addedAt || e.createdAt || e.startedAt || "";
function mergeSnapshots(local, remote, prefer = "local") {
  const deleted = { ...remote.workspace.deleted, ...local.workspace.deleted };
  for (const [k, v] of Object.entries(remote.workspace.deleted))
    if (v > (deleted[k] || "")) deleted[k] = v;
  const merge = (a, b, id, date) => {
    const map = new Map(a.map((x) => [id(x), x]));
    for (const x of b) {
      const old = map.get(id(x));
      if (!old || date(x) > date(old)) map.set(id(x), x);
    }
    return [...map.values()];
  };
  const entries = merge(remote.entries, local.entries, (e) => e.media.id, stamp)
    .map((e) => ({ ...e }))
    .filter((e) => !deleted[e.media.id] || stamp(e) > deleted[e.media.id]);
  for (const e of entries) {
    const l = local.entries.find((x) => x.media.id === e.media.id),
      r = remote.entries.find((x) => x.media.id === e.media.id);
    if (
      l &&
      r &&
      JSON.stringify(l.position || l.reader) !==
        JSON.stringify(r.position || r.reader)
    ) {
      const x = prefer === "local" ? l : r;
      e.position = x.position;
      e.reader = x.reader;
      e.progress = x.progress;
      e.shelf = x.shelf;
    }
  }
  return {
    ...local,
    entries,
    workspace: {
      ...remote.workspace,
      ...local.workspace,
      deleted,
      collections: [
        .../* @__PURE__ */ new Set([
          ...remote.workspace.collections,
          ...local.workspace.collections,
        ]),
      ],
      annotations: merge(
        remote.workspace.annotations,
        local.workspace.annotations,
        (a) => a.id,
        stamp,
      ).filter(
        (a) =>
          !deleted["annotation:" + a.id] ||
          stamp(a) > deleted["annotation:" + a.id],
      ),
      history: merge(
        remote.workspace.history,
        local.workspace.history,
        (h) => h.id,
        stamp,
      ).slice(-2e3),
      editionLinks: {
        ...remote.workspace.editionLinks,
        ...local.workspace.editionLinks,
      },
    },
    exportedAt: /* @__PURE__ */ new Date().toISOString(),
  };
}
export { mergeSnapshots };
