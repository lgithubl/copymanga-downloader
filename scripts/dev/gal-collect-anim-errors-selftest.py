"""Collect existing diagnostics only; discover a verified endpoint, preserve original files, redact secret config."""
import pathlib,tempfile,json,hashlib,unicodedata,os,subprocess,tarfile,http.server,threading,urllib.parse
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-anim-errors-'));root=base/'library/gal';game=root/'[G]/ANIM/Test';game.mkdir(parents=True);(root/'[G]/[]').mkdir()
(game/'game.exe').write_bytes(b'ORIGINAL_BINARY_NOT_COLLECTED')
ident=hashlib.sha1(('gal:'+unicodedata.normalize('NFC','/data/library/gal/[G]/ANIM/Test')).encode()).hexdigest();meta=base/'library-meta/gal'/ident[:2]/ident[2:4]/(ident+'.json');meta.parent.mkdir(parents=True)
meta.write_text(json.dumps({'title':'Test','config':{'game':{'id':'crowd::test'},'adapterOptions':{'crowd::sce':{'emoteSeed':'SECRET_VALUE'}}},'tags':['Gal配置version: 2.117.0']}))
requests=[]
class Handler(http.server.BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  requests.append(self.path)
  if '/cache-status'in self.path:payload={'status':'error','error':'CROWD context missing'}
  elif '?'in self.path:payload={'items':[{'id':'job-test','itemId':ident}]}
  else:payload={'results':[{'scriptId':'gal-layout','status':'completed','logs':['CROWD 操作码表确定失败：synthetic unsupported version','emoteSeed: SECRET_VALUE']}],'itemId':ident}
  self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(json.dumps(payload).encode())
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler);thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
try:
 env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')};env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_RULES='^publisher:anim-errors$',GAL_COLLECT_APP_URL='http://127.0.0.1:'+str(server.server_port),GAL_COLLECT_OUT=str(base/'out'))
 r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root/'[G]/[]')],env=env,capture_output=True,text=True,timeout=30)
 assert r.returncode==0,(r.stdout+r.stderr)[-3000:]
 data=[]
 for archive in(base/'out').glob('*.part-*'):
  with tarfile.open(archive)as t:
   for m in t:
    raw=t.extractfile(m).read();assert b'SECRET_VALUE'not in raw and b'ORIGINAL_BINARY_NOT_COLLECTED'not in raw
    if m.name.endswith('__anim_errors.json'):data.append(json.loads(raw))
 assert len(data)==1 and len(data[0]['games'])==1
 assert data[0]['jobs'][0]['logs'][0].startswith('CROWD 操作码表确定失败')
 assert data[0]['jobs'][0]['logs'][1]=='[sensitive configuration omitted]'
 assert requests and all('/cache-status'in p or p.startswith('/api/metadata-jobs')or p=='/gal-crowd-read.js'for p in requests)
 assert(game/'game.exe').read_bytes()==b'ORIGINAL_BINARY_NOT_COLLECTED'
 print('PASS existing layout logs collected in one archive, read-only GET requests, no original payloads or secret fields:',base)
finally:server.shutdown();server.server_close();thread.join()
