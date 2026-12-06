"""Heliodor discovery is exact, includes nested roots, bounded and read-only."""
import hashlib,json,os,pathlib,subprocess,tarfile,tempfile
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-heliodor-'));root=base/'gal'
for pub in ['Heliodor','Heliodor-extra','Casket']:
 for game in ['Game A','Group/Game B']:
  d=root/'[G]'/pub/game;d.mkdir(parents=True)
  (d/'game.exe').write_bytes(b'MZ'+bytes(512000))
  (d/'data.xp3').write_bytes(b'XP3'+bytes(900000))
  (d/'game.ini').write_text('[game]\ntitle=probe\n')
  (d/'save').mkdir();(d/'save/private.sav').write_bytes(b'PRIVATE')
  (d/'全CG存档').mkdir();(d/'全CG存档/system.dat').write_bytes(b'PRIVATE')
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')}
env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_OUT=str(base/'out'),GAL_COLLECT_RULES='^publisher:heliodor-probe$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
rows=(base/'out/games.tsv').read_text();assert rows.count('\n')==3,rows
assert 'Heliodor-extra'not in rows and 'Casket'not in rows and 'Group/Game B'in rows
j=json.loads((base/'out/info.json').read_text());assert j['publisher']=='Heliodor'and j['sourceReadOnly']
assert j['rule']=='publisher:heliodor-probe'
for archive in(base/'out').glob('*.part-*'):
 with tarfile.open(archive)as t:
  names=t.getnames();j=json.load(t.extractfile(next(n for n in names if n.endswith('__engine_probe/index.json'))))
  assert j['sourceReadOnly']and j['sampleBytes']<=4*1024*1024
  assert not any('private.sav'in n for n in names)
  assert not any('存档' in row['path'] for row in j['files'])
  for row in j['files']:
   for part in row['parts']:
    data=t.extractfile(next(n for n in names if n.endswith('/'+part['name']))).read()
    assert hashlib.sha256(data).hexdigest()==part['sha256']
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS Heliodor exact publisher and nested games, bounded SHA evidence, save exclusion, unchanged source:',base)

import struct,zlib
def chunk(kind,data=b''):
 return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data))
png=(bytes.fromhex('89504e470d0a1a0a')+chunk(b'IHDR',struct.pack('>IIBBBBB',1,2,8,6,0,0,0))+
 chunk(b'tEXt',b'Comment\0pos,-20,30,1,1,2,ani')+chunk(b'IDAT',zlib.compress(bytes([0,255,0,0,255])*2))+chunk(b'IEND'))
for game in ['Game A','Group/Game B']:
 d=root/'[G]/Heliodor'/game
 entries=[('script\\scene01.ast',b'wrapper'),('script\\main.ast',b'astver = 2.0\n'+b'A'*12000),('system\\config.lua',b'width=1280'),('image\\fg\\ale\\ale_z1.png',png)]
 isz=4+sum(16+len(name.encode())for name,data in entries)
 offset=isz+7;index=struct.pack('<I',len(entries));body=b''
 keydata=[]
 for name,data in entries:
  encoded=name.encode();index+=struct.pack('<I',len(encoded))+encoded+struct.pack('<III',0,offset,len(data));offset+=len(data);keydata.append(data)
 key=hashlib.sha1(index).digest()
 for data in keydata:body+=bytes(x^key[i%20]for i,x in enumerate(data))
 (d/'root.pfs').write_bytes(b'pf8'+struct.pack('<I',isz)+index+body)
before={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
env.update(GAL_COLLECT_OUT=str(base/'detail'),GAL_COLLECT_RULES='^publisher:heliodor-detail$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
for archive in(base/'detail').glob('*.part-*'):
 with tarfile.open(archive)as t:
  names=t.getnames();j=json.load(t.extractfile(next(n for n in names if n.endswith('__heliodor/index.json'))))
  assert len(j['archives'])==1 and len(j['archives'][0]['entries'])==4
  assert any(row['nativeName']=='system/config.lua'for row in j['files'])
  assert len([row for row in j['files']if row['kind']=='complete-native-entry'])==3
  for row in j['files']:
   data=t.extractfile(next(n for n in names if n.endswith('/'+row['name']))).read()
   assert len(data)==row['bytes']and hashlib.sha256(data).hexdigest()==row['sha256']
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS complete PFS indexes, bounded encrypted native AST/table entries, SHA evidence and unchanged source')
env.update(GAL_COLLECT_OUT=str(base/'followup'),GAL_COLLECT_RULES='^publisher:heliodor-followup$')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root)],env=env,capture_output=True,text=True)
assert r.returncode==0,(r.stdout+r.stderr)[-4000:]
for archive in(base/'followup').glob('*.part-*'):
 with tarfile.open(archive)as t:
  j=json.load(t.extractfile(next(n for n in t.getnames()if n.endswith('__heliodor/index.json'))))
  assert len(j['portraitMetadata'])==1
  row=j['portraitMetadata'][0];assert row['width']==1 and row['height']==2
  assert row['comments']==['Comment\0pos,-20,30,1,1,2,ani']
  assert not any(r['nativeName'].endswith('.png')for r in j['files'])
assert before=={str(p):hashlib.sha256(p.read_bytes()).hexdigest()for p in root.rglob('*')if p.is_file()}
print('PASS encrypted PNG chunk metadata and strip dimensions without PNG pixel payloads or source changes')
