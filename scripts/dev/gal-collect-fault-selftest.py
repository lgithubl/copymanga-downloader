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
import struct
for game in ['FaultA','FaultS']:
 d=root/'Archive'/game
 for name,key in [('msg.arc',b'FaultSA'),('dat.arc',b'FaultSA'),('sys.arc',b'while'),('vo.arc',b'FaultSA')]:
  title=b'line.ogg'if name=='vo.arc'else b'main.txt';raw=title.ljust(32,b'\0')+struct.pack('<III',4096,4096,52);encoded=bytes((v-key[i%len(key)])%256 for i,v in enumerate(raw));(d/name).write_bytes(struct.pack('<II',1,0)+encoded+b'X'*4096)
 (d/'Movie').mkdir();(d/'Movie/scene_MV.bmp').write_bytes(b'RIFF'+b'X'*4096)
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env.update(GAL_COLLECT_OUT=str(base/'detail'),GAL_COLLECT_RULES='^new-games:fault-detail$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root/'[G]/[]')],env=env,capture_output=True,text=True);assert r.returncode==0,(r.stdout+r.stderr)[-3000:]
for archive in(base/'detail').glob('*.part-*'):
 with tarfile.open(archive)as t:
  names=t.getnames();idx=next(n for n in names if n.endswith('__fault/index.json'));report=json.load(t.extractfile(idx));assert report['sourceReadOnly']and report['bytes']<=12*1024*1024
  assert len(report['archives'])==4
  for part in report['ranges']:
   data=t.extractfile(next(n for n in names if n.endswith('/'+part['artifact']))).read();assert hashlib.sha256(data).hexdigest()==part['sha256']
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS native detail: both RPM keys/index bounds, full script ranges, one movie sample, bounded SHA evidence, source read-only')
for game in ['FaultA','FaultS']:
 source=root/'Archive'/game;target=root/'Archive/FaultSA'/game
 for p in source.rglob('*'):
  if p.is_file():dest=target/p.relative_to(source);dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(p.read_bytes())
env.update(GAL_COLLECT_OUT=str(base/'combined'),GAL_COLLECT_RULES='^new-games:faultsa-detail$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root/'[G]/[]')],env=env,capture_output=True,text=True);assert r.returncode==0,(r.stdout+r.stderr)[-3000:]
assert(base/'combined/games.tsv').read_text().count('\n')==2
assert 'FaultSA'in(base/'combined/games.tsv').read_text()
archives=list((base/'combined').glob('*.part-*'));assert len(archives)==1
with tarfile.open(archives[0])as t:
 idx=next(n for n in t.getnames()if n.endswith('__fault/index.json'));report=json.load(t.extractfile(idx));assert len(report['archives'])==8
print('PASS FaultSA collected as one root with both nested parts; no sibling standalone games included')
(root/'Archive/FaultSA').rename(root/'AAAStore')
(root/'[G]/[]/FaultSA').symlink_to(root/'AAAStore',target_is_directory=True)
env.update(GAL_COLLECT_OUT=str(base/'alias'))
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root/'[G]/[]')],env=env,capture_output=True,text=True);assert r.returncode==0,(r.stdout+r.stderr)[-3000:]
assert(base/'alias/games.tsv').read_text().count('\n')==2
assert 'FaultSA'in(base/'alias/games.tsv').read_text()
print('PASS exact FaultSA symlink discovered even when its differently named target was visited earlier')
# Exact D240 audit: only the selected static CG entries and this game's config.
d=root/'AAAStore/FaultA';entries=[('CGH10.bmp',b'A'*4096),('CGH11.bmp',b'B'*4096),('NOTNEEDED.bmp',b'C'*4096)];key=b'FaultSA';start=8+44*len(entries);index=b'';payload=b''
for name,body in entries:
 index+=name.encode().ljust(32,b'\0')+struct.pack('<III',len(body),len(body),start+len(payload));payload+=body
(d/'ev1.arc').write_bytes(struct.pack('<II',len(entries),0)+bytes((v-key[i%len(key)])%256 for i,v in enumerate(index))+payload)
meta=root/'cache/library-meta/gal/aa/bb';meta.mkdir(parents=True)
(meta/'item.json').write_text(json.dumps({'source':{'path':'/gal/FaultSA'},'config':{'game':{'id':'ciel::FaultSA'},'adapterOptions':{'ciel::txt':{'sharedResources':{'A':[{'dir':'S'}]}}}},'secret':'DO-NOT-COLLECT'}))
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env.update(GAL_COLLECT_OUT=str(base/'d240'),GAL_COLLECT_RULES='^new-games:faultsa-d240$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root/'[G]/[]')],env=env,capture_output=True,text=True);assert r.returncode==0,(r.stdout+r.stderr)[-3000:]
with tarfile.open(next((base/'d240').glob('*.part-*')))as t:
 names=t.getnames();j=json.load(t.extractfile(next(n for n in names if n.endswith('__fault/index.json'))));why=[r['why']for r in j['ranges']if r['size']==4096]
 assert 'complete-media-format-sample:CGH10.bmp'in why and 'complete-media-format-sample:CGH11.bmp'in why and not any('NOTNEEDED'in w for w in why)
 runtime=json.load(t.extractfile(next(n for n in names if n.endswith('__fault/runtime.json'))));assert len(runtime['items'])==1 and 'DO-NOT-COLLECT'not in json.dumps(runtime)
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS D240 exact static media, saved game config projection, decoy exclusion and read-only source')
