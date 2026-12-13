# Contributing to Reprocast

## Try one task

Pick a task that fits your setup. All three use fictional data. You can stop at the first confusing step.

### Browser demo · no installation

Open the [interactive demo from the README](README.md). Select the heart and **Reload app**. The saved count dropping from 1 to 0 is the intentional bug in the fictional app.

1. Open **Source files** and choose **Try a simulated fix**. Save again, then use **Reload app**. Does the count stay at 1? Unsave and repeat. Does it stay at 0?
2. In **MCP JSON**, deselect one file. Check that the preview and downloaded JSON both contain just the remaining file in `files`. The recording entry contains metadata only.

Tell us which action you took and what changed. If you tried a keyboard, touch screen or assistive technology, describe any control you could not reach or identify.

### CLI · local Markdown export

With Node.js 22.13 or later, run this from a source checkout.

```sh
node bin/repro.mjs pack public/sample.webm --no-transcribe --notes "The heart resets after refresh" --format markdown
```

Check that the output includes your note and the WebM filename, type and size. This command skips transcription and does not analyze video frames. If you installed the CLI without the sample files, try `reprocast pack --notes "The heart resets after refresh" --format markdown` and look for the note alone.

### MCP · one snapshot

Follow the [MCP demo setup](docs/mcp.md#try-the-bundled-example) in your client. Ask it to call `get_bug_context` and list the file paths. Check the tool response for `src/components/SaveButton.tsx` and `src/lib/saved.ts`. If you tested the downloaded JSON instead, compare the returned paths with your selection. Clients may forward evidence to their model provider.

## Share a result

[Search existing issues](https://github.com/PatrykDIA/reprocast/issues) first. Add a comment if you can narrow down a known problem. Otherwise, [share a field test](https://github.com/PatrykDIA/reprocast/issues/new?template=field-test.yml) for a specific compatibility result, confusing step or blocker. Use the [bug report](https://github.com/PatrykDIA/reprocast/issues/new?template=bug_report.md) for a reproducible defect.

Include your setup, the shortest steps you actually tried, and one observable result. For a capture problem, include the display system or audio backend. For MCP, distinguish a missing tool from a failed call or an unexpected response. Share only fictional examples. Keep recordings, raw logs, private code, transcripts, local paths, credentials and personal details out of public issues.

## Two small first contributions

- **Explain how to pack a silent clip.** Run `node bin/repro.mjs pack public/sample.webm --no-transcribe` without notes. In [buildPack](src/pack.mjs), give this case a specific error that shows how to add `--notes`. Keep conflicting speech options separate. Add a [CLI test](test/pack.test.mjs) that checks the message, nonzero exit and empty standard output.
- **Check the transcript limit with multilingual text.** The [pack tests](test/pack.test.mjs) cover oversized ASCII text. Add a `validatePack` test using `'é'.repeat(32768)`. This is exactly 64 KiB in UTF-8 and should pass. Append one ASCII character and check that validation rejects it. No speech model is needed.

Check for an existing patch before starting. From the checkout, use Node.js 22.13+ and Git. Run `node --test test/pack.test.mjs` for the examples above and `node --test` for the full suite. Keep tests independent of paid APIs and recording devices. In your pull request, explain what changed, how you checked it and which platforms you tried.
