"""[G]/[] discovery: the untitled-publisher folder itself is the scan root; every game under it is probed, bounded and read-only."""
import hashlib,json,os,pathlib,subprocess,tarfile,tempfile
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-blank-'));gal=base/'gal';root=gal/'[G]'/'[]'
for game,files in [('Hentopia/Become a vtuber!',{'V-Lover.exe':b'MZ'+bytes(1000),'UnityPlayer.dll':b'MZ'+bytes(10),'V-Lover_Data/resources.assets':bytes(8)+(22).to_bytes(4,'big')+bytes(20)+(4096).to_bytes(8,'big')+bytes(8)+b'M'*(4096-48)+b'X'*5000,'V-Lover_Data/globalgamemanagers.assets':bytes(8)+(22).to_bytes(4,'big')+bytes(20)+(64).to_bytes(8,'big')+bytes(8)+b'G'*200,'V-Lover_Data/il2cpp_data/Metadata/global-metadata.dat':b'\xaf\x1b\xb1\xfa'+bytes(300),'V-Lover_Data/globalgamemanagers':b'GGM'*100,'V-Lover_Data/resources.assets.resS':b'R'*50+b'TEXDATA'+b'R'*50}),('isaku_re',{'script.arc':b'\x10\x00\x00\x00'+bytes(400000),'isaku_re.exe':b'MZ'+bytes(1000)}),('Group/Other',{'data.xp3':b'XP3\r\n'+bytes(600000),'game.exe':b'MZ'+bytes(1000)})]:
    d=root/game;d.mkdir(parents=True)
    for n,b in files.items():(d/n).parent.mkdir(parents=True,exist_ok=True);(d/n).write_bytes(b)
    (d/'save').mkdir();(d/'save/a.sav').write_bytes(b'PRIVATE')
other=gal/'[G]'/'ANIM'/'x';other.mkdir(parents=True);(other/'game.exe').write_bytes(b'MZ'+bytes(100))
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in gal.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')}
env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(base/'out'),GAL_BLANK_RANGES='resources.assets:4100:10,resources.assets:99999999:5,resources.assets.resS:50:7',GAL_BLANK_SKIP_IL2CPP='0')   # default rules = this round's ROUND_RULES
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
rows=(base/'out/games.tsv').read_text();assert rows.count('\n')==2 and 'Hentopia'in rows and 'isaku_re'not in rows,rows
ov=(base/'out/blank-overview.tsv').read_text();assert ov.count('\n')==4 and 'isaku_re'in ov and 'Group/Other'in ov and 'Hentopia'in ov and 'ANIM'not in ov,ov
j=json.loads((base/'out/info.json').read_text());assert j['publisher']=='[]'and j['rule']=='publisher:blank-probe'and j['version']=='5.01'and j['sourceReadOnly'],j
for archive in(base/'out').glob('*.part-*'):
    with tarfile.open(archive)as t:
        names=t.getnames();assert any(n.endswith('__listing.tsv')for n in names)and not any('a.sav'in n for n in names)
        meta=next(n for n in names if n.endswith('resources.assets.meta.bin'));assert len(t.extractfile(meta).read())==4096
        rg=sorted(n for n in names if '/__unity/range/'in n);assert len(rg)==2 and {t.extractfile(n).read()for n in rg}=={b'X'*10,b'TEXDATA'},rg
        assert any(n.endswith('globalgamemanagers.assets.whole.bin')for n in names)and any(n.endswith('global-metadata.dat.whole.bin')for n in names)and any(n.endswith('/globalgamemanagers.whole.bin')for n in names),names
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in gal.rglob('*')if p.is_file()}
print('PASS [G]/[] probe: overview of every game, full probe only for GAL_BLANK_NAMES (Hentopia), listing + bounded engine probe, saves excluded, source unchanged:',base)
