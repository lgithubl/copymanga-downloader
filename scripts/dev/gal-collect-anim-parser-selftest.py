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
