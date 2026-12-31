type PrivacyPage='data-rights'|'data-deletion'
const slot='zylod:privacy-reauth-return:1'
export function rememberPrivacyPage(owner:string,page:PrivacyPage){try{sessionStorage.setItem(slot,JSON.stringify({owner,page,until:Date.now()+15*60_000}))}catch{/* Manual return still works. */}}
export function consumePrivacyPage(owner:string):PrivacyPage|null{try{const raw=sessionStorage.getItem(slot);if(!raw)return null;sessionStorage.removeItem(slot);const v=JSON.parse(raw);return v.owner===owner&&Number.isFinite(v.until)&&v.until>=Date.now()&&['data-rights','data-deletion'].includes(v.page)?v.page:null}catch{return null}}
