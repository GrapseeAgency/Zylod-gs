import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import assert from 'node:assert/strict'
const compile=name=>ts.transpileModule(fs.readFileSync(new URL('../../src/lib/'+name+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText
const search={exports:{},URLSearchParams};vm.runInNewContext(compile('wholesale-search-query'),search)
const explicit={exports:{},require:id=>{assert.equal(id,'./wholesale-search-query');return search.exports}};vm.runInNewContext(compile('explicit-wholesale-decimal'),explicit)
const parse=explicit.exports.explicitWholesaleHundredths
const cases=[
 ['০',1e9,0],['0.00',1e9,0],['০.০০',1e7,0],['২.২৫',1e9,225],['১.২৫',1e9,125],['৯৫.৫০',1e9,9550],['২১.২৫',1e7,2125],[' ২১.২৫ ',1e7,2125],['5',1e7,500],['5.1',1e7,510],['1,000.25',1e9,100025],['১,০০০.২৫',1e9,100025],['১,২৩,৪৫৬.৭৫',1e9,12345675],['12,34,567.89',1e9,123456789],['1২.৫0',1e9,1250],['10,000,000',1e7,1000000000],['10,000,000.01',1e7,null],['1,000,000,000.00',1e9,100000000000],['1000000000.01',1e9,null],['',1e9,null],[' ',1e9,null],['.25',1e9,null],['২.',1e9,null],['২.২৫০',1e9,null],['21.251',1e7,null],['1,2.25',1e9,null],['৯,৫.৫০',1e9,null],['1.2.3',1e9,null],['-1',1e9,null],['+1',1e9,null],['1e3',1e9,null],['৳৫০',1e7,null],['1 000',1e9,null],['12.34,5',1e9,null],['1',-1,null],['9007199254740991',Number.MAX_SAFE_INTEGER,null],
]
for(const [raw,max,expected] of cases)assert.equal(parse(raw,max),expected,raw)
assert.equal(parse('২.২৫',1e9)+parse('১.২৫',1e9)+parse('৯৫.৫০',1e9),parse('৯৯',1e9))
console.log(`${cases.length} strict explicit decimal input cases passed; integer hundredths preserve exact quantity conservation`)

const weight=explicit.exports.explicitShipmentWeightTicks
const weights=[
 ['০',0],['0.00000',0],['০.৪২৩',42300],['০.৪২২৯৯',42299],['0.00001',1],
 ['1.23456',123456],['১,০০,০০০',10000000000],['100000.00000',10000000000],
 ['100000.00001',null],['0.000001',null],['০.০০০০০১',null],['',null],[' ',null],
 ['.423',null],['0.',null],['1.2.3',null],['-1',null],['+1',null],
 ['1e-3',null],['1,2.3',null],['১,২৩৪.০০০০১',123400001],['1000000',null]
]
for(const [raw,expected] of weights)assert.equal(weight(raw),expected,raw)
assert.equal(weight('০.৪২৩')/explicit.exports.SHIPMENT_WEIGHT_TICKS_PER_KG,.423)
assert.equal(weight('0.00001')/explicit.exports.SHIPMENT_WEIGHT_TICKS_PER_KG,.00001)
console.log(`${weights.length} exact manual shipment-weight cases passed; distinct five-place kg ticks retain calculated weights without changing amount grids`)
