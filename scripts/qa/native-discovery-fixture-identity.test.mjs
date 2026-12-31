import assert from 'node:assert/strict'
import test from 'node:test'
import { matchesShippingSeedInput as matches } from './native-discovery-fixture-identity.mjs'
const supplier={id:'qa-discovery-user', userType:'supplier',email:'qa-discovery@example.invalid'}
const buyer={id:'qa-discovery-asker',userType:'buyer',email:'qa-discovery-buyer@example.invalid'}
const bundle={id:'qa-discovery-bundle',supplierId:'qa-discovery-supplier',categoryId:'qa-discovery-category'}
test('accept only both named synthetic fixture owners in either order',()=>{
  assert.equal(matches([buyer,supplier],bundle,0),true)
  assert.equal(matches([supplier,buyer],bundle,0),true)
})
test('reject missing, duplicate, unrelated or modified personas',()=>{
  for(const users of [[supplier],[buyer,buyer],[buyer,supplier,buyer],[{...buyer,id:'other'},supplier],[buyer,{...supplier,email:'other@example.invalid'}],[{...buyer,userType:'supplier'},supplier]]) {
    assert.equal(matches(users,bundle,0),false)
  }
})
test('reject live orders, unrelated bundle, or mismatched owner',()=>{
  assert.equal(matches([supplier,buyer],bundle,1),false)
  assert.equal(matches([supplier,buyer],null,0),false)
  assert.equal(matches([supplier,buyer],{...bundle,supplierId:'other'},0),false)
})
