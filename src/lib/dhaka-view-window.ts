const dayMs=86400000,offset=21600000
export function dhakaViewWindow(period:string,anchor:string|null,now=new Date()){
 if(!['all','today','yesterday','this_week'].includes(period)||period==='all'&&anchor!==null)throw Error('INVALID_VIEW_PERIOD')
 const today=new Date(now.getTime()+offset).toISOString().slice(0,10),label=anchor??today
 if(!/^\d{4}-\d{2}-\d{2}$/.test(label)||label>today)throw Error('INVALID_DHAKA_ANCHOR')
 const d=new Date(label+'T00:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==label)throw Error('INVALID_DHAKA_ANCHOR')
 const start=d.getTime()-offset
 return {period,timezone:'Asia/Dhaka',weekStartsOn:'sunday',anchorDay:period==='all'?null:label,fromInclusive:period==='all'?null:new Date(start-(period==='this_week'?d.getUTCDay():period==='yesterday'?1:0)*dayMs),toExclusive:period==='all'?null:new Date(start+(period==='yesterday'?0:1)*dayMs)}
}
