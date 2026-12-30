"""ANIM media round: exact files, file heads and named pack entries from a plan; 64MiB cap; read-only."""
import hashlib,json,os,pathlib,struct,subprocess,tarfile,tempfile
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-anim-media-'));root=base/'gal'
def pack(path,names,datas):
    table=b''.join(n.encode('cp932')+b'\0'for n in names);first=4+len(names)*12+len(table);off=first;idx=b''
    for d in datas:idx+=struct.pack('<III',0,off,len(d));off+=len(d)
    path.write_bytes(struct.pack('<I',len(names))+idx+table+b''.join(datas))
g=root/'[G]'/'ANIM'/'Game A';(g/'cg').mkdir(parents=True);(g/'voice').mkdir();(g/'bgm').mkdir()
(g/'game.exe').write_bytes(b'MZ'+bytes(1000))
(g/'cg/BG010.gax').write_bytes(b'\0\0\0\1'+os.urandom(3000))
(g/'bgm/01.eog').write_bytes(b'CRM\0'+bytes(4)+b'OggS'+os.urandom(5000))
voices=[b'CRM\0\0\0\0\0OggS'+bytes([i])*100 for i in range(4)]
pack(g/'voice/game_wave.pck',['w000001a.eog','w000002a.eog','ｂ声.eog','x.csv'],voices)
pack(g/'cg/psbpack.dat',['Msat100.psb','Other.psb'],[b'PSB\0'+bytes(700),b'PSB\0'+bytes(9)])
plan={'Game A':[['file','cg/BG010.gax'],['head','bgm/01.eog',64],['entry','voice/game_wave.pck','w000002a.eog'],['entry','voice/game_wave.pck','ｂ声.eog'],['entry','cg/psbpack.dat','msat100.psb'],['file','cg/absent.gax']]}
(base/'plan.json').write_text(json.dumps(plan,ensure_ascii=False),encoding='utf8')
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')}
env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(base/'out'),GAL_ANIM_MEDIA_PLAN=str(base/'plan.json'),GAL_COLLECT_RULES='^publisher:anim-media$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
j=json.loads((base/'out/info.json').read_text());assert j['rule']=='publisher:anim-media'and j['games']==1,j
for archive in(base/'out').glob('*.part-*'):
    with tarfile.open(archive)as t:
        names=t.getnames();rep=json.load(t.extractfile(next(n for n in names if n.endswith('__anim_media/index.json'))))
        got={(f['kind'],f['source'],f['entry']):f for f in rep['files']}
        assert set(got)=={('file','cg/BG010.gax',None),('head','bgm/01.eog',None),('entry','voice/game_wave.pck','w000002a.eog'),('entry','voice/game_wave.pck','ｂ声.eog'),('entry','cg/psbpack.dat','msat100.psb')},got.keys()
        assert got[('head','bgm/01.eog',None)]['bytes']==64
        data=t.extractfile(next(n for n in names if n.endswith('/'+got[('entry','voice/game_wave.pck','w000002a.eog')]['name']))).read()
        assert data==voices[1]
        assert rep['missing']==[['file','cg/absent.gax']]
        for f in rep['files']:
            d=t.extractfile(next(n for n in names if n.endswith('/'+f['name']))).read();assert hashlib.sha256(d).hexdigest()==f['sha256']
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS ANIM media: plan files / heads / named pack entries (cp932 names), missing reported, SHA guarded, unchanged source:',base)
