'use client'
import {useNavigationStore} from '@/store/navigation-store'
import {SavedProductsWorkspace} from '@/components/saved/saved-products-workspace'
export function SaveForLaterDetailPage(){const id=useNavigationStore(s=>s.pageParams?.itemId);return <SavedProductsWorkspace detail itemId={id}/>}
export default SaveForLaterDetailPage
