'use client'
import {BankReferenceForm} from '@/components/shared/bank-reference-book'
import {useNavigationStore} from '@/store/navigation-store'
export function AddBankAccountPage(){
  const from=useNavigationStore(s=>s.pageParams.from)
  return <BankReferenceForm destination={from==='seller-payout-methods'?'seller-payout-methods':'bank-accounts'}/>
}
export default AddBankAccountPage
