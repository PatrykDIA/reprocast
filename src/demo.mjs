// A fictional project. The demo never makes a provider request.
export const demoNotes = 'The heart turns red when I save a place, but it resets as soon as I refresh the page.';
export const demoFiles = [
  { path: 'src/components/SaveButton.tsx', content: `import { useState } from 'react';
import { isSaved, toggleSaved } from '../lib/saved';

export function SaveButton({ id }: { id: string }) {
  const [saved, setSaved] = useState(() => isSaved(id));
  return <button aria-pressed={saved} onClick={() => {
    toggleSaved(id);
    setSaved(isSaved(id));
  }}>{saved ? '♥' : '♡'}</button>;
}
` },
  { path: 'src/lib/saved.ts', content: `const saved = new Set<string>();

export function isSaved(id: string) {
  return saved.has(id);
}

export function toggleSaved(id: string) {
  if (saved.has(id)) saved.delete(id);
  else saved.add(id);
}
` },
];

export const demoReport = {
  title: 'Saved destinations disappear after refresh',
  severity: 'medium',
  summary: 'Saving a destination updates the heart icon immediately, but reloading the page clears the saved state.',
  steps: [
    'Open the Lago di Braies destination page.',
    'Click the heart icon to save the destination.',
    'Refresh the page.',
  ],
  expected: 'Lago di Braies stays in the saved list and its heart remains filled after refresh.',
  actual: 'The heart returns to its empty state after the page reloads.',
  evidence: [
    '00:02 The heart fills red and the saved count rises to 1.',
    '00:08 After reload, the heart is empty and the count is back to 0.',
  ],
  files: ['src/lib/saved.ts', 'src/components/SaveButton.tsx'],
  fix: `The saved IDs live in a module-level Set. Each page load creates a new, empty Set. For this browser-only app, restore the IDs from local storage and save the updated list after every toggle. Two different lists can have the same count, so check which IDs survive a reload.

` + '```ts\n' + `const key = 'roam.saved';
const saved = new Set<string>(
  JSON.parse(localStorage.getItem(key) ?? '[]')
);

export function isSaved(id: string) {
  return saved.has(id);
}

export function toggleSaved(id: string) {
  if (saved.has(id)) saved.delete(id);
  else saved.add(id);
  localStorage.setItem(key, JSON.stringify([...saved]));
}
` + '```\n\n' + 'Handle blocked storage and malformed values before shipping.',
  tests: [
    'Start with an empty list. Save Lago di Braies, reload and verify its ID is saved and its heart is filled.',
    'Unsave Lago di Braies and save Lake Misurina. Reload and verify that only Lake Misurina is saved. Check that Lago di Braies is absent even though the count is still 1.',
    'Unsave Lake Misurina, reload and verify that both destinations are absent.',
    'Verify that blocked storage shows an error without crashing the page.',
  ],
  questions: ['Should saved destinations sync across signed-in devices?'],
};
