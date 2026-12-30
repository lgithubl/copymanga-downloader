"""Named diagnosis: exact directory names anywhere under gal, sanitized saved config, small control files; read-only."""
import hashlib,json,os,pathlib,subprocess,tarfile,tempfile,unicodedata
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-diag-'));lib=base/'data'/'library';root=lib/'gal'
for rel in ['[G]/X/maid01','[G]/Y/少女2 trial','[G]/Z/maid01-extra']:
    d=root/rel;(d/'rld').mkdir(parents=True)
    (d/'game.exe').write_bytes(b'MZ'+bytes(3000));(d/'ExHIBIT.ini').write_text('CLASS=x\n');(d/'rld/title_trial.rld').write_bytes(b'\0DLR'+bytes(600))
    (d/'data.xp3').write_bytes(b'XP3\r\n'+bytes(900000));(d/'save').mkdir();(d/'save/a.sav').write_bytes(b'PRIVATE')
for rel,sub in [('[G]/W/夢現の作品',''),('[G]/V/別タイトル','data/')]:
    d=root/rel/sub;d.mkdir(parents=True,exist_ok=True);(d/('yumeutsutsu.exe'if 'W'in rel else 'isaku_re.exe')).write_bytes(b'MZ'+bytes(2000))
    if sub:(root/rel/'launcher.exe').write_bytes(b'MZ'+bytes(100))
import struct
def silky_arc(entries):
    idx=b'';data=b''
    blobs=[]
    for nm,b in entries:idx+=bytes([len(nm)])+bytes((ord(c)-(len(nm)-i))&255 for i,c in enumerate(nm))+b'\0'*12
    off=4+len(idx);idx=b''
    for nm,b in entries:idx+=bytes([len(nm)])+bytes((ord(c)-(len(nm)-i))&255 for i,c in enumerate(nm))+struct.pack('>III',len(b),len(b),off);off+=len(b);data+=b
    return struct.pack('<I',len(idx))+idx+data
yume=root/'[G]/W/夢現の作品'
for n in['Arc00.dat','Arc04.dat','Arc06.dat']:(yume/n).write_bytes(n.encode()*10)
(yume/'Resources').mkdir();(yume/'Resources/Data001.dat').write_bytes(b'BIG'*10)
# Data00: 2 files; file 0 empty lists; file 1 list0 = 2 entries (a,size,offset,0) into Data001.dat
(yume/'Resources/Data00.dat').write_bytes(struct.pack('<I',2)+struct.pack('<III',0,0,0)+struct.pack('<I',2)+struct.pack('<4I',0,3,0,0)+struct.pack('<4I',9,6,3,0)+struct.pack('<II',0,0))
isaku=root/'[G]/V/別タイトル'
(isaku/'layer.arc').write_bytes(silky_arc([('A01.AKB',b'AKB '+b'A'*60),('NOPE.AKB',b'AKB '+b'N'*40),('K01F.AKB',b'AKB '+b'K'*30)]))
(isaku/'dat').mkdir();(isaku/'dat/mov_a07_a.arc').write_bytes(b'MOVHEAD'+bytes(300000))
src='/data/library/gal/[G]/X/maid01';ident=hashlib.sha1(('gal:'+unicodedata.normalize('NFC',src)).encode()).hexdigest()
mf=base/'data'/'library-meta'/'gal'/ident[:2]/ident[2:4]/(ident+'.json');mf.parent.mkdir(parents=True)
mf.write_text(json.dumps({'source':src,'adapters':['krkr::scn'],'title':'maid01','config':{'game':{'id':'krkr::game'},'adapterOptions':{},'secretish':'NOPE'},'tags':['Gal游戏: x','other']}))
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')}
env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(base/'out'),GAL_DIAG_NAMES='maid01,SR_Syoujo2,yumeutsutsu,isaku_re',GAL_COLLECT_RULES='^new-games:dec30-diag$',GAL_DIAG_TOMOE_PICK='1#0,1#1,5#0')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
j=json.loads((base/'out/info.json').read_text());assert j['rule']=='new-games:dec30-diag'and j['games']==4 and j['missing']==[],j
rows=(base/'out/games.tsv').read_text();assert 'Z/maid01-extra'not in rows and 'X/maid01'in rows and '少女2 trial'in rows and '夢現の作品'in rows and '別タイトル'in rows,rows
seen=set()
for archive in(base/'out').glob('*.part-*'):
    with tarfile.open(archive)as t:
        names=t.getnames();rep=json.load(t.extractfile(next(n for n in names if n.endswith('__diag/index.json'))))
        kinds={(f['kind'],f['source'])for f in rep['files']};seen|=kinds
        assert not any('a.sav'in n for n in names)
        for m in rep['metadata']:assert 'secretish'not in m['config']and m['adapters']==['krkr::scn']and m['tags']==['Gal游戏: x']
        if rep['game'].endswith('maid01'):assert rep['metadata'],rep
        for f in rep['files']:
            if 'name' in f:assert hashlib.sha256(t.extractfile(next(n for n in names if n.endswith('/'+f['name']))).read()).hexdigest()==f['sha256']
assert ('program','game.exe')in seen and ('control','ExHIBIT.ini')in seen and ('control','rld/title_trial.rld')in seen,seen
iso=[(f['kind'],f['source'])for f in []]
assert ('archive-entry','layer.arc#A01.AKB')in seen and ('archive-entry','layer.arc#K01F.AKB')in seen and not any(x[1].endswith('#NOPE.AKB')for x in seen),seen
assert ('archive-head','dat/mov_a07_a.arc')in seen,seen
assert ('tomoe-image','Resources/Data001.dat#1')in seen and ('tomoe-image','Resources/Data001.dat#0')in seen,seen
assert ('tomoe-script','Arc04.dat')in seen and ('tomoe-script','Arc00.dat')in seen and ('tomoe-script','Resources/Data00.dat')in seen and not any(x[1]in('Arc06.dat','Resources/Data001.dat')for x in seen),seen
for archive in(base/'out').glob('*.part-*'):
    with tarfile.open(archive)as t:
        names=t.getnames();rep=json.load(t.extractfile(next(n for n in names if n.endswith('__diag/index.json'))))
        for f in rep['files']:
            if f.get('source')=='Resources/Data001.dat#1':assert t.extractfile(next(n for n in names if n.endswith('/'+f['name']))).read()==(b'BIG'*10)[3:9]
            if f.get('source')=='layer.arc#A01.AKB':assert t.extractfile(next(n for n in names if n.endswith('/'+f['name']))).read()==b'AKB '+b'A'*60
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS named diagnosis: exact names, Silky arc entries by name, movie arc heads, sanitized saved config, exe/ini/rld control files, save excluded, unchanged source:',base)
