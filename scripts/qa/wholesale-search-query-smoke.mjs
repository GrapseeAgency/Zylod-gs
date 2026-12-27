import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import assert from 'node:assert/strict'
const code=fs.readFileSync(new URL('../../src/lib/wholesale-search-query.ts',import.meta.url),'utf8')
const ctx={exports:{},URLSearchParams};vm.runInNewContext(ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,ctx)
const {normalizeWholesaleNumber:n,parseWholesaleProductQuery:p,wholesaleNavigationParams:nav,catalogSearchParams:qs,hasCatalogSearchIntent:intent}=ctx.exports
const amounts=[['৫০০',500],['1,000',1000],['১,০০০.৫০',1000.5],['12,34,567.89',1234567.89],['১,২৩,৪৫৬.৭৫',123456.75],['0',0],['০.২৫',.25],['12,34',undefined],['1,00',undefined],['1.2.3',undefined],['-50',undefined],['1e3',undefined],['৳500',undefined]]
for(const [input,want] of amounts)assert.equal(n(input),want,input)
const searches=[
 ['rice under ৫০০','rice',undefined,500,undefined],
 ['rice under 1,000','rice',undefined,1000,undefined],
 ['চাল under ১,০০০.৫০','চাল',undefined,1000.5,undefined],
 ['চাল ৫০০ টাকার নিচে','চাল',undefined,500,undefined],
 ['rice between ৫০০ and 1,000.25','rice',500,1000.25,undefined],
 ['cotton above ১,০০০','cotton',1000,undefined,undefined],
 ['rice moq ১২.৫ kg','rice',undefined,undefined,12.5],
 ['rice under 0','rice',undefined,0,undefined],
 ['rice under 1,00','rice under 1,00',undefined,undefined,undefined],
 ['rice under 1.2.3','rice under 1.2.3',undefined,undefined,undefined],
 ['SKU-500-2000','SKU-500-2000',undefined,undefined,undefined],
 ['চাল ৫০০ গ্রাম','চাল ৫০০ গ্রাম',undefined,undefined,undefined],
 ['rice under 500abc','rice under 500abc',undefined,undefined,undefined],
 ['under ৫০০','',undefined,500,undefined],
 ['rice 1,000 to 2,000.5','rice',1000,2000.5,undefined]
]
for(const [raw,clean,min,max,moq] of searches){const result=p(raw);assert.equal(result.raw,raw);assert.equal(result.cleanQuery,clean,raw);assert.equal(result.minPrice,min,raw);assert.equal(result.maxPrice,max,raw);assert.equal(result.moq,moq,raw)}
const filters=nav(p('চাল under ১,০০০.৫০ moq ১০'))
assert.equal(filters.query,'চাল');assert.equal(filters.maxPrice,'1000.5');assert.equal(filters.moq,'10')
assert.equal(qs(filters.query,filters,2).get('maxPrice'),'1000.5');assert.equal(qs(filters.query,filters,2).get('page'),'2')
assert.equal(qs(filters.query,filters,2).get('moq'),'10');assert.equal(qs('',{maxPrice:'0'}).get('maxPrice'),'0');assert.equal(intent('',{maxPrice:'0'}),true)
console.log(`${amounts.length+searches.length} numeric/intent cases and exact paginated filter transport passed`)

const aliasCtx={exports:{}}
vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../../src/lib/catalog-search-aliases.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,aliasCtx)
const terms=aliasCtx.exports.catalogSearchTerms
assert.equal(JSON.stringify(terms('rice')),JSON.stringify(terms('চাল')))
assert.equal(JSON.stringify(terms('Basmati rice')),JSON.stringify(terms('বাসমতি চাল')))
assert.equal(JSON.stringify(terms('চাল ৫০০ গ্রাম')),JSON.stringify(['চাল ৫০০ গ্রাম']))
assert.equal(JSON.stringify(terms('SKU-500-2000')),JSON.stringify(['SKU-500-2000']))
console.log('4 bounded bilingual alias cases passed; seller text remains unchanged')
