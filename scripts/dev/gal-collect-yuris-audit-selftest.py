"""Exact audit routing and bounded read-only native archive capture."""
import ast,hashlib,json,pathlib,re,struct,tempfile,time,types
s=pathlib.Path('scripts/dev/gal-collect-run.sh').read_text().split("<<'PYEOF'\n",1)[1].split('\nPYEOF',1)[0]
a=ast.parse(s);names={'YURIS_AUDIT_PATTERNS','new_game_label','yuris_audit_files'}
nodes=[n for n in a.body if isinstance(n,ast.FunctionDef)and n.name in names or isinstance(n,ast.Assign)and any(isinstance(t,ast.Name)and t.id in names for t in n.targets)]
scope=dict(re=re,struct=struct,hashlib=hashlib,json=json,time=time,MB=1<<20,RULES_RE=re.compile('^new-games:yuris-audit$'))
exec(compile(ast.Module(body=nodes,type_ignores=[]),'audit','exec'),scope)
for game in ['karakoiinvitation','secretdrawing','amanee','futagonokoihaminukenai']:assert scope['new_game_label']('[circle] '+game)==game
for game in ['mkmp','TODAYS2X','amanee2','karakoiinvitation2']:assert scope['new_game_label'](game)is None
work=pathlib.Path(tempfile.mkdtemp(prefix='gal-yuris-audit-'))
inputs=[('pac/Scripts.ypf',b'YPF\0'+struct.pack('<III',480,0,0)+b'\0'*16+b'CODE'),('pac/Graphics.ypf',b'YPF\0'+struct.pack('<III',479,1,4)+b'\0'*16+b'INDEX-IMAGE-DATA'),('pac/arc/script/06_002h.yuris',b'{"format":"yuris-ystb/1"}'),('pac/arc/.stamp.json',b'{"arcs":{}}')]
items=[]
for i,(rel,data)in enumerate(inputs):
 p=work/str(i);p.write_bytes(data);items.append(types.SimpleNamespace(rel=rel,path=str(p),size=len(data),mtime=0))
parts=list(scope['yuris_audit_files'](items,'fixture'));report=json.loads(parts[-1][1]);assert len(report['files'])==4
assert report['files'][0]['kind']=='script-archive'
for row in report['files']:
 original=dict(inputs)[row['source']];assert row['sha256']==hashlib.sha256(original[row['offset']:row['offset']+row['bytes']]).hexdigest()
assert next(r for r in report['files']if r['source'].endswith('Graphics.ypf'))['bytes']==36
for item,(_,data)in zip(items,inputs):assert pathlib.Path(item.path).read_bytes()==data
print('PASS exact four-game routes, script-pack priority, bounded graphic indices, runtime evidence and read-only SHA-checked ranges:',work)
