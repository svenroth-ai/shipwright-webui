const targets=["context","permissions","observation","focus","skill","stage","communication","reviews","plan","schedule","budget"] as const;
export type SetupSuggestionTarget=(typeof targets)[number];
export type SetupSuggestion={target:SetupSuggestionTarget;text:string};
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
export function setupSuggestions(value:unknown):SetupSuggestion[]|undefined {
  if(!Array.isArray(value)||value.length>12)return;
  const result:SetupSuggestion[]=[];
  for(const row of value){
    if(!record(row)||Object.keys(row).length!==2||!targets.includes(row.target as SetupSuggestionTarget)||typeof row.text!=="string"||!row.text.trim()||row.text.length>500||/[\r\n\u2028\u2029]/u.test(row.text))return;
    result.push({target:row.target as SetupSuggestionTarget,text:row.text});
  }
  return result;
}
