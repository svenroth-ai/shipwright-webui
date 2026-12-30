import { statSync } from "node:fs";
import { isAbsolute, join, basename } from "node:path";
import { comparisonModels, editing, needsEditor, type DictationSettings, type SpeechProvider } from "./dictation.js";
import { DictationWorker, type LocalRun } from "./dictation-worker.js";

const formats:Record<string,string> = {webm:"matroska",mp4:"mov",ogg:"ogg",wav:"wav"};
type Model = DictationSettings["model"];
function file(path:string) {
  try { return statSync(path).isFile(); } catch { return false; }
}
function interpreter(path:string) {
  return isAbsolute(path) && /^python(?:3(?:\.\d+)?)?(?:\.exe)?$/i.test(basename(path));
}

export function localProvider(env = process.env, testRun?:LocalRun, worker = new DictationWorker()): SpeechProvider {
  const python = env.SHIPWRIGHT_DICTATION_PYTHON ?? "";
  const models = env.SHIPWRIGHT_DICTATION_MODELS ?? "";
  const device = env.SHIPWRIGHT_DICTATION_DEVICE ?? "cpu";
  const editor = env.SHIPWRIGHT_DICTATION_EDITOR ?? "";
  const root = env.SHIPWRIGHT_DICTATION_ASR_ROOT ??
    (env.LOCALAPPDATA ? join(env.LOCALAPPDATA,"Shipwright","dictation-asr") : "");
  const extraPython = join(root,"venv",process.platform==="win32" ? "Scripts/python.exe" : "bin/python");

  function spec(model:Model) {
    const engine=model==="parakeet-tdt-0.6b-v3" ? "parakeet" : model==="qwen3-asr-1.7b" ? "qwen" : "whisper";
    const folder=engine==="whisper" ? join(models,model) : join(root,"models",engine==="qwen" ? model+"-hf" : model);
    return {engine,folder,device,exe:engine==="whisper" ? python : extraPython};
  }

  function installation(model:Model) {
    const {engine,folder,exe}=spec(model);
    if (!interpreter(exe) || !isAbsolute(folder))
      return engine==="whisper" ? "Configure the local Python interpreter and Whisper models directory." :
        "Configure the additional local speech runtime.";
    if (!["cpu","cuda"].includes(device)) return "Choose cpu or cuda for local speech recognition.";
    const files=engine==="whisper" ? ["tokenizer.json","model.bin"] :
      ["tokenizer.json","tokenizer_config.json","processor_config.json","config.json","model.safetensors",
        ...(engine==="qwen" ? ["chat_template.jinja"] : [])];
    if (!testRun && (!file(exe) || files.some(name=>!file(join(folder,name)))))
      return "Install the local runtime and model files for "+model+".";
    return null;
  }

  async function infer(s:DictationSettings,bytes:Buffer,format:string,signal:AbortSignal,probe=false) {
    const {exe,...model}=spec(s.model);
    const config={...model,probe,format:formats[format],language:s.inputLanguage,terms:probe ? "" : s.terms.join(", ")};
    const text=await (testRun ? testRun(exe,config,bytes,signal) : worker.run(s.model,exe,config,bytes,signal));
    if(!needsEditor(s) || (!text && !probe)) return text;
    const edit={engine:"editor",editor,probe,prompt:probe ? "Repeat the input." : editing(s)};
    const input=Buffer.from(text);
    if(testRun) return testRun(python,edit,input,signal);
    const cpu=new DictationWorker();
    try { return await cpu.run("editor",python,edit,input,signal); }
    finally { cpu.stop(); }
  }

  // An availability poll must neither refresh the idle timer nor reload a model
  // after eviction. Invalidate on failed use or a changed configuration.
  let cache: {key:string; until:number; pending:Promise<string|null>} | undefined;
  return {
    localModels:()=>comparisonModels.map(model=>{
      const issue=installation(model);
      return {model,installed:!issue,issue};
    }),
    warm:model=>worker.warm(model),
    release(){ cache=undefined; worker.stop(); },
    async issue(s) {
      const problem=installation(s.model);
      if(problem) { cache=undefined; return problem; }
      if (needsEditor(s) && (!interpreter(python) || !isAbsolute(editor) || !testRun && !file(editor)))
        return "Translation and advanced editing require a local GGUF editor.";
      const key=JSON.stringify([s.model,needsEditor(s),s.inputLanguage]);
      if(cache && cache.key===key && cache.until>Date.now()) return cache.pending;
      const pending=infer(s,Buffer.alloc(0),"wav",AbortSignal.timeout(90000),true).then(()=>null,()=>{
        if(cache?.pending===pending) cache.until=Date.now()+90000;
        return "Local "+s.model+" failed on "+device+". Check the model files, runtime libraries and optional editor.";
      });
      cache={key,until:Infinity,pending};
      return pending;
    },
    async transcribe(s,audio,format,signal) {
      try { return await infer(s,audio,format,signal); }
      catch(err) { cache=undefined; throw err; }
    },
  };
}
