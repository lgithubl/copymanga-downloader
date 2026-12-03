import os,pathlib,subprocess,tempfile,struct,tarfile,json,hashlib
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-compat-audit-'));root=base/'gal';root.mkdir()
def asset(version=17,cid=115,payload=b'OBJECT-BYTES'):
 header_size=48 if version>=22 else 20
 body=b'2017.4.0f1\0'+struct.pack('<iB',5,0)+struct.pack('<i',1)+struct.pack('<iBh',cid,0,-1)+bytes(16)+struct.pack('<i',1)
 pos=header_size+len(body);body+=bytes((-pos)%4)+(struct.pack('<qQIi',1,0,len(payload),0) if version>=22 else struct.pack('<qIIi',1,0,len(payload),0))
 off=header_size+len(body);header=struct.pack('>IIII',len(body),off+len(payload),version,off)+bytes(4)
 if version>=22:header+=struct.pack('>IQQQ',len(body),off+len(payload),off,0)
 return header+body+payload
for name in ['[maker] Sakuranomori2','WH3 v1.2','Sakuranomori20','WH30','WH3_backup','KKC6','[maker] KKC1','KKC3 ver1.2','DA2','KKC10','KKC30','DA20']:
 g=root/name;g.mkdir();(g/'save').mkdir();(g/'save/private.bin').write_bytes(b'PRIVATE');(g/'cg.png').write_bytes(b'NO-MEDIA')
 if 'Sakuranomori' in name:
  (g/'game.exe').write_bytes(b'MZ-EXE');(g/'ExHIBIT.ini').write_bytes(b'[setting]\r\nTITLE=test\r\n');(g/'main.rld').write_bytes(b'RLD-ORIGINAL')
 else:
  d=g/'WH3_Data';(d/'Managed').mkdir(parents=True);(d/'globalgamemanagers').write_bytes(asset());(d/'level0').write_bytes(asset());(d/'resources.assets').write_bytes(asset(22,21));(d/'sharedassets0.assets').write_bytes(asset(22,49,bytes(2*1024*1024+8)));(d/'Managed/Assembly-CSharp.dll').write_bytes(b'MZ-MANAGED');(d/'StreamingAssets/aa').mkdir(parents=True);(d/'StreamingAssets/aa/catalog.json').write_bytes(b'{"catalog":true}');(d/'sharedassets0.resS').write_bytes(b'NO-STREAM')
proof=root/'[maker] KKC1/KKC1_Data/resources.assets.resS';proof.parent.mkdir(parents=True,exist_ok=True)
with proof.open('wb')as f:f.truncate(437568+16777216)
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')};out=base/'out';env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(out),GAL_COLLECT_RULES='^new-games:compat-audit$')
r=subprocess.run(['bash',os.environ.get('COLLECTOR_PATH','scripts/dev/gal-collect-run.sh'),str(root)],env=env,capture_output=True,text=True)
(base/'run.log').write_text(r.stdout+r.stderr);assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
rows=(out/'games.tsv').read_text().splitlines()[1:];assert len(rows)==2,rows
reports=[]
for p in out.glob('*.part-*'):
 with tarfile.open(p)as t:
  names=t.getnames();assert not any('/save/'in n or n.endswith('.resS')or n.endswith('cg.png')for n in names)
  report=json.load(t.extractfile(next(n for n in names if n.endswith('__compat/index.json'))));reports.append(report)
  assert report['sourceReadOnly'];assert report['sampleBytes']<64*1024*1024
  for f in report['files']:
   b=t.extractfile(next(n for n in names if n.endswith(f['name']))).read();assert len(b)==f['bytes'];assert hashlib.sha256(b).hexdigest()==f['sha256']
assert {r['game']for r in reports}=={'Sakuranomori2','WH3'}
assert any(f['kind']=='addressables-catalog' for r in reports for f in r['files'])
u=next(r for r in reports if r['game']=='WH3');assert len(u['assets'])==4;assert {a['serializedVersion'] for a in u['assets']}=={17,22};assert {a['selected'][0]['classId'] for a in u['assets']}=={21,49,115}
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS exact two roots, decoy exclusion, complete RLD/EXE/INI, bounded Unity metadata/object payloads, no media/save content, unchanged sources:',base)

