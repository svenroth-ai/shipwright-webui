# Dictation providers

Dictation is off by default. The browser records only after microphone permission and sends the completed recording to the Command Center server. Local means on that server, which may be a different computer. The response is editable text. Nothing is sent as a chat message automatically.

Use Settings > Dictation to choose the provider, input language and output language. German is standard German. German (Switzerland) preserves umlauts and replaces sharp s with ss. Terms restore spelling and can guide recognition on supported models. Corrections replace whole terms once after editing. Keep sensitive entries out of the dictionary and instructions.

## Local Whisper

Use a dedicated Python environment on the server. Install [faster-whisper](https://github.com/SYSTRAN/faster-whisper) and compatible PyAV with the environment's Python:

    python -m pip install faster-whisper==1.2.1 av==16.1.0 ctranslate2==4.9.5

Provide a local CTranslate2 Whisper model directory, including tokenizer.json, under the name selected in Settings. For example, place the turbo model files directly in models/turbo. The app does not download models. Set these environment variables for the server, then restart it.

| Variable | Value |
| --- | --- |
| SHIPWRIGHT_DICTATION_PYTHON | Absolute path to the environment's Python executable, for example C:\speech\.venv\Scripts\python.exe |
| SHIPWRIGHT_DICTATION_MODELS | Absolute parent directory such as C:\speech\models |
| SHIPWRIGHT_DICTATION_DEVICE | cpu (default, int8) or cuda (float16). No automatic fallback. |
| SHIPWRIGHT_DICTATION_EDITOR | Optional absolute path to a local instruction-tuned GGUF model with a chat template |

For CUDA, follow the [GPU requirements](https://github.com/SYSTRAN/faster-whisper#gpu). Ensure CUDA 12 cuBLAS and cuDNN 9 libraries are visible on the server process PATH on Windows or LD_LIBRARY_PATH on Linux. The tested Windows setup used nvidia-cublas-cu12 12.9.2.10 and nvidia-cudnn-cu12 9.29.0.40. The enabled settings check decodes synthetic audio, loads the speech detector and runs Whisper inference. Check installed models, GPU memory and library paths if the microphone is hidden.

Verbatim uses the transcript. Clean removes common filler words and spaces locally. Translation, professional editing and custom instructions require [llama-cpp-python](https://llama-cpp-python.readthedocs.io/en/latest/) in the same environment and the configured editor. For an optional prebuilt CPU wheel on supported platforms, use the same Python environment:

    python -m pip install --only-binary=llama-cpp-python llama-cpp-python==0.3.38 --extra-index-url https://abetlen.github.io/llama-cpp-python/whl/cpu

No local mode calls OpenAI. Review translations and names before sending.

## Additional local speech models

Keep Whisper and its optional editor in their existing environment. Install [NVIDIA Parakeet TDT 0.6B V3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) and [Qwen3-ASR 1.7B](https://huggingface.co/Qwen/Qwen3-ASR-1.7B-hf) in a separate operator-owned directory. Use Qwen's Transformers conversion (-hf). Check each model card and licence before use. These Windows PowerShell commands use uv, Python 3.12 and [CUDA 12.8 PyTorch wheels](https://pytorch.org/get-started/previous-versions/) tested on a GeForce RTX 5070 Ti.

```powershell
$root = Join-Path $env:LOCALAPPDATA 'Shipwright\dictation-asr'
uv venv --python 3.12 "$root\venv"
$py = "$root\venv\Scripts\python.exe"
uv pip install --python $py --only-binary :all: --index https://download.pytorch.org/whl/cu128 torch==2.11.0+cu128 torchaudio==2.11.0+cu128
uv pip install --python $py --only-binary :all: transformers==5.27.1 av==16.1.0 soundfile==0.13.1 scipy==1.17.1
uv pip check --python $py
$hf = "$root\venv\Scripts\hf.exe"
& $hf download nvidia/parakeet-tdt-0.6b-v3 --revision 541d1f99c6b0c3cd0b11a95167540bb8edefd82b --include "*.json" "*.safetensors" "README.md" --local-dir "$root\models\parakeet-tdt-0.6b-v3"
& $hf download Qwen/Qwen3-ASR-1.7B-hf --revision bcd2b5b7f32b480ab5790554cfa8347f246a14f3 --include "*.json" "*.safetensors" "*.jinja" "README.md" --local-dir "$root\models\qwen3-asr-1.7b-hf"
```

No new environment variable is needed on Windows under that account. For a different location set SHIPWRIGHT_DICTATION_ASR_ROOT to the absolute root on the host (on Linux use venv/bin/python). Both models respect SHIPWRIGHT_DICTATION_DEVICE, using bfloat16 on compatible CUDA devices or float32 on CPU. On CPU use the appropriate PyTorch wheels and allow for slower recognition. The worker uses offline mode, local safetensors and built-in Transformers classes only. It never installs packages or downloads weights. The optional editor runs separately using SHIPWRIGHT_DICTATION_PYTHON.

Settings checks the expected files without loading the catalogue. Enabling a selected local model tests decoding and inference. Successful probes are reused until a configuration change, failure or release. A failed probe is cached for 90 seconds. The host keeps one recognizer loaded for five minutes after use. Switching models replaces it. Polling does not extend that interval. Cancelling active recognition stops the worker. Disabling dictation or selecting cloud releases it.

Save enabled local settings and choose **Compare local models**. The browser submits the same clip once per installed engine in sequence. Time includes model loading if needed, excluding upload. Whisper and Qwen take the saved language and term hints. Parakeet detects language automatically and only uses the dictionary after recognition. All results include spelling and corrections, including Swiss spelling for German input with German (Switzerland) output. No editing, translation, cloud request or preference change occurs. Check numbers and endings carefully. Retry the recording if the host is busy. Discard it and check settings if their revision changed.

## OpenAI

Set SHIPWRIGHT_DICTATION_OPENAI_KEY only in the private server process environment. Restart the server. Never put a key into a client setting, dictionary or command argument. The availability check verifies configuration without a paid request. A rejected credential disables cloud dictation until restart.

Selecting OpenAI explicitly sends audio, input language and dictionary terms to [OpenAI transcription](https://developers.openai.com/api/docs/guides/speech-to-text/) using gpt-transcribe. Translation and all editing modes except same-language verbatim make a separate [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create/) call with gpt-4.1-mini, the transcript and editing instructions, including custom instructions when selected. Response storage is disabled. Provider billing and retention policies apply. There is no automatic retry or provider switch.

## Limits and storage

Use an operator-controlled server account and restrict its data directory to that account. Preferences live in dictation.json under SHIPWRIGHT_DATA_DIR (default ~/.shipwright-webui). The server uses the existing browser operator guard. It does not save recordings or transcripts to disk. The browser must refresh stale settings before dictating again. Recordings accept WebM, MP4, Ogg and WAV up to 20 MiB. Keep recordings under two minutes. Uploads have a 15 second timeout, readiness checks 90 seconds and processing 120 seconds (180 seconds per comparison model). Local decoding rejects recordings over 125 seconds. One recording is processed at a time.
