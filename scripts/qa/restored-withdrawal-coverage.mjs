// Aggregate-only accounting check. The caller owns the read-only copied DB.
// Legacy completed/failed filings no longer reserve funds; an account with
// both roles shares one wallet. No account, bank destination or amount is logged.
export function restoredWithdrawalCoverage(db) {
 const report={openFilings:0,accountsWithOpenHolds:0,unresolvedOwnerRows:0,missingWalletAccounts:0,
  incompatibleWalletAccounts:0,invalidBalanceAccounts:0,invalidOpenAmountRows:0,overheldAccounts:0}
 const rows=db.prepare(`
  WITH open(owner,amount) AS (
   SELECT u.id,b.amount FROM buyerPayouts b LEFT JOIN users u ON u.id=b.userId WHERE b.status IN ('pending','processing')
   UNION ALL
   SELECT u.id,s.amount FROM sellerPayouts s LEFT JOIN supplierProfiles p ON p.id=s.supplierId
    LEFT JOIN users u ON u.id=p.userId WHERE s.status IN ('pending','processing')
  )
  SELECT o.owner,o.amount,w.id AS wallet,w.currency,w.balance FROM open o LEFT JOIN wallets w ON w.userId=o.owner ORDER BY o.owner
 `)
 function minor(amount,zero){if(typeof amount!=='number'||!Number.isFinite(amount)||amount<0||(!zero&&amount===0))return null
  const n=Math.round(amount*100);return Number.isSafeInteger(n)&&n/100===amount?BigInt(n):null}
 let owner=null,held=0n,gross=null,complete=true
 function finish(){if(owner!==null&&gross!==null&&complete&&held>gross)report.overheldAccounts++}
 for(const row of rows.iterate()){
  report.openFilings++
  const value=minor(row.amount,false);if(value===null)report.invalidOpenAmountRows++
  if(row.owner===null){report.unresolvedOwnerRows++;continue}
  if(row.owner!==owner){
   finish();owner=row.owner;report.accountsWithOpenHolds++;held=0n;complete=true;gross=null
   if(!row.wallet)report.missingWalletAccounts++
   else if(row.currency!=='BDT')report.incompatibleWalletAccounts++
   else if((gross=minor(row.balance,true))===null)report.invalidBalanceAccounts++
  }
  if(value===null)complete=false;else held+=value
 }
 finish()
 return report
}
export const requiresWithdrawalReview=r=>['unresolvedOwnerRows','missingWalletAccounts','incompatibleWalletAccounts','invalidBalanceAccounts','invalidOpenAmountRows','overheldAccounts'].some(k=>r[k]>0)
