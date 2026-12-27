// Disposable monetary-reward availability regression. Historical point and
// reward rows are synthetic test fixtures only. No provider or actual award.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { PrismaClient } from '@prisma/client'
const file=process.env.DATABASE_URL??'',base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
const root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file.startsWith('file:/')||file!=='file:'+realpathSync(file.slice(5))||!file.slice(5).startsWith(root+'/')||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash) throw Error('Use a disposable local fixture only')
const db=new PrismaClient()
let assertions=0
const tag=randomUUID().slice(0,8)
async function call(token,path,method='GET',body,expected=200,headers={}){
 const res=await fetch(base.origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body)})
 const j=await res.json().catch(()=>null);assert.equal(res.status,expected,method+' '+path+' '+JSON.stringify(j));assertions++;return j
}
const register=async(i)=>call('', '/api/auth/register','POST',{userType:'buyer',authProvider:'email',email:'local-reward-'+tag+'-'+i+'@example.invalid',password:randomUUID()+'-Aa1!',fullName:'Synthetic Reward Fixture',businessName:'Fixture '+i},201,{'X-Forwarded-For':'192.0.2.'+(i+1)})
async function snapshot(){
 const names=['buyerRewards','rewardTransactions','dailyCheckins','referralCodes','referralUses','spinWinResults','miniGameScores','gameChallenges','coupons','userCoupons','wallets','walletTransactions']
 return Object.fromEntries(await Promise.all(names.map(async n=>[n,await db[n].findMany({orderBy:{id:'asc'}})])))
}
try{
 const fresh=await register(1),legacy=await register(2)
 const initial=await snapshot()
 const freshLoyalty=await call(fresh.token,'/api/rewards/loyalty')
 assert.equal(freshLoyalty.data.pointsBalance,0);assert.equal(freshLoyalty.data.cashValueBDT,null);assert.equal(freshLoyalty.program.available,false)
 const freshRewards=await call(fresh.token,'/api/rewards');assert.equal(freshRewards.data.balance,0);assert.deepEqual(freshRewards.data.redeemOptions,[])
 const freshReferral=await call(fresh.token,'/api/referrals');assert.equal(freshReferral.data.code,null);assert.equal(freshReferral.data.shareUrl,null)
 assert.deepEqual(await snapshot(),initial,'Read must not create reward points, wallet or referral code')
 // Historical synthetic record + explicit ledger rows, not newly earned prize.
 const id=legacy.user.id, date=new Date().toISOString().slice(0,10)
 await db.buyerRewards.create({data:{buyerId:id,pointsBalance:650,totalEarned:700,totalRedeemed:50}})
 await db.rewardTransactions.createMany({data:[{buyerId:id,type:'earn',points:500,description:'Referral Reward synthetic historical ledger'},{buyerId:id,type:'earn',points:200,description:'Other synthetic historical points'},{buyerId:id,type:'redeem',points:-50,description:'Synthetic previous redemption'}]})
 const referral=await db.referralCodes.create({data:{buyerId:id,code:'LOCAL-'+tag.toUpperCase(),rewardPoints:500,usedCount:1}})
 await db.referralUses.create({data:{referralCodeId:referral.id,referredUserId:fresh.user.id,rewardGiven:true}})
 await db.dailyCheckins.create({data:{userId:id,checkinDate:date,streakCount:2,pointsAwarded:75}})
 await db.spinWinResults.create({data:{userId:id,prizeType:'points',prizeLabel:'Historical synthetic result',prizeValue:50,spinsToday:1,spinDate:date}})
 await db.miniGameScores.create({data:{userId:id,gameType:'memory_match',score:3,pointsWon:50}})
 await db.gameChallenges.create({data:{userId:id,game:'memory_match',payload:'{}',expiresAt:new Date(Date.now()+3600000)}})
 const before=await snapshot()
 for(let n=0;n<2;n++){
  const l=await call(legacy.token,'/api/rewards/loyalty');assert.equal(l.data.pointsBalance,650);assert.equal(l.data.totalEarned,700);assert.equal(l.data.totalRedeemed,50);assert.equal(l.data.cashValueBDT,null);assert.equal(l.data.redemptionAvailable,false);assert.equal(l.data.accrualAvailable,false)
 }
 const rw=await call(legacy.token,'/api/rewards');assert.equal(rw.data.balance,650);assert.equal(rw.data.history.length,3);assert.deepEqual(rw.data.redeemOptions,[])
 const history=await call(legacy.token,'/api/rewards/history');assert.equal(history.data.length,3);assert.equal(history.data.reduce((sum,r)=>sum+r.points,0),650)
 const checkin=await call(legacy.token,'/api/rewards/checkin');assert.equal(checkin.data.currentStreak,2);assert.equal(checkin.data.checkedInToday,true);assert.equal(checkin.data.todayReward,0);assert.deepEqual(checkin.data.schedule,[]);assert.equal(checkin.data.history.length,1)
 const spin=await call(legacy.token,'/api/rewards/spin-history');assert.equal(spin.spinsRemaining,0);assert.equal(spin.data.length,1)
 const games=await call(legacy.token,'/api/mini-games');assert.deepEqual(games.data.games,[]);assert.equal(games.data.recentScores.length,1);assert.equal(games.data.program.available,false)
 const ref=await call(legacy.token,'/api/referrals');assert.equal(ref.data.code,referral.code);assert.equal(ref.data.shareUrl,null);assert.equal(ref.data.rewardPerReferral,null);assert.equal(ref.data.totalPointsEarned,500);assert.equal(ref.data.referralHistory.length,1)
 const refusal=[
  ['/api/rewards',{redeemId:'credit-50'}],['/api/rewards/redeem',{pointsToRedeem:500,rewardType:'voucher'}],['/api/rewards/redeem',{pointsToRedeem:500,rewardType:'wallet_credit'}],
  ['/api/rewards/checkin',{}],['/api/rewards/spin',{}],['/api/referrals/claim',{referralCode:referral.code}],
  ['/api/mini-games/memory/start',{}],['/api/mini-games/memory/submit',{}],['/api/mini-games/trivia/start',{}],['/api/mini-games/trivia/submit',{}],['/api/mini-games/box/open',{}],
 ]
 for(const [path,payload] of refusal){
  const refused=await call(legacy.token,path,'POST',payload,409);assert.equal(refused.available,false);assert.equal(refused.code,'OFFER_PROGRAM_UNAVAILABLE');assert(/funding/i.test(refused.error))
 }
 assert.deepEqual(await snapshot(),before,'No new reward point, voucher, wallet, referral, spin, game or check-in write')
 console.log('PASS read-only real historical reward balances, no signup gift, no new referral code, paused monetary accrual/redemption across all existing paths, unchanged ledger/wallet/voucher/attempt records; assertions='+assertions)
}finally{await db.$disconnect()}

