# Record a bug from the terminal

Start with a short screen recording. Run the command, reproduce the bug, then press **Ctrl+C once** to finish early or wait for the time limit. Watch the saved clip and check for sensitive information before sharing it. Capture works locally without an API key and never starts analysis.

```sh
reprocast capture --duration 20 --output checkout.mp4
```

From a source checkout, replace `reprocast` in these examples with `node bin/repro.mjs`. Run `reprocast capture --help` to see all flags without opening a recording device.

## Setup

Install [FFmpeg](https://ffmpeg.org/download.html) and run `ffmpeg -version`. The video encoder is `libx264`, compressed audio uses `aac`, and WAV uses `pcm_s16le`. Check `ffmpeg -encoders` and `ffmpeg -devices` if a command fails. To select an executable outside your PATH, set `REPROCAST_FFMPEG` to its absolute path without any command arguments.

| Source | What is captured | New output file |
| --- | --- | --- |
| `--source screen` (default) | Screen only, including the pointer | H.264 `.mp4` |
| `--source mic` | Selected audio input only | 16 kHz mono PCM `.wav` or mono AAC `.m4a` |
| `--source both` | Screen and selected audio input | H.264 and mono AAC in `.mp4` |

Close private windows, silence notifications and get permission from anyone you record. Verify which audio input the operating system has selected. Reprocast does not mix in a separate system sound track.

## Windows

The default [GDI input](https://ffmpeg.org/ffmpeg-devices.html#gdigrab) records the entire desktop, which can include multiple monitors. To capture one window, give its exact title. To record audio, find your microphone in the [DirectShow](https://ffmpeg.org/ffmpeg-devices.html#dshow) audio list, then replace the example name below. Windows requires `--mic` for both audio modes.

```powershell
reprocast capture --screen "title=Calculator" -o calculator.mp4
ffmpeg -hide_banner -list_devices true -f dshow -i dummy
reprocast capture --source mic --mic "Microphone (USB)" -o voice.wav
reprocast capture --source both --mic "Microphone (USB)" -d 45 -o narrated.mp4
```

The device listing may finish with an error after printing the names. If audio is unavailable, check microphone access for desktop apps in Windows privacy settings.

## macOS

Allow screen recording or microphone access for the terminal when prompted. Restart the terminal if macOS requests it. [AVFoundation](https://ffmpeg.org/ffmpeg-devices.html#avfoundation) uses `Capture screen 0` and the default audio input unless you specify others.

```sh
ffmpeg -hide_banner -f avfoundation -list_devices true -i ""
reprocast capture --source both --screen 0 --mic 1 -o narrated.mp4
reprocast capture --source mic -o voice.m4a
```

For `--screen`, use the number **after** [Capture screen](https://ffmpeg.org/doxygen/trunk/avfoundation_8m_source.html) in the listing. For example, `[2] Capture screen 0` means `--screen 0`. For `--mic`, use the bracketed index from the **audio** section.

## Linux

Screen capture uses [X11](https://ffmpeg.org/ffmpeg-devices.html#x11grab) and reads the local display from `DISPLAY`. Override it with `--screen :0.0` when needed. A native Wayland desktop needs a separate screen recorder. You can still capture audio alone using [PulseAudio](https://ffmpeg.org/ffmpeg-devices.html#pulse) or a compatible PulseAudio service. Select a microphone by its source name or omit `--mic` for the default.

```sh
pactl list short sources
reprocast capture --source both --screen :0.0 --mic default -o narrated.mp4
reprocast capture --source mic --duration 15 -o voice.wav
```

## Limits and stopping

- `--duration` takes 1–600 whole seconds and defaults to 30. Video runs at 15 frames per second by default. Choose 1–30 with `--fps`. Large displays scale to fit 1920 × 1080.
- FFmpeg [stops near 48 MiB](https://ffmpeg.org/ffmpeg.html#Main-options) to allow room for final container data. Files larger than 50 MiB are rejected. For a longer capture, reduce the frame rate or record a smaller window.
- Use a new filename in an existing, writable directory. Reprocast writes to a temporary folder there, then saves the finished recording without overwriting existing files. Wait for the saved message. A second Ctrl+C forces termination and discards the unfinished clip.
- If FFmpeg cannot open a device or stalls, a timeout stops it. Check the device name, permissions and FFmpeg build before retrying. If the process is forcibly closed from outside Reprocast, check the output directory for a leftover `.reprocast-capture-*` folder containing private media.

To transcribe a recorded voice note locally, run `reprocast transcribe voice.wav --help` for model setup and options.
