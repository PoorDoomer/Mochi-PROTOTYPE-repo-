# @mochi/player-core

Framework-free streaming-player engine extracted from Mochi. Zero dependencies, native TypeScript/ESM.

- **`release.ts`** — structured release parser (resolution, HDR10/+/DV/HLG, codec, 10-bit/Hi10P, audio codecs/channels/Atmos, dual-audio, source, release group, size, peers, cached, badges), stable **release fingerprinting** for automatic next-episode matching, and `pickBestRelease`.
- **`subtitles.ts`** — encoding detection (UTF-8/UTF-16/Shift-JIS/GB18030/EUC-KR/Windows-1256/1251/1252), SRT / WebVTT / ASS / SSA parsers, binary-search cue index, offset rebasing, dual-subtitle composition, WebVTT conversion.
- **`segments.ts`** — chapter classification (intro/recap/outro/preview), AniSkip + IntroDB normalizers, timeline merge, active skip segment, next-episode trigger pacing, timeline markers.
- **`state-machine.ts`** — pure playback intent/phase state machine, bounded network/media recovery policy, buffering profiles, checkpoint updates, binge queue `nextQueueItem`.

## Usage

```ts
import {
  parseRelease,
  releaseFingerprint,
  pickBestRelease,
  parseSubtitles,
  createCueIndex,
  buildTimeline,
  parseAniSkip,
  createPlaybackMachine,
  transitionPlayback,
} from "@mochi/player-core";

const best = pickBestRelease(streams, {
  preferredFingerprint: releaseFingerprint(chosenStream),
});
const cues = parseSubtitles(srtBytes);
const index = createCueIndex(cues);
index.activeAt(video.currentTime);
```

## Verification

```sh
npm run gate:player
npm run benchmark:player:sota
```

Evidence: `docs/audits/player-sota-benchmark.{json,md}`, `docs/audits/player-release-gate.{json,md}`.
