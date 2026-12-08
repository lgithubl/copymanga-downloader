"""Liquid and WASABI discovery is exact, includes nested roots, bounded and read-only."""
import hashlib,json,os,pathlib,subprocess,tarfile,tempfile
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-liquid-wasabi-'));root=base/'gal'
for pub in ['Liquid','シルキーズプラス WASABI','Liquid-extra','シルキーズプラス WASABI-extra','sprite']:
 for game in ['Game A','Group/Game B']:
  d=root/'[G]'/pub/game;d.mkdir(parents=True)
  (d/'game.exe').write_bytes(b'MZ'+bytes(512000))
  (d/'data.paz').write_bytes(b'PAZ'+bytes(900000))
  (d/'game.ini').write_text('[game]\ntitle=probe\n')
  (d/'save').mkdir();(d/'save/private.sav').write_bytes(b'PRIVATE')
  (d/'全CG存档').mkdir();(d/'全CG存档/system.dat').write_bytes(b'PRIVATE')
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')}
env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(base/'out'),GAL_COLLECT_RULES='^publisher:liquid-wasabi-probe$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
rows=(base/'out/games.tsv').read_text();assert rows.count('\n')==5,rows
assert 'Liquid-extra'not in rows and 'WASABI-extra'not in rows and 'sprite'not in rows and 'Liquid/'in rows and 'シルキーズプラス WASABI/'in rows and 'Group/Game B'in rows
j=json.loads((base/'out/info.json').read_text());assert j['publisher']=='Liquid / シルキーズプラス WASABI'and j['sourceReadOnly']
assert j['rule']=='publisher:liquid-wasabi-probe'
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
print('PASS Liquid/WASABI exact publishers and nested games, bounded SHA evidence, save exclusion, unchanged source:',base)
