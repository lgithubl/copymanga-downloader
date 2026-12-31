export function crowdPlaybackFixture(){
  const strings=['opening','repeat','finish','repeated once','repeated twice','ending','opening.svg','red.svg','blue.svg','green.svg']
  const v=['v','S',1],rows=[
    ['Label',['Mem01']],['FlagSet',[v,0]],['CgFull',[6]],['Text',[0]],['Label',['Menu']],['Select',[[1,1],[2,2]]],
    ['SelectDefault',[1]],['Goto',['Repeat']],['SelectDefault',[2]],['Goto',['Finish']],
    ['Label',['Repeat']],['FlagAdd',[v,1]],['If',[v,2,'First'],'<'],['CgFull',[8]],['Text',[4]],['Goto',['Menu']],
    ['Label',['First']],['CgFull',[7]],['Text',[3]],['Goto',['Menu']],['Label',['Finish']],['CgFull',[9]],['Text',[5]],['VideoEnd',[]]
  ]
  const labels=Object.fromEntries(rows.flatMap(([n,a],i)=>n==='Label'?[[a[0],i+1]]:[]))
  const ops=rows.map(([n,a,e],i)=>[i+1,n,n==='Goto'?[labels[a[0]]]:n==='If'?[a[0],a[1],labels[a[2]]]:a,...(e?[e]:[])])
  return{format:'crowd-context/1',program:{ops,labels,strings},media:Object.fromEntries(strings.slice(6).map(n=>['cg/'+n,n]))}
}
