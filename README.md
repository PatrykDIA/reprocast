# Reprocast

Turn a screen recording and your narration into bug context a coding agent can read. Transcribe speech locally, select source files, then review one snapshot before sharing it over MCP.

**[Try the interactive demo](https://reprocast-demo.patryk2igielski.chatgpt.site)** · [Watch the 26-second video](https://github.com/PatrykDIA/reprocast/releases/download/v0.2.0/reprocast-demo.mp4) · [Download the latest release](https://github.com/PatrykDIA/reprocast/releases/latest)

In the browser demo, save a place and reload the sample app. Inspect the two source files, try a simulated fix or export a JSON snapshot. Everything uses fictional data. No installation, recording or API key is needed. You can also [inspect the example on GitHub](docs/try.md).

[Try the replacement test](https://reprocast-demo.patryk2igielski.chatgpt.site/#replacement). Replace Lago di Braies with Lake Misurina and compare the two reloads. Both show one saved place. Only one shows the right lake. [A reader on DEV](https://dev.to/learngloop/comment/3p4ac) suggested checking which item survived.

[Share a field test](https://github.com/PatrykDIA/reprocast/issues/new?template=field-test.yml) with your browser or client, what you tried and the result. For a first patch, see [two small contributions](CONTRIBUTING.md#two-small-first-contributions).

## Try it in a minute

With Node.js 22.13 or later, install [Reprocast from npm](https://www.npmjs.com/package/reprocast) and try a fictional bug. No API key or microphone is needed.

```sh
npm install -g reprocast
reprocast pack --notes "The heart resets after refresh" --format markdown
reprocast serve
```

`pack` prints a Markdown report from your note. With the server running, open [the local workspace](http://127.0.0.1:4317/) to watch the synthetic recording and explore a prewritten report. Stop the server with Ctrl+C.

<details>
<summary>Run the example from source or a downloaded archive</summary>

Download the source ZIP from the [latest release](https://github.com/PatrykDIA/reprocast/releases/latest) and extract it. From the folder containing `package.json`, run these commands to include recording metadata without installing the CLI.

```sh
node bin/repro.mjs pack public/sample.webm --no-transcribe --notes "The heart resets after refresh" --format markdown
node bin/repro.mjs serve
```

The first command prints the note and recording metadata. It leaves the video bytes on your machine.

To install the v0.3.0 archive from [GitHub Releases](https://github.com/PatrykDIA/reprocast/releases), download `reprocast-0.3.0.tgz` and run `npm install -g ./reprocast-0.3.0.tgz` in the download folder.

</details>

## Share a reviewed snapshot with Codex

For the fictional example, run `codex mcp add reprocast-demo -- reprocast mcp --demo` after the npm install. In a fresh session ask Codex to call `get_bug_context` and identify the two files. To remove this example, use `codex mcp remove reprocast-demo`. See the [MCP guide](docs/mcp.md) for details.

The CLI and stdio MCP server have no runtime npm dependencies. The examples below use a source checkout. With the global CLI installed, replace `node bin/repro.mjs` with `reprocast` and select a source file in your own project.

```sh
node bin/repro.mjs pack --notes "Saved destinations disappear on refresh" --repo . --file src/demo.mjs -o bug.json
node bin/repro.mjs pack --notes "Saved destinations disappear on refresh" --format markdown
```

Review `bug.json`. It contains notes, transcript, recording metadata and the selected source text. The file contains no media bytes. Keep private snapshots out of version control.

Register the snapshot with Codex using absolute paths. The server reads this file once. It exposes a read-only tool and a Markdown resource. The client cannot request other files or start a recording.

```sh
codex mcp add reprocast -- node "/path/to/reprocast/bin/repro.mjs" mcp --input "/path/to/bug.json"
```

Ask your agent to use `get_bug_context`, list the reproduction steps, and suggest a regression test. The agent may forward the evidence to its model provider. Use `codex mcp remove reprocast` when finished. See the [MCP guide](docs/mcp.md) for an offline example and other clients.

## Capture and transcribe locally

Install [FFmpeg and the appropriate capture backend](docs/capture.md), then [whisper.cpp and a GGML model](docs/transcribe.md) for speech. These commands run locally, even when an OpenAI key is present.

```sh
node bin/repro.mjs capture --source screen --duration 15 -o checkout.mp4
node bin/repro.mjs pack checkout.mp4 --no-transcribe --notes "Checkout hangs after Save" -o silent.json
node bin/repro.mjs transcribe narrated.mp4 --model /path/to/ggml-base.bin -o voice.txt
node bin/repro.mjs pack narrated.mp4 --transcript voice.txt --repo . --file src/demo.mjs -o narrated.json
```

For a narrated recording, use `capture --source both` with the microphone settings for your OS. Run `pack narrated.mp4 --model /path/to/ggml-base.bin` to combine transcription and packaging. Local transcription supports up to 512 MiB and 20 minutes of audio. Snapshots accept 64 KiB of transcript. Silent video needs notes because the offline packer does not analyze frames.

**Choose the command deliberately.** The `pack`, `transcribe`, `capture`, `mcp` and `demo` commands run locally. The `analyze` command, including the shorthand of passing a recording or notes directly, sends inputs to OpenAI unless you specify `--dry-run`.

## Explore the web example

Use Node.js 22.13 or later. There are no packages to install. On Windows, double-click **Start Reprocast.cmd** to launch the local server. It loads `.env` if present. On any platform, run this command from the project folder.

```sh
node bin/repro.mjs serve
```

Open [the workspace](http://127.0.0.1:4317/). Watch a saved destination disappear on refresh, click either evidence timestamp to jump to that moment, and compare the two source files with **Suggested fix**. [The example](docs/sample.md) uses a synthetic clip and a prewritten report. It never contacts OpenAI.

To get the same report in a terminal, run

```sh
node bin/repro.mjs demo
node bin/repro.mjs demo --format json
```

## Optional OpenAI analysis

1. Create a local `.env` file by copying `.env.example`. Add your [OpenAI API key](https://platform.openai.com/api-keys) as `OPENAI_API_KEY`. Keep the file private. You can also set the environment variable in your shell and omit `--env-file=.env`.
2. Stop the offline server with Ctrl+C and start the configured server.

   ```sh
   node --env-file=.env bin/repro.mjs serve
   ```

3. Open the workspace and choose **New triage**. Upload a file, record a screen or microphone in a supported browser, or just type notes. Screen recording includes shared sound only when the browser offers it and you select it.
4. Choose **Add files** to attach source code. Click each filename to inspect the text after masking. Browser uploads use basenames, so choose distinct filenames. Use the CLI to preserve full relative paths.
5. Choose **Bug report** for a short investigation suggestion or **Report + fix** for a detailed proposal. Select **Generate report** and confirm the inputs. Live analysis uses billable API credits.
6. Check the evidence, severity, suggested change and tests before sharing. Copy Markdown or download Markdown or JSON. History holds up to 20 live drafts in memory for the current tab. Reloading clears them.

For another port, append `--port 5000`. This is a single-user local app. Keep it on loopback and avoid exposing it through a public proxy.

## OpenAI CLI commands

Preview filenames and byte counts locally before sending. The example below uses this project's sample video and demonstration source.

```sh
node bin/repro.mjs public/sample.webm --repo . --file src/demo.mjs --dry-run
```

Analyze a real clip with a specific file, request a fix and write a new Markdown file. Replace the paths with your own.

```sh
node --env-file=.env bin/repro.mjs capture.mp4 --repo ../store --file src/cart.ts --mode fix --output issue.md
node --env-file=.env bin/repro.mjs voice.m4a --notes "This happens after signing in" --format json
node --env-file=.env bin/repro.mjs --notes "The saved count resets when I refresh"
```

Run `node bin/repro.mjs --help` for all flags. Repeat `--file` to choose several files. Without `--output` the report goes to standard output. Existing files are never overwritten. Ctrl+C cancels analysis. A cancelled request may already have been processed.

## Data handling and limits

- **Cloud inputs** — One recording up to 50 MiB and 12,000 characters of notes. Video extensions are MP4, WebM and MOV. Prefer MP4 for compatibility. Audio extensions are WAV, MP3, M4A, OGG and WEBA. Use `.weba` for audio-only WebM on the CLI. Codec availability varies by browser and provider. [OpenAI audio limits](https://developers.openai.com/api/docs/guides/audio-understanding) include 20 minutes per recording and 64 MiB of decoded audio. Use shorter clips if decoding fails.
- **Repository** — The CLI only reads code when given `--repo`. With no `--file` it asks Git for eligible tracked paths, reads current working files, and prioritizes README, project metadata and source directories. Explicit paths can include untracked or ignored files. Selection is limited to 24 UTF-8 text files of up to 64 KiB each and 256 KiB total. Automatic selection considers the first 512 eligible paths. Review `--dry-run` and inspect the files before sending.
- **Privacy** — Source filtering excludes hidden paths, common credential filenames, private keys, binaries, links on disk and several generated directories. Common secrets in source text are masked on a best-effort basis. Recordings and notes are sent as provided. Check for confidential data and obtain permission before sharing. API keys stay on the server or in the CLI process.
- **Provider** — Reprocast uses the [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) with `gpt-6.3-astra` and `store: false`. Audio up to 37 MiB travels inline. Larger audio and all video use a temporary Files API upload. Reprocast requests one-hour expiry and attempts deletion on completion, failure or cancellation. [Hosted video understanding](https://developers.openai.com/api/docs/guides/tools-video-understanding) requires project access. See [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data) for provider retention details.
- **Outputs** — Review generated Markdown for sensitive content, links and incorrect claims before rendering or posting. No patch is applied and no issue is published automatically.

## Development

To build the interactive site from the same sample as the MCP server, run `node scripts/build-demo.mjs`. Serve the resulting `dist/demo` folder with a static web server. The build copies only the demo assets and shared modules.

```sh
node --test
```

The suite uses temporary Git fixtures, local HTTP servers and mocked OpenAI responses. It needs Git and Node.js, and runs without an API key. Browser capture requires separate manual checks on a supported browser.

The CLI and web server share input preparation, repository filtering, the OpenAI adapter, report validation and Markdown formatting under `src/`. Browser modules in `public/` use native DOM and media APIs. The server exposes only the required assets and three local endpoints for configuration status, context preview and analysis.

[Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)
