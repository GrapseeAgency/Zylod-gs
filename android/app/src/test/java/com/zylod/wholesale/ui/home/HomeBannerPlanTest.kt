package com.zylod.wholesale.ui.home
import com.zylod.wholesale.data.api.*
import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test

class HomeBannerPlanTest{
    @Test fun productAndCategoryDestinationsRetainThePublishedIdentity(){
        assertEquals(HomeBannerPlan("product-detail","productId=roll%204&variantId=blue%2F1",BannerSubject.Product),
            homeBannerPlan("product-detail","slug=roll+4&variantId=blue%2F1",HomeOffersAvailability.Unknown))
        assertEquals("categoryId=dep-11&search=blue",homeBannerPlan("category-products","categoryId=dep-11&search=blue",HomeOffersAvailability.Live)?.query)
        assertEquals("product-list",homeBannerPlan("product-list","sortBy=soldCount&limit=10",HomeOffersAvailability.Live)?.page)
    }
    @Test fun malformedOrMissingIdentifiersNeverRouteToUnrelatedCatalogOrOperation(){
        listOf("","id=","qty=1","id=a&id=b","id=a&productId=b","slug=%zz").forEach{assertNull(homeBannerPlan("product-detail",it,HomeOffersAvailability.Unknown))}
        assertNull(homeBannerPlan("category-products","",HomeOffersAvailability.Unknown))
        assertNull(homeBannerPlan("all-products","sortOrder=unsupported",HomeOffersAvailability.Unknown))
        assertNull(homeBannerPlan("checkout","quantity=10",HomeOffersAvailability.Live))
        assertNull(homeBannerPlan("flash-deals","unexpected=extra",HomeOffersAvailability.Paused))
    }
    @Test fun pausedRequiresServerEvidenceAndNeverLooksLikeALiveDeal(){
        val json=Json{ignoreUnknownKeys=true}
        val paused=json.decodeFromString<HomeOfferWindow>("""{"success":true,"data":{"flashDeals":[],"dailyDeals":[]},"program":{"available":false}}""")
        assertEquals(HomeOffersAvailability.Paused,homeProgram(paused))
        assertEquals(HomeBannerPlan("product-list","",BannerSubject.PausedOffers),homeBannerPlan("daily-deals","",homeProgram(paused)))
        assertEquals(HomeOffersAvailability.Unknown,homeProgram(null))
        val empty=HomeOfferWindow(true,DealsData(),null)
        assertEquals(HomeOffersAvailability.Unknown,homeProgram(empty))
        assertEquals(BannerSubject.Offers,homeBannerPlan("daily-deals","",homeProgram(empty))?.subject)
        assertEquals(HomeOffersAvailability.Live,homeProgram(HomeOfferWindow(true,DealsData(flashDeals=listOf(DealDto(productId="actual"))))))
    }
}
