# WH2: independently evolving WAdv table layouts

## Original evidence

Read-only collector3.58 found WH2, but three NAS→GitHub upload attempts failed with EOF. Collector3.59 retried successfully: `gal-collect-20261203-074945-3d962307-truenas_`. All captured native object and DLL ranges were SHA-256 checked while restoring a sparse local COPY. Uncaptured media bodies are not playback evidence.

Production gal-layout → ensureContainers reproduced the user's exact error: compact read the controllers but failed at `BustupMasterTable (bustup/bustup1): Mono list bounds`; the other profiles failed at the reported controller offsets.

The original Assembly-CSharp defines compact WAdvSystem/CGCtrl/SceneMasterTable/MovieMasterTable, but BustupMasterTable omits `name2`, matching the already-known transitional table. WH2's WAdvSystem retains both title background pointers that WH1 omits. A single version profile for all classes cannot describe both games safely.

## Shared fix

- Keep controller pairs together, but select the actual layout of each table type independently. Deduplicate equivalent field definitions and validate a uniform layout against ALL records of that type. Unknown, ambiguous or truncated layouts remain errors.
- Resolve candidate controller pointers against the actual local and referenced Unity object indexes. This rejects WH1's misleading compact byte-consumption success even though its table layout also occurs in WH2. No game-ID special cases or arbitrary preference ordering.
- Store selected controller/table schema labels in native context diagnostics.
- Advance WAdv native cache revision wadv-4→wadv-5, preserving original resources. No runtime DLL reader, extra dependency, or dependency download.

## Validation

Portable WH2 regression fails before the fix, passes after it, checks independent controller/table evolution and rejects truncated tables. WH1's regression now includes actual-pattern nonzero pointer evidence and verifies that table shape alone cannot choose an ambiguous controller. Existing profile/Spine/flow regressions pass.

Original WH2: both controllers and all96 tables (79 scene,16 interaction,1 movie) match the schema extracted from its DLL, field-for-field. Production export/context/catalog parses all33 exported scripts:3981 steps,2021 valid voice resource references,7 native models, no unresolved resources or presentation warnings. Catalog:15 special scenes,14 story scenes,4 interactions. These counts refer to exported playable nodes, not every internal native table.

Normal application import → gal-layout metadata patch → home reader → special-scene reader and interaction reader also succeeds. This is original-data import/parse validation; it does not claim full original media playback for every WH2 scene from sparse captures.

Regressions: original WH1 all36 scripts/4059 steps/2090 voice references, WH3 all35 scripts/3957 steps, KKC1/KKC3/DA2 all87/29/33 scripts and native voice references; KKC6 import/catalog/scene/PNG; neighboring WBC2 and straysheep1 resource checks all pass.
