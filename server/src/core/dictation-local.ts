import { spawn } from "node:child_process";
import { isAbsolute, join, basename } from "node:path";
import { editing, needsEditor, type DictationSettings, type SpeechProvider } from "./dictation.js";

// Fixed code only. All user data travels over stdin. Probe forces lazy CUDA execution.
const worker = String.raw`
import io,json,os,sys
def run():
    cfg=json.loads(sys.stdin.buffer.readline())
    import av,numpy as np
    from faster_whisper import WhisperModel
    folder=cfg["folder"]
    if not os.path.isfile(os.path.join(folder,"tokenizer.json")): raise ValueError()
    device=cfg["device"]
    model=WhisperModel(folder,device=device,compute_type="int8" if device=="cpu" else "float16",local_files_only=True)
    if cfg["probe"]:
        import wave
        stream=io.BytesIO()
        with wave.open(stream,"wb") as wav:
            wav.setparams((1,2,16000,0,"NONE",""))
            wav.writeframes(bytes(32000))
        raw=stream.getvalue()
        cfg["format"]="wav"
    else:
        raw=sys.stdin.buffer.read()
    buf=io.BytesIO()
    with av.open(io.BytesIO(raw),format=cfg["format"],options={"protocol_whitelist":"none"}) as src:
        resampler=av.AudioResampler(format="s16",layout="mono",rate=16000)
        for frame in src.decode(audio=0):
            for out in resampler.resample(frame):
                buf.write(out.to_ndarray().tobytes())
                if buf.tell()>16000*2*125: raise ValueError()
        for out in resampler.resample(None): buf.write(out.to_ndarray().tobytes())
    samples=np.frombuffer(buf.getvalue(),dtype=np.int16).astype(np.float32)/32768
    if not len(samples): raise ValueError()
    from faster_whisper.vad import get_speech_timestamps
    if cfg["probe"]:
        # Load the bundled offline speech detector, then force Whisper inference.
        get_speech_timestamps(samples)
    elif np.max(np.abs(samples)) < 0.001:
        return ""
    segments,_=model.transcribe(samples,language=cfg["language"],initial_prompt=cfg["terms"] or None,
                                beam_size=5,vad_filter=not cfg["probe"])
    text="".join(s.text for s in segments).strip()
    if not cfg["probe"] and not text: return ""
    if cfg["editor"]:
        from llama_cpp import Llama
        llm=Llama(model_path=cfg["editor"],n_ctx=8192,verbose=False)
        res=llm.create_chat_completion(messages=[{"role":"system","content":cfg["prompt"]},{"role":"user","content":text or "Test"}],temperature=0,max_tokens=1 if cfg["probe"] else 3072)
        choice=res["choices"][0]
        if not cfg["probe"] and choice["finish_reason"]!="stop": raise ValueError()
        text=choice["message"]["content"]
    return text
sys.stdout.buffer.write(json.dumps({"text":run()}).encode("utf-8"))
`;

function execute(python: string, config: object, bytes: Buffer, signal: AbortSignal): Promise<string> {
  return new Promise((resolve,reject) => {
    signal.throwIfAborted();
    const env: NodeJS.ProcessEnv = { HF_HUB_OFFLINE:"1", TRANSFORMERS_OFFLINE:"1" };
    for (const key of ["PATH","SystemRoot","TEMP","TMP","LD_LIBRARY_PATH","CUDA_PATH"]) {
      if (process.env[key]) env[key]=process.env[key];
    }
    const child = spawn(python,["-I","-c",worker],{env, windowsHide:true, signal, killSignal:"SIGKILL"});
    child.stderr.resume();
    child.on("error",reject);
    child.stdin.on("error",reject);
    const chunks: Buffer[] = [];
    let size = 0;
    child.stdout.on("data",(chunk: Buffer) => {
      if ((size+=chunk.length)>256*1024) child.kill("SIGKILL");
      else chunks.push(chunk);
    });
    child.on("close",code => {
      if (code===0) {
        try {
          const result=JSON.parse(Buffer.concat(chunks).toString());
          if (typeof result.text==="string") return resolve(result.text);
        } catch { /* Discard child output on error. */ }
      }
      reject(new Error("Local inference failed"));
    });
    child.stdin.write(JSON.stringify(config)+"\n");
    child.stdin.end(bytes);
  });
}

const formats: Record<string,string> = {webm:"matroska",mp4:"mov",ogg:"ogg",wav:"wav"};
export function localProvider(env = process.env, run = execute): SpeechProvider {
  const python = env.SHIPWRIGHT_DICTATION_PYTHON ?? "";
  const models = env.SHIPWRIGHT_DICTATION_MODELS ?? "";
  const device = env.SHIPWRIGHT_DICTATION_DEVICE ?? "cpu";
  const editor = env.SHIPWRIGHT_DICTATION_EDITOR ?? "";
  const config = (s: DictationSettings) => ({
    folder:join(models,s.model), device, editor:needsEditor(s)?editor:null,
    language:s.inputLanguage, terms:s.terms.join(", "), prompt:editing(s),
  });
  let cache: {key:string; until:number; pending:Promise<string|null>} | undefined;
  return {
    async issue(s) {
      if (!isAbsolute(python) || !/^python(?:3(?:\.\d+)?)?(?:\.exe)?$/i.test(basename(python)) || !isAbsolute(models))
        return "Configure the local Python interpreter and Whisper models directory.";
      if (!["cpu","cuda"].includes(device)) return "Choose cpu or cuda for local Whisper.";
      if (needsEditor(s) && !isAbsolute(editor)) return "Translation and advanced editing require a local GGUF editor.";
      const key=JSON.stringify([s.model,needsEditor(s),s.inputLanguage]);
      if (cache && cache.key===key && cache.until>Date.now()) return cache.pending;
      const pending=run(python,{...config(s),probe:true,terms:"",prompt:"Repeat the input."},Buffer.alloc(0),AbortSignal.timeout(60000))
        .then(()=>null,()=> "Local Whisper failed on "+device+". Check the model files, runtime libraries and optional editor.");
      cache={key,until:Date.now()+90000,pending};
      return pending;
    },
    async transcribe(s,audio,format,signal) {
      try { return await run(python,{...config(s),probe:false,format:formats[format]},audio,signal); }
      catch (err) { cache=undefined; throw err; }
    },
  };
}
