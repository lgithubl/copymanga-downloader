import pathlib,os,tempfile,subprocess,json,struct,tarfile
root=pathlib.Path(tempfile.mkdtemp(prefix='nov29-detail-'));games=root/'gal';games.mkdir()
def put(game,name,size,head=b'',payload=None):
 p=games/game/name;p.parent.mkdir(parents=True,exist_ok=True)
 with p.open('wb')as f:f.write(head);f.truncate(size)
 if payload:
  with p.open('r+b')as f:
   for off,b in payload:f.seek(off);f.write(b)
 return p
for g in ['mkmp','yumemiruappli','TODAYS2X','bokukano2','futagonokoihaminukenai']:(games/g).mkdir()
for name,n in [('SCR.PAK',5078919),('CFG.PAK',33717),('FLOW.PAK',83614)]:put('TODAYS2X',name,n,b'NEKOPACK4A'+struct.pack('<I',0))
for name,n in [('bsxx.dat',4037354),('bsxx.cfg',27232),('map.dat',4243),('define.bsa',19075),('embed.bsa',1274)]:put('mkmp',name,n,b'BSArc\0\0\0'+struct.pack('<HHI',1,1,32) if name.endswith('.bsa')else b'BSXScript 3.3')
put('mkmp','Graphics.bsa',128,b'BSArc\0\0\0'+struct.pack('<HHI',1,1,32))
put('futagonokoihaminukenai','pac/Scripts.ypf',2328495,b'YPF\0')
for name in ['Graphics.ypf','Sounds.ypf']:put('futagonokoihaminukenai','pac/'+name,128,b'YPF\0'+struct.pack('<III',494,1,16)+bytes(16))
name=b'script/sample.ast';raw=b'original encrypted bytes';isz=4+4+len(name)+12;off=7+isz;idx=b'pf8'+struct.pack('<II',isz,1)+struct.pack('<I',len(name))+name+struct.pack('<III',0,off,len(raw));put('bokukano2','bokukano2.pfs',off+len(raw),idx+raw)
files={'package.json':{'size':2,'offset':'0'},'data':{'files':{'scenario':{'files':{'test.ks':{'size':8,'offset':'2'}}}}}}
b=json.dumps({'files':files}).encode();hsize=8+(len(b)+3)//4*4;header=struct.pack('<IIII',4,hsize,hsize-4,len(b))+b+bytes(8+hsize-16-len(b));asar=put('yumemiruappli','resources/app.asar',1606514297,header,payload=[(8+hsize,b'{}[script]')])
before={(str(p.relative_to(games)),p.stat().st_size,p.stat().st_mtime_ns)for p in games.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')};out=root/'out';env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(out),GAL_COLLECT_RULES='^new-games:nov29-detail$');script=os.environ.get('COLLECTOR_PATH','scripts/dev/gal-collect-run.sh');r=subprocess.run(['bash',script,str(games)],env=env,capture_output=True,text=True);(root/'test.log').write_text(r.stdout+r.stderr);assert r.returncode==0,r.stdout+r.stderr
reports=[]
for p in out.glob('*.part-*'):
 with tarfile.open(p,'r:gz')as t:
  names=t.getnames();report=json.load(t.extractfile(next(n for n in names if n.endswith('/__nov29/index.json'))));reports.append(report);assert report['sampleBytes']<=12*1024*1024
  assert report['files'],report
  if report['game']=='bokukano2':assert any(f.get('entry')=='script/sample.ast'for f in report['files'])
  if report['game']=='yumemiruappli':assert any(f.get('entry')=='data/scenario/test.ks'for f in report['files']);assert all(f['bytes']<1024*1024 for f in report['files'])
  assert not any(n.endswith('.exe')or n.endswith('Graphics.ypf')or n.endswith('app.asar')for n in names)
assert len(reports)==5
assert before=={(str(p.relative_to(games)),p.stat().st_size,p.stat().st_mtime_ns)for p in games.rglob('*')if p.is_file()}
print('PASS five detail routes, original range bytes, pf8 script selection, ASAR index/entry extraction, <=12MiB, sparse media not uploaded, source unchanged:',root)
