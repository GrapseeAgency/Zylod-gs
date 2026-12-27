// Pure shared buyer/seller quantity validation, including actual Bengali zero entry.
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import assert from 'node:assert/strict'
const compile=name=>ts.transpileModule(fs.readFileSync(new URL('../../src/lib/'+name+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText
const search={exports:{},URLSearchParams};vm.runInNewContext(compile('wholesale-search-query'),search)
const quantity={exports:{},require:id=>{assert.equal(id,'@/lib/wholesale-search-query');return search.exports}}
vm.runInNewContext(compile('purchase-quantity'),quantity)
const {exactPurchaseQuantity,exactNonNegativePurchaseQuantity}=quantity.exports
const cases=[
  [0,0],['0',0],['০',0],['০.০০',0],[' ০.০0০ ',0],['০০০,০০০.০০',0],['০,০০০',0],['0,000.000',0],
  ['০e-২০০',0],['.০',0],['-০',0],['+',null],['',null],['  ',null],[null,null],[false,null],
  ['০,০',null],['0,00.0',null],['০..০',null],['1e-400',null],['১e-৪০০',null],['০.০০১',null],
  ['0,000.000000001',null],['1.230000001',null],['১.২৫০০',1.25],['১,০০০.২৫',1000.25],['০.১২',0.12],[-1,null],
]
for(const [raw,expected] of cases)assert.equal(exactNonNegativePurchaseQuantity(raw),expected,String(raw))
for(const z of ['০','০.০০','0','0,000',0])assert.equal(exactPurchaseQuantity(z),null)
console.log('PASS all '+cases.length+' nonnegative cases and positive-only zero behavior')
