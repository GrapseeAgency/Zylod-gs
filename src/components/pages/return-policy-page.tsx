'use client'
import {useNavigationStore} from '@/store/navigation-store'
import {PublishedPolicy} from '@/components/shared/published-policy'
export function ReturnPolicyPage() {
  const refund = useNavigationStore(s => s.currentPage === 'refund-policy')
  const type = refund ? 'refund_policy' : 'return_policy'
  return <PublishedPolicy key={type} type={type}/>
}
export default ReturnPolicyPage
