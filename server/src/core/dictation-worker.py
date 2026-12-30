"""One private model per process. Only a length-framed request and a JSON line cross stdio."""
import io
import json
import os
import sys
import wave


def decode(raw, fmt):
    import av
    import numpy as np
    buf = io.BytesIO()
    with av.open(io.BytesIO(raw), format=fmt, options={"protocol_whitelist": "none"}) as src:
        resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
        for frame in src.decode(audio=0):
            for out in resampler.resample(frame):
                buf.write(out.to_ndarray().tobytes())
                if buf.tell() > 16000 * 2 * 125:
                    raise ValueError()
        for out in resampler.resample(None):
            buf.write(out.to_ndarray().tobytes())
    if not 0 < buf.tell() <= 16000 * 2 * 125:
        raise ValueError()
    return np.frombuffer(buf.getvalue(), dtype=np.int16).astype(np.float32) / 32768


def load(cfg):
    folder, device, engine = cfg["folder"], cfg["device"], cfg["engine"]
    if not os.path.isfile(os.path.join(folder, "tokenizer.json")):
        raise ValueError()
    if engine == "whisper":
        from faster_whisper import WhisperModel
        from faster_whisper.vad import get_speech_timestamps
        model = WhisperModel(folder, device=device, compute_type="int8" if device == "cpu" else "float16", local_files_only=True)

        def whisper(samples, request):
            if request["probe"]:
                get_speech_timestamps(samples)
            segments, _ = model.transcribe(samples, language=request["language"], initial_prompt=request["terms"] or None,
                                           beam_size=5, vad_filter=not request["probe"])
            return "".join(s.text for s in segments).strip()
        return whisper

    import torch
    from transformers import AutoProcessor, AutoModelForTDT, AutoModelForMultimodalLM
    processor = AutoProcessor.from_pretrained(folder, local_files_only=True, trust_remote_code=False)
    cls = AutoModelForTDT if engine == "parakeet" else AutoModelForMultimodalLM
    dtype = torch.bfloat16 if device == "cuda" else torch.float32
    model = cls.from_pretrained(folder, dtype=dtype, use_safetensors=True, local_files_only=True,
                                trust_remote_code=False).to(device).eval()

    @torch.inference_mode()
    def recognize(samples, request):
        if engine == "parakeet":
            inputs = processor(samples, sampling_rate=16000, return_tensors="pt").to(device, dtype=dtype)
            output = model.generate(**inputs, return_dict_in_generate=True)
            return processor.decode(output.sequences, skip_special_tokens=True)[0].strip()
        inputs = processor.apply_transcription_request(
            audio=samples, language=request["language"], prompt=request["terms"] or None
        ).to(device, dtype=dtype)
        limit = 4 if request["probe"] else 1536
        output = model.generate(**inputs, max_new_tokens=limit, do_sample=False)
        ids = output[:, inputs["input_ids"].shape[1]:]
        if not request["probe"] and ids.shape[1] >= limit:
            raise ValueError()
        return processor.decode(ids, return_format="transcription_only")[0].strip()
    return recognize


def edit(cfg, text):
    from contextlib import closing
    from llama_cpp import Llama
    with closing(Llama(model_path=cfg["editor"], n_ctx=8192, verbose=False)) as llm:
        res = llm.create_chat_completion(messages=[{"role": "system", "content": cfg["prompt"]},
                                                   {"role": "user", "content": text or "Test"}],
                                         temperature=0, max_tokens=1 if cfg["probe"] else 3072)
        choice = res["choices"][0]
        if not cfg["probe"] and choice["finish_reason"] != "stop":
            raise ValueError()
        return choice["message"]["content"]


def infer(recognize, cfg, raw):
    import numpy as np
    if cfg["probe"]:
        stream = io.BytesIO()
        with wave.open(stream, "wb") as wav:
            wav.setparams((1, 2, 16000, 0, "NONE", ""))
            wav.writeframes(bytes(32000))
        raw = stream.getvalue()
        cfg["format"] = "wav"
    samples = decode(raw, cfg["format"])
    if not cfg["probe"] and np.max(np.abs(samples)) < 0.001:
        return ""
    return recognize(samples, cfg)


def main():
    recognize = None
    stream = sys.stdin.buffer
    while header := stream.readline(128 * 1024):
        cfg = json.loads(header)
        size = cfg["size"]
        if not 0 <= size <= 20 * 1024 * 1024:
            raise ValueError()
        raw = stream.read(size)
        if len(raw) != size:
            raise ValueError()
        if cfg["engine"] == "editor":
            text = edit(cfg, raw.decode("utf-8"))
        else:
            if recognize is None:
                recognize = load(cfg)
            text = infer(recognize, cfg, raw)
        sys.stdout.buffer.write(json.dumps({"text": text}, ensure_ascii=False).encode("utf-8") + b"\n")
        sys.stdout.buffer.flush()
        del raw, cfg, text, header


if __name__ == "__main__":
    main()
