import type { DownloadTask } from "./downloads";
type Stored = (id: string) => Promise<Blob | undefined>;

// Check the actual manifest and each page, even if the library says "offline".
// Bound memory on WebKit, where reading a stored page can materialize its bytes.
export async function offlineIssue(
  task: DownloadTask,
  read: Stored,
): Promise<string | null> {
  if (!task.chapter || !task.source) {
    const blob = await read(task.media.id);
    return !blob?.size || (task.done && blob.size !== task.done)
      ? "File missing or incomplete"
      : null;
  }
  const key = "manga:" + task.source + ":" + task.chapter + ":download";
  const data = await read(key);
  if (!data || data.size > 4 * 1024 * 1024) return "Missing chapter index";
  let info;
  try {
    info = JSON.parse(await data.text());
  } catch {
    return "Unreadable chapter index";
  }
  if (
    !Array.isArray(info?.pages) ||
    info.pages.length === 0 ||
    info.pages.length > 300 ||
    (task.total && info.pages.length !== task.total) ||
    (info.mediaId && info.mediaId !== task.media.id)
  )
    return "Chapter does not match";
  let bytes = 0;
  for (let i = 0; i < info.pages.length; i++) {
    const page = await read(key + ":" + i);
    if (!page?.size || !page.type.startsWith("image/"))
      return "Missing page " + (i + 1);
    bytes += page.size;
  }
  return info.bytes === bytes ? null : "Chapter size changed";
}
