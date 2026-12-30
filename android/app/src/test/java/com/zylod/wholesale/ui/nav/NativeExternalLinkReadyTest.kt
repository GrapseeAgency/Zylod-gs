package com.zylod.wholesale.ui.nav
import org.junit.Assert.*
import org.junit.Test
class NativeExternalLinkReadyTest{
 @Test fun mature_native_browsing_accepts_a_new_link(){for(id in listOf("explore","search-results","order-detail","order-receipt","payment-method"))
  assertTrue(readyForOrdinaryAppLink("native/{pageId}?params={params}",id))
  assertTrue(readyForOrdinaryAppLink("product-detail/{productId}?variantId={variantId}",null));assertTrue(readyForOrdinaryAppLink("cart",null))}
 @Test fun never_interrupt_setup_auth_draft_or_checkout(){for(route in listOf(null,"welcome","login","forgot-password","reset-password","two-factor","suspended","register-buyer","otp/register","web/{pageId}"))
  assertFalse(readyForOrdinaryAppLink(route,"explore"))
  for(id in listOf("checkout","edit-address","write-review","add-payment-method","submit-ticket","unknown"))assertFalse(readyForOrdinaryAppLink("native/{pageId}",id))}

 @Test fun verified_children_remember_specific_prior_form_not_payable_loops(){
  val route="native/{pageId}?params={params}";val before="cartItemIds=a%2Cb";val after=before+"&addressId=street-one&shippingReview=0093588c-f814-4caa-bf15-66f1be784478"
  assertTrue(retainsCheckoutReviewParent(route,"shipping-address","delivery-method",after,before))
  assertFalse(retainsCheckoutReviewParent(route,"shipping-address","delivery-method",after,"cartItemIds=a"))
  assertFalse(retainsCheckoutReviewParent(route,"delivery-method","checkout",after,before))
  assertTrue(retainsCheckoutReviewParent(route,"address-book","edit-address","addressId=one",null))
  assertFalse(retainsCheckoutReviewParent(route,"address-book","edit-address","",null))
  assertTrue(retainsCheckoutReviewParent(route,"payment-method","add-payment-method","",null))
  assertTrue(retainsCheckoutReviewParent(route,"add-payment-method","payment-methods-detail","id=one",null))
 }
}
