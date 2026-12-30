import {createHash} from 'node:crypto'
import {decimalIdentity} from './ordinary-price-precondition'

/** Preserve the original digits (including changes a Float would discard),
 * JSON types, array order and string contents; object order and equivalent
 * numeric spellings do not turn a genuine retry into a new sourcing need. */
export function commercialRequestFingerprint(text:string,body:unknown){
  const source=JSON.parse(text.replace(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,x=>x.startsWith('"')?x:JSON.stringify(x)))
  const canonical=(v:unknown,raw:unknown):unknown=>{
    if(typeof v==='number')return ['n',decimalIdentity(raw)??String(raw)]
    if(Array.isArray(v))return ['a',v.map((e,i)=>canonical(e,(raw as unknown[])[i]))]
    if(v&&typeof v==='object')return ['o',Object.keys(v).sort().map(k=>[k,canonical((v as Record<string,unknown>)[k],(raw as Record<string,unknown>)[k])])]
    return ['v',v]
  }
  return createHash('sha256').update(JSON.stringify(canonical(body,source))).digest('hex')
}
