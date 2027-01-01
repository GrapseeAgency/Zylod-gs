package com.zylod.wholesale.ui.seller
import org.junit.Assert.*
import org.junit.Test
class PublicStoreContractTest{
 private val p=StoreListing("p","Named cloth","s",true,true,"sku","/img.png",unit="pcs",bundleSize=12.0,currency="BDT",moq=1.5,basePrice=104.5,maxOrderQty=null,stockQuantity=12.0,priceTiers=listOf(StoreTier(1.5,2.0,93.5)),variants=listOf(StoreOption(1.0,1.0),StoreOption(5.0,74.55),StoreOption(1.5,null)))
 @Test fun exactPathAndDisjointOwner(){assertTrue(storeCanonical("/?page=seller-storefront&supplierId=শপ","শপ"));assertFalse(storeCanonical("//other.invalid/?page=seller-storefront&supplierId=s","s"));assertFalse(storeCanonical("/?page=seller-storefront&supplierId=s&role=owner","s"));assertFalse(StorePointer("s","public_storefront","/?page=seller-storefront&supplierId=s").valid());assertFalse(p.owned("else"))}
 @Test fun quoteIsMinimumPerPurchasablePack(){val t=p.tile("shop");assertTrue(t.valid());assertEquals(74.55,t.minimumQuote!!.low,0.0);assertEquals(93.50,t.minimumQuote.high,0.0);assertEquals(12.0,t.bundleSize!!,0.0);assertEquals(1.5,t.minimumQuote.quantity,0.0);assertNull(p.copy(variants=listOf(StoreOption(1.0,30.0),StoreOption(1.0,99.0))).tile("s").minimumQuote)}
 @Test fun foreignSparseExpiredTierAndMalformedPack(){for(row in listOf(p.copy(currency="USD"),p.copy(priceTiers=null),p.copy(bundleSize=0.5),p.copy(moq=1.501),p.copy(variants=listOf(StoreOption(5.0,0.0)))))assertNull(row.tile("s").minimumQuote);assertEquals(104.5,p.copy(variants=emptyList(),priceTiers=listOf(StoreTier(1.0,1.4,81.5))).tile("s").minimumQuote!!.low,0.0)}
}
