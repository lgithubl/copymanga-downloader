import os,pathlib,subprocess,tempfile,struct,tarfile,json,hashlib
b=pathlib.Path(tempfile.mkdtemp(prefix='gal-advhd-collect-'));root=b/'gal';root.mkdir()
u=lambda n:struct.pack('<I',n)
def arc(rows):
 at=0;records=[]
 for name,data in rows:
  records.append(u(len(data))+u(at)+name.encode('utf-16le')+b'\0\0');at+=len(data)
 raw=b''.join(records);return u(len(rows))+u(len(raw))+raw+b''.join(data for name,data in rows)
script=b'ORIGINAL-WS2-BYTES';pna=b'PNAP'+u(0)+u(1280)+u(720)+u(1)+bytes(36)+u(8)+b'PNGFRAME'
for name in ['koakumanurse','harameido','koakumanurse2','harameido_backup']:
 d=root/name;d.mkdir();(d/'Rio.arc').write_bytes(arc([('A001_H.ws2',script),('LegacyGame.lua',b'-- engine')]));(d/'Chip.arc').write_bytes(arc([('chara.pna',pna)]));(d/'Voice.arc').write_bytes(arc([('001.ogg',b'OggS'+bytes(2000000))]));(d/'AdvHD.exe').write_bytes(b'MZ-ENGINE');(d/'save').mkdir();(d/'save/private.sav').write_bytes(b'PRIVATE')
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()};env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')};env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(b/'out'),GAL_COLLECT_RULES='^new-games:advhd-audit$');r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True);assert r.returncode==0,(r.stdout+r.stderr)[-5000:]
reports=[]
for p in (b/'out').glob('*.part-*'):
 with tarfile.open(p)as t:
  names=t.getnames();report=json.load(t.extractfile(next(n for n in names if n.endswith('__advhd/index.json'))));reports.append(report)
  assert not report['omitted'];assert all(not x.get('indexError')for x in report['archives'])
  found=False
  for f in report['files']:
   data=t.extractfile(next(n for n in names if n.endswith(f['name']))).read();assert hashlib.sha256(data).hexdigest()==f['sha256']
   assert f['source']!='save/private.sav'
   if f['kind']=='complete-script-entry'and data==script:found=True
  assert found,'Complete original script absent'
  assert not any(f['source']=='Voice.arc'and f['bytes']>1000 for f in report['files'])
assert {r['game']for r in reports}=={'koakumanurse','harameido'}
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS exact AdvHD roots, bounded archive/PNA evidence, original complete scripts/media, no voice bulk/save data, unchanged sources:',b)

import shutil
data=b/'app';gal=data/'library/gal';(gal/'[G]/[]').mkdir(parents=True);meta=data/'library-meta/gal/ab';meta.mkdir(parents=True)
for label,basename in [('koakumanurse','実際の看護作品'),('harameido','実際の作品Ｂ')]:
 dest=gal/'[G]/maker'/basename;shutil.copytree(root/label,dest)
 (meta/(label+'.json')).write_text(json.dumps({'title':label,'source':{'path':'/data/library/gal/[G]/maker/'+basename},'config':{'game':{'id':'advhd::'+label},'adapterOptions':{'advhd::ws2':{'stage':[1920,1080]}}}}))
env.update(GAL_COLLECT_OUT=str(b/'meta-out'))
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(gal/'[G]/[]')],env=env,capture_output=True,text=True);assert r.returncode==0,(r.stdout+r.stderr)[-5000:]
reports=[]
for p in (b/'meta-out').glob('*.part-*'):
 with tarfile.open(p)as t:reports.append(json.load(t.extractfile(next(n for n in t.getnames()if n.endswith('__advhd/index.json')))))
assert {r['game']for r in reports}=={'koakumanurse','harameido'}
assert all(r['importConfig']['adapterOptions']['advhd::ws2']['stage']==[1920,1080]for r in reports)
print('PASS targeted AdvHD game-id metadata lookup, container-to-NAS path mapping, Japanese roots, saved adapter options and [G]/[] launch')
