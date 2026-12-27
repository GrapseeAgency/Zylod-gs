import {realCalendarDate} from './explicit-calendar-date'

const DAY=86400000
export const utcDay=(value:Date)=>value.toISOString().slice(0,10)
export const utcDayStart=(value:Date)=>new Date(utcDay(value)+'T00:00:00.000Z')
export function utcOffsetDays(value:Date,days:number){return new Date(value.getTime()+days*DAY)}
export function utcMonthStart(value:Date,offset=0){return new Date(Date.UTC(value.getUTCFullYear(),value.getUTCMonth()+offset,1))}
export const monthKey=(value:Date)=>value.toISOString().slice(0,7)
export type CommercialReportRange='all'|'today'|'7d'|'30d'|'custom'
export const MAX_CUSTOM_REPORT_DAYS=366

/** Explicit UTC calendar placement window; default preserves existing all-time
 * analytics with its separate recent 30-day series. No changing timezone
 * assumptions or fabricating a date for a legacy undated payment. */
export function commercialReportWindow(params:URLSearchParams,now=new Date()){
 const range=params.get('range')??'all'
 if(!['all','today','7d','30d','custom'].includes(range))throw new Error('Select a supported reporting range.')
 const today=utcDayStart(now),tomorrow=utcOffsetDays(today,1)
 let start:Date|null=null,end:Date|null=null
 if(range==='custom'){
  const a=params.get('start'),b=params.get('end')
  if(!realCalendarDate(a)||!realCalendarDate(b))throw new Error('Choose both actual UTC calendar dates.')
  start=new Date(a+'T00:00:00.000Z');end=utcOffsetDays(new Date(b+'T00:00:00.000Z'),1)
  const days=(end.getTime()-start.getTime())/DAY
  if(days<1||days>MAX_CUSTOM_REPORT_DAYS)throw new Error('Choose a date range of 1 to 366 calendar days.')
 }else{
  if(params.has('start')||params.has('end'))throw new Error('Use Custom to supply specific dates.')
  if(range!=='all'){start=utcOffsetDays(today,range==='today'?0:range==='7d'?-6:-29);end=tomorrow}
 }
 const chartStart=start??utcOffsetDays(today,-29),chartEnd=end??tomorrow
 const chartDays:string[]=[]
 for(let d=chartStart;d<chartEnd;d=utcOffsetDays(d,1))chartDays.push(utcDay(d))
 return {range:range as CommercialReportRange,start,end,chartDays,period:{range:range as CommercialReportRange,startDate:start?utcDay(start):null,endDate:end?utcDay(utcOffsetDays(end,-1)):null,chartStartDate:utcDay(chartStart),chartEndDate:utcDay(utcOffsetDays(chartEnd,-1)),timezone:'UTC' as const}}
}
