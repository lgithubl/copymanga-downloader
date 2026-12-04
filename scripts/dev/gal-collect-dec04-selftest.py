import hashlib,json,os,pathlib,subprocess,tarfile,tempfile
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-dec04-'));root=base/'gal';(root/'[G]/[]').mkdir(parents=True)
names=['自宅すたじお/ギャルズフィクション','自宅すたじお/リアルエロゲシチュエーション！2 多国語版','Archive/アンラベル・トリガー']
for name in names+['自宅すたじお/ギャルズフィクション2','Archive/アンラベル・トリガー別作品']:
 d=root/name;d.mkdir(parents=True);(d/'Game.exe').write_bytes(b'MZ'+bytes(200000));(d/'script.arc').write_bytes(b'ARCHIVE-HEADER');(d/'settings.ini').write_text('[game]\nwidth=1280\n');(d/'save').mkdir();(d/'save/private.sav').write_bytes(b'PRIVATE')
(root/'自宅すたじお/launcher.exe').write_bytes(b'MZ')
(root/'[G]/[]/自宅すたじお').symlink_to(root/'自宅すたじお',target_is_directory=True)
(root/'[G]/[]/Archive').symlink_to(root/'Archive',target_is_directory=True)
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')};env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(base/'out'),GAL_COLLECT_RULES='^new-games:dec04-probe$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root/'[G]/[]')],env=env,capture_output=True,text=True);assert r.returncode==0,(r.stdout+r.stderr)[-5000:]
reports=[]
for archive in (base/'out').glob('*.part-*'):
 with tarfile.open(archive)as t:
  entries=t.getnames();idx=next(n for n in entries if n.endswith('__engine_probe/index.json'));report=json.load(t.extractfile(idx));reports.append(report)
  assert report['sampleBytes']<=4*1024*1024
  assert not any('private.sav'in n for n in entries)
  for f in report['files']:
   for part in f['parts']:
    data=t.extractfile(next(n for n in entries if n.endswith('/'+part['name']))).read();assert hashlib.sha256(data).hexdigest()==part['sha256']
assert len(reports)==3,(r.stdout+r.stderr)[-3000:]
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS three exact Japanese game roots from [G]/[], Unicode punctuation, decoy exclusion, bounded evidence, source unchanged:',base)
