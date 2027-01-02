export function organizationUserText(text:string):string {
  const match=/^LEADWRIGHT_ORG_CONTEXT:(\d{1,6})\n/.exec(text);
  if(!match)return text;
  const length=Number(match[1]);
  return length>=0&&length<=40000&&match[0].length+length<=text.length?text.slice(match[0].length+length):"";
}
export function organizationAssistantText(text:string,done:boolean):string {
  const match=/```(?:json(?:\s*\n|$)|j(?:s(?:o(?:n)?)?)?$)/i.exec(text);
  if(!match)return text;
  const plain=text.slice(0,match.index).trim();
  return plain||(done?"The organization suggestion is ready for review.":"Preparing the suggestion…");
}
