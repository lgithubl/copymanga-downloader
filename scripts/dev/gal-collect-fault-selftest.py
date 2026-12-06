import hashlib,json,os,pathlib,subprocess,tarfile,tempfile
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-fault-'));root=base/'gal';(root/'[G]/[]').mkdir(parents=True)
for name in ['FaultA','FaultS','FaultAlpha','FaultS-extra']:
 d=root/'Archive'/name;(d/'game').mkdir(parents=True);(d/'Game.exe').write_bytes(b'MZ'+bytes(500000));(d/'game/script.rpyc').write_bytes(b'RENPY RPC2'+bytes(2000));(d/'game/archive.rpa').write_bytes(b'RPA-3.0 '+bytes(600000));(d/'save').mkdir();(d/'save/private.sav').write_bytes(b'PRIVATE')
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')};env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(base/'out'),GAL_COLLECT_RULES='^new-games:fault-probe$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root/'[G]/[]')],env=env,capture_output=True,text=True);assert r.returncode==0,(r.stdout+r.stderr)[-3000:]
assert (base/'out/games.tsv').read_text().count('\n')==3
for name in ['FaultA','FaultS']:assert name in (base/'out/games.tsv').read_text()
assert 'FaultAlpha'not in(base/'out/games.tsv').read_text()
archives=list((base/'out').glob('*.part-*'));assert len(archives)==2
for archive in archives:
 with tarfile.open(archive)as t:
  names=t.getnames();idx=next(n for n in names if n.endswith('__engine_probe/index.json'));report=json.load(t.extractfile(idx));assert report['sampleBytes']<=4*1024*1024
  assert not any('private.sav'in n for n in names)
  for f in report['files']:
   for part in f['parts']:
    data=t.extractfile(next(n for n in names if n.endswith('/'+part['name']))).read();assert hashlib.sha256(data).hexdigest()==part['sha256']
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS FaultA/FaultS exact roots, sibling discovery, decoy exclusion, bounded SHA evidence, original source unchanged:',base)
