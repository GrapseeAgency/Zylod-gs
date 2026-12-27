import {NextRequest,NextResponse} from 'next/server'
import {readMapWorkerAsset} from '@/lib/map-worker-assets'

export const runtime='nodejs'

/** Version-bound, same-origin public MapLibre worker/runtime modules. The
 * executable bytes are the installed package's exact two allowlisted assets,
 * not a remote script, generic filesystem path, or caller-supplied URL. */
export async function GET(_request:NextRequest,{params}:{params:Promise<{version:string;asset:string}>}){
 const {version,asset}=await params
 try{
  const bytes=await readMapWorkerAsset(version,asset)
  if(!bytes)return new NextResponse(null,{status:404})
  return new NextResponse(new Uint8Array(bytes),{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'public, max-age=31536000, immutable'}})
 }catch{
  return new NextResponse(null,{status:503,headers:{'Cache-Control':'no-store'}})
 }
}
