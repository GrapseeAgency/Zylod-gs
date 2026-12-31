package com.zylod.wholesale.ui.icons
import org.junit.Assert.*
import org.junit.Test

/** Real first-frame account rows and overflow menus render these names through ZylodIcons, which
 * resolves the same key/path table. A missing entry formerly took the whole app to the launcher. */
class LucideGlyphCoverageTest{
 @Test fun profileAndSettingsEntryPoints(){
  val names="""AddAPhoto AlertTriangle ArrowBack ArrowLeft ArrowRight Bell Camera CategoryGrid CheckCircle ChevronRight Circle CircleDot Close CloudOff DealsTag ExpandMore FavoriteBorder FileText Grid Heart Home HomeActive Image Info KeyboardArrowRight Languages ListChecks LogIn LogOut Mail MapPin Message MoreHorizontal MoreVertical Notifications Package Pencil Person Place Plus Refresh RefreshCw Scan Search Settings Shield ShoppingCart Smartphone Star Trash2 Upload User Wallet X list schedule settings""".split(" ")
  val missing=names.filter{LucideGlyphs.key(it)?.let(LucideGlyphs::paths).isNullOrEmpty()};assertEquals("Native route icons must resolve to actual paths",emptyList<String>(),missing)
 }
 @Test fun distinctJobsUseDistinctArt(){
  val expected=mapOf("MoreVertical" to "ellipsis-vertical","User" to "user-round","Languages" to "languages","Grid" to "layout-grid","Circle" to "circle","CircleDot" to "circle-dot","schedule" to "clock","list" to "list","ListChecks" to "list-checks")
  expected.forEach{(n,key)->assertEquals(n,key,LucideGlyphs.key(n));assertTrue(n,LucideGlyphs.paths(key)!!.all{it.isNotBlank()})}
 }
}
