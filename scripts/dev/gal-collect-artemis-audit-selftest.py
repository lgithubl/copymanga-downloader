import ast,hashlib,json,pathlib,re,struct,tempfile,time,types
s=pathlib.Path('scripts/dev/gal-collect-run.sh').read_text().split("<<'PYEOF'\n",1)[1].split('\nPYEOF',1)[0];a=ast.parse(s)
names={'ARTEMIS_AUDIT_PATTERNS','new_game_label','artemis_audit_files','pf8_entries'}
nodes=[n for n in a.body if isinstance(n,ast.FunctionDef)and n.name in names or isinstance(n,ast.Assign)and any(isinstance(t,ast.Name)and t.id in names for t in n.targets)]
scope=dict(re=re,struct=struct,hashlib=hashlib,json=json,time=time,MB=1<<20,RULES_RE=re.compile('^new-games:artemis-audit$'))
exec(compile(ast.Module(body=nodes,type_ignores=[]),'audit','exec'),scope)
for name in ['amanatu','amakano3']:assert scope['new_game_label']('[circle] '+name)==name
for name in ['amanee','amanatu2','amakano30']:assert scope['new_game_label'](name)is None
name=b'script/3_sayr17-1h.ast';code=b'astver=2.0';n=4+4+len(name)+12;index=struct.pack('<II',1,len(name))+name+struct.pack('<III',0,7+n,len(code));pack=b'pf8'+struct.pack('<I',n)+index+code
work=pathlib.Path(tempfile.mkdtemp(prefix='artemis-audit-'));items=[]
for i,(rel,raw)in enumerate([('test.pfs',pack),('test.pfs.010',b'DATA-NOT-PF8')]):
 p=work/str(i);p.write_bytes(raw);items.append(types.SimpleNamespace(rel=rel,path=str(p),size=len(raw),mtime=0))
parts=list(scope['artemis_audit_files'](items,'amakano3',{}));report=json.loads(parts[-1][1]);assert any(r.get('member')=='script/3_sayr17-1h.ast' for r in report['files']);assert len(report['archives'])==2
for row in report['files']:
 raw=pathlib.Path(next(e.path for e in items if e.rel==row['source'])).read_bytes()[row['offset']:row['offset']+row['bytes']];assert hashlib.sha256(raw).hexdigest()==row['sha256']
print('PASS exact Artemis routing, valid index/target script capture, non-pf8 evidence and read-only hashes')

main=next(n for n in a.body if isinstance(n,ast.FunctionDef)and n.name=='main')
assignment=next(n for n in ast.walk(main)if isinstance(n,ast.Assign)and any(isinstance(t,ast.Name)and t.id=='new_games'for t in n.targets))
exec(compile(ast.Module(body=[assignment],type_ignores=[]),'routing','exec'),scope)
assert scope['new_games']is True
print('PASS top-level new-games dispatch includes Artemis audit mode')
