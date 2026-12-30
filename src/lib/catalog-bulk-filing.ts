import {parseReviewedSampleItem,type SampleItem} from './sample-request-terms'
import {exactPurchaseQuantity} from './purchase-quantity'

export type CatalogBulkLine={productId:string;variantId:string|null;quantity:number;expectedItem:SampleItem;expectedUnitPrice:number;expectedCurrency:'BDT'}
export type CatalogBulkFiling={buyerId:string;key:string;items:CatalogBulkLine[]}
const slot=(id:string)=>'zylod:catalog-bulk:pending:v1:'+id
export function storedCatalogFiling(buyerId:string):CatalogBulkFiling|null{
  const raw=sessionStorage.getItem(slot(buyerId));if(!raw)return null
  const f=JSON.parse(raw)
  if(!f||f.buyerId!==buyerId||typeof f.key!=='string'||!/^[-a-zA-Z0-9_]{16,100}$/.test(f.key)||!Array.isArray(f.items)||!f.items.length||f.items.length>50||
    !f.items.every((x:CatalogBulkLine)=>typeof x?.productId==='string'&&!!x.productId&&typeof x.expectedUnitPrice==='number'&&x.expectedUnitPrice>0&&x.expectedCurrency==='BDT'&&
       exactPurchaseQuantity(x.quantity)!==null&&parseReviewedSampleItem(x.expectedItem)?.productId===x.productId&&x.expectedItem.variantId===x.variantId))throw Error('Invalid pending catalog action.')
  return f
}
export function saveCatalogFiling(f:CatalogBulkFiling){sessionStorage.setItem(slot(f.buyerId),JSON.stringify(f))}
export function clearCatalogFiling(f:CatalogBulkFiling){
  if(storedCatalogFiling(f.buyerId)?.key===f.key)sessionStorage.removeItem(slot(f.buyerId))
}
