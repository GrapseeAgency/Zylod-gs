export type Sections=Record<string,unknown>
export const storyText=['foundedYear','factorySizeSqFt','workforceCount','productionCapacityMonthly','aboutBio'] as const
export const storyLists=['mainExportMarkets','certifications','factoryPhotos','machineryList'] as const
export const storyKeys=[...storyText,...storyLists] as const
export function sectionObject(raw:unknown):Sections|null{
  if(raw===null||raw===undefined)return {}
  try{
    const value=typeof raw==='string'?JSON.parse(raw):raw
    return typeof value==='object'&&value!==null&&!Array.isArray(value)?value as Sections:null
  }catch{return null}
}
export function sectionSnapshot(sections:Sections,keys:readonly string[]){
  return Object.fromEntries(keys.map(key=>[key,Object.hasOwn(sections,key)?sections[key]:null]))
}
export function readStoreStory(raw:unknown){
  const sections=sectionObject(raw)
  if(!sections)return null
  const text=(k:string)=>typeof sections[k]==='string'?(sections[k] as string).trim():''
  const list=(k:string)=>Array.isArray(sections[k])?(sections[k] as unknown[]).filter((x):x is string=>typeof x==='string'&&!!x.trim()):[]
  return {foundedYear:text('foundedYear'),factorySizeSqFt:text('factorySizeSqFt'),workforceCount:text('workforceCount'),
    productionCapacityMonthly:text('productionCapacityMonthly'),aboutBio:text('aboutBio'),mainExportMarkets:list('mainExportMarkets'),
    certifications:list('certifications'),factoryPhotos:list('factoryPhotos'),machineryList:list('machineryList')}
}
