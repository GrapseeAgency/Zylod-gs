package com.zylod.wholesale.ui.account
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test
class DisplayPrivacyTest{
 private val only=DisplayScope(true,false,false,false,false)
 private val prior=DisplayState(JsonPrimitive(false),"platform_default",0)
 @Test fun contactDisplayIsNeitherContactPermissionNorPublication(){val c=DisplayCmd("b","showEmail",prior,JsonPrimitive(true),true);val saved=RecordedDisplayChoice("r","b","showEmail",prior,DisplayState(JsonPrimitive(true),"owner_selected",1),"2026-12-31T00:00:00Z","owner_display_privacy_preference",only);assertTrue(saved.valid(c));assertFalse(saved.copy(effects=only.copy(publicContactPublication=true)).valid(c));assertFalse(saved.copy(field="showPhone").valid(c));assertFalse(c.copy(acknowledgePreferenceOnly=false).valid());assertFalse(saved.copy(ownerId="other").valid(c))}
 @Test fun fieldValuesAndLegacyProvenanceRemainDistinct(){assertFalse(validDisplayField("showEmail",JsonPrimitive("true"),true));assertTrue(validDisplayField("profileVisibility",JsonPrimitive("buyers"),true));assertFalse(validDisplayField("profileVisibility",JsonPrimitive("partner"),true));assertTrue(DisplayState(JsonPrimitive("legacy_value"),"legacy_unattributed",0).valid("profileVisibility"));assertFalse(prior.copy(source="owner_selected").valid("showEmail"))}
}
