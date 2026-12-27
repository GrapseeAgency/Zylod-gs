/** Deliberately small, exact bilingual discovery vocabulary. These synonyms
 * expand matching against existing catalog rows; they never create, rename,
 * translate or claim availability for a supplier's actual listing. Keep
 * multiword/specific queries intact instead of applying fuzzy substitutions. */
const exactAliases:readonly (readonly string[])[]=[
 ['rice','চাল'],
 ['basmati rice','বাসমতি চাল'],
]
export function catalogSearchTerms(query:string):string[]{
 const original=query.trim().slice(0,200)
 if(!original)return []
 const key=original.normalize('NFC').toLowerCase()
 const group=exactAliases.find(terms=>terms.some(term=>term===key))
 return group?[...group]:[original]
}
