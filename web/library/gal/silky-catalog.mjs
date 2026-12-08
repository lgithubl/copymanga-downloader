import {open} from 'node:fs/promises'
import path from 'node:path'
import {readArcfamIndex} from './arcfam.mjs'
import {decodeMes,silkyPayload} from './silky.mjs'
export async function silkyNativeCatalog(cfg,arcs,lookup){
  const opts=cfg.nativeOptions||{},pattern=new RegExp(opts.storyPattern||'^(?:A[0-9]|H[0-9]|CHAPTER_)','i'),special=new RegExp(opts.specialPattern||'(?:^H[0-9]+$|_H$)','i'),cg=new RegExp(opts.cgMatch||'^(?:HG|EV_)','i'),scenes=[]
  for(const{file,rule}of arcs){if(!rule.kinds.has('script')||!/^script\.arc$/i.test(path.basename(file)))continue
    const index=await readArcfamIndex(file),handle=await open(file,'r')
    try{for(const e of index.entries){const name=e.name.replace(/\.MES$/i,'');if(!/\.MES$/i.test(e.name)||!pattern.test(name))continue
      if(e.size>16*1024*1024)throw Error('Silky catalog script size limit')
      const b=Buffer.alloc(e.size);if((await handle.read(b,0,b.length,e.offset)).bytesRead!==b.length)throw Error('Silky catalog script truncated')
      const d=decodeMes(silkyPayload(b,e),name);if(!d.ops.some(o=>o.op===10||o.op===11))continue
      const images=d.ops.filter(o=>o.op===51&&typeof o.arg==='string'&&/\.akb$/i.test(o.arg)),image=images.find(o=>cg.test(o.arg))||images[0],hit=image&&lookup.get(image.arg.toUpperCase())
      scenes.push({title:name,script:cfg.dir+'/script/'+path.basename(file,'.arc')+'/'+name+'.smes',special:special.test(name),...(hit?{thumb:hit.rel}:{})})
    }}finally{await handle.close()}
  }
  scenes.sort((a,b)=>a.title.localeCompare(b.title,'ja',{numeric:true}));return{format:'silky-native-catalog/1',scenes}
}
