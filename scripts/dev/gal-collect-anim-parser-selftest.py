"""Bounded read-only scenario collection, consolidated archive and whitelisted parser definitions."""
import pathlib,tempfile,json,hashlib,os,subprocess,tarfile
base=pathlib.Path(tempfile.mkdtemp(prefix='gal-anim-parser-'));root=base/'library/gal';game=root/'[G]/ANIM/Test';(game/'data').mkdir(parents=True);(root/'[G]/[]').mkdir()
(game/'game.exe').write_bytes(b'NO_EXECUTABLE')
(game/'data/test_sce.dat').write_bytes(b'SYNTHETIC_SCENARIO')
(game/'data/test_define.dat').write_bytes(b'SYNTHETIC_DEFINITION')
(game/'voice.ogg').write_bytes(b'NO_AUDIO')
ident=hashlib.sha1(b'gal:/data/library/gal/[G]/ANIM/Test').hexdigest();meta=base/'library-meta/gal'/ident[:2]/ident[2:4]/(ident+'.json');meta.parent.mkdir(parents=True)
table={'Command'+chr(65+i):i for i in range(8)}
meta.write_text(json.dumps({'config':{'game':{'id':'crowd::test'},'adapterOptions':{'crowd::sce':{'opcodes':{'table':table},'emoteSeed':'NO_SECRET'}}}}))
env={k:v for k,v in os.environ.items()if not k.startswith('GAL_COLLECT_')};env.update(GAL_COLLECT_DRYRUN='1',GAL_COLLECT_RULES='^publisher:anim-parser$',GAL_COLLECT_OUT=str(base/'out'))
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root/'[G]/[]')],env=env,capture_output=True,text=True,timeout=30)
assert r.returncode==0,(r.stdout+r.stderr)[-3000:]
archives=list((base/'out').glob('*.part-*'));assert len(archives)==1
with tarfile.open(archives[0])as t:
 files={m.name:t.extractfile(m).read()for m in t if m.isfile()}
assert len(files)==3
report=json.loads(files['g01/__anim_parser/index.json']);assert report['sourceReadOnly']
assert report['existingTables'][0]['table']==table
assert {f['source']for f in report['files']}=={'data/test_sce.dat','data/test_define.dat'}
assert all(b'NO_EXECUTABLE'not in b and b'NO_AUDIO'not in b and b'NO_SECRET'not in b for b in files.values())
for f in report['files']:assert hashlib.sha256(files['g01/'+f['name']]).hexdigest()==f['sha256']
assert(game/'data/test_sce.dat').read_bytes()==b'SYNTHETIC_SCENARIO'
assert len(list(game.iterdir()))==3
print('PASS one archive, exact scenario payloads and parser table whitelist, no media/program/secrets; source unchanged:',base)

# A normal PE plus a stored, uncompressed embedded image. Resource bodies are
# deliberately distinct so the section whitelist is checked against real bytes.
import struct
image=bytearray(0x600);image[:2]=b'MZ';struct.pack_into('<I',image,60,0x80);image[0x80:0x84]=b'PE\0\0';struct.pack_into('<HH',image,0x84,0x14c,4);struct.pack_into('<H',image,0x94,0xe0)
for i,(name,off,data)in enumerate([(b'.text',0x240,b'CODE_ONLY'),(b'.rdata',0x280,b'READONLY_ONLY'),(b'.rsrc',0x380,b'NO_RESOURCE_BODY'),(b'.data',0x300,b'STORED_CONSTANTS')]):
 q=0x80+24+0xe0+i*40;image[q:q+len(name)]=name;struct.pack_into('<II',image,q+16,len(data),off);image[off:off+len(data)]=data
other=root/'[G]/ANIM/Unparsed';other.mkdir();original=bytes(image)+bytes(4096-len(image))+bytes(image);(other/'game.exe').write_bytes(original)
env.update(GAL_COLLECT_RULES='^publisher:anim-program-sections$',GAL_COLLECT_OUT=str(base/'program-out'))
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root/'[G]/[]')],env=env,capture_output=True,text=True,timeout=30)
assert r.returncode==0,(r.stdout+r.stderr)[-3000:]
archives=list((base/'program-out').glob('*.part-*'));assert len(archives)==1
with tarfile.open(archives[0])as t:files={m.name:t.extractfile(m).read()for m in t if m.isfile()}
reports=[json.loads(b)for n,b in files.items()if n.endswith('index.json')];parts=[p for report in reports for p in report['files']]
assert len(parts)==8 and {p['section']for p in parts}=={'header','.text','.rdata','.data'}
assert {p['imageOffset']for p in parts}=={0,4096}
assert all(b'NO_RESOURCE_BODY'not in b and b'SYNTHETIC_SCENARIO'not in b and b'NO_SECRET'not in b for b in files.values())
assert(other/'game.exe').read_bytes()==original
print('PASS normal/embedded plain PE sections only; known items skipped, resources and source files unchanged')

# The two explicit incomplete program captures may exceed the ordinary 8MiB
# section limit; retain the full section rather than silently omitting it.
large=root/'[G]/ANIM/Large';large.mkdir();body=b'LARGE_CODE_BEGIN'+bytes(9*1024*1024)+b'LARGE_CODE_END'
image=bytearray(0x240);image[:2]=b'MZ';struct.pack_into('<I',image,60,0x80);image[0x80:0x84]=b'PE\0\0';struct.pack_into('<HH',image,0x84,0x14c,1);struct.pack_into('<H',image,0x94,0xe0)
q=0x80+24+0xe0;image[q:q+5]=b'.text';struct.pack_into('<II',image,q+16,len(body),len(image));original=bytes(image)+body;(large/'macho2.exe').write_bytes(original)
env['GAL_COLLECT_OUT']=str(base/'large-program-out')
r=subprocess.run(['bash','scripts/dev/gal-collect-run.sh',str(root/'[G]/[]')],env=env,capture_output=True,text=True,timeout=30)
assert r.returncode==0,(r.stdout+r.stderr)[-3000:]
with tarfile.open(next((base/'large-program-out').glob('*.part-*')))as t:files={m.name:t.extractfile(m).read()for m in t if m.isfile()}
gid,report=next((n.split('/')[0],json.loads(b))for n,b in files.items()if n.endswith('index.json')and any(f['source']=='macho2.exe'for f in json.loads(b)['files']))
part=next(f for f in report['files']if f['section']=='.text');assert files[gid+'/'+part['name']]==body
assert(large/'macho2.exe').read_bytes()==original
print('PASS explicit large program section is complete, source unchanged:',len(body))
