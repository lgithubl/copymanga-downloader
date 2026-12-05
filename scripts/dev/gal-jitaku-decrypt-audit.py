"""Local, read-only archive research. Outputs go to a separate cache directory.

No game execution, third-party packages, or runtime integration. Reference:
GARbro ArcFormats/NonColor/{ArcACV,ArcDAT}.cs, Crc64.cs and
KiriKiri/CryptAlgorithms.cs (NekoWorksCrypt with a zero default key).
"""
import argparse
import collections
import hashlib
import json
import re
import struct
import zlib
from pathlib import Path

MASK64 = (1 << 64) - 1


def crc64(raw):
    crc = MASK64
    for value in raw:
        crc ^= value << 56
        for _ in range(8):
            crc = ((crc << 1) ^ (0x42F0E1EBA9EA3693 if crc >> 63 else 0)) & MASK64
    return crc ^ MASK64


def acv_entries(raw):
    assert raw[:4] == b'ACV1'
    count = struct.unpack_from('<I', raw, 4)[0] ^ 0x8B6A4E5F
    assert 0 < count < 100000 and 8 + 21 * count <= len(raw)
    result = []
    for i in range(count):
        hashed, flags, offset, size, original = struct.unpack_from('<QBIII', raw, 8 + 21 * i)
        key = hashed & 0xFFFFFFFF
        result.append(dict(hash=hashed, flags=flags ^ (key & 255),
                           offset=offset ^ key ^ 0x8B6A4E5F, size=size ^ key,
                           declaredOriginal=original ^ key))
    return result


