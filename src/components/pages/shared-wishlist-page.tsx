'use client'
import {useNavigationStore} from '@/store/navigation-store'
import {BuyerPartnerManager} from './buyer-partner-manager'
import {PartnerCatalogReader} from './partner-catalog-reader'
export function SharedWishlistPage(){const token=useNavigationStore(s=>s.pageParams.token);return token?<PartnerCatalogReader/>:<BuyerPartnerManager/>}
export default SharedWishlistPage
