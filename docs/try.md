# Why does the saved destination disappear?

[Watch the demo](https://github.com/PatrykDIA/reprocast/releases/download/v0.2.0/reprocast-demo.mp4) or try the puzzle below. At 00:02 the heart fills and the saved count reaches one. At 00:08, after a reload, the heart is empty and the count is zero.

Here is the evidence the read-only `get_bug_context` tool returns in demo mode. The app and recording are fictional. The source excerpts are complete.

> The heart turns red when I save a place, but it resets as soon as I refresh the page.

**Recording** · `save-destination.webm` · `video/webm` · 893,538 bytes. The snapshot includes only the metadata.

### `src/components/SaveButton.tsx`

```tsx
import { useState } from 'react';
import { isSaved, toggleSaved } from '../lib/saved';

export function SaveButton({ id }: { id: string }) {
  const [saved, setSaved] = useState(() => isSaved(id));
  return <button aria-pressed={saved} onClick={() => {
    toggleSaved(id);
    setSaved(isSaved(id));
  }}>{saved ? '♥' : '♡'}</button>;
}
```

### `src/lib/saved.ts`

```ts
const saved = new Set<string>();

export function isSaved(id: string) {
  return saved.has(id);
}

export function toggleSaved(id: string) {
  if (saved.has(id)) saved.delete(id);
  else saved.add(id);
}
```

**What survives a full reload?** Pick the first line you would investigate and one test that would catch a regression.

<details>
<summary>Compare your answer with the diagnosis</summary>

The component updates its state on click. The module in `saved.ts` keeps the IDs in a `Set` that exists only in memory. Reloading the page runs the module again and creates an empty set.

Save a destination, reload the page, and assert that the heart still has `aria-pressed="true"`. Unsave it, reload again and assert the opposite. A test that only clicks the button and immediately checks the icon would pass on the broken version.

A product decision remains open. Should saved places persist in one browser or follow the account across devices?

</details>

## Try the same evidence with your coding agent

[Connect the bundled MCP demo](mcp.md#try-the-bundled-example) and ask your agent in a fresh session.

> Use only Reprocast’s get_bug_context tool. Which two files did you receive? What explains the reset after refresh? Suggest a regression test and label any assumptions.

The client may send the fictional sample to its model provider. The demo server exposes the two excerpts above, the note and media metadata. It has no tool to browse your checkout.

If your client fails to connect, drops an excerpt or misreads the metadata, [report what happened](https://github.com/PatrykDIA/reprocast/issues/new/choose). Include the client version, OS and sanitized output. Keep personal recordings, private code and credentials out of the report.
