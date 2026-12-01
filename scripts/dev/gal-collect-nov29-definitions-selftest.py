import ast,pathlib,tempfile,types,base64,zlib,json,re,hashlib,time,os
script=pathlib.Path(os.environ.get('COLLECTOR_PATH','scripts/dev/gal-collect-run.sh')).read_text().split("<<'PYEOF'\n",1)[1].split('\nPYEOF',1)[0];tree=ast.parse(script)
names={'nov29_definition_files','new_game_label','NOV29_DEFINITION_PLAN','NOV29_DEFINITION_GUARDS','NOV29_GAME_PATTERNS'}
nodes=[n for n in tree.body if isinstance(n,ast.FunctionDef)and n.name in names or isinstance(n,ast.Assign)and any(isinstance(t,ast.Name)and t.id in names for t in n.targets)]
scope={'base64':base64,'zlib':zlib,'json':json,'re':re,'hashlib':hashlib,'time':time,'MB':1<<20,'RULES_RE':re.compile('^new-games:nov29-defs$')};exec(compile(ast.Module(body=nodes,type_ignores=[]),'defs','exec'),scope)
for label in ['bokukano2','mkmp','TODAYS2X','futagonokoihaminukenai']:assert scope['new_game_label'](label)==label
for decoy in ['yumemiruappli','[circle] yumemiruappli','bokukano20']:assert scope['new_game_label'](decoy)is None
plans=json.loads(zlib.decompress(base64.b64decode(scope['NOV29_DEFINITION_PLAN'])));guards=json.loads(zlib.decompress(base64.b64decode(scope['NOV29_DEFINITION_GUARDS'])));tmp=pathlib.Path(tempfile.mkdtemp(prefix='nov29-defs-'))
if not pathlib.Path('.cache/gal-five-20261129/round2/extracted/g02/__nov29/index.json').exists():
 print('PASS definition target routing; SKIP original-index integration fixtures (private local collection absent)');raise SystemExit(0)
for label in plans:
 entries=[]
 for source,guard in guards[label].items():
  # Reuse original collected index bytes; the rest is sparse and never executed.
  gid={'TODAYS2X':'g01','bokukano2':'g02','futagonokoihaminukenai':'g03','mkmp':'g04'}[label];meta=json.loads(pathlib.Path('.cache/gal-five-20261129/round2/extracted',gid,'__nov29/index.json').read_text());row=next(r for r in meta['files']if r['source']==source and r['offset']==0 and r['bytes']==guard['prefixBytes']);original=pathlib.Path('.cache/gal-five-20261129/round2/extracted',gid,row['name']).read_bytes();dest=tmp/label/source;dest.parent.mkdir(parents=True,exist_ok=True)
  with dest.open('wb')as f:f.write(original);f.truncate(guard['sourceBytes'])
  entries.append(types.SimpleNamespace(rel=source,path=str(dest),size=dest.stat().st_size,mtime=int(dest.stat().st_mtime)))
 got=list(scope['nov29_definition_files'](entries,label));report=json.loads(got[-1][1]);assert len(report['files'])==len(plans[label]);assert report['sampleBytes']<=24*(1<<20)
 with open(entries[0].path,'r+b')as f:f.write(b'INVALID!')
 try:list(scope['nov29_definition_files'](entries,label));raise AssertionError('modified index accepted')
 except RuntimeError as e:assert 'index changed'in str(e)
print('PASS four requested native-scene routes; excluded yumemiruappli, original index hash guards, offsets and per-game budget; changed index rejected; artifacts:',tmp)
