"""eRONDO discovery is exact, includes nested roots, bounded and read-only."""
import hashlib,json,os,pathlib,subprocess,tarfile,tempfile
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-erondo-'));root=base/'gal'
for pub in ['eRONDO','eRONDO-extra','Casket']:
 for game in ['Game A','Group/Game B']:
  d=root/'[G]'/pub/game;d.mkdir(parents=True)
  (d/'game.exe').write_bytes(b'MZ'+bytes(512000))
  (d/'data.xp3').write_bytes(b'XP3'+bytes(900000))
  (d/'game.ini').write_text('[game]\ntitle=probe\n')
  (d/'save').mkdir();(d/'save/private.sav').write_bytes(b'PRIVATE')
  (d/'全CG存档').mkdir();(d/'全CG存档/system.dat').write_bytes(b'PRIVATE')
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')}
env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(base/'out'),GAL_COLLECT_RULES='^publisher:erondo-probe$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
rows=(base/'out/games.tsv').read_text();assert rows.count('\n')==3,rows
assert 'eRONDO-extra'not in rows and 'Casket'not in rows and 'Group/Game B'in rows
j=json.loads((base/'out/info.json').read_text());assert j['publisher']=='eRONDO'and j['sourceReadOnly']
assert j['rule']=='publisher:erondo-probe'
for archive in(base/'out').glob('*.part-*'):
 with tarfile.open(archive)as t:
  names=t.getnames();j=json.load(t.extractfile(next(n for n in names if n.endswith('__engine_probe/index.json'))))
  assert j['sourceReadOnly']and j['sampleBytes']<=4*1024*1024
  assert not any('private.sav'in n for n in names)
  assert not any('存档' in row['path'] for row in j['files'])
  for row in j['files']:
   for part in row['parts']:
    data=t.extractfile(next(n for n in names if n.endswith('/'+part['name']))).read()
    assert hashlib.sha256(data).hexdigest()==part['sha256']
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS eRONDO exact publisher and nested games, bounded SHA evidence, save exclusion, unchanged source:',base)

import struct
for game in ['Game A','Group/Game B']:
 d=root/'[G]/eRONDO'/game
 (d/'native2.war').write_bytes(b'war2'+struct.pack('<III',16,0,1)+bytes(8)+struct.pack('<II',32,65)+bytes([2])+b'OggS'+bytes(28))
 (d/'bad.war').write_bytes(b'war '+bytes(4)+struct.pack('<II',0xffffffff,0)+bytes(32))
 (d/'native.sec5').write_bytes(b'SEC5'+struct.pack('<I',1)+b'CODE'+struct.pack('<I',4)+b'TEST'+b'ENDS'+bytes(4))
 (d/'native_basic.iar').write_bytes(b'iar '+struct.pack('<H',3)+bytes(18)+struct.pack('<IIQQ',2,2,48,112)+bytes(128))
 (d/'native_voice.war').write_bytes(b'war '+bytes(4)+struct.pack('<II',2,24)+struct.pack('<II',64,32)+bytes(12)+bytes([2,0,0,0])+struct.pack('<II',0xffffffff,1)+bytes(12)+bytes([2,0,0,0])+b'OggS'+bytes(28))
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env.update(GAL_COLLECT_OUT=str(base/'detail'),GAL_COLLECT_RULES='^publisher:erondo-detail$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
for p in(base/'detail').glob('*.part-*'):
 with tarfile.open(p)as t:
  j=json.load(t.extractfile(next(n for n in t.getnames()if n.endswith('__erondo/index.json'))))
  assert j['sourceReadOnly']and len(j['scriptHashes'])==1 and len(j['archives'])==4
  assert any(r['kind']=='complete-sec5'for r in j['files'])
  assert next(a for a in j['archives']if a['format']=='war2')['invalidEntries']==0
  assert next(a for a in j['archives']if a['format']=='war ')['invalidEntries']==1
  for row in j['files']:
   data=t.extractfile(next(n for n in t.getnames()if n.endswith('/'+row['name']))).read()
   assert len(data)==row['bytes']and hashlib.sha256(data).hexdigest()==row['sha256']
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS complete SEC5 and resource indexes, bounded IAR/WAR entry headers, SHA evidence and unchanged source')
