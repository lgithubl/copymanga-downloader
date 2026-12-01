"""Read-only bounded BSS frame collection, source index guards and exact routes."""
import ast,pathlib,tempfile,types,base64,zlib,json,re,hashlib,time,os,struct
script=pathlib.Path(os.environ.get('COLLECTOR_PATH','scripts/dev/gal-collect-run.sh')).read_text().split("<<'PYEOF'\n",1)[1].split('\nPYEOF',1)[0];tree=ast.parse(script)
names={'nov29_definition_files','new_game_label','NOV29_DEFINITION_PLAN','NOV29_DEFINITION_GUARDS','NOV29_GAME_PATTERNS'}
nodes=[n for n in tree.body if isinstance(n,ast.FunctionDef)and n.name in names or isinstance(n,ast.Assign)and any(isinstance(t,ast.Name)and t.id in names for t in n.targets)]
scope={'base64':base64,'zlib':zlib,'json':json,'re':re,'hashlib':hashlib,'time':time,'struct':struct,'MB':1<<20,'RULES_RE':re.compile('^new-games:nov29-defs$')};exec(compile(ast.Module(body=nodes,type_ignores=[]),'defs','exec'),scope)
assert scope['new_game_label']('TODAYS2X')=='TODAYS2X'
for decoy in ['yumemiruappli','mkmp','futagonokoihaminukenai','bokukano2','mkmp2']:assert scope['new_game_label'](decoy)is None
plans=json.loads(zlib.decompress(base64.b64decode(scope['NOV29_DEFINITION_PLAN'])));guards=json.loads(zlib.decompress(base64.b64decode(scope['NOV29_DEFINITION_GUARDS'])))
assert set(plans)==set(guards)=={'TODAYS2X'}
assert len(plans['TODAYS2X'])==6
assert all(re.fullmatch(r'cg_500_000_000_(000|001|003|004|008|009)\.bmp',r['entry']) for r in plans['TODAYS2X'])
for label,rows in plans.items():
 for row in rows:assert row['source'] in guards[label] and (not row.get('bssFrames') or row['bssFrames']==3)
 assert sum(r['bytes'] for r in rows if not r.get('bssFrames'))<24*(1<<20)
work=pathlib.Path(tempfile.mkdtemp(prefix='gal-bss-collect-'));source=work/'fixture.bsa';header=bytearray(32);header[:16]=b'BSS-Composition\0';header[17]=4;frames=[]
for i in range(4):
 frame=bytearray(192);frame[:12]=b'BSS-Graphics';struct.pack_into('<I',frame,54,128);frame[64:]=bytes([i])*128;frames.append(frame)
raw=b'ARCHIVE-HEADER!!'+header+b''.join(frames)+b'INDEX-GUARD';source.write_bytes(raw);digest=lambda b:hashlib.sha256(b).hexdigest();offset=16;assert raw[offset:offset+16]==b'BSS-Composition\0'
plan={'mkmp':[{'source':source.name,'sourceBytes':len(raw),'entry':'anim/sample.bsg','offset':offset,'bytes':len(header)+sum(map(len,frames)),'bssFrames':3}]};guard={'mkmp':{source.name:{'sourceBytes':len(raw),'prefixBytes':16,'sha256':digest(raw[:16]),'indexOffset':len(raw)-11,'indexBytes':11,'indexSha256':digest(raw[-11:])}}}
encode=lambda x:base64.b64encode(zlib.compress(json.dumps(x).encode())).decode();scope.update(NOV29_DEFINITION_PLAN=encode(plan),NOV29_DEFINITION_GUARDS=encode(guard));item=types.SimpleNamespace(rel=source.name,path=str(source),size=len(raw),mtime=int(time.time()));parts=list(scope['nov29_definition_files']([item],'mkmp'));report=json.loads(parts[-1][1]);assert len(report['files'])==5;assert report['sampleBytes']==32+3*192+64
for row,part in zip(report['files'],parts):assert part[1]==raw[row['offset']:row['offset']+row['bytes']]
assert source.read_bytes()==raw
source.write_bytes(raw[:-1]+b'X')
try:list(scope['nov29_definition_files']([item],'mkmp'));raise AssertionError('changed index accepted')
except RuntimeError as e:assert 'tail index changed'in str(e)
source.write_bytes(raw);broken=bytearray(raw);struct.pack_into('<I',broken,offset+32+54,1000000);source.write_bytes(broken)
try:list(scope['nov29_definition_files']([item],'mkmp'));raise AssertionError('out of entry frame accepted')
except RuntimeError as e:assert 'outside entry'in str(e)
print('PASS requested TODAYS2X routing, complete frame headers + first3 bodies, exact ranges, read-only source, tail-index SHA guard and invalid frame rejection; artifacts:',work)
