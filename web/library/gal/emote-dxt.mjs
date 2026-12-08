// BC3/DXT5 blocks, same channel convention as the existing Unity DXT path.
export function decodeEmoteDxt5(raw,width,height){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>32*1024*1024)throw Error('E-mote DXT dimensions invalid')
 const bw=Math.ceil(width/4),bh=Math.ceil(height/4);if(raw.length!==bw*bh*16)throw Error('E-mote DXT5 payload length invalid')
 const out=Buffer.alloc(width*height*4),rgb=n=>[Math.round((n>>>11)*255/31),Math.round(((n>>>5)&63)*255/63),Math.round((n&31)*255/31)]
 for(let by=0;by<bh;by++)for(let bx=0;bx<bw;bx++){
  const at=(by*bw+bx)*16,a=[raw[at],raw[at+1]],c=[rgb(raw.readUInt16LE(at+8)),rgb(raw.readUInt16LE(at+10))],bits=raw.readUInt32LE(at+12)
  if(a[0]>a[1])for(let k=1;k<=6;k++)a.push(Math.floor(((7-k)*a[0]+k*a[1])/7));else{for(let k=1;k<=4;k++)a.push(Math.floor(((5-k)*a[0]+k*a[1])/5));a.push(0,255)}
  c.push(c[0].map((v,i)=>Math.floor((2*v+c[1][i])/3)),c[0].map((v,i)=>Math.floor((v+2*c[1][i])/3)))
  for(let i=0;i<16;i++){const x=bx*4+i%4,y=by*4+(i>>>2);if(x>=width||y>=height)continue;const p=(y*width+x)*4,color=c[(bits>>>(i*2))&3],bit=i*3,offset=at+2+(bit>>>3),alpha=((raw[offset]|((raw[offset+1]||0)<<8))>>>(bit&7))&7;out[p]=color[0];out[p+1]=color[1];out[p+2]=color[2];out[p+3]=a[alpha]}
 }
 return out
}
