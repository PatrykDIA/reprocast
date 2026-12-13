import { toMarkdown } from './report.mjs';
import { icon, element, button } from './icons.mjs';
import { jump } from './player.mjs';

export function renderReport(container, report, tab, hasMedia) {
  container.replaceChildren();
  const add = (tag, text, cls) => {
    const node = element(tag, cls, text);
    container.append(node);
    return node;
  };
  const list = (label, items, numbered = false) => {
    if (!items.length) return;
    add('h3', label);
    const group = add(numbered ? 'ol' : 'ul');
    for (const item of items) group.append(element('li', '', item));
  };
  if (tab === 'markdown') return add('pre', toMarkdown(report));
  if (tab === 'fix') {
    add('h3','Suggested fix').prepend(icon('wrench'));
    const parts = (report.fix || 'No fix suggested.').split('```');
    parts.forEach((part, i) => {
      if (!part.trim()) return;
      if (i % 2) add('pre', part.replace(/^[\w+#.-]*\r?\n/, '').trimEnd());
      else add('p', part.trim());
    });
    list('Relevant files', report.files);
    list('Regression tests', report.tests);
    list('Open questions', report.questions);
    return;
  }
  add('h2', report.title);
  const badges = add('div', '', 'badges');
  const bug = element('span','tag bug','Bug');
  bug.prepend(icon('bug',14));
  const severity = element('span', 'tag ' + report.severity,
    report.severity[0].toUpperCase() + report.severity.slice(1));
  const bars = element('span','bars');
  bars.append(element('i'),element('i'),element('i'));
  severity.prepend(bars);
  badges.append(bug, severity);
  add('p', report.summary);
  list('Steps to reproduce', report.steps, true);
  add('h3','Expected behavior','expected').prepend(icon('check',18));
  add('p', report.expected);
  add('h3','Actual behavior','actual').prepend(icon('fail',18));
  add('p', report.actual);
  if (report.evidence.length) {
    const block = add('div','','evidence');
    block.append(element('h3','','Evidence'));
    for (const item of report.evidence) {
      const node = element('p');
      const match = hasMedia && /^\[?(\d{1,3}):([0-5]\d)\]?\s*[-–:]?\s*/.exec(item);
      if (match) {
        const time = match[1] + ':' + match[2];
        const btn = button('play', 'Go to ' + time, () => jump(+match[1] * 60 + +match[2]));
        btn.replaceChildren(icon('play',12), time);
        node.append(btn, item.slice(match[0].length));
      } else node.textContent = item;
      block.append(node);
    }
  }
  list('Open questions', report.questions);
}