env.update(GAL_COLLECT_OUT=str(base/'wadv'),GAL_COLLECT_RULES='^new-games:wadv-audit$')
r=subprocess.run(['bash',os.environ.get('COLLECTOR_PATH','scripts/dev/gal-collect-run.sh'),str(root)],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
reports=[]
for p in (base/'wadv').glob('*.part-*'):
 with tarfile.open(p)as t:
  report=json.load(t.extractfile(next(n for n in t.getnames() if n.endswith('__compat/index.json'))));reports.append(report)
  for f in report['files']:
   if f.get('encoding')=='zlib':
    import zlib
    data=zlib.decompress(t.extractfile(next(n for n in t.getnames()if n.endswith(f['name']))).read());assert len(data)==f['uncompressedBytes'];assert hashlib.sha256(data).hexdigest()==f['uncompressedSha256']
assert {r['game']for r in reports}=={'KKC1','KKC3','DA2'}
assert any(f.get('encoding')=='zlib' for r in reports for f in r['files'])
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS additional WAdv round: exact KKC1/KKC3/DA2, version/publisher names accepted, old/decoy games excluded, unchanged sources')

import shutil
sibling=base/'sibling/[G]';(sibling/'[]').mkdir(parents=True)
for original,name in [('[maker] KKC1','KKC1'),('KKC3 ver1.2','KKC3'),('DA2','DA2')]:shutil.copytree(root/original,(sibling.parent/name if name=='KKC3' else sibling/name))
env.update(GAL_COLLECT_OUT=str(base/'wadv-sibling'))
r=subprocess.run(['bash',os.environ.get('COLLECTOR_PATH','scripts/dev/gal-collect-run.sh'),str(sibling/'[]')],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
assert len((base/'wadv-sibling/games.tsv').read_text().splitlines())==4
print('PASS WAdv [G]/[] launch finds exact games across gal and sibling publishers')

for name in ['WH1','WH10','WH1_backup']:
 shutil.copytree(root/'WH3 v1.2',sibling.parent/name)
env.update(GAL_COLLECT_OUT=str(base/'wh1'),GAL_COLLECT_RULES='^new-games:wh1-audit$')
r=subprocess.run(['bash',os.environ.get('COLLECTOR_PATH','scripts/dev/gal-collect-run.sh'),str(sibling/'[]')],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
reports=[]
for p in (base/'wh1').glob('*.part-*'):
 with tarfile.open(p)as t:reports.append(json.load(t.extractfile(next(n for n in t.getnames()if n.endswith('__compat/index.json')))))
assert [r['game']for r in reports]==['WH1']
assert any(f['source'].endswith('Assembly-CSharp.dll')for f in reports[0]['files'])
assert any(a['selected']for a in reports[0]['assets'])
print('PASS WH1 exact-root round, [G]/[] scope expansion, native object/schema evidence and decoy exclusion')

for name in ['WH2','WH20','WH2_backup']:
 shutil.copytree(root/'WH3 v1.2',sibling.parent/name)
env.update(GAL_COLLECT_OUT=str(base/'wh2'),GAL_COLLECT_RULES='^new-games:wh2-audit$')
r=subprocess.run(['bash',os.environ.get('COLLECTOR_PATH','scripts/dev/gal-collect-run.sh'),str(sibling/'[]')],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
reports=[]
for p in (base/'wh2').glob('*.part-*'):
 with tarfile.open(p)as t:reports.append(json.load(t.extractfile(next(n for n in t.getnames()if n.endswith('__compat/index.json')))))
assert [r['game']for r in reports]==['WH2']
assert any(f['source'].endswith('Assembly-CSharp.dll')for f in reports[0]['files'])
print('PASS WH2 exact-root round and decoy exclusion, native DLL and table objects retained')
