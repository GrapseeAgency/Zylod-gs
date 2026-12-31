package com.zylod.wholesale.ui.home

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.text.TextLayoutResult
import androidx.test.platform.app.InstrumentationRegistry
import com.zylod.wholesale.NativeMainActivity
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

/** Real entry activity + real local catalog. Run only via the isolated compact
 * 011 workflow. A semantics text string alone cannot establish absence of clipping. */
class HomeCommercialTypeDeviceTest{
    @get:Rule val ui=createAndroidComposeRule<NativeMainActivity>()
    private fun node(tag:String)=ui.onNodeWithTag(tag,useUnmergedTree=true)
    private fun layout(tag:String):TextLayoutResult{
        val results=mutableListOf<TextLayoutResult>()
        node(tag).performSemanticsAction(SemanticsActions.GetTextLayoutResult){action->assertTrue(action(results))}
        return results.single().also { r->
            assertFalse("$tag overflows: width=${r.didOverflowWidth} height=${r.didOverflowHeight} size=${r.size} constraints=${r.layoutInput.constraints} lines=${r.lineCount} text=${r.layoutInput.text.text}",r.hasVisualOverflow)
            for(i in 0 until r.lineCount) assertFalse("$tag line $i ellipsized",r.isLineEllipsized(i))
            assertTrue("$tag has no pixels",r.size.width>0&&r.size.height>0)
        }
    }
    @Test fun realSearchCategoryAndPackAmountsAtRequestedSystemScale(){
        val args=InstrumentationRegistry.getArguments();val configured=args.getString("zylodHomeScale");org.junit.Assume.assumeNotNull(configured);val scale=configured!!.toFloat()
        assertEquals(scale,ui.activity.resources.configuration.fontScale,0.02f)
        val bundle="qa-discovery-bundle"
        ui.waitUntil(65000){ui.onAllNodesWithTag("home-category-rail",useUnmergedTree=true).fetchSemanticsNodes().isNotEmpty()}
        node("home-search-input").assertIsDisplayed()
        if(scale>1.45f)layout("home-search-prompt")
        node("home-category-all").assertIsDisplayed()
        val rail=ui.onNode(hasTestTag("home-category-rail"),useUnmergedTree=true)
        rail.performScrollToNode(hasTestTag("home-category-qa-home-garden"))
        node("home-category-qa-home-garden").assertIsDisplayed()
        assertEquals("ঘর ও বাগান",layout("home-category-title-qa-home-garden").layoutInput.text.text)
        if(scale<=1.45f){
            // No vertical scrolling before these assertions. Actual promotion is
            // seeded above the grid; the buyer can see the real price AND MOQ at rest.
            node("home-price-"+bundle).assertIsDisplayed();node("home-moq-"+bundle).assertIsDisplayed()
        }else{
            ui.onNode(hasTestTag("home-stream"),useUnmergedTree=true).performScrollToNode(hasTestTag("home-price-"+bundle))
            node("home-moq-"+bundle).performScrollTo()
            val detail=layout("home-contents-"+bundle).layoutInput.text.text
            assertTrue(detail,detail.contains("১২"))
        }
        val price=layout("home-price-"+bundle).layoutInput.text.text
        val minimum=layout("home-moq-"+bundle).layoutInput.text.text
        assertTrue(price,price.contains("৭৪.৫০")&&price.contains("বান্ডিল"))
        assertTrue(minimum,minimum.contains("২")&&minimum.contains("বান্ডিল"))
    }
}
