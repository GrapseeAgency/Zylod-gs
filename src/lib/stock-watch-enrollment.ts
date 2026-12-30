import { checkoutTransaction } from '@/lib/checkout-write'

/** Read present stock, match the *same* watch scope, and enroll on one
 * database snapshot. A former variant whose FK became null still has an
 * original variant label, so is never the buyer's listing-level watch. */
export async function enrollStockWatch(userId:string,productId:string,variantId:string|null) {
  return checkoutTransaction(false, async tx => {
    const product=await tx.products.findFirst({where:{id:productId,isActive:true,isApproved:true},
      select:{id:true,name:true,thumbnailUrl:true,stockQuantity:true,supplierId:true}})
    if(!product)return {status:404,error:'Product not found'} as const
    const variant=variantId===null?null:await tx.productVariants.findFirst({
      where:{id:variantId,productId},select:{id:true,variantName:true,variantValue:true,stockQuantity:true},
    })
    if(variantId!==null&&!variant)return {status:404,error:'Variant not found on this product'} as const
    if((variant?.stockQuantity??product.stockQuantity)>0)
      return {status:409,code:'already_in_stock',error:'This item is already in stock; no restock watch was created.'} as const
    const existing=await tx.stockAlerts.findFirst({where:{userId,productId,status:'active',variantId,
      ...(variantId===null?{variantLabel:null}:{})},select:{id:true}})
    if(existing)return {status:409,code:'watch_already_active',error:'An active stock watch already exists for this item.'} as const
    const variantLabel=variant?`${variant.variantName}: ${variant.variantValue}`.replace(/\s+/g,' ').trim():null
    const alert=await tx.stockAlerts.create({data:{userId,productId,variantId,variantLabel,
      productName:product.name,productImage:product.thumbnailUrl,status:'active'}})
    return {status:201,alert,product,variant,variantLabel} as const
  })
}
