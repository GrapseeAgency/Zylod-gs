import { cache, type ReactNode } from 'react'
import type { Metadata } from 'next'
import { db } from '@/lib/db'
import { MarketplaceEntry } from '@/components/marketplace-entry'

type SearchParams = Promise<Record<string,string|string[]|undefined>>
const brandTitle = 'Zylod — B2B Wholesale Marketplace'
const single = (value?:string|string[]) => typeof value === 'string' ? value : ''
// Only public, approved listings may contribute metadata or no-script HTML.
// The SPA/API continue checking product availability on every active purchase.
const publicProduct = cache(async (id:string)=>{
  if (!id) return null
  try {
    return await db.products.findFirst({
      where:{isActive:true,isApproved:true,OR:[{id},{slug:id}]},
      select:{id:true,name:true,description:true,basePrice:true,moq:true,unit:true,thumbnailUrl:true,bundleSize:true,
        supplier:{select:{companyName:true,verificationStatus:true}},
        priceTiers:{orderBy:{minQty:'asc'},select:{minQty:true,maxQty:true,pricePerUnit:true}},
        _count:{select:{variants:true}}}
    })
  } catch { return null }
})
function productId(p:Awaited<SearchParams>){return single(p.productId)||single(p.id)||single(p.slug)}
export async function generateMetadata({searchParams}:{searchParams:SearchParams}):Promise<Metadata> {
  const p=await searchParams
  const page=single(p.page)||'home'
  if(page!=='product-detail') return page==='home'?{title:brandTitle}:{title:brandTitle,robots:{index:false,follow:true}}
  const product=await publicProduct(productId(p))
  if(!product) return {title:'Product unavailable | Zylod',robots:{index:false,follow:true}}
  const title=product.name+' | Zylod Wholesale'
  const description=[product.description?.trim().slice(0,155), 'Minimum '+product.moq+' '+(product.unit||'units')].filter(Boolean).join(' · ')
  return {title,description,openGraph:{title,description,type:'website'},robots:{index:true,follow:true}}
}
export default async function Home({searchParams}:{searchParams:SearchParams}){
  const params=await searchParams
  const product=single(params.page)==='product-detail'?await publicProduct(productId(params)):null
  let fallback: ReactNode=null
  if(product){
    const tier=product.priceTiers.find(t=>product.moq>=t.minQty && (t.maxQty===null||product.moq<=t.maxQty))
    const price=tier?.pricePerUnit??product.basePrice
    const hasVariants=product._count.variants>0
    const unit=(product.bundleSize??0)>1?'bundle':product.unit
    fallback=<main className="mx-auto max-w-4xl p-4 sm:p-8 space-y-4">
      <a href="/?page=home" className="inline-flex min-h-11 items-center text-primary text-sm font-semibold">Zylod marketplace</a>
      <div className="grid sm:grid-cols-2 gap-5">
        {product.thumbnailUrl&&<img src={product.thumbnailUrl} alt={product.name} className="w-full max-h-96 object-contain rounded-2xl bg-muted"/>}
        <div className="space-y-3">
          <h1 className="text-xl sm:text-2xl font-bold">{product.name}</h1>
          {product.supplier?.companyName&&<p className="text-sm text-muted-foreground">{product.supplier.companyName}</p>}
          <p className="font-bold text-primary text-xl">{hasVariants?'Base price: ':''}৳{(hasVariants?product.basePrice:price).toLocaleString('en-US')} / {unit}</p>
          <p className="text-sm">Minimum order: {product.moq.toLocaleString('en-US')} {unit}</p>
          {!hasVariants&&<p className="text-sm">Minimum goods cost: ৳{(price*product.moq).toLocaleString('en-US')} before delivery</p>}
          {product.description&&<p className="text-sm leading-relaxed">{product.description}</p>}
          <p className="text-sm text-muted-foreground">Enable JavaScript to compare current availability and place an order.</p>
        </div>
      </div>
    </main>
  }
  return <MarketplaceEntry fallback={fallback}/>
}
