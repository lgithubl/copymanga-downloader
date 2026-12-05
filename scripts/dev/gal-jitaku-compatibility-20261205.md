# Honey / ナデレボ！ compatibility regression (2026-12-05)

## Evidence

The reported rules set Honey to `compatibility.artemis=imel-lua-v1` and Naderevo to `imel-text-v1`.

Read-only production metadata audit (collector 3.91) found:

- Honey: decoder `noncolor-script`, container incorrectly saved as `imel`, public/private profile `imel-lua-v1`; generated context still `family=noncolor`.
- Naderevo: decoder `artemis-ast`, container `imel`, both modes `imel-text-v1`, generated context `family=imel, profile=imel-text-v1`.
- H×3: no public profile configured yet; still legacy `pf8` layout.

The unconditional Artemis compatibility normalization reproduces Honey's failure. The reported Naderevo `system/csv.lua` error has **not** been reproduced with its current saved configuration: the correct text mode reads `system/adv/csv.lub`. Do not claim its original failure mechanism is established.

## Changes

- Ignore Artemis compatibility for the NonColor/KAG native decoders and repair stale `imel` format to the decoder's family. Layout also reports/ignores unrelated Artemis compatibility overrides.
- Persist public per-game compatibility only; derive private `_imel` mode during reads.
- Pass public mode explicitly to both extraction and virtual resource indexing, ahead of any stale private mode. Include it in the cache fingerprint.
- Layout 2.97.0 prints the selected mode and definition file, omitting incompatible legacy E-mote notes. Missing-definition errors include effective mode and root for diagnosis.

## Configuration

Remove the Honey Artemis rule entirely. Its import adapter is `noncolor::script`.

Keep Naderevo's rule:

```json
{"path":"*ナデレボ！*","config":{"compatibility":{"artemis":"imel-text-v1"}}}
```

H×3 uses `artemis::ast` with its own rule:

```json
{"path":"*リアルエロゲシチュエーション！ H×3*","config":{"compatibility":{"artemis":"imel-lua-v1"}}}
```

Update the server image and bundled tag scripts, then rerun layout. No manual deletion of game archives or generated files is required.

## Verification

`gal-compatibility-isolation-selftest.mjs` replays all three overrides using real captured archive ranges, through import/layout/metadata save/reload/container expansion/reader lists, twice in one process. It also tests stale wrong private profiles against correct public profiles in extraction and resource indexing.

Native corpus checks cover Naderevo's 203 scripts/23 replay entries and H×3's 302 scripts/59 replay entries. Browser tests fetch original composed CG/portrait/voice/video samples through imported readers. This validates the sampled displays/resources, not every frame of every story.

Old Artemis, pf6 resources, sequential-table mode, IPT handling, layout rule guards, and import presets are checked separately.
