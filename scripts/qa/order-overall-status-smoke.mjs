// Deterministic regression for the same helper imported by the buyer API and web history.
import ts from 'typescript'
import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import vm from 'node:vm'
const ctx={exports:{}}
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../../src/lib/order-overall-status.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,ctx)
const cases=[
 [[], 'pending'], [['cancelled'],'cancelled'], [['cancelled','cancelled'],'cancelled'],
 [['cancelled','shipped'],'partial'], [['delivered','cancelled'],'partial'],
 [['delivered','pending'],'partial'], [['returned','returned'],'returned'],
 [['returned','delivered'],'partial'], [['shipped','confirmed'],'shipped'],
 [['packed','packed'],'packed'], [['pending','confirmed'],'confirmed'],
 [['delivered','delivered'],'delivered']
]
for(const [statuses,expected] of cases) assert.equal(ctx.exports.overallOrderStatus(statuses),expected,JSON.stringify(statuses))
console.log(`${cases.length}/${cases.length} canonical multi-supplier order-status cases passed`)
