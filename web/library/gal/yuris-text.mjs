// External ERIS scenario source stored in YPF. Data parser only; never eval game code.
import path from 'node:path'
import {createHash} from 'node:crypto'
import {mkdir,writeFile} from 'node:fs/promises'
import {readNativeEntry} from './native-vn-archives.mjs'
const encoders={en:'shift_jis','zh-CN':'gbk','zh-TW':'big5'}
export const yurisTextLanguage=name=>/^sc_cn_scenario\//i.test(name)?'zh-CN':/^sc_tw_scenario\//i.test(name)?'zh-TW':/^scenario\//i.test(name)?'en':null
const quoted=value=>{const b=Buffer.from('"'+String(value).replaceAll('\\','\\\\').replaceAll('\n','\\n')+'"','utf8'),head=Buffer.alloc(3);head[0]=0x4d;head.writeUInt16LE(b.length,1);return Buffer.concat([head,b]).toString('hex')}
const numeric=value=>{const b=Buffer.alloc(7);b[0]=0x49;b.writeUInt16LE(4,1);b.writeInt32LE(Math.trunc(value),3);return b.toString('hex')}
const argsOf=line=>{const result=[];let text='',quote='',escape=false,depth=0;for(const c of line){if(escape){text+=c;escape=false;continue}if(c==='\\'&&quote){text+=c;escape=true;continue}if(quote){text+=c;if(c===quote)quote='';continue}if(c==='"'||c==="'"){quote=c;text+=c;continue}if(c==='(')depth++;if(c===')')depth--;if(c===','&&!depth){result.push(text.trim());text=''}else text+=c}result.push(text.trim());return result.map(s=>/^(["']).*\1$/s.test(s)?s.slice(1,-1).replace(/\\(["'\\])/g,'$1'):/^-?(?:\d+(?:\.\d+)?|0x[0-9a-f]+)$/i.test(s)?Number(s):s)}
const uncomment=line=>{let q='',escape=false;for(let i=0;i<line.length;i++){const c=line[i];if(escape){escape=false;continue}if(c==='\\'&&q){escape=true;continue}if(q){if(c===q)q='';continue}if(c==='"'||c==="'")q=c;else if(c==='/'&&line[i+1]==='/')return line.slice(0,i)}return line}
export function compileYurisText(text,{name,id,language='en',stage=[1280,960]}={}){
 const commands=[],labels=[]
 const add=(kind,args,line)=>commands.push({name:kind,op:0,args,at:line,line,pc:commands.length})
 const call=(label,values,line)=>add('GOSUB',[{name:'#',hex:quoted(label)},...values.flatMap((v,i)=>v===''?[]:[{name:(typeof v==='number'?'PINT':'PSTR')+(i?i+1:''),hex:typeof v==='number'?numeric(v):quoted(v)}])],line)
 for(const [i,raw]of text.replace(/^\ufeff/,'').split(/\r?\n/).entries()){
  const line=uncomment(raw).trim();if(!line)continue
  if(line.startsWith('#')){labels.push({name:line.slice(1).trim(),pc:commands.length,script:id});continue}
  const m=/^\\([\w.]+)\s*(?:\(([\s\S]*)\))?\s*$/.exec(line)
  if(!m){add('SOURCE',[],i+1);continue}
  const fn=m[1],a=m[2]!==undefined?argsOf(m[2]):[],upper=fn.toUpperCase()
  if(['LE','LC','LT','LJ'].includes(upper)){if(a[0]!==undefined)add('WORD',[{name:'',hex:Buffer.from(String(a[0]),'utf8').toString('hex')}],i+1)}
  else if(['DRAWBG','BG','DRAWCG'].includes(upper))call(upper==='DRAWCG'?'MAC.EV':'MAC.BG',[a[0]],i+1)
  else if(upper==='BGM'||upper==='VO'||/^SE\d*$/.test(upper))call('es.SND',[upper==='BGM'?1:upper==='VO'?21:11,a[0]||''],i+1)
  else if(/^(?:BGM|SE(?:\d+)?|VO)\.STOP(?:\.ALL)?$/.test(upper))call('_reader.sound.stop',[upper.split('.')[0].replace(/\d+$/,'')],i+1)
  else if(/^BG[VF]\d*$/.test(upper))call('_reader.bgvoice',[fn,a[0]||''],i+1)
  else if(/^BG[VF](?:\d+)?\.STOP(?:\.ALL)?$/.test(upper))call('_reader.bgvoice.stop',[fn],i+1)
  else if(/^SP\.(CG|BG|EV|ST)$/.test(upper))call('es.SP.CG.SET',[0,a[0]],i+1)
  else if(upper==='SP.GO')call('es.SP.SET.SET',[a[0]||'BG'],i+1)
  else if(upper==='SP.DEL')call('es.SP.DEL.SET',[a[0]||'BG'],i+1)
  else if(upper==='SP.WA')call('es.SP.WA.SET',[a[0]||'BG',0,0],i+1)
  else if(/^SP\.(Z|2)(XYZ|XY|XZ|YZ|BXY|A|X|Y|Z|BX|BY)$/.test(upper)){
    const q=/^SP\.(Z|2)(.*)$/.exec(upper),count=['XYZ'].includes(q[2])?3:['XY','XZ','YZ','BXY'].includes(q[2])?2:1,values=q[1]==='Z'?[...a.slice(0,count),...a.slice(0,count),...a.slice(count)]:a
    call('es.SP.'+q[2]+'.SET',values,i+1)
  }
  else if(/^CM\.(Z|2|S)(XYZ|XY|XZ|YZ|X|Y|Z)$/.test(upper))call('_reader.camera',[upper,...a],i+1)
  else if(upper==='CM.GO'||upper==='CM.WA')add('PREP',[],i+1)
  else if(upper==='FIN'||upper==='FOUT')call('MAC.'+upper,[a[0]||0,'',a[1]||''],i+1)
  else if(upper==='WA')call('es.WA.SET',[a[0]||0],i+1)
  else if(upper==='RETURN'||upper==='RP.END'){add('RETURN',[],i+1)}
  else if(upper==='GOSUB'||upper==='GO')call(String(a[0]||''),[],i+1)
  else if(upper==='UI.RELOAD'||upper==='L'||upper==='G'){add('PREP',[],i+1)}
  else call(fn,a,i+1)
 }
 return{format:'yuris-ystb/1',externalText:true,encoding:'utf-8',language,name,id,stage,commands,labels}
}
export async function expandYurisText({file,arcName,entries,cfg,outRoot,budget}){
 const stem=path.basename(arcName,path.extname(arcName)),metadata={format:'yuris-catalog/1',profile:'external-text',programs:[],replay:[]},result={entries:entries.length,scripts:0,res:0,skipped:0,bad:[]}
 for(const e of entries){const logical=e.name.replaceAll('\\','/'),language=yurisTextLanguage(logical);if(!language||!logical.toLowerCase().endsWith('.txt')){result.skipped++;continue}
  const b=await readNativeEntry(file,e);budget.bytes+=b.length;if(budget.bytes>budget.limit)throw Error('YU-RIS text expanded byte limit')
  const id=1000000000+parseInt(createHash('sha1').update(logical.toLowerCase()).digest('hex').slice(0,8),16),text=new TextDecoder(encoders[language]).decode(b),d=compileYurisText(text,{name:logical,id,language})
  if(!d.commands.some(c=>c.name==='WORD')){result.skipped++;continue}
  const script=logical.replace(/\.txt$/i,'.yuris'),rel=cfg.dir+'/script/'+stem+'/'+script,body=JSON.stringify(d),dest=path.join(outRoot,'script',stem,...script.split('/'));budget.bytes+=Buffer.byteLength(body);if(budget.bytes>budget.limit)throw Error('YU-RIS text JSON byte limit')
  await mkdir(path.dirname(dest),{recursive:true});await writeFile(dest,body);metadata.programs.push({id,name:logical,rel,labels:d.labels,language});result.scripts++
  if(/h[_\d]|_h\b/i.test(path.basename(logical))||/\\RP\.END\s*\(/i.test(text))metadata.replay.push({label:path.basename(logical,'.txt'),target:{script:id,pc:0},language})
 }
 const dest=path.join(outRoot,'res',stem,'native-catalog.json');await mkdir(path.dirname(dest),{recursive:true});await writeFile(dest,JSON.stringify(metadata));return result
}
