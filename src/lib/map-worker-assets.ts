import {readFile} from 'node:fs/promises'
import {join} from 'node:path'

// MapLibre v6 uses a native ES module worker with a relative import of its
// shared module. The application's bundler does not preserve that relative
// layout; serve precisely the two installed public runtime assets together.
const runtimeAssets = {
 'maplibre-gl-worker.mjs':'maplibre-gl-worker.mjs',
 'maplibre-gl-shared.mjs':'maplibre-gl-shared.mjs',
} as const
const packageDirectory=join(process.cwd(),'node_modules','maplibre-gl')

export async function readMapWorkerAsset(version:string,asset:string){
 if(!Object.hasOwn(runtimeAssets,asset))return null
 const metadata=JSON.parse(await readFile(join(packageDirectory,'package.json'),'utf8'))
 if(typeof metadata.version!=='string'||metadata.version!==version)return null
 const file=runtimeAssets[asset as keyof typeof runtimeAssets]
 return readFile(join(packageDirectory,'dist',file))
}
