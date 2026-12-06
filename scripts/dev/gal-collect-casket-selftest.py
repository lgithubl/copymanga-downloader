"""Exact publisher discovery, bounded evidence and source immutability."""
import hashlib,json,os,pathlib,subprocess,tarfile,tempfile
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-casket-'));root=base/'gal'
for pub in ['Casket','Casket-extra','AMUSE CRAFT EROTICA']:
 for game in ['Game A','Game B']:
  d=root/'[G]'/pub/game;d.mkdir(parents=True)
  (d/'game.exe').write_bytes(b'MZ'+bytes(512000))
  (d/'data.xp3').write_bytes(b'XP3'+bytes(900000))
  (d/'game.ini').write_text('[game]\ntitle=probe\n')
  (d/'save').mkdir();(d/'save/private.sav').write_bytes(b'PRIVATE')
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')}
env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(base/'out'),GAL_COLLECT_RULES='^publisher:casket-probe$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
rows=(base/'out/games.tsv').read_text();assert rows.count('\n')==3,rows
assert 'Casket-extra'not in rows and 'AMUSE'not in rows
j=json.loads((base/'out/info.json').read_text());assert j['publisher']=='Casket'and j['sourceReadOnly']
for archive in(base/'out').glob('*.part-*'):
 with tarfile.open(archive)as t:
  names=t.getnames();j=json.load(t.extractfile(next(n for n in names if n.endswith('__engine_probe/index.json'))))
  assert j['sourceReadOnly']and j['sampleBytes']<=4*1024*1024
  assert not any('private.sav'in n for n in names)
  for row in j['files']:
   for part in row['parts']:
    data=t.extractfile(next(n for n in names if n.endswith('/'+part['name']))).read()
    assert hashlib.sha256(data).hexdigest()==part['sha256']
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS Casket exact publisher, all child games, bounded SHA evidence, save exclusion, source unchanged:',base)

import struct
for game in ['Game A','Game B']:
 d=root/'[G]/Casket'/game
 for name in ['ysbin.ypf','cg.ypf']:
  header=bytearray(32);header[:4]=b'YPF\0';struct.pack_into('<III',header,4,466,1,32)
  (d/name).write_bytes(header+bytes(32)+b'X'*1024)
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env.update(GAL_COLLECT_RULES='^publisher:casket-detail$',GAL_COLLECT_OUT=str(base/'detail'))
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
for archive in(base/'detail').glob('*.part-*'):
 with tarfile.open(archive)as t:
  names=t.getnames();j=json.load(t.extractfile(next(n for n in names if n.endswith('__yuris_audit/index.json'))))
  assert len(j['archives'])==2 and j['sourceReadOnly']
  assert any(p['kind']=='script-archive'and p['bytes']==1088 for p in j['files'])
  assert any(p['kind']=='archive-index'and p['bytes']==64 for p in j['files'])
  for p in j['files']:
   data=t.extractfile(next(n for n in names if n.endswith('/'+p['name']))).read()
   assert hashlib.sha256(data).hexdigest()==p['sha256']
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS Casket complete script packs and archive indexes only, bounded SHA evidence, source unchanged')
