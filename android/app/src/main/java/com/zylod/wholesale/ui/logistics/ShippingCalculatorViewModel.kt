package com.zylod.wholesale.ui.logistics

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.zylod.wholesale.data.api.ApiClient
import com.zylod.wholesale.data.api.FreightEstimateApi
import com.zylod.wholesale.data.api.ServerConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

internal data class FreightForm(val district:String="",val weight:String="",val subtotal:String="",val dimL:String="",val dimW:String="",val dimH:String="",
    val issue:FreightIssue?=null,val badDimensions:Boolean=false,val result:FreightResult=FreightResult.Unrequested)
internal class ShippingCalculatorViewModel(private val context:Context,initialDistrict:String):ViewModel(){
    private val form=MutableStateFlow(FreightForm(district=initialDistrict))
    val state=form.asStateFlow()
    private var revision=0L
    private var read:Job?=null
    private fun edit(change:(FreightForm)->FreightForm){
        revision++;read?.cancel()
        form.update { change(it).copy(result=FreightResult.Unrequested,issue=null,badDimensions=false) }
    }
    fun district(v:String)=edit{it.copy(district=v)}
    fun weight(v:String)=edit{it.copy(weight=v)}
    fun goods(v:String)=edit{it.copy(subtotal=v)}
    fun dims(i:Int,v:String)=form.update{when(i){0->it.copy(dimL=v);1->it.copy(dimW=v);else->it.copy(dimH=v)}.copy(badDimensions=false)}
    fun applyVolume():Boolean{
        val s=form.value
        val v=volumetricChargeable(s.weight,s.dimL,s.dimW,s.dimH)
        if(v==null)form.update{it.copy(badDimensions=true)} else weight(v)
        return v!=null
    }
    fun quote(){
        if(form.value.result==FreightResult.Loading)return
        val s=form.value; val draft=freightDraft(s.district,s.weight,s.subtotal)
        if(draft is FreightDraft.Invalid){form.update{it.copy(issue=draft.issue,result=FreightResult.Unrequested)};return}
        val input=(draft as FreightDraft.Valid).input;val expected=++revision
        form.update{it.copy(issue=null,result=FreightResult.Loading)}
        read=viewModelScope.launch{
            val result=try{
                val origin=ServerConfig.resolve(context)
                val r=ApiClient.retrofit(origin).create(FreightEstimateApi::class.java).quote(input.district,input.weight,input.subtotal)
                freightResult(input,r.code(),r.body())
            }catch(e:CancellationException){throw e}catch(_:Exception){FreightResult.Failed}
            if(revision==expected)form.update{it.copy(result=result)}
        }
    }
}
