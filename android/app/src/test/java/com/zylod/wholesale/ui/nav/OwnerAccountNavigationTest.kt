package com.zylod.wholesale.ui.nav
import org.junit.Assert.*
import org.junit.Test

class OwnerAccountNavigationTest {
 @Test fun actualProfileBack(){val route="native/{pageId}?params={params}";for(s in listOf("summary","quick"))assertTrue(retainsOwnerAccountParent(route,"profile","my-profile","view="+s,""));assertTrue(retainsOwnerAccountParent(route,"my-profile","my-wallet","","view=quick"));assertFalse(retainsOwnerAccountParent(route,"my-profile","my-profile","view=quick","view=quick"))}
 @Test fun noUnrequestedNavigation(){assertFalse(retainsOwnerAccountParent("web/{id}","profile","my-profile","view=summary",null));assertFalse(retainsOwnerAccountParent("native/{id}","profile","my-profile","token=x",null));assertFalse(retainsOwnerAccountParent("native/{id}","account-settings","checkout","",null));assertFalse(retainsOwnerAccountParent("native/{id}","profile","my-wallet","owner=other",null))}
}
