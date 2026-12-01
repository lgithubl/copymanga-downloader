import ast,hashlib,json,pathlib,re,tempfile,time,types
source=pathlib.Path('scripts/dev/gal-collect-run.sh').read_text().split("<<'PYEOF'\n",1)[1].split('\nPYEOF',1)[0]
tree=ast.parse(source)
names={'DEC02_PROBE_PATTERNS','new_game_label','new_game_probe_files','dec02_detail_files'}
nodes=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name in names or isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id in names for t in n.targets)]
scope=dict(re=re,hashlib=hashlib,json=json,time=time,MB=1<<20,RULES_RE=re.compile('^new-games:dec02-probe$'),engines_of=lambda _:[])
exec(compile(ast.Module(body=nodes,type_ignores=[]),'probe','exec'),scope)
for name in ['KKC6','WBC2','straysheep1']:
 assert scope['new_game_label'](name)==name
 assert scope['new_game_label']('[G] '+name+' v1.2')==name
for name in ['KKC60','WBC21','straysheep10','amanatu','other']:
 assert scope['new_game_label'](name) is None
main=next(n for n in tree.body if isinstance(n,ast.FunctionDef)and n.name=='main')
assignment=next(n for n in ast.walk(main)if isinstance(n,ast.Assign)and any(isinstance(t,ast.Name)and t.id=='new_games'for t in n.targets))
exec(compile(ast.Module(body=[assignment],type_ignores=[]),'dispatch','exec'),scope)
assert scope['new_games'] is True
work=pathlib.Path(tempfile.mkdtemp(prefix='gal-dec02-probe-'));exe=work/'Game.exe';exe.write_bytes(b'MZ'+b'x'*(2<<20));before=hashlib.sha256(exe.read_bytes()).digest()
parts=list(scope['new_game_probe_files']([types.SimpleNamespace(rel='Game.exe',path=str(exe),size=exe.stat().st_size,mtime=0)],max_bytes=4<<20,binary_limit=12,text_limit=16))
report=json.loads(parts[-1][1]);assert report['sampleBytes']<=4<<20
assert len(parts[0][1])==128<<10
assert hashlib.sha256(exe.read_bytes()).digest()==before
scope['RULES_RE']=re.compile('^new-games:dec02-detail$')
assert scope['new_game_label']('KKC6')=='KKC6'
exec(compile(ast.Module(body=[assignment],type_ignores=[]),'detail-dispatch','exec'),scope)
assert scope['new_games'] is True
try:
 next(scope['dec02_detail_files']([], 'KKC6'))
 raise AssertionError('Missing source must reject the evidence plan')
except RuntimeError as e:
 assert 'source version mismatch' in str(e)
print('PASS exact three-game routing, version names, top-level dispatch, bounded read-only executable ranges')
