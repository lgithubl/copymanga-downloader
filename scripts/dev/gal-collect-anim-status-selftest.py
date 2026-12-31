"""ANIM status reads existing decoded contexts only, keeps source unchanged and reports missing contexts."""
import hashlib,json,os,pathlib,subprocess,tarfile,tempfile,unicodedata
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-anim-status-'));root=base/'library/gal'
for pub,name in [('ANIM','Game A'),('ANIM','Group/Game B'),('Other','Game C')]:
 d=root/'[G]'/pub/name;d.mkdir(parents=True)
 (d/'game.exe').write_bytes(b'BINARY_DO_NOT_COLLECT')
 (d/'game_sce.dat').write_bytes(b'ARCHIVE_DO_NOT_COLLECT')
 if name=='Game A':
  (d/'data/arc').mkdir(parents=True)
  (d/'data/arc/native.json').write_text(json.dumps({'format':'crowd-context/1','program':{'ops':[[0,'VideoEnd',[]]],'strings':[],'labels':{'Mem01':0}},'special':[{'start':'Mem01'}],'scenes':[],'media':{},'emote':{'seed':'SECRET_DO_NOT_COLLECT'},'opcodes':{'key':'SECRET_DO_NOT_COLLECT'}}))
  (d/'save').mkdir();(d/'save/state.sav').write_bytes(b'PRIVATE_SAVE')
  rel=d.relative_to(root).as_posix();ident=hashlib.sha1(('gal:'+unicodedata.normalize('NFC','/data/library/gal/'+rel)).encode()).hexdigest()
  mf=base/'library-meta/gal'/ident[:2]/ident[2:4]/(ident+'.json');mf.parent.mkdir(parents=True)
  mf.write_text(json.dumps({'adapters':['crowd::sce'],'config':{'game':{'id':'crowd::test'},'containers':{'scan':['data'],'dir':'arc','key':'SECRET_DO_NOT_COLLECT'},'adapterOptions':{'crowd::sce':{'dir':'arc','stage':[1280,720],'emoteSeed':'SECRET_DO_NOT_COLLECT','opcodes':{'source':'config','table':{'VideoEnd':3}}}}}}))
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')}
env.update(GAL_COLLECT_APP_URL='off',GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(base/'out'),GAL_COLLECT_RULES='^publisher:anim-status$')
# Start in the sibling [] folder, as the deployed bootstrap does.
(root/'[G]/[]').mkdir()
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root/'[G]/[]')],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
rows=(base/'out/games.tsv').read_text();assert rows.count('\n')==3 and 'Other'not in rows,rows
reports=[];contexts=[]
for archive in(base/'out').glob('*.part-*'):
 with tarfile.open(archive)as t:
  for m in t:
   b=t.extractfile(m).read()
   assert not any(x in b for x in [b'BINARY_DO_NOT_COLLECT',b'ARCHIVE_DO_NOT_COLLECT',b'SECRET_DO_NOT_COLLECT',b'PRIVATE_SAVE']),m.name
   if m.name.endswith('__anim_status/index.json'):reports.append(json.loads(b))
   if '/__anim_status/contexts/'in m.name:contexts.append(json.loads(b))
assert len(reports)==2 and len(contexts)==1
assert any(any(c['exists']for c in r['contexts'])for r in reports)
assert any(not any(c['exists']for c in r['contexts'])for r in reports)
assert any(r['metadata'] and r['metadata'][0]['config']['opcodeTablePresent']for r in reports)
assert contexts[0]['program']['ops']==[[0,'VideoEnd',[]]]
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS exact ANIM discovery, [] sibling launch, decoded cache projection, safe saved config, missing context reporting and unchanged source:',base)

# The diagnostics endpoint is GET-only and cannot trigger import/cache rebuild.
import http.server,threading
requests=[]
class Handler(http.server.BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  requests.append(self.path)
  payload={'status':'error','error':'synthetic cached parse error','token':'SECRET_DO_NOT_COLLECT'}if'/cache-status'in self.path else{'items':[]}
  self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(json.dumps(payload).encode())
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler);thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
try:
 env.update(GAL_COLLECT_APP_URL='http://127.0.0.1:'+str(server.server_port),GAL_COLLECT_OUT=str(base/'out-http'))
 r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root/'[G]/[]')],env=env,capture_output=True,text=True)
 assert r.returncode==0,(r.stdout+r.stderr)[-2000:]
 reports=[]
 for archive in(base/'out-http').glob('*.part-*'):
  with tarfile.open(archive)as t:
   for m in t:
    b=t.extractfile(m).read();assert b'SECRET_DO_NOT_COLLECT'not in b
    if m.name.endswith('__anim_status/index.json'):reports.append(json.loads(b))
 assert any(any(x.get('cache',{}).get('error')=='synthetic cached parse error'for x in r.get('runtime',[]))for r in reports)
 assert requests and all('/cache-status'in p or p.startswith('/api/metadata-jobs?')for p in requests),requests
finally:server.shutdown();server.server_close();thread.join()
print('PASS bounded GET-only cached status/layout summaries, secret fields omitted, no rebuild calls')
