# Player experience 3.3 — 2026-10-13

## Confirmed problems and fixes

- Three separate settings areas and an addon subtitle selector outside the player were replaced by one toolbar and Audio/Subtitles/Settings panels. Mobile panels use document flow; fullscreen panels remain inside the video surface. Named controls, checked track choices, Escape/focus restoration, 44px buttons and reduced motion are covered.
- Desktop raw-torrent playback could render H.264 while AC-3 audio was silent. The on-device adapter discovers languages, copies original video, copies supported AAC or converts the selected audio to stereo AAC. No remote media host is required. Full-quality video and compatibility audio are distinct choices; surround/lossless playback remains an external-player path.
- Every timeline change requested a seek. Dragging now previews locally and commits on release. Duplicate same-position writes are ignored; keyboard input retains normal range semantics.
- Browser chunked fMP4 had a zero seekable range on paused resume. A narrow MediaSource adapter provides a finite timeline, serialized appends, forward backpressure and backward eviction without a JavaScript decoder or a growing chunk queue.
- Source changes could briefly combine old time with new source metadata. State is associated with source identity, old preparation is cancelled, and explicit seeks supersede pending saved-position restoration.
- Native keyframe seeks must use absolute source timestamps; otherwise a negative container start time changes the selected GOP. `-seek_timestamp 1` preserves the inspected keyframe. Captions are rebased from original cue times when a new clip starts.
- Firefox subtitle retry needed an explicit showing mode for the newly inserted track. Failure/retry/Off stay in the subtitle panel and do not restart the film.
- Native HLS discovery could overwrite hls.js track lists. Each engine now owns its track list; native events capture their list at attachment. hls.js is preferred where MSE is supported, with a native HLS fallback.
- Local HTTP disconnects did not cancel upstream work. Request cancellation now reaches preparation/streams; disposal stops the subprocess. Local consumer backpressure is allowed while peer reads retain a timeout.
- A failed native metadata inspection left a spinner over the error and incorrectly claimed the file had no audio. The error now ends loading, and Audio distinguishes unavailable inspection from a successfully inspected file with no audio tracks.

## Measured evidence

| Metric / condition                                                                                                |       Before |                           After |
| ----------------------------------------------------------------------------------------------------------------- | -----------: | ------------------------------: |
| Requested seeks during one 24-step drag; three paired Chromium runs                                               |      25 each |                          1 each |
| Decoded AC-3 fixture PCM RMS in Linux Electron                                                                    |            0 | Approximately 0.0625, at 441 Hz |
| Selected second language in the same fixture                                                                      |  No selector |         Decoded PCM near 883 Hz |
| Forward encoded-media buffer after a 35-second pause                                                              | Not measured |                  20.277 seconds |
| Media program bytes: general-purpose FFmpeg build evaluated vs minimal build, same source version and Windows x64 |  157,248,512 |     14,408,704 (90.84% smaller) |

The size comparison evaluates two integration choices, not the previous release, which did not contain FFmpeg. The seek counter observes actual `currentTime` setter calls, not network requests or latency. The original 40-second synthetic H.264/AC-3 Matroska has two tone/language tracks; the TCP swarm is local. PCM verifies decoding, not physical speakers. Buffer windows do not measure decoder/GPU/RSS memory. No superiority over mpv, Stremio, Shaka or native hardware is claimed.

Reproduce with `npm run fixtures:player`, `npm run test:player`, `npm run test:desktop:media` under a display, and `npm run benchmark:player:controls -- /path/to/baseline/dist/server/index.js`. The benchmark baseline is commit `adc1d7e`. Retained measurements: [drag](../benchmarks/player-controls-3.3.json) and [desktop audio](../benchmarks/desktop-audio-3.3.json).

## Journey matrix

| Journey                               | Expected / implemented behavior                               | Verification                                            |
| ------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------- |
| Stream → Play                         | Correct source, progressive feedback and actionable failure   | Real Electron local torrent; browser fixture playback   |
| Audio → another language              | Real track selection, preserved position and play intent      | Actual AC-3 → AAC PCM at two distinct frequencies       |
| Pause → wait 35 s → resume            | Read loop stays bounded; sound resumes                        | Actual Electron with the minimal FFmpeg build           |
| Rapid uncached seeks → final position | Older preparation cannot replace final selection              | Actual Electron, 33 s then 17 s                         |
| Seek → captions                       | Absolute work cues map to the restarted clip                  | Original cue 16.5 s maps to 0.5 s in the 16 s clip      |
| Subtitle → failure → retry → Off      | No previous captions; independent recovery                    | Chromium/Firefox/WebKit deterministic fixture           |
| Audio inspection → failure            | End loading; report unavailable inspection, not missing audio | Four explicitly mocked browser cases                    |
| Settings → speed / quality / player   | Preferences persist; unsupported quality is explained         | Browser and Electron integration                        |
| Fullscreen → menus → Escape           | Menus remain available; focus returns predictably             | Available browser fullscreen plus actual Electron shell |
| Episode → next → Back/Forward         | Independent checkpoints and one active video                  | Browser deterministic fixture                           |
| Refresh → resume                      | Full work position and preferred audio language survive       | Actual Electron local torrent                           |
| Navigate away                         | Reader, appends, requests and subprocess are released         | Browser + Electron; local disconnect regression         |
| 320 / 390 / 768 / 1440 / 1920 px      | No horizontal overflow; controls remain usable                | Automated viewport and axe checks                       |

## Boundaries and self-review

Release validation: 116 player/Torrentio browser cases across Chromium desktop/mobile, Firefox and WebKit; four additional mocked native-metadata failure cases; six existing player-flow regressions; 81 Node tests; Go race tests; real Linux Electron audio/seek/pause/retry tests; production dependency audit with zero reported vulnerabilities. Fixture/browser checks do not certify live addon availability. Type checking and the production build passed; the build retains warnings for the dynamically loaded hls.js and Shaka chunks over 500 kB.

Windows x64 programs/installer are cross-built; Windows GPU, physical audio-device output and installation are not certified here. The minimal FFmpeg source configuration was compiled and executed on Linux for real Electron playback. HEVC/AV1 descriptors are regression-tested; actual decoding still depends on the browser/device. Linux WebKit native HLS exposes one unlabeled audio track; that limit is annotated rather than presented as verified alternate-language support. Webtor remains external and its Safari embed CSRF/provider checks are unchanged.

FFmpeg input is a validated private torrent capability; it is not an arbitrary-URL transcoding API. Shell commands, external executable paths and codec parameters cannot be supplied by addons. The parser process is not an OS sandbox: platform sandboxing is remaining hardening. The finite MSE window cannot guarantee total memory for all bitrates/devices. Embedded MKV subtitles are not extracted by the audio adapter; addon captions and external players remain available.

The reader/player UI now separates content from optional controls without removing playback functions. The next useful checks are real Windows H.264/HEVC/DTS samples, physical iPhone native HLS tracks, large/high-bitrate paused playback and native OS sandboxing—not additional animation or a custom decoder.
