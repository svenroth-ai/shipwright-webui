# Dictation providers

Dictation is off by default. The browser records only after microphone permission and sends the completed recording to the Command Center server. Local means on that server, which may be a different computer. The response is editable text. Nothing is sent as a chat message automatically.

Use Settings > Dictation to choose the provider, input language and output language. German is standard German. German (Switzerland) preserves umlauts and replaces sharp s with ss. Terms guide recognition and restore spelling. Corrections replace whole terms once after editing. Keep sensitive entries out of the dictionary and instructions.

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

For CUDA, follow the [GPU requirements](https://github.com/SYSTRAN/faster-whisper#gpu). Ensure CUDA 12 cuBLAS and cuDNN 9 libraries are visible on the server process PATH on Windows or LD_LIBRARY_PATH on Linux. The tested Windows setup used nvidia-cublas-cu12 12.9.2.10 and nvidia-cudnn-cu12 9.29.0.40. The enabled settings check decodes synthetic audio, loads the speech detector and runs Whisper inference. Results are cached for up to 90 seconds. A failed recording invalidates the cache. Check installed models, GPU memory and library paths if the microphone is hidden.

Verbatim uses the transcript. Clean removes common filler words and spaces locally. Translation, professional editing and custom instructions require [llama-cpp-python](https://llama-cpp-python.readthedocs.io/en/latest/) in the same environment and the configured editor. For an optional prebuilt CPU wheel on supported platforms, use the same Python environment:

    python -m pip install --only-binary=llama-cpp-python llama-cpp-python==0.3.38 --extra-index-url https://abetlen.github.io/llama-cpp-python/whl/cpu

No local mode calls OpenAI. Review translations and names before sending.

## OpenAI

Set SHIPWRIGHT_DICTATION_OPENAI_KEY only in the private server process environment. Restart the server. Never put a key into a client setting, dictionary or command argument. The availability check verifies configuration without a paid request. A rejected credential disables cloud dictation until restart.

Selecting OpenAI explicitly sends audio, input language and dictionary terms to [OpenAI transcription](https://developers.openai.com/api/docs/guides/speech-to-text/) using gpt-transcribe. Translation and all editing modes except same-language verbatim make a separate [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create/) call with gpt-4.1-mini, the transcript and editing instructions, including custom instructions when selected. Response storage is disabled. Provider billing and retention policies apply. There is no automatic retry or provider switch.

## Limits and storage

Use an operator-controlled server account and restrict its data directory to that account. Preferences live in dictation.json under SHIPWRIGHT_DATA_DIR (default ~/.shipwright-webui). The server uses the existing browser operator guard. It does not save recordings or transcripts to disk. The browser must refresh stale settings before dictating again. Recordings accept WebM, MP4, Ogg and WAV up to 20 MiB. Keep recordings under two minutes. Uploads have a 15 second timeout, readiness checks 60 seconds and processing 120 seconds. One recording is processed at a time.