def xor_words(raw, key):
    data = bytearray(raw)
    for i in range(0, len(data) // 4 * 4, 4):
        struct.pack_into('<I', data, i, struct.unpack_from('<I', data, i)[0] ^ key)
    return bytes(data)


def inflate(raw, limit=16 * 1024 * 1024):
    stream = zlib.decompressobj()
    result = stream.decompress(raw, limit + 1)
    if len(result) > limit or not stream.eof or stream.unused_data or stream.unconsumed_tail:
        raise ValueError('Incomplete, oversized, or trailing zlib stream')
    return result  # zlib validates its embedded Adler32.


def xp3_hash_key(adler):
    hashed = adler & 0x7FFFFFFF
    hashed = ((hashed << 31) | hashed) & 0xFFFFFFFF
    result = []
    for _ in range(31):
        result.append(hashed & 255)
        hashed = (((hashed & 0xFFFFFFFE) << 23) | (hashed >> 8)) & 0xFFFFFFFF
    return bytes(result)


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')


def safe_output(root, name):
    target = (root / name.replace('\\', '/')).resolve()
    if not target.is_relative_to(root.resolve()):
        raise ValueError('Unsafe archive name')
    target.parent.mkdir(parents=True, exist_ok=True)
    return target


def verify_collection(root):
    index = json.loads((root / '__followup/index.json').read_text())
    for entry in index['files']:
        raw = (root / entry['artifact']).read_bytes()
        assert len(raw) == entry['bytes']
        assert hashlib.sha256(raw).hexdigest() == entry['sha256']
    return len(index['files'])


def honey(source, dest):
    raw = (source / 'script.dat').read_bytes()
    rows = acv_entries(raw)
    title = 'Honey＊Honey＊Honey！'
    master = crc64(title.encode('cp932')) & 0xFFFFFFFF
    names = {crc64(('script/%d.txt' % i).encode()): 'script/%d.txt' % i for i in range(1000)}
    names[crc64(b'script/start.txt')] = 'script/start.txt'
    audit, texts = [], []
    for i, row in enumerate(rows):
        assert row['flags'] == 6
        assert 0 <= row['offset'] <= row['offset'] + row['size'] <= len(raw)
        packed = raw[row['offset']:row['offset'] + row['size']]
        decoded = inflate(xor_words(packed, (row['hash'] & 0xFFFFFFFF) ^ master))
        name = names.get(row['hash'], 'unknown/%03d.txt' % i)
        safe_output(dest, name).write_bytes(decoded)
        texts.append(decoded.decode('cp932'))
        labels = re.findall(r'(?m)^\*([\w.]+)', texts[-1])
        audit.append(dict(**row, name=name, firstLabel=labels[0] if labels else None, actualBytes=len(decoded),
                          zlibChecksumValid=True, sha256=hashlib.sha256(decoded).hexdigest()))
    refs = set()
    for text in texts:
        refs.update(re.findall(r'"([^"\n]*\.(?:tlg|ogg|avi|dat|txt))"', text, re.I))
        for command, value in re.findall(r'(?m)^\s*(BG|EV|BGM|SE\d*)\s+([\w]+)', text):
            prefix, ext = ('bg', 'tlg') if command == 'BG' else ('ev', 'tlg') if command == 'EV' else ('bgm', 'ogg') if command == 'BGM' else ('se', 'ogg')
            refs.add('%s/%s.%s' % (prefix, value, ext))
        for voice in re.findall(r'【[^】,]+,([A-Za-z0-9_]+)】', text):
            refs.add('vo/%s/%s.ogg' % (voice[1:4], voice))
        for model in re.findall(r'\bS\d{3}_[A-Z0-9]{6}_\d{3}[A-Z]?_[A-Z]\b', text):
            match = re.fullmatch(r'S(...)_(......)_(...)(.?)_(.)', model)
            char, pose, face, variant, size = match.groups()
            refs.add('st/%s%s/%s_%s.tlg' % (char, size, pose[3], face))
            refs.add('st/%s%s/S%s_%s_000%s_%s.tlg' % (char, size, char, pose, variant, size))
    media = []
    for sample in (source / '__followup/acv').rglob('*.bin'):
        name = sample.relative_to(source / '__followup/acv').as_posix()[:-4]
        data = bytearray(sample.read_bytes())
        rawname = name.encode('cp932')
        block = len(data) // len(rawname)
        for i, byte in enumerate(rawname[:-1]):
            for j in range(i * block, (i + 1) * block):
                data[j] ^= byte
        assert data.startswith((b'TLG5.0\x00', b'TLG6.0\x00', b'TLG0.0\x00', b'OggS')), name
        safe_output(dest / 'media', name).write_bytes(data)
        media.append(dict(name=name, bytes=len(data), head=bytes(data[:16]).hex(),
                          sha256=hashlib.sha256(data).hexdigest()))
    resource_map = []
    resource_summary = {}
    reference_hashes = {crc64(name.encode('cp932')): name for name in refs}
    probe = json.loads((source / '__engine_probe/index.json').read_text())
    for archive in probe['files']:
        if not re.fullmatch(r'arc\d+\.dat', archive['path'], re.I):
            continue
        head = next(part for part in archive['parts'] if part['offset'] == 0)
        data = (source / head['name']).read_bytes()
        assert hashlib.sha256(data).hexdigest() == head['sha256']
        entries = acv_entries(data)
        matched = 0
        for entry in entries:
            name = reference_hashes.get(entry['hash'])
            if name is None:
                continue
            rawname = name.encode('cp932')
            offset, size = entry['offset'], entry['size']
            if not entry['flags'] & 2:
                offset ^= rawname[len(rawname) // 2]
                size ^= rawname[len(rawname) // 4]
            assert offset + size <= archive['sourceBytes']
            matched += 1
            resource_map.append(dict(archive=archive['path'], name=name, hash=hex(entry['hash']),
                                     flags=entry['flags'], offset=offset, bytes=size))
        resource_summary[archive['path']] = dict(total=len(entries), matched=matched, unknown=len(entries) - matched)
    write_json(dest / 'resource-map.json', dict(archives=resource_summary, entries=resource_map,
                                               scope='Script-derived references only; unknown entries are counted, not silently omitted.'))
    # Only references actually found/expanded from scripts; never claim a full filename dictionary.
    write_json(dest / 'audit.json', dict(title=title, masterKey=hex(master), entries=audit,
                                       resourceCandidates=sorted(refs), mediaSamples=media))
    return dict(scriptRecords=len(rows), namedScripts=sum(x['name'].startswith('script/') for x in audit),
                zlibChecksumsPassed=len(audit), declaredSizeMismatches=sum(x['actualBytes'] != x['declaredOriginal'] for x in audit),
                resourceCandidates=len(refs), resourceArchives=resource_summary,
                masterKey=hex(master), mediaSamples=len(media))


def raw_xp3_entries(folder):
    """Read captured complete indexes when the collector omitted a large JSON listing."""
    result = []
    for path in sorted(folder.glob('index-*.bin')):
        data = path.read_bytes()
        codec = data[0] & 7
        if codec == 1:
            stored, original = struct.unpack_from('<QQ', data, 1)
            body = inflate(data[17:17 + stored])
            assert len(body) == original
        elif codec == 0:
            stored = struct.unpack_from('<Q', data, 1)[0]
            body = data[9:9 + stored]
        else:
            raise ValueError('Unsupported index codec')
        pos = 0
        while pos < len(body):
            tag, size = struct.unpack_from('<4sQ', body, pos)
            chunk = body[pos + 12:pos + 12 + size]
            pos += 12 + size
            assert pos <= len(body)
            if tag != b'File':
                continue
            row = dict(segments=[])
            sub = 0
            while sub < len(chunk):
                kind, length = struct.unpack_from('<4sQ', chunk, sub)
                value = chunk[sub + 12:sub + 12 + length]
                sub += 12 + length
                assert sub <= len(chunk)
                if kind == b'info':
                    flags, original, _stored, chars = struct.unpack_from('<IQQH', value)
                    row.update(flags=flags, size=original, name=value[22:22 + chars * 2].decode('utf-16-le'))
                elif kind == b'segm':
                    row['segments'] = [struct.unpack_from('<IQQQ', value, at) for at in range(0, len(value), 28)]
                elif kind == b'adlr':
                    row['adler'] = struct.unpack_from('<I', value)[0]
            result.append(row)
    return result


def xp3(source, dest):
    audit = []
    for folder in sorted((source / '__followup/xp3').iterdir()):
        index = folder / 'entries.json'
        entries = json.loads(index.read_text())['entries'] if index.exists() else raw_xp3_entries(folder)
        for i, row in enumerate(entries):
            parts = [folder / 'entries' / ('%06d-%d.bin' % (i, k)) for k in range(len(row['segments']))]
            if not parts or not all(p.exists() for p in parts):
                continue
            decoded = bytearray()
            for path, (flags, _offset, original, stored) in zip(parts, row['segments']):
                data = path.read_bytes()
                assert len(data) == stored
                if flags == 1:
                    data = inflate(data)
                elif flags != 0:
                    raise ValueError('Unsupported XP3 segment codec')
                assert len(data) == original
                decoded.extend(data)
            if row['flags'] & 0x80000000:
                key = xp3_hash_key(row['adler'])
                decoded = bytes(v ^ key[i % 31] for i, v in enumerate(decoded))
            else:
                decoded = bytes(decoded)
            assert len(decoded) == row['size'], row['name']
            assert zlib.adler32(decoded) & 0xFFFFFFFF == row['adler'], row['name']
            safe_output(dest / folder.name, row['name']).write_bytes(decoded)
            audit.append(dict(archive=folder.name, name=row['name'], bytes=len(decoded),
                              adlerValid=True, sha256=hashlib.sha256(decoded).hexdigest()))
    write_json(dest / 'audit.json', audit)
    return dict(decodedEntries=len(audit), adlerChecksumsPassed=len(audit),
                extensions=dict(collections.Counter(Path(x['name']).suffix for x in audit)))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('collection', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    if args.output.resolve().is_relative_to(args.collection.resolve()):
        parser.error('Output must be outside the original collection')
    result = {}
    for game in sorted(args.collection.glob('g*')):
        if not (game / '__followup/index.json').exists():
            continue
        verified = verify_collection(game)
        result[game.name] = (honey if (game / 'script.dat').exists() else xp3)(game, args.output / game.name)
        result[game.name]['verifiedRawRanges'] = verified
    write_json(args.output / 'summary.json', result)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
