# Artemis: amanatu PF6 and amakano3 IPT CGs

Reported: `amanatu.pfs.010/.011` archive failures; incomplete CGs at the opening and page 75 of `amakano3 / 3_sayr17-1h`.

## Evidence and changes

- Read-only bounded original samples: private collector upload `gal-collect-20261201-074939-c5c0284d-truenas_`; every captured range is SHA-256 checked locally. No game assets are committed.
- amanatu's `.010` and `.011` start with `pf6`, containing 7,544 and 1,052 records. They are independent archives with the same index layout as PF8 and **plaintext** bodies. Sample PNGs from both archives decode correctly. PF8 encryption remains SHA-1 index-key XOR. Reference: [GARbro ArcPFS](https://github.com/morkt/GARbro/blob/master/ArcFormats/Artemis/ArcPFS.cs).
- Original engine `system/image/image.lua` selects `<image>.ipt` before a same-name PNG. `mode="diff"` draws `base[1]` then each cropped patch at its declared `(x,y)`; `mode="cut"` draws all tiles. The AST `set` property is gallery registration, not the composition recipe.
- Page 1 uses `zev_say_h14_02.ipt`: 2560×1440 base at (-320,-180), patch at (670,208) relative to it. Page 75 uses `ev_say_h14_08.ipt`: 1920×1080 base and a patch at (0,0). Displaying only the PNG loses the underlying image.
- Publish small IPT files through the existing virtual resource/context pipeline; parse as data, never execute Lua. Render base/patches in native recipe pixel space using existing overlay canvases. Clear the previous composition on replacement; `face=1` retains unrelated layers; `cgdel(all)` retains the main CG.
- Unknown IPT modes retain the previous image/movie fallback and add a diagnostic with script, block, and step. Missing base/patches are diagnosed rather than displayed as a falsely complete CG.
- PF-family cache fingerprint bumped so previous failed indices and resource mappings rebuild. Existing archive precedence and other container formats remain unchanged. No dependencies added, no runtime downloads, no adapter/default-option changes.

## Verification

- `gal-artemis-selftest.mjs`: all 36 existing archive/layout/import/list/resource/player cases pass.
- `gal-artemis-pf6-selftest.mjs`: mixed PF8 scripts + plaintext PF6 resource package, through production container expansion and virtual reads.
- `gal-artemis-ipt-selftest.mjs`: native/oversized canvases, clear/replace semantics, cut data, missing resources, unknown-mode diagnostics, exact-directory precedence, production context loading.
- Original `3_sayr17-1h`: all 207 source blocks traversed. Original IPTs and all 36 PNG/IPT members in `ev_say_h14` captured; 17 recipe files read through production virtual resources.
- Actual Chrome player renders pages 1, 75, 80, 121 and 191. Their overlay pixels match a separately drawn reference from the original IPT positions exactly (zero differing channels), with no browser errors/resource misses. Local evidence: `.cache/gal-artemis-20261201/browser-pixels/`.
- Native display/animation/presentation regressions pass. Import dropdown browser verification passes (55 presets / 46 adapters).

This fixes static IPT composition. It does not establish full fidelity for all native camera/transition commands or implement the other IPT animation modes. Existing unrelated unresolved BGM/UI names in this script remain outside this change; no full-game audio playback claim is made.
