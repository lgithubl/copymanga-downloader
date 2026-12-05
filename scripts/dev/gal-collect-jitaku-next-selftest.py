import hashlib,json,os,pathlib,struct,subprocess,tarfile,tempfile
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-jitaku-two-'));root=base/'gal';publisher=root/'[G]/自宅すたじお';publisher.mkdir(parents=True);(root/'[G]/[]').mkdir();(root/'[G]/[]/自宅すたじお').symlink_to(publisher,target_is_directory=True)
targets=['リアルエロゲシチュエーション！ H×3','ナデレボ！']
payload=b'ast={{{"text"}},text={[1]={ja={{"sample"}}}},label={}}'
name='script\\opening.ast'.encode();index=struct.pack('<II',1,len(name))+name+struct.pack('<III',0,11+4+len(name)+12,len(payload));key=hashlib.sha1(index).digest();archive=b'pf8'+struct.pack('<I',len(index))+index+bytes(v^key[i%20]for i,v in enumerate(payload))
for title in targets+['リアルエロゲシチュエーション！','リアルエロゲシチュエーション！2 多国語版','Honey＊Honey＊Honey！','ナデレボ！別作品']:
    game=publisher/title;game.mkdir();(game/'game.pfs').write_bytes(archive);(game/'Game.exe').write_bytes(b'MZ'+bytes(1000));(game/'save').mkdir();(game/'save/private.sav').write_bytes(b'PRIVATE')
(publisher/'launcher.exe').write_bytes(b'MZ')
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')};env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(base/'out'),GAL_COLLECT_RULES='^new-games:jitaku-next$')
run=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root/'[G]/[]')],env=env,capture_output=True,text=True);assert run.returncode==0,(run.stdout+run.stderr)[-6000:]
reports=[]
for file in (base/'out').glob('*.part-*'):
    with tarfile.open(file)as tar:
        names=tar.getnames();report=json.load(tar.extractfile(next(n for n in names if n.endswith('__jitaku/index.json'))));reports.append(report)
        assert len(report['archives'])==1 and len(report['archives'][0]['entries'])==1
        assert report['omitted']==[]
        assert sum(f['kind']=='original-text'for f in report['files'])==1
        for row in report['files']:
            raw=tar.extractfile(next(n for n in names if n.endswith('/'+row['name']))).read();assert hashlib.sha256(raw).hexdigest()==row['sha256']
            if row['kind']=='original-text':assert bytes(v^key[i%20]for i,v in enumerate(raw))==payload
        assert not any('private.sav'in n for n in names)
assert len(reports)==2,(run.stdout+run.stderr)[-6000:]
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS two exact titles, fullwidth punctuation, sequel/decoy exclusion, publisher launcher/alias dedupe, original encrypted AST/index, source unchanged:',base)
