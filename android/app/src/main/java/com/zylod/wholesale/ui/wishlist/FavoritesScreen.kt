package com.zylod.wholesale.ui.wishlist

import androidx.compose.runtime.Composable

@Composable fun FavoritesScreen(pageId:String,onBack:(()->Unit)?,openPage:(String,String)->Unit,query:String){
    OwnerShelfScreen(pageId,onBack,openPage,query)
}
