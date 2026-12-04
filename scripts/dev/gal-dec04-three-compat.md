# Three-game adapter reuse audit — 2026-12-04

Requested roots:

- 自宅すたじお/ギャルズフィクション
- 自宅すたじお/リアルエロゲシチュエーション！2 多国語版
- Archive/アンラベル・トリガー

## Result

| Game | Original evidence | Existing playback family |
| --- | --- | --- |
| ギャルズフィクション | GALSFICTION.pfs starts `pf8`; declared index 1,455,755 bytes / 27,044 entries; split .pfs.000/.001/.002/.010 also exist | Artemis, `artemis::ast`; existing family, no new adapter ID needed |
| リアルエロゲシチュエーション！2 多国語版 | Reaani2.pfs starts `pf8`; existing production readPf8Index accepts all 894 entries, including 67 .ast scripts; .pfs.000/.001/.002/.010/.011 and language-specific movie files present | Artemis, `artemis::ast`; existing family, no new adapter ID needed |
| アンラベル・トリガー | Unity Mono build with CatSystem.Script/File/ScriptModels DLLs; CatSystem/data_*.dat are encrypted ZIPs; captured data_01 directory contains 30 .cstx scripts; .atx/.psz images/models in other archives | No existing CatSystem Unity adapter. WAdv, Catpaw and generic Unity DSM formats do not implement this format |

Use the existing Artemis option in “导入方案 → 刷新 JSON” for the first two.
Set each game.id to its own `artemis::<name>` and set title as desired, then run
gal-layout. Engine identification is confirmed; full scene/image/voice playback
has not been validated by this probe. Do not equate a pf8 header with a completed
playthrough.

The multilingual edition's main package index can be read, but this bounded
probe did not collect its complete script payloads. Existing Artemis parsing
reads text/select tables under `ja`; whether this edition retains those tables
or needs language selection still requires a real script sample. Presence of
_cn/_en/_tw movies alone does not establish dialogue language compatibility.

For the third game, adding support needs the encrypted ZIP entry reader,
CSTX script semantics, ATX/PSZ resources and original scene validation. The
existing archive index can list names without decrypting entries. No bundled
EXE, DLL, Lua or BAT was executed during this audit.

## Collection

- Collector 3.64 initially found only Archive. Generic discovery can stop at a
  publisher launcher or symlink already visited, so 3.65 directly inspects the
  requested publishers' children.
- Complete result: `gal-collect-20261204-051258-6aedcf4c`, g01–g03. g04–g06 were
  aliases through [G]/[] and contain duplicate evidence; collector now dedupes
  game roots by realpath. Exact-root regression includes publisher launchers,
  symlink aliases, decoy games and source SHA checks.
- Samples are bounded headers/tails and configuration, not full media packages.
  Source directories remain read-only; no saves are collected.
- Cached evidence: `.cache/gal-dec04-three/probe2`. The Reaani2 index-only sparse
  copy is used only for the fully captured index; uncollected zero ranges must
  never be diagnosed as broken original resources.

No playback adapter or image build was changed for this analysis.
