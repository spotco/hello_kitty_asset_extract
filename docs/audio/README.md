# BGM — Approved Tracks & Editable Prompts

Background music for **Cloudberry Cove — Cozy Island 3D** is generated with
**Google Lyria via Gemini Create music**. The editable source of truth is
[`prompts.json`](./prompts.json) — edit a prompt there, regenerate, and swap
the deployed file. No code change is needed to change a track.

Reference / generation notes live in the companion repo:
<https://github.com/spotco/roblox_ads_analysis/tree/main/GoogleLyria>

> **Gemini 'Auto' mode note:** use **'Auto'** for Create music. The mode
> picker defaulted to **'Gemini Carbon'**, which hung 'Create music'
> silently; switching to 'Auto' fixed it. Always verify
> "Open mode picker, currently Auto" before submitting. (See
> RobotRPGReborn `docs/audio/sfx_lyria_eval.md` for the full gotcha.)

## Deployed tracks

| Key | Deployed file | Source candidate | Loop | Duration | BPM / Key | Area / district |
|---|---|---|---|---|---|---|
| `overworld` | `Game/assets/audio/overworld.mp3` | `audio_candidates/overworld_02.mp3` | yes | 105.648 s | 104 / G major | `cloudberry_cove` district (home meadow) + default for the `cloudberry_cove` area |
| `inside_house` | `Game/assets/audio/inside_house.mp3` | `audio_candidates/inside_house_03.mp3` | yes | 103.008 s | 68 / G major | `cottage_interior` area only |
| `starlight_beach` | `Game/assets/audio/starlight_beach.mp3` | `audio_candidates/starlight_beach_01.mp3` | yes | 158.064 s | 100 / D major | `starlight_beach` district (eastern shore) |
| `blossom_garden` | `Game/assets/audio/blossom_garden.mp3` | `audio_candidates/blossom_garden_02.mp3` | yes | 149.616 s | 80 / C major | `blossom_garden` district (western orchard) |
| `cloudrest_heights` | `Game/assets/audio/cloudrest_heights.mp3` | `audio_candidates/cloudrest_heights_02.mp3` | yes | 182.232 s | 92 / D major | `cloudrest_heights` district (northern overlook) |

Playback is handled by `Game/core/audio.js` (`SoundEngine`): looping
`AudioBufferSourceNode` → per-track `GainNode` → `bgmGain` →
`ctx.destination`, with a ~1.4 s crossfade between tracks, ducking via
`setBgmDucked()` (used for the `tmb.melody_chime` music-nook activity),
and full respect for the existing mute toggle. District/area switching
lives in `Game/main.js` (hysteresis/dwell ~1.5 s; district classification
via the existing `env.getDistrictAt(x, z)` / `getIslandDistrictAt`).

## How to regenerate & swap a track

1. Edit `prompt_text` (and `vibe`) for the track in
   [`prompts.json`](./prompts.json). Keep `instrumental only` and
   `seamless loop` in the prompt.
2. Generate a new MP3 with **Google Lyria via Gemini Create music**
   (see the reference repo above), in **'Auto'** mode.
3. Verify it locally, e.g.:
   `ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1 new.mp3`
   and update `duration_sec` in `prompts.json` to match.
4. Replace the deployed file **in place**, keeping the same filename:
   `cp new.mp3 Game/assets/audio/overworld.mp3` (or `inside_house.mp3` /
   `starlight_beach.mp3` / `blossom_garden.mp3` / `cloudrest_heights.mp3`).
   Do not rename — `Game/core/audio.js` resolves these five fixed paths
   relative to `Game/` (`./assets/audio/<name>.mp3`).
5. Re-run `npm test`, `npm run test:validate`, and
   `npm run test:browser` to confirm nothing broke.

## Guardrails

- Only human-approved tracks go into `Game/assets/audio/`. Unapproved
  candidates stay in `audio_candidates/` (mirrored as
  `reference_candidates` in `prompts.json`) and must never be copied into
  `Game/assets/audio/` without human approval.
- `audio_candidates/` is gitignored (`/audio_candidates/` in `.gitignore`)
  and kept locally for now; do not delete it until the supervisor says so.
- All tracks are instrumental only, IP-free (no franchise, character, or
  game names in any prompt), and loop-friendly (16-bar, no intro/outro).
- Nice-to-have slots (`starlight_night`, `golden_hour`,
  `star_catch_activity`, `title_menu`) have reference prompts in
  `prompts.json` but are **not** generated/approved yet — they may be
  derived from an approved track (slower tempo, low-pass, lower volume)
  instead of a new generation.
- Deferred slots (`music_nook`, `festival_seasonal`) have no dedicated
  generation: the Tropical Melody Chime activity *is* the audio, so BGM
  ducks while it is open; festival districts do not exist yet.
