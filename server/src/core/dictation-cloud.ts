import { editing, needsEditor, type SpeechProvider } from "./dictation.js";

export function cloudProvider(key: string | undefined, request = fetch): SpeechProvider {
  let rejected = false;
  async function post(endpoint:string, body:FormData|string, signal:AbortSignal) {
    if (!key || rejected) throw new Error("Missing credential");
    const res = await request("https://api.openai.com/v1/"+endpoint, {
      method:"POST", body, signal, redirect:"error",
      headers:{Authorization:"Bearer "+key,...(typeof body==="string"?{"Content-Type":"application/json"}:{})},
    });
    if (res.status===401 || res.status===403) rejected=true;
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error("Provider unavailable");
    }
    return res.json();
  }
  return {
    async issue(s) {
      if (!key?.trim() || rejected) return "Configure a valid OpenAI key on the server and restart it.";
      if (s.terms.some(term=>/[<>]/.test(term))) return "OpenAI dictionary terms cannot include angle brackets.";
      return null;
    },
    async transcribe(s,audio,format,signal) {
      const form=new FormData();
      form.set("file",new Blob([new Uint8Array(audio)],{type:"audio/"+format}),"speech."+format);
      form.set("model","gpt-transcribe");
      form.append("languages[]",s.inputLanguage);
      for(const term of s.terms) form.append("keywords[]",term);
      const {text}=await post("audio/transcriptions",form,signal);
      if(typeof text!=="string" || text.length>32000) throw new Error("Invalid transcript");
      if(!text.trim() || !needsEditor(s)) return text;
      const result=await post("responses",JSON.stringify({
        model:"gpt-4.1-mini",store:false,instructions:editing(s),input:text,max_output_tokens:4096,
      }),signal);
      const message=result.output?.find((m:{type:string})=>m.type==="message");
      const edited=message?.content?.[0];
      if(result.status!=="completed" || edited?.type!=="output_text" || typeof edited.text!=="string")
        throw new Error("Incomplete edit");
      return edited.text;
    },
  };
}
