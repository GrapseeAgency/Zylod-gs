package com.zylod.wholesale.ui.auth

internal fun asciiAuthDigits(value:String)=buildString(value.length){for(c in value){val d=Character.digit(c,10);append(if(d>=0)('0'.code+d).toChar() else c)}}
internal fun bnAuthDigits(value:String)=value.map{if(it in '0'..'9')('০'.code+(it-'0')).toChar() else it}.joinToString("")
