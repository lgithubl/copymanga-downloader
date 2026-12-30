"""ANIM detail round: whole program/driver/scripts, pack indexes + bounded entries, media samples; read-only."""
import hashlib,json,os,pathlib,struct,subprocess,tarfile,tempfile
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-anim-detail-'));root=base/'gal'
def pack(path,names,sizes):
    count=len(names);table=b''.join(n.encode()+b'\0'for n in names);first=4+count*12+len(table);off=first;idx=b''
    for n in sizes:idx+=struct.pack('<III',0,off,n);off+=n
    path.write_bytes(struct.pack('<I',count)+idx+table+b''.join(bytes([i%251])*n for i,n in enumerate(sizes)))
for game,sub in [('Game A','data/'),('Game B','')]:
    d=root/'[G]'/'ANIM'/game/sub;(d/'cg').mkdir(parents=True);(d/'voice').mkdir();(d/'bgm').mkdir();(d/'movie').mkdir()
    (d/'game.exe').write_bytes(b'MZ'+bytes(300000));(d/'emotedriver.dll').write_bytes(b'MZ'+bytes(1000))
    for k in('sce','system','define'):(d/f'game_{k}.dat').write_bytes(b'\0\0\0\1'+os.urandom(5000))
    pack(d/'voice/game_wave.pck',['a%03d.eog'%i for i in range(10)],[1000+i for i in range(10)])
    pack(d/'cg/psbpack.dat',['big.psb','s1.psb','s2.psb'],[3000000,5000,6000])
    for i in range(60):(d/'cg'/('%06x.gax'%i)).write_bytes(b'GAX'+bytes(10000+i*1000))
    (d/'cg/BG010.gax').write_bytes(b'GAX'+bytes(20000))
    (d/'bgm/01.eog').write_bytes(b'EOG'+bytes(400000));(d/'movie/a.mpg').write_bytes(b'\0\0\1\xba'+bytes(100000))
    if sub:(root/'[G]'/'ANIM'/game/'launcher.exe').write_bytes(b'MZ'+bytes(5000))   # 和真实 g01 一样：根目录启动器 + data/ 本体
    (root/'[G]'/'ANIM'/game/'DirectX').mkdir();(root/'[G]'/'ANIM'/game/'DirectX/dx.exe').write_bytes(b'MZ'+bytes(1000))
    (d/'save').mkdir();(d/'save/s.dat').write_bytes(b'PRIVATE')
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')}
env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(base/'out'),GAL_COLLECT_RULES='^publisher:anim-detail$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
j=json.loads((base/'out/info.json').read_text());assert j['rule']=='publisher:anim-detail'and j['publisher']=='ANIM'and j['games']==2,j
for archive in sorted((base/'out').glob('*.part-*')):
    with tarfile.open(archive)as t:
        names=t.getnames();rep=json.load(t.extractfile(next(n for n in names if n.endswith('__anim/index.json'))))
        kinds=[f['kind']for f in rep['files']];src=[f['source']for f in rep['files']]
        assert kinds.count('script')==3 and kinds.count('program')==(2 if any(x.startswith('data/')for x in src)else 1) and 'emote-driver'in kinds,kinds
        assert not any('DirectX'in s or 'save/'in s for s in src),src
        assert {p['source'].rsplit('/',1)[-1]:p['count']for p in rep['packs']}=={'game_wave.pck':10,'psbpack.dat':3}
        emote=[k for k in kinds if k.startswith('emote-entry')];assert sorted(emote)==['emote-entry:1:s1.psb','emote-entry:2:s2.psb'],emote
        assert len([k for k in kinds if k.startswith('voice-entry')])==3
        assert kinds.count('image')==5 and 0<kinds.count('image-header')<=24 and kinds.count('bgm-head')==1 and kinds.count('movie-head')==1,kinds
        assert any(f['source'].endswith('BG010.gax')and f['kind']=='image'for f in rep['files'])
        assert rep['sampleBytes']<=64*1024*1024
        for f in rep['files']:
            data=t.extractfile(next(n for n in names if n.endswith('/'+f['name']))).read()
            assert hashlib.sha256(data).hexdigest()==f['sha256']and len(data)==f['bytes']
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS ANIM detail: scripts/program/driver whole, pack indexes + smallest PSBs, bounded media, exclusions, unchanged source:',base)
