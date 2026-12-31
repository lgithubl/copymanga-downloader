// gal-layout is distributed on its own; keep its embedded parser byte-identical
// to the server implementation, without a runtime import or package download.
import { readFile, writeFile } from 'node:fs/promises'
const main=new URL('../tag-scripts/gal-layout/main.js',import.meta.url)
const source=await readFile(new URL('../../web/library/gal/crowd-assets.mjs',import.meta.url),'utf8')
const profiles=JSON.parse(await readFile(new URL('../../web/library/gal/crowd-profiles.json',import.meta.url),'utf8'))
const section=(from,to)=>{const start=source.indexOf(from),end=to?source.indexOf(to,start):source.length;if(start<0||end<start)throw Error('CROWD source boundary changed');return source.slice(start,end).trimEnd()}
const parts=[section('export const isCrowdEncrypted','// count + entries + names.'),section('// ---------- keyword → opcode from the game exe ----------','// *_define.dat: recollection titles'),section('// ---------- opcode table without a readable exe ----------')]
const body=parts.join('\n\n').replace(/^export (const|function|async function) /gm,'$1 ')
const block="const CROWD = (() => {\n  const MAX = 512 * 1024 * 1024\n  const sjis = new TextDecoder('shift_jis')\n\n"+body.split('\n').map(l=>l?'  '+l:'').join('\n')+'\n\n  return { crowdDecrypt, crowdOpcodes, decodeSce, crowdInferTable, crowdStringCoverage }\n})()'
let text=await readFile(main,'utf8')
const start=text.indexOf('const CROWD = (() => {'),end=text.indexOf('})()',start)+4
if(start<0||end<start)throw Error('CROWD embedded parser boundary changed')
text=text.slice(0,start)+block+text.slice(end)
text=text.replace(/^const CROWD_PROFILES = .*$/m,()=> 'const CROWD_PROFILES = '+JSON.stringify(profiles))
await writeFile(main,text)
console.log('Synchronized CROWD parser and',profiles.length,'verified profiles')
