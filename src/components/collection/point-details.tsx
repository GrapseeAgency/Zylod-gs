'use client'
import {useShipmentWords} from '@/components/shared/shipment-session-frame'
export type Period={day:number;opensAt:string;closesAt:string}
export type Details={name:string;district:string;city:string;publicAddress:string;coordinates:{latitude:number;longitude:number}|null;openingHours:Period[]|null;declaredDailyVisits:number|null}
export type Point=Omit<Details,'openingHours'|'declaredDailyVisits'>&{id:string;revision:number;supplier:{id:string;companyName:string};openingHours:{timeZone:'Asia/Dhaka';weekly:Period[];source:'supplier_declaration'}|null;capacity:{declaredDailyVisits:number;isLiveAvailability:false}|null;published?:boolean;source:'supplier_published_collection_point';stockDisclosed:false;reservationAvailable:false}
export const pointTerms=(p:Point):Details=>({name:p.name,district:p.district,city:p.city,publicAddress:p.publicAddress,coordinates:p.coordinates,openingHours:p.openingHours?.weekly??null,declaredDailyVisits:p.capacity?.declaredDailyVisits??null})
export const pointValid=(p:Point)=>!!(p?.id&&p.supplier?.id&&p.source==='supplier_published_collection_point'&&p.reservationAvailable===false&&p.stockDisclosed===false)
export function PointDetail({terms,supplier}:{terms:Details;supplier?:string}){
 const {w,language}=useShipmentWords(),days=language==='bn'?['সোমবার','মঙ্গলবার','বুধবার','বৃহস্পতিবার','শুক্রবার','শনিবার','রবিবার']:['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'],number=(v:number)=>v.toLocaleString(language==='bn'?'bn-BD':'en-GB',{maximumFractionDigits:8})
 return <div className="min-w-0 space-y-2 [overflow-wrap:anywhere]"><h3 className="text-lg font-semibold">{terms.name}</h3>{supplier&&<p>{supplier}</p>}<address className="not-italic">{terms.publicAddress}<br/>{terms.city} · {terms.district}</address>
 <dl className="grid min-w-0 gap-2 text-sm"><div><dt className="font-medium">{w('Supplier-declared hours (Dhaka)','সরবরাহকারীর ঘোষিত সময় (ঢাকা)')}</dt><dd>{terms.openingHours?<ul>{terms.openingHours.map(s=><li key={s.day+'-'+s.opensAt}>{days[s.day-1]} · <bdi>{s.opensAt}–{s.closesAt}</bdi></li>)}</ul>:w('Hours not provided','সময় জানানো হয়নি')}</dd></div>
 <div><dt className="font-medium">{w('Declared visits per day','ঘোষিত দৈনিক দর্শনার্থীর সংখ্যা')}</dt><dd>{terms.declaredDailyVisits===null?w('Capacity not provided','ধারণক্ষমতা জানানো হয়নি'):number(terms.declaredDailyVisits)+' · '+w('not live availability','তাৎক্ষণিক প্রাপ্যতা নয়')}</dd></div>
 <div><dt className="font-medium">{w('Supplier-provided coordinates','সরবরাহকারীর দেওয়া স্থানাঙ্ক')}</dt><dd>{terms.coordinates?<bdi>{number(terms.coordinates.latitude)}, {number(terms.coordinates.longitude)}</bdi>:w('Coordinates not provided','স্থানাঙ্ক জানানো হয়নি')}</dd></div></dl></div>
}
