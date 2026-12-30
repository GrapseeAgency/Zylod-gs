// Pure buyer web routing checks. No requests, accounts, or providers are contacted.
import assert from 'node:assert/strict'
import {readRefundTarget,typedNoticeDestination,hasTypedNoticeTarget,typedNoticeFields,typedNoticeActionLabel} from '../../src/lib/notification-destination.ts'
const tip={kind:'refund',orderId:'order-one',returnId:'return-one',refundId:'installment-one',evidence:'recorded'}
const refund={refundTarget:tip},decision={refundTarget:{kind:'return',orderId:'order-one',returnId:'return-one',evidence:'recorded'}}
assert.equal(hasTypedNoticeTarget(refund),true);assert.deepEqual(readRefundTarget(tip),tip)
assert.deepEqual(typedNoticeDestination(refund,'buyer'),{page:'return-detail',params:{orderId:'order-one',returnId:'return-one',source:'refund-notification',notifiedRefundId:'installment-one'}})
assert.deepEqual(typedNoticeDestination(decision,'buyer'),{page:'return-detail',params:{orderId:'order-one',returnId:'return-one',source:'return-notification'}})
assert.equal(typedNoticeActionLabel(refund,'buyer'),'View this recorded refund');assert.equal(typedNoticeActionLabel(decision,'buyer'),'View this return decision')
for(const actor of ['supplier','admin','driver',null])assert.equal(typedNoticeDestination(refund,actor),null)
for(const target of [{...tip,refundId:''},{...tip,evidence:'legacy_exact_reference'},{...tip,kind:'return'},{kind:'notice_only',evidence:'recorded'}]){
 const n={refundTarget:target};assert.equal(hasTypedNoticeTarget(n),true);assert.equal(typedNoticeDestination(n,'buyer'),null);assert.equal(typedNoticeActionLabel(n,'buyer'),'Back to notifications');assert.equal(hasTypedNoticeTarget(typedNoticeFields(n)),true)
}
assert.equal(typedNoticeDestination({...refund,serviceTarget:{kind:'sample',id:'other',evidence:'recorded'}},'buyer'),null)
assert.equal(hasTypedNoticeTarget({refundTarget:null}),false)
console.log('PASS exact buyer refund/return destination, no cross-role, untyped, missing, contradictory, or malformed fallback')
