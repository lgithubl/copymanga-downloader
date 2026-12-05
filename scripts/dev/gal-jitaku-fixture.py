"""Build explicitly PARTIAL sparse archives from collected original byte ranges.

Only collected ranges are valid. Uncollected data is zero-filled and must not be
used as proof that a resource can load. Original collections are never changed.
"""
import argparse
import hashlib
import json
from pathlib import Path

p = argparse.ArgumentParser(description=__doc__)
p.add_argument('collection', type=Path)
p.add_argument('output', type=Path)
a = p.parse_args()
if a.output.resolve().is_relative_to(a.collection.resolve()):
    p.error('Output must be outside source collection')
for game in a.collection.glob('g*'):
    if not game.is_dir() or not (game / '__followup/index.json').exists():
        continue
    target = a.output / ('honey' if (game / 'script.dat').exists() else 'reaero')
    ranges = []
    probe = json.loads((game / '__engine_probe/index.json').read_text())
    for entry in probe['files']:
        for part in entry['parts']:
            ranges.append(dict(path=entry['path'], artifact=part['name'], sourceBytes=entry['sourceBytes'], **{k: part[k] for k in ('offset', 'bytes', 'sha256')}))
    ranges += json.loads((game / '__followup/index.json').read_text())['files']
    sizes = {}
    for entry in ranges:
        rel = Path(entry['path'])
        if rel.is_absolute() or '..' in rel.parts:
            raise ValueError('Unsafe source path')
        dest = target / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        if str(rel) not in sizes:
            with dest.open('wb') as f:
                f.truncate(entry['sourceBytes'])
            sizes[str(rel)] = entry['sourceBytes']
        raw = (game / entry['artifact']).read_bytes()
        assert len(raw) == entry['bytes'] and hashlib.sha256(raw).hexdigest() == entry['sha256']
        with dest.open('r+b') as f:
            f.seek(entry['offset'])
            f.write(raw)
    (target / 'PARTIAL-COLLECTION.json').write_text(json.dumps(dict(source=str(game), warning=__doc__, ranges=ranges), ensure_ascii=False, indent=2))
    print(target, len(ranges), 'verified ranges')
