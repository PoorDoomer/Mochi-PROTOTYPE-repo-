/** RFC 6381 codec identity comes from container extradata, never a guessed
 * browser profile. FFmpeg copies video, so MSE needs the source's real config. */
export function codecIdentity(video) {
  const hex = String(video.extradata || "")
    .split("\n")
    .flatMap((line) => {
      const match = /^[a-f0-9]{8}:\s+([a-f0-9 ]+?)(?:\s{2,}|$)/i.exec(line);
      return match ? [match[1].replace(/\s/g, "")] : [];
    })
    .join("");
  const bytes = Buffer.from(hex, "hex");
  if (video.codec_name === "h264") {
    if (bytes.length >= 4 && bytes[0] === 1)
      return "avc1." + bytes.subarray(1, 4).toString("hex");
    const sps = /(?:00000001|000001)67([a-f0-9]{6})/i.exec(hex);
    if (sps) return "avc1." + sps[1];
  }
  if (video.codec_name === "hevc" && bytes.length >= 13 && bytes[0] === 1) {
    let flags = bytes.readUInt32BE(2),
      reversed = 0;
    for (let i = 0; i < 32; i++) {
      reversed = (reversed * 2 + (flags & 1)) >>> 0;
      flags >>>= 1;
    }
    const constraints = Array.from(bytes.subarray(6, 12));
    while (constraints.at(-1) === 0) constraints.pop();
    return (
      "hvc1." +
      ["", "A", "B", "C"][bytes[1] >> 6] +
      (bytes[1] & 31) +
      "." +
      reversed.toString(16).toUpperCase() +
      "." +
      (bytes[1] & 32 ? "H" : "L") +
      bytes[12] +
      (constraints.length
        ? "." +
          constraints
            .map((v) => v.toString(16).padStart(2, "0").toUpperCase())
            .join(".")
        : "")
    );
  }
  if (video.codec_name === "av1" && bytes.length >= 3 && bytes[0] === 0x81)
    return (
      "av01." +
      (bytes[1] >> 5) +
      "." +
      String(bytes[1] & 31).padStart(2, "0") +
      (bytes[2] & 128 ? "H" : "M") +
      "." +
      String(bytes[2] & 64 ? (bytes[2] & 32 ? 12 : 10) : 8).padStart(2, "0")
    );
  throw Error(
    "The video configuration is unavailable or unsupported. Open VLC/mpv or choose another stream.",
  );
}
