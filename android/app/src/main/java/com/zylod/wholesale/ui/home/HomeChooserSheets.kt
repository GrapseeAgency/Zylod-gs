package com.zylod.wholesale.ui.home

import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.zylod.wholesale.data.api.CategoryDto
import com.zylod.wholesale.ui.theme.LocalZylodLanguage
import com.zylod.wholesale.ui.theme.zText

@OptIn(ExperimentalMaterial3Api::class,ExperimentalComposeUiApi::class)
@Composable internal fun DeliveryAreaSheet(areas:HomeDeliveryDistricts,onDismiss:()->Unit,open:(String,String)->Unit){
    val preferred=(areas as? HomeDeliveryDistricts.Known)?.defaultDistrict
    // Deliberately not saveable: a district from the logged-out buyer must not reappear for another account.
    var district by remember{mutableStateOf(preferred.orEmpty())}
    var edited by remember{mutableStateOf(false)}
    LaunchedEffect(preferred){ if(!edited)district=preferred.orEmpty() }
    val t=LocalZylodLanguage.current::choose
    ModalBottomSheet(onDismissRequest=onDismiss,modifier=Modifier.semantics { testTagsAsResourceId=true }){
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().padding(horizontal=20.dp,vertical=12.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            Text(t("ডেলিভারি এলাকা পরিবর্তন","Delivery area"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            Text(when(areas){
                HomeDeliveryDistricts.Guest->t("অতিথি হিসেবেও জেলার ভাড়া দেখতে পারেন।","You can check a district as a guest.")
                HomeDeliveryDistricts.Loading->t("সংরক্ষিত জেলা দেখা হচ্ছে…","Reading saved districts…")
                HomeDeliveryDistricts.Failed->t("সংরক্ষিত জেলা এখন দেখা যাচ্ছে না। হিসাবের জন্য নিজে জেলা লিখতে পারেন।","Saved districts are unavailable. You may enter a district for an estimate.")
                is HomeDeliveryDistricts.Known->if(areas.districts.isEmpty())t("সংরক্ষিত ঠিকানায় জেলার তথ্য নেই।","No districts were found on your saved addresses.")
                    else t("আপনার সংরক্ষিত ঠিকানার জেলা","Districts on your saved addresses")
            })
            (areas as? HomeDeliveryDistricts.Known)?.districts.orEmpty().forEach{area->
                Row(Modifier.fillMaxWidth().heightIn(min=48.dp).selectable(selected=area==district,role=Role.RadioButton,onClick={edited=true;district=area}),verticalAlignment=Alignment.CenterVertically){
                    RadioButton(selected=area==district,onClick=null);Spacer(Modifier.width(10.dp));Text(area)
                }
            }
            OutlinedTextField(value=district,onValueChange={edited=true;district=it},label={Text(t("গন্তব্য জেলা","Destination district"))},singleLine=true,modifier=Modifier.fillMaxWidth().testTag("home-area-district"))
            Text(t("ওজন দেওয়ার পর প্রযোজ্য পদ্ধতি ও বর্তমান ভাড়া দেখা যাবে। এখানে জেলা বদলালে সংরক্ষিত ঠিকানা বদলাবে না।",
                "Enter the weight to see available methods and current rates. Changing this district does not change a saved address."))
            Button(onClick={val q="district="+Uri.encode(district.trim());onDismiss();open("shipping-calculator",q)},enabled=district.isNotBlank()&&!district.any(Char::isISOControl),
                modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("home-area-estimate")){Text(t("ওজন দিয়ে ভাড়া দেখুন","Check rates by weight"))}
            OutlinedButton(onClick={onDismiss();open("address-book","")},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("home-area-addresses")){
                Text(t("সংরক্ষিত ঠিকানা বেছে নিন","Choose a saved address"))
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class,ExperimentalComposeUiApi::class)
@Composable internal fun HomeDepartmentsSheet(rows:List<CategoryDto>,onDismiss:()->Unit,open:(String,String)->Unit){
    ModalBottomSheet(onDismissRequest=onDismiss,modifier=Modifier.semantics { testTagsAsResourceId=true }){
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal=20.dp,vertical=12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(zText("সব ক্যাটাগরির ছোট তালিকা","Browse departments"),style=MaterialTheme.typography.titleLarge,fontWeight=FontWeight.Bold)
            Button(onClick={onDismiss();open("category-browser","")},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("home-category-directory")){
                Text(zText("সব বিভাগ","All departments"))
            }
            rows.distinctBy{it.id}.filter{it.id.isNotBlank() && it.name.isNotBlank()}.forEach{row->
                OutlinedButton(onClick={onDismiss();open("category-products",row.slug?.takeIf(String::isNotBlank)?.let{"category="+Uri.encode(it)}?:"categoryId="+Uri.encode(row.id))},
                    modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("home-sheet-category-"+row.id)){Text(row.name)}
            }
        }
    }
}
