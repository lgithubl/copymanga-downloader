"""MONAKO discovery is exact, includes nested roots, bounded and read-only."""
import hashlib,json,os,pathlib,subprocess,tarfile,tempfile
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-monako-'));root=base/'gal'
for pub in ['MONAKO','MONAKO-extra','Casket']:
 for game in ['Game A','Group/Game B']:
  d=root/'[G]'/pub/game;d.mkdir(parents=True)
  (d/'game.exe').write_bytes(b'MZ'+bytes(512000))
  (d/'data.xp3').write_bytes(b'XP3'+bytes(900000))
  (d/'game.ini').write_text('[game]\ntitle=probe\n')
  (d/'save').mkdir();(d/'save/private.sav').write_bytes(b'PRIVATE')
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')}
env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(base/'out'),GAL_COLLECT_RULES='^publisher:monako-probe$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
rows=(base/'out/games.tsv').read_text();assert rows.count('\n')==3,rows
assert 'MONAKO-extra'not in rows and 'Casket'not in rows and 'Group/Game B'in rows
j=json.loads((base/'out/info.json').read_text());assert j['publisher']=='MONAKO'and j['sourceReadOnly']
assert j['rule']=='publisher:monako-probe'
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
print('PASS MONAKO exact publisher and nested games, bounded SHA evidence, save exclusion, unchanged source:',base)
for game in ['Game A','Group/Game B']:
 d=root/'[G]/MONAKO'/game
 (d/'script.dat').write_bytes(b'NEKOPACKS'+bytes(250000))
 (d/'image.dat').write_bytes(b'NEKOPACKS'+bytes(500000))
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env.update(GAL_COLLECT_RULES='^publisher:monako-detail$',GAL_COLLECT_OUT=str(base/'detail'))
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
for archive in(base/'detail').glob('*.part-*'):
 with tarfile.open(archive)as t:
  names=t.getnames();j=json.load(t.extractfile(next(n for n in names if n.endswith('__monako_native/index.json'))))
  assert j['sourceReadOnly']
  assert next(p for p in j['files']if p['source']=='script.dat')['kind']=='complete-script'
  assert next(p for p in j['files']if p['source']=='image.dat')['bytes']==128*1024
  for p in j['files']:
   data=t.extractfile(next(n for n in names if n.endswith('/'+p['name']))).read()
   assert hashlib.sha256(data).hexdigest()==p['sha256']
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS MONAKO complete small script plus bounded media prefixes; original source unchanged')
