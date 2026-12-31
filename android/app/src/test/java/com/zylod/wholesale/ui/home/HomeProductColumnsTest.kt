package com.zylod.wholesale.ui.home
import org.junit.Assert.assertEquals
import org.junit.Test
class HomeProductColumnsTest{
 @org.junit.Test fun reserveRoomForCommercialTermsOnlyOnTheShortDefaultTypeViewport(){
     org.junit.Assert.assertTrue(homeTightProductFold(360f,555f,1f))
     org.junit.Assert.assertFalse(homeTightProductFold(360f,555f,2f))
     org.junit.Assert.assertFalse(homeTightProductFold(411f,780f,1f))
     org.junit.Assert.assertFalse(homeTightProductFold(700f,565f,1f))
 }

 @Test fun preservesTheReferenceGridAtDefaultSize(){
    assertEquals(2,homeProductColumns(360f,1f));assertEquals(2,homeProductColumns(414f,1f))
    assertEquals(3,homeProductColumns(640f,1f));assertEquals(4,homeProductColumns(800f,1f))
 }
 @Test fun compactLargeTypeGetsWiderCommercialTermsWithoutSuppressingTextScale(){
    assertEquals(1,homeProductColumns(360f,2f));assertEquals(1,homeProductColumns(414f,1.5f))
    assertEquals(2,homeProductColumns(640f,2f));assertEquals(3,homeProductColumns(800f,2f))
 }
}
