# WH1: WAdv native table compatibility

## Reproduction

Read-only collection 3.56, `gal-collect-20261203-045623-b47ec7e5-truenas_`, captured the native Unity metadata, selected object payloads and complete managed DLL. All source ranges were SHA-256 checked; there were no omitted object payloads. Local reconstruction is a sparse COPY, not the original NAS directory. Uncaptured streamed media bytes must not be used as visual/audio evidence.

Running production gal-layout → ensureContainers on this copy reproduced the exact report:

`WAdv BustupMasterTable (bustup/bustup1): Mono list bounds`

## Cause and fix

The native Assembly-CSharp schema has an intermediate WAdv layout:

- WAdvSystem is compact minus `bgTitlebackObject` and `bgTitleReCollectionObject`.
- BustupMasterTable is compact minus `name2`; it DOES retain `type`.
- CGCtrl, SceneMasterTable and MovieMasterTable otherwise match compact.

The old compact controller decoder consumed the entire object even though it shifted UI object references. Two fewer pointers were accidentally balanced by the native trailing two-element pointer list; byte-length checks alone could not distinguish the layout. The later Bustup parser then treated list data as the nonexistent name2 string and failed.

Add the verified transitional schema to the shared WAdv profiles, without game-ID special cases. Select a unique profile using BOTH native controllers and all actual scene/interaction/movie tables. Reuse those decoded tables for indexing. Keep bounds checks and fail ambiguous/truncated layouts; do not skip the failing table. Advance the WAdv native cache revision from wadv-3 to wadv-4.

## Validation

- A portable regression reproduces the misleading compact success before the fix. After the fix it selects the correct layout with table evidence, preserves the two-entry native pointer list and rejects the ambiguous controller-only case and truncated tables.
- Both controllers and all 82 tables (66 scene,15 interaction,1 movie) compare field-for-field equal to decoding from the game's actual DLL schema.
- Production import/layout/container/context/catalog succeeds:36 exported scripts;15 special scenes,16 story scenes,5 interaction scenes;7 Spine models.
- All exported scripts parse:4059 steps and2090 valid voice resource references, with no unresolved resources or presentation warnings.
- Original KKC1/KKC3/DA2 regression still passes every exported scene:87/29/33 scripts,4647/1731/1707 steps,2433/930/771 voice references,1/3/2 native models. Existing schema,Spine atlas and graphic4.1/4.2 regressions pass.

One original `mahou_B` atlas range is separately requested in collector3.57 for browser display proof. Its offset and size come from WH1's own Texture2D metadata. No runtime DLL parser, dependencies or downloads are added. Adapter remains `wadv::table`; game ID remains `wadv::WH1`.
