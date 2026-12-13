# Local transcription

Use this command to extract speech from a microphone note or narrated screen recording. It reads the first audio track. For a silent video, describe the bug in notes or record again with a microphone.

## Set up the speech tools

1. Install [FFmpeg](https://ffmpeg.org/download.html) and [whisper.cpp](https://github.com/ggml-org/whisper.cpp#quick-start) from sources you trust. Check that `ffmpeg -version` and `whisper-cli --help` work. If the binaries are outside your search path, set `REPROCAST_FFMPEG` and `REPROCAST_WHISPER` to their executable paths.
2. Choose a local [GGML model](https://github.com/ggml-org/whisper.cpp/tree/master/models). For example, run `sh ./models/download-ggml-model.sh base` in a whisper.cpp checkout to download the multilingual base model. Keep the model outside your project.
3. Pass the resulting file to `--model` or set `REPROCAST_MODEL` to its full path. Once the tools and model are installed, transcription runs offline without an API key.

## Transcribe a recording

From a source checkout, replace `reprocast` with `node bin/repro.mjs`. Adapt the paths to your computer.

```sh
reprocast transcribe "login failure.mp4" --model /path/to/ggml-base.bin --language en
reprocast transcribe voice.m4a --model /path/to/ggml-base.bin --output notes.txt
```

For repeated use in PowerShell, set the model once for the session.

```powershell
$env:REPROCAST_MODEL = 'C:\Models\ggml-base.bin'
reprocast transcribe voice.m4a --language pl --output notes.txt
```

The default language is `auto`. The command prints plain text to standard output unless you specify a new destination with `--output`. Review names, technical vocabulary and any sensitive details before sharing the transcript.

## What happens locally

- Reprocast accepts MP4, MOV, WebM, WEBA, M4A, WAV, MP3 and OGG recordings up to 512 MiB and 20 minutes of audio. The transcript limit is 64 KiB.
- [FFmpeg](https://ffmpeg.org/ffmpeg-protocols.html#Protocol-Options) uses the local file protocol to produce 16 kHz mono PCM audio. [whisper-cli](https://github.com/ggml-org/whisper.cpp/tree/master/examples/cli) converts it to text using your model.
- Reprocast uses a separate temporary directory for each run. It removes the WAV and intermediate text on completion, on failure, or after a normal Ctrl+C interruption. A forced shutdown may leave temporary data in the operating system's temporary directory.
