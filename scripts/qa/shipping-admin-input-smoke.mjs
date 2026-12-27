import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import assert from 'node:assert/strict'
const modules={}
const compile=name=>{
 if(modules[name])return modules[name].exports
 const scope={exports:{},module:{},URLSearchParams,require:id=>compile(id.replace('./',''))}
 modules[name]=scope
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../../src/lib/'+name+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,scope)
 return scope.exports
}
const {parseShippingRateDraft:parse,isExactBdtAmount:cash}=compile('shipping-admin-input')
const {formatSettlementBdt:fmt,purchasableUnitLabel:unit}=compile('settlement-display')
const valid={zoneId:'z',methodId:'m',weightMin:'০.১২৫',weightMax:'০.২৫০',price:'২১.২৫',freeAbove:''}
const exact=parse(valid);assert.equal(JSON.stringify(exact),JSON.stringify({zoneId:'z',methodId:'m',weightMin:.125,weightMax:.25,price:21.25,freeAbove:null}))
const zero=parse({...valid,weightMin:'০',weightMax:'',price:'০.০০',freeAbove:'০'});assert.equal(JSON.stringify(zero),JSON.stringify({zoneId:'z',methodId:'m',weightMin:0,weightMax:null,price:0,freeAbove:0}))
for(const change of [{zoneId:''},{methodId:''},{weightMin:''},{price:''},{weightMax:'0.1'},{price:'২১.২৫১'},{price:'২,১.২৫'},{freeAbove:'১.০০১'},{freeAbove:' 2abc'},{weightMin:'-1'},{weightMin:'100001'},{weightMin:'2e2'},{weightMax:'৩,৩.০'}])assert.equal(parse({...valid,...change}),null,JSON.stringify(change))
for(const value of [0,21.25,10.01,1_000_000,10_000_000])assert.equal(cash(value),true)
for(const value of [-1,21.251,Infinity,NaN,5.00001])assert.equal(cash(value),false)
assert.equal(fmt(25.75),'৳25.75');assert.equal(fmt(0),'৳0.00');assert.equal(fmt(126),'৳126.00');assert.equal(fmt(NaN),'—')
assert.equal(unit('pcs',25),'bundle (25 pcs)');assert.equal(unit('kg',25),'bundle (25 kg)');assert.equal(unit('kg',null),'kg')
console.log('Shipping operator input and BDT/bundle settlement display: 32 exact assertions passed')
