import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {restoredWithdrawalCoverage as inspect,requiresWithdrawalReview as blocked} from './restored-withdrawal-coverage.mjs'
const d=new DatabaseSync(':memory:')
try{
 d.exec(`CREATE TABLE users (id TEXT); CREATE TABLE supplierProfiles (id TEXT, userId TEXT);
 CREATE TABLE wallets (id TEXT,userId TEXT,currency TEXT,balance FLOAT); CREATE TABLE buyerPayouts (userId TEXT,amount FLOAT,status TEXT);
 CREATE TABLE sellerPayouts (supplierId TEXT,amount FLOAT,status TEXT);
 INSERT INTO users VALUES('both'),('unrelated');INSERT INTO supplierProfiles VALUES('mill','both');
 INSERT INTO wallets VALUES('one','both','BDT',100.01),('other','unrelated','USD',1);
 INSERT INTO buyerPayouts VALUES('both',50.00,'pending'),('both',10000,'failed'),('unrelated',500,'completed');
 INSERT INTO sellerPayouts VALUES('mill',50.01,'processing');`)
 const initial=inspect(d);assert.equal(initial.openFilings,2);assert.equal(initial.accountsWithOpenHolds,1);assert.equal(blocked(initial),false)
 for(const [sql,field] of [
  ["UPDATE wallets SET balance=100.00 WHERE id='one'",'overheldAccounts'],
  ["UPDATE wallets SET currency='USD' WHERE id='one'",'incompatibleWalletAccounts'],
  ["UPDATE wallets SET balance=100.010000001 WHERE id='one'",'invalidBalanceAccounts'],
  ["UPDATE buyerPayouts SET amount=50.000000001 WHERE status='pending'",'invalidOpenAmountRows'],
  ["DELETE FROM wallets WHERE id='one'",'missingWalletAccounts'],
  ["DELETE FROM supplierProfiles WHERE id='mill'",'unresolvedOwnerRows'],
  ["DELETE FROM users WHERE id='both'",'unresolvedOwnerRows']
 ]){
  d.exec('SAVEPOINT synthetic_change');d.exec(sql)
  const changes=d.prepare('SELECT total_changes() AS n').get().n,report=inspect(d);assert(blocked(report));assert(report[field]>0)
  assert.equal(d.prepare('SELECT total_changes() AS n').get().n,changes);d.exec('ROLLBACK TO synthetic_change; RELEASE synthetic_change')
 }
 assert.deepEqual(inspect(d),initial);console.log('PASS: exact shared dual-role holds, terminal history excluded, foreign inactive wallet ignored; seven isolated inconsistencies reported without writes.')
}finally{d.close()}
