import {db} from '@/lib/db'
import {withApiCache} from '@/lib/api-cache'

type Edge={id:string;parentId:string|null;slug:string}
type Category=Edge&{name:string;iconUrl:string|null;sortOrder:number}
type Node=Category&{children:Node[];productCount:number;supplierCount:number;hasChildren:boolean;childCount:number;_count:{products:number;children:number}}

/** Only active records reachable from an actual root may participate. A row
 * has one parent, so a disconnected cycle cannot be reached or become a root.
 * Iteration avoids a fixed number of SQL joins or recursive application calls. */
export function rootedPublicCategoryTree<T extends Edge>(rows:T[]){
  const children=new Map<string|null,T[]>()
  for(const row of rows){const group=children.get(row.parentId);if(group)group.push(row);else children.set(row.parentId,[row])}
  const roots=children.get(null)??[],queue=[...roots],reachable=new Map<string,T>()
  for(let i=0;i<queue.length;i++){
    const row=queue[i];if(reachable.has(row.id))continue
    reachable.set(row.id,row)
    for(const child of children.get(row.id)??[])queue.push(child)
  }
  return {roots,reachable,children}
}

export class CategoryFilterMismatch extends Error {}
export async function publicCategoryBranch(slug:string|null,id:string|null):Promise<string[]>{
  if(id!==null&&(!id.length||id.length>200))throw new CategoryFilterMismatch()
  const graph=rootedPublicCategoryTree(await db.categories.findMany({where:{isActive:true},select:{id:true,parentId:true,slug:true}}))
  const byId=id?graph.reachable.get(id):undefined
  const bySlug=slug?[...graph.reachable.values()].find(row=>row.slug===slug):undefined
  if(id&&slug&&(!byId||!bySlug||byId.id!==bySlug.id))throw new CategoryFilterMismatch()
  const selected=byId??bySlug
  if(!selected)return []
  const ids=[selected.id]
  for(let i=0;i<ids.length;i++){for(const child of graph.children.get(ids[i])??[])ids.push(child.id)}
  return ids
}

export function cachedPublicCategoryDirectory(){
  return withApiCache('categories:tree:directory',{ttlMs:5*60_000,staleMs:24*60*60_000},async()=>{
    // Both counts and category edges come from one database read snapshot.
    const {categories,groups}=await db.$transaction(async tx=>{
      const categories=await tx.categories.findMany({where:{isActive:true},select:{id:true,name:true,slug:true,parentId:true,iconUrl:true,sortOrder:true},orderBy:[{sortOrder:'asc'},{id:'asc'}]})
      const groups=await tx.products.groupBy({by:['categoryId','supplierId'],where:{isActive:true,isApproved:true},_count:{_all:true}})
      return {categories,groups}
    })
    const counts=new Map<string,{products:number;suppliers:number}>()
    for(const row of groups){const total=counts.get(row.categoryId)??{products:0,suppliers:0};total.products+=row._count._all;total.suppliers++;counts.set(row.categoryId,total)}
    const graph=rootedPublicCategoryTree(categories),nodes=new Map<string,Node>()
    for(const row of graph.reachable.values()){
      const count=counts.get(row.id),childCount=graph.children.get(row.id)?.length??0
      nodes.set(row.id,{...row,productCount:count?.products??0,supplierCount:count?.suppliers??0,
        childCount,hasChildren:childCount>0,children:[],_count:{products:count?.products??0,children:childCount}})
    }
    const roots:Node[]=[]
    for(const node of nodes.values()){if(node.parentId===null)roots.push(node);else nodes.get(node.parentId)!.children.push(node)}
    return roots
  })
}
