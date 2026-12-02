import os,pathlib,subprocess,tempfile,struct,tarfile,json,hashlib
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-systemc-collect-'));root=base/'gal';root.mkdir()
u=lambda n:struct.pack('<I',n)
def fpk(name,data,style):
 rawname=name.encode('cp932')
 if style=='v2':
  header=b'FPK 2.00'+bytes(20)+u(1);return header+u(64)+u(len(data))+rawname.ljust(24,b'\0')+data
 if style=='encrypted':
  at=4+len(data);index=u(4)+u(len(data))+rawname.ljust(24,b'\0')+bytes(4);key=b'ABCD'
  return u(0x80000001)+data+bytes(v^key[i%4]for i,v in enumerate(index))+key+u(at)
 return u(1)+u(28)+u(len(data))+rawname.ljust(16,b'\0')+data
payload=b'***SC_A0500_150\nactor (1)\ntext\n'
for game,style in [('doinaka','v2'),('Hutapapa','encrypted'),('Wannabe','plain'),('doinaka2','plain'),('Hutapapa2','plain'),('Wannabe_test','plain')]:
 d=root/game;d.mkdir();(d/'data.fpk').write_bytes(fpk('ACT_A.TXT',payload,style));(d/'cv00.fpk').write_bytes(fpk('0001.ogg',b'OggS'+bytes(1024*1024),style));(d/'movie.fpk').write_bytes(bytes.fromhex('3026b275')+bytes(200));(d/'SystemC.ini').write_text('[SystemC]\n');(d/'save').mkdir();(d/'save/private.dat').write_bytes(b'PRIVATE')
for game,filename in [('Hutapapa','0727.ogg'),('Wannabe','1203.ogg')]:
 (root/game/'CV01_2.fpk').write_bytes(fpk(filename,b'OggS'+game.encode()*4096,'encrypted'))
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')};out=base/'out';env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(out),GAL_COLLECT_RULES='^new-games:systemc-audit$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True);(base/'run.log').write_text(r.stdout+r.stderr);assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
reports=[]
for p in out.glob('*.part-*'):
 with tarfile.open(p)as t:
  names=t.getnames();d=json.load(t.extractfile(next(n for n in names if n.endswith('__systemc/index.json'))));reports.append(d)
  assert not any('/save/'in n for n in names)
  samples=[f for f in d['files']if f['kind']=='original-voice-sample']
  assert len(samples)==(0 if d['game']=='doinaka'else 1)
  for f in samples:
   raw=t.extractfile(next(n for n in names if n.endswith(f['name']))).read()
   assert raw==b'OggS'+d['game'].encode()*4096
   assert f['offset']==4  # Resolved from this archive, never a hardcoded source offset.
  source=next(f for f in d['files']if f['kind']=='complete-script-entry')
  assert t.extractfile(next(n for n in names if n.endswith(source['name']))).read()==payload
  assert all(f['bytes']<24*1024*1024 for f in d['files'])
  assert not any(f['kind']=='complete-script-entry'and f['source']=='cv00.fpk'for f in d['files'])
  for f in d['files']:assert hashlib.sha256(t.extractfile(next(n for n in names if n.endswith(f['name']))).read()).hexdigest()==f['sha256']
assert {d['game']for d in reports}=={'doinaka','Hutapapa','Wannabe'}
assert next(a for d in reports if d['game']=='doinaka'for a in d['archives']if a['source']=='data.fpk')['format']=='FPK2'
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS exact SystemC roots, v1/plain/encrypted and v2 indexes, complete script entries, bounded unknown/video evidence, hashes and unchanged sources:',base)
