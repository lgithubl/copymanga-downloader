"""Five exact requested roots, bounded evidence, source read-only; no runtime runs."""
import os, pathlib, subprocess, tempfile, tarfile, json, hashlib
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-nov29-probe-'));root=base/'gal';root.mkdir()
targets=['mkmp','[publisher] yumemiruappli v1.2','TODAYS2X','bokukano2','futagonokoihaminukenai']
decoys=['mkmp2','mkmp_backup','yumemiruappliOther','TODAYS2X_extra','bokukano20','futagonokoihaminukenai Other','RJ01435937']
for name in targets+decoys:
 game=root/name;(game/'data').mkdir(parents=True);(game/'data/System.json').write_text('{"gameTitle":"engine probe"}');(game/'save').mkdir();(game/'save/private.json').write_text('PRIVATE');(game/'cg.png').write_bytes(b'PRIVATE MEDIA')
 with (game/'game.exe').open('wb')as f:f.write(b'MZ');f.truncate(2*1024*1024)
 for n in range(16):
  with(game/('archive%02d.assets'%n)).open('wb')as f:f.write(b'UnityFS');f.truncate(5*1024*1024)
 # Full small JSON is retained; large binary stays bounded, not copied as EXE.
 (game/'readme.txt').write_text('engine metadata')
before={str(p.relative_to(root)):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
script=os.environ.get('COLLECTOR_PATH','scripts/dev/gal-collect-run.sh');env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')};out=base/'out';env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(out),GAL_COLLECT_RULES='^new-games:nov29-probe$')
r=subprocess.run(['bash',script,str(root)],env=env,text=True,capture_output=True);(base/'test-run.log').write_text(r.stdout+r.stderr);assert r.returncode==0,r.stdout+r.stderr
rows=(out/'games.tsv').read_text().splitlines()[1:];assert {r.split('\t')[1]for r in rows}==set(targets),rows
for part in out.glob('*.part-*'):
 with tarfile.open(part,'r:gz')as tar:
  names=tar.getnames();assert not any(n.endswith('/game.exe')or n.endswith('cg.png')or'/save/'in n for n in names),names
  report=json.load(tar.extractfile(next(n for n in names if n.endswith('__engine_probe/index.json'))));assert report['sourceReadOnly'];assert report['sampleBytes']<=4*1024*1024;assert any(r['path']=='game.exe'for r in report['files']);assert report['omitted'];assert any(n.endswith('/data/System.json')for n in names)
  for item in report['files']:
   for p in item['parts']:assert len(tar.extractfile(next(n for n in names if n.endswith('/'+p['name']))).read())==p['bytes']
assert before=={str(p.relative_to(root)):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS five exact roots/version/publisher matching, decoys excluded, <=4MiB each, small config retained, bounded root EXE/Unity headers, source unchanged; artifacts:',base)
