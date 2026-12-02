# SystemC compatibility audit: doinaka / Hutapapa / Wannabe

Source: read-only NAS collection 3.53, `gal-collect-20261202-082149-683591e8-truenas_`, with SHA-256 checked source ranges. Media archive bodies are deliberately sparse in local fixtures; only explicitly collected ranges may be decoded.

## Confirmed faults

- **doinaka**: data.fpk header `0xa000014a` contains 330 entries and an additional long-name layout flag. The old `& 0x7fffffff` count mask retained the flag, giving 536871242 entries and aborting import. Its XOR-encrypted records are 272 bytes (260-byte names), versus the previously supported 36-byte records (24-byte names). All 330 records validate against original file bounds. Some payloads follow the index, so enforcing an index-at-end assumption would also be wrong. Supporting this layout restores 301 exported scenes.
- **Hutapapa / Wannabe**: charaid.tbl begins with an empty native slot zero. Filtering empty lines renumbered every character. Hutapapa 麗美 is native ID1, 夕香 ID2; Wannabe リア is ID1. The old code could select another character's identically numbered file, or look for nonexistent CV00. Preserve indexed slots, use the original CV archive names and cvdiv partition boundaries, and diagnose missing/ambiguous matches.

These are implementation assumptions that were too narrow, rather than a need for game-ID exceptions. An older WBC2 table has an explicit protagonist in slot zero, which concealed the blank-slot bug. The fixes remain format-driven in the shared systemc::act path.

## Validation

Production import → gal-layout → container export → context → catalog → scene:

| Game | Exported scenes | Parsed messages | Voice commands | Unresolved resources / parse exceptions |
|---|---:|---:|---:|---:|
| doinaka | 301 | 10893 | 4434 | 0 / 0 |
| Hutapapa | 156 | 4778 | 2390 | 0 / 0 |
| Wannabe | 376 | 16425 | 8090 | 0 / 0 |

Exact native compiled SPT voice opcode sequence comparisons:

- Hutapapa `A0500_150`: all 55 `(characterId, voiceNumber)` pairs match, in order. Examples: 麗美 → CV01_2/0727.ogg, 夕香 → CV02_2/0644.ogg.
- Wannabe `G0100_240`: all 30 pairs match, in order. First: リア → CV01_2/1203.ogg.

Portable regressions: plain16/plain24 one-entry filenames, encrypted36/encrypted272, FPK2, invalid bounds, exact payloads, preserved character slots, explicit legacy slot zero, voice partitions, filename padding, alternate audio encodings, intentional silence, and ambiguous/missing resources. Existing classic native codec tests pass. Original WBC2 import/catalog/scene/PNG regression passes, as do adjacent KKC6 and straysheep1 import regressions.

The SystemC native cache version advances from 2 to 3, forcing rebuilt exported metadata. No runtime dependencies or downloads are added. Existing adapter selection stays `systemc::act`; game IDs remain unchanged. Updating the application image is required for parser changes; rerun gal-layout for previously failed imports.

Playback sample collection 3.54 requests only three exact original Ogg entry ranges (about 0.7 MiB total) for browser decoding/playback checks. Text/voice mapping counts do not by themselves prove native audiovisual execution parity for every scene instruction.
