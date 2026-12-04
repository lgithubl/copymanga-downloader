import hashlib,io,json,os,pathlib,subprocess,tarfile,tempfile,zipfile
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-catsystem-collect-'));root=base/'gal';(root/'[G]/[]').mkdir(parents=True);game=root/'[G]/Archive/アンラベル・トリガー';game.mkdir(parents=True)
(game/'CatSystem').mkdir();buf=io.BytesIO()
with zipfile.ZipFile(buf,'w',zipfile.ZIP_DEFLATED)as z:
 z.writestr('script/open.cstx',b'ORIGINAL SCRIPT');z.writestr('script/日文.cstx',b'UNFLAGGED UTF8');z.writestr('config/gameinfo.json',b'{"original":true}');z.writestr('image/bg.atx',b'ORIGINAL IMAGE');z.writestr('voice/large.ogg',b'UNSAMPLED')
raw=bytearray(buf.getvalue())
import struct
for sig,field in [(b'PK\x01\x02',8),(b'PK\x03\x04',6)]:
 at=0
 while True:
  at=raw.find(sig,at)
  if at<0:break
  struct.pack_into('<H',raw,at+field,struct.unpack_from('<H',raw,at+field)[0]&~2048);at+=4
(game/'CatSystem/data_01.dat').write_bytes(raw);managed=game/'Game_Data/Managed';managed.mkdir(parents=True);(managed/'Assembly-CSharp.dll').write_bytes(b'MZ ORIGINAL CIL');(managed/'CatSystem.Script.dll').write_bytes(b'MZ SCRIPT CIL');(managed/'System.dll').write_bytes(b'UNRELATED RUNTIME');(game/'save').mkdir();(game/'save/private.sav').write_bytes(b'SAVE')
(root/'[G]/[]/Archive').symlink_to(root/'[G]/Archive',target_is_directory=True)
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')};env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(base/'out'),GAL_COLLECT_RULES='^new-games:catsystem-audit$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root/'[G]/[]')],env=env,capture_output=True,text=True);assert r.returncode==0,(r.stdout+r.stderr)[-5000:]
archives=list((base/'out').glob('*.part-*'));assert len(archives)==1,'symlink game aliases must dedupe'
with tarfile.open(archives[0])as t:
 names=t.getnames();report=json.load(t.extractfile(next(n for n in names if n.endswith('__catsystem/index.json'))));assert report['sampleBytes']<60*1024*1024
 assert len(report['archives'][0]['entries'])==5
 assert any(f['kind']=='managed-engine'and f['source'].endswith('CatSystem.Script.dll')for f in report['files'])
 assert any(f.get('entry')=='script/open.cstx'for f in report['files'])
 assert not any('System.dll'in f['source']or 'private.sav'in f['source']for f in report['files'])
 for f in report['files']:
  raw=t.extractfile(next(n for n in names if n.endswith('/'+f['name']))).read();assert len(raw)==f['bytes']and hashlib.sha256(raw).hexdigest()==f['sha256']
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS exact CatSystem root, original ZIP indexes/scripts/media and managed DLLs, hashes, alias dedupe, source unchanged:',base)
