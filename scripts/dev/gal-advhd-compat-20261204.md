# AdvHD compatibility audit: koakumanurse / harameido

## Confirmed cause

Both games store WS2 strings as single-NUL Shift-JIS. The previous decoder used
UTF-16LE with a two-byte terminator. Operand boundaries consequently drifted:
image/voice filenames and dialogue became invalid, and a byte inside a string
could be mistaken for FileEnd. Merely reaching that opcode did not prove that a
script was complete.

Changing only the string grammar, with unchanged numeric operand layouts, reads
all 80 koakumanurse and 222 harameido original WS2 files to their real end (plus
the eight-byte trailer). These include engine/helper/gallery scripts as well as
story files. Their DisplayMessage instruction totals are 4,798 and 14,039.

## Fix

- Infer the game's string grammar from its original LAYER_ORDER.ws2. This avoids
  inconsistent guesses for short helpers that happen to parse both ways.
- Retain UTF-16LE support. Without an anchor, accept only a uniquely complete
  parse, or equivalent interpretations of string-free data.
- Honor the existing per-game `config.encoding` override. Do not set an
  adapter-global code page. Explicit/anchored decoding retains unknown-opcode
  diagnostics rather than hiding truncated scripts.
- Validate FileEnd and the remaining trailer. Rebuild old generated scripts
  through a changed AdvHD container fingerprint; original archives stay intact.
- Export the chosen encoding into scene diagnostics.
- gal-layout 2.92.1 includes `_H1`, `_H2`, etc. in the shared special-scene
  filename rule, retaining `_H`. This discovers all seven koakumanurse scenes.

No new runtime dependency, interpreter or decoder download was added.

## Original evidence and validation

Collector 3.60–3.63 scopes the two games by imported game ID, including Japanese
source folder names. It collects complete WS2 files, archive indexes, PNA frame
indexes/magic, and a small named selection of full images/PNA/voices. Source
folders are read-only; no saves or bulk voice/movie archives are uploaded.

Latest sample: `gal-collect-20261203-085436-03a89fca`.

Production normalization/container/context/scene parsing:

| Game | Story files | Scene steps | Resolved voice references | PNA changes | Truncated scripts |
| --- | ---: | ---: | ---: | ---: | ---: |
| koakumanurse | 32 | 4,830 | 2,133 | 945 | 0 |
| harameido | 153 | 14,188 | 6,838 | 674 | 0 |

All story dialogue counts match the decoded DisplayMessage counts. Voice counts
are references, so repeated clips count more than once. No story image, PNA or
voice filename was unresolved in the captured complete archive indexes.

Original browser checks use production import, gal-layout, listing, scene
parsing and virtual resource reads, then the actual browser player:

- koakumanurse `01-01`, line 1: background and Japanese text.
- koakumanurse `03-04_H1`, line 1: scene image and Japanese text.
- harameido `HM_e001`, line 4: background, five PNA image parts, Japanese text.
- harameido `HM_e008_H`, line 11: scene image and Japanese text.
- Four original Ogg samples decoded in Chrome; durations 1.977, 4.080, 0.513,
  8.379 seconds. For samples without a voice on the selected line, audio was
  checked separately from another line in that same scene.

The bounded evidence intentionally omits BGM and most sound effects. The browser
harness reports these as sample omissions, not missing original resources. It
rejects reads outside collected ranges instead of treating sparse zero-filled
copies as valid image/audio data. Intro screenshots were visually inspected.

Regression checks: existing AdvHD backend 117/117, browser 27/27, encoding/cache
regression, collector direct-root/metadata-root tests, layout rule guard 8/8,
and import-preset browser checks (58 presets / 49 adapters) passed.

The broad historical gal-layout selftest cannot start locally without its
existing ImageMagick `convert` dependency. AdvHD-specific import/layout/browser
coverage and the rule guard do run; no runtime dependency was added to satisfy
that unrelated fixture generator.

Reproduce the opt-in original browser checks after collecting/rehydrating:

```sh
ADVHD_EVIDENCE_DIR=.cache/gal-advhd-20261204 \
PLAYWRIGHT_PATH=/path/to/playwright \
CHROME_PATH=/path/to/chrome \
node scripts/dev/gal-advhd-original-selftest.mjs
```

## Remaining limits, not claimed complete

Successful parsing and these display samples are not a full native-game
playthrough. Existing diagnostics still report harameido `RunFile:CASTOFF`, some
Effect1 variants, Op2B and DisableSC. General helper/Lua execution is not supplied
by this fix. Those calls are not silently treated as implemented.

Loose root `.DAT` movies (EDMOVIE, ED, OP) remain unresolved with the currently
captured `extraDirs: []` configurations. Browser playback/conversion of those
movies was not tested. This does not affect the image/voice samples above.

## Update

Update the web image from the standard build-gal-download Release. Import the
unified tag package and rerun gal-layout to apply the `_H<number>` grouping.
AdvHD script caches invalidate automatically on the new decoder fingerprint;
manual removal of game data or the `arc` cache is not required.
