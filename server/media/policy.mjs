export const SEGMENT_SECONDS = 4;
export const RENDITIONS = [
  { height: 360, bandwidth: 1200000, bitrate: 900000 },
  { height: 720, bandwidth: 3200000, bitrate: 2600000 },
];
export const DIRECT_CODECS = {
  "mp4-h264-aac": { container: "mp4", video: "h264", audio: ["aac"] },
  "mp4-hevc-aac": { container: "mp4", video: "hevc", audio: ["aac"] },
  "mp4-av1-aac": { container: "mp4", video: "av1", audio: ["aac"] },
  "webm-vp9-opus": { container: "webm", video: "vp9", audio: ["opus"] },
  "webm-vp8-opus": { container: "webm", video: "vp8", audio: ["opus"] },
};
export function segmentCount(duration) {
  const count = Math.ceil(duration / SEGMENT_SECONDS),
    tail = duration % SEGMENT_SECONDS;
  return count > 1 && tail > 0 && tail < 0.25 ? count - 1 : count;
}
export function segmentLength(duration, index) {
  return index === segmentCount(duration) - 1
    ? duration - index * SEGMENT_SECONDS
    : SEGMENT_SECONDS;
}
export function torrentRequest(value) {
  if (
    !value ||
    typeof value.infoHash !== "string" ||
    !/^[a-f0-9]{40}$/i.test(value.infoHash)
  )
    throw Error("Invalid torrent hash.");
  if (
    value.fileIdx !== undefined &&
    (!Number.isSafeInteger(value.fileIdx) || value.fileIdx < 0)
  )
    throw Error("Invalid torrent file index.");
  if (
    value.filename !== undefined &&
    (typeof value.filename !== "string" ||
      value.filename.length > 2048 ||
      /[\u0000-\u001f]/.test(value.filename))
  )
    throw Error("Invalid torrent filename.");
  if (
    value.supportedCodecs !== undefined &&
    (!Array.isArray(value.supportedCodecs) ||
      value.supportedCodecs.length > 8 ||
      value.supportedCodecs.some(
        (codec) => !Object.hasOwn(DIRECT_CODECS, codec),
      ))
  )
    throw Error("Invalid codec capabilities.");
  return {
    infoHash: value.infoHash.toLowerCase(),
    fileIdx: value.fileIdx,
    filename: value.filename,
    supportedCodecs: value.supportedCodecs || ["mp4-h264-aac"],
    forceHls: value.forceHls === true,
  };
}
export function selectFile(files, request) {
  if (request.fileIdx !== undefined) {
    const file = files.find((file) => file.index === request.fileIdx);
    if (!file)
      throw Error("The selected torrent file is unsupported or unavailable.");
    return file;
  }
  if (request.filename) {
    const exact = files.filter(
      (file) =>
        file.path?.replace(/^\/+/, "") === request.filename.replace(/^\/+/, ""),
    );
    if (exact.length === 1) return exact[0];
    const matches = files.filter((file) => file.name === request.filename);
    if (matches.length === 1) return matches[0];
    return null;
  }
  return files.length === 1 ? files[0] : null;
}
export function mediaInfo(probe) {
  const streams = probe.streams || [],
    video = streams.find((s) => s.codec_type === "video");
  const duration = Number(probe.format?.duration || video?.duration);
  if (
    !video ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    duration > 6 * 3600 ||
    streams.length > 64 ||
    !video.width ||
    !video.height ||
    video.width > 4096 ||
    video.height > 2160
  )
    throw Error("Unsupported media metadata or duration.");
  return {
    duration,
    container: probe.format?.format_name,
    video,
    audio: streams
      .filter((s) => s.codec_type === "audio")
      .map((s) => ({
        index: s.index,
        language: s.tags?.language || "",
        name: s.tags?.title || s.tags?.language || "Audio track",
      })),
  };
}
export function directCompatible(file, info, supported = ["mp4-h264-aac"]) {
  if (info.video.pix_fmt !== "yuv420p" || info.audio.length > 1) return false;
  return supported.some((codec) => {
    const policy = DIRECT_CODECS[codec];
    if (!policy) return false;
    const container =
      policy.container === "mp4"
        ? /\.(mp4|m4v)$/i.test(file.name) &&
          (!info.container || info.container.split(",").includes("mov"))
        : /\.webm$/i.test(file.name);
    return (
      container &&
      info.video.codec_name === policy.video &&
      (info.audioCodecs || []).every((codec) => policy.audio.includes(codec))
    );
  });
}
export function renditionSize(video, height) {
  const ratio = Math.min(
    1,
    height / video.height,
    (height * 16) / 9 / video.width,
  );
  return {
    width: Math.max(2, Math.floor((video.width * ratio) / 2) * 2),
    height: Math.max(2, Math.floor((video.height * ratio) / 2) * 2),
  };
}
export function vodPlaylist(duration, url) {
  const count = segmentCount(duration),
    target = Math.ceil(segmentLength(duration, count - 1));
  let result = `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-TARGETDURATION:${Math.max(SEGMENT_SECONDS, target)}\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-INDEPENDENT-SEGMENTS\n`;
  for (let index = 0; index < count; index++) {
    if (index) result += "#EXT-X-DISCONTINUITY\n";
    result +=
      "#EXTINF:" +
      segmentLength(duration, index).toFixed(6) +
      ",\n" +
      url(index) +
      "\n";
  }
  return result + "#EXT-X-ENDLIST\n";
}
