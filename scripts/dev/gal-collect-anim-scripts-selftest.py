"""ANIM bulk scripts round: every ANIM game, programs / dats / pack indexes / media headers / saved config; tolerant of malformed packs; read-only."""
import hashlib,json,os,pathlib,struct,subprocess,tarfile,tempfile,unicodedata
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-anim-scripts-'));root=base/'data'/'library'/'gal'
def pack(path,names,datas):
    table=b''.join(n.encode()+b'\0'for n in names);first=4+len(names)*12+len(table);off=first;idx=b''
    for d in datas:idx+=struct.pack('<III',0,off,len(d));off+=len(d)
    path.write_bytes(struct.pack('<I',len(names))+idx+table+b''.join(datas))
for game,broken in [('Game A',False),('Game B',True)]:
    d=root/'[G]'/'ANIM'/game;(d/'cg').mkdir(parents=True);(d/'voice').mkdir();(d/'bgm').mkdir()
    (d/'game.exe').write_bytes(b'MZ'+bytes(5000));(d/'emotedriver.dll').write_bytes(b'MZ'+bytes(100))
    for k in('sce','system','define'):(d/f'game_{k}.dat').write_bytes(b'\0\0\0\1'+os.urandom(3000))
    if broken:(d/'voice/game_wave.pck').write_bytes(struct.pack('<I',0xffffffff)+bytes(100))
    else:pack(d/'voice/game_wave.pck',['a.eog','b.eog'],[b'CRM\0'+bytes(500),b'CRM\0'+bytes(600)])
    pack(d/'cg/psbpack.dat',['M1.psb'],[b'PSB\0'+bytes(2000)])
    for i in range(8):(d/'cg'/('%d.gax'%i)).write_bytes(b'\0\0\0\1'+bytes(9000))
    (d/'bgm/01.eog').write_bytes(b'CRM\0'+bytes(90000));(d/'save').mkdir();(d/'save/s.dat').write_bytes(b'PRIVATE')
src='/data/library/gal/[G]/ANIM/Game A';ident=hashlib.sha1(('gal:'+unicodedata.normalize('NFC',src)).encode()).hexdigest()
mf=base/'data'/'library-meta'/'gal'/ident[:2]/ident[2:4]/(ident+'.json');mf.parent.mkdir(parents=True)
mf.write_text(json.dumps({'adapters':['crowd::sce'],'config':{'game':{'id':'crowd::game'},'secret':'x'},'tags':['Gal游戏: a']}))
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')}
env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(base/'out'),GAL_COLLECT_RULES='^publisher:anim-scripts$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
j=json.loads((base/'out/info.json').read_text());assert j['rule']=='publisher:anim-scripts'and j['games']==2,j
reps={}
for archive in(base/'out').glob('*.part-*'):
    with tarfile.open(archive)as t:
        names=t.getnames();rep=json.load(t.extractfile(next(n for n in names if n.endswith('__anim/index.json'))));reps[names[0].split('/')[0]]=rep
        assert not any('s.dat'in n and 'save'in n for n in names)
        kinds=[f['kind']for f in rep['files']];assert kinds.count('script')==3 and 'program'in kinds and 'emote-driver'in kinds and 'emote-index'in kinds,kinds
        assert sum(1 for k in kinds if k=='header:gax')==4 and rep['sampleBytes']<=24*1024*1024
        for f in rep['files']:assert hashlib.sha256(t.extractfile(next(n for n in names if n.endswith('/'+f['name']))).read()).hexdigest()==f['sha256']
assert any(r['metadata']and 'secret'not in r['metadata'][0]['config']for r in reps.values())
assert any(p['count']==0xffffffff for r in reps.values() for p in r['packs']),'malformed pack reported, game not aborted'
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS ANIM scripts: all games, tolerant packs, saved config sanitized, headers bounded, unchanged source:',base)
