import hashlib,json,os,pathlib,struct,subprocess,tarfile,tempfile
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-softpal-compat-'));root=base/'gal';publisher=root/'[G]/AMUSE CRAFT EROTICA';publisher.mkdir(parents=True)
targets=['ギャル子ちゃんとしっぽり温泉旅行 ～Hしまくり三泊四日の旅～','緊縛性奴会長 ～カレに知られたワタシの秘密～','幼なじみお嬢様とHでヒミツな同棲生活','幼なじみのお姉ちゃん先生とＨでナイショな関係！？']
for name in targets+['養花師の背徳愛']:
 d=publisher/name;d.mkdir();(d/'Game.exe').write_bytes(b'MZ'+bytes(256));(d/'save').mkdir();(d/'save/private.sav').write_bytes(b'NO')
 body=b'Sv20'+bytes(1024);start=0x804+40;header=bytearray(start);header[:4]=b'PAC ';struct.pack_into('<I',header,8,1);header[0x804:0x804+10]=b'SCRIPT.SRC';struct.pack_into('<II',header,0x804+32,len(body),start);(d/'data.pac').write_bytes(header+body)
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')};env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(base/'out'),GAL_COLLECT_RULES='^publisher:amuse-compat$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True);assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
rows=(base/'out/games.tsv').read_text();assert rows.count('\n')==5 and '養花師'not in rows,rows
for name in targets:assert name in rows
for archive in(base/'out').glob('*.part-*'):
 with tarfile.open(archive)as t:
  j=json.load(t.extractfile(next(n for n in t.getnames()if n.endswith('__amuse/index.json'))));assert j['sourceReadOnly'];assert any(v['why']=='complete-native-script-and-definition-archive'for v in j['ranges'])
  for row in j['ranges']:assert hashlib.sha256(t.extractfile(next(n for n in t.getnames()if n.endswith('/'+row['artifact']))).read()).hexdigest()==row['sha256']
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS four exact AMUSE compatibility games, full native tables, SHA evidence, save exclusion, original source read-only:',base)
