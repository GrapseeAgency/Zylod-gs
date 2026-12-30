import { strict as assert } from 'node:assert'
import { certificationStatus as status, CERTIFICATION_EXPIRING_WINDOW_MS as horizon } from '../../src/lib/certification-date'
const t=new Date('2026-12-30T12:00:00.000Z'),d=(ms:number)=>new Date(t.getTime()+ms)
const cases=[
  ['inconsistent interval overrides expiry and issuance',d(3),d(2),'inconsistent_dates'],
  ['same issue/expiry is not an active record',d(0),d(0),'inconsistent_dates'],
  ['future issue with unspecified expiry',d(1),null,'not_yet_issued'],
  ['future issue beats later expiry',d(1),d(2),'not_yet_issued'],
  ['unknown expiry stays unknown on issue instant',d(0),null,'no_expiry_recorded'],
  ['exact expiry passed',d(-1),d(0),'expired'],
  ['one millisecond before expiry',d(-1),d(1),'expiring_soon'],
  ['exactly thirty days',d(-1),d(horizon),'expiring_soon'],
  ['beyond thirty days',d(-1),d(horizon+1),'active'],
] as const
for(const [label,issue,end,expected] of cases)assert.equal(status(issue,end,t),expected,label)
console.log(cases.length+' certificate date boundary cases passed')
