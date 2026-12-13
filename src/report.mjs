// Shared by the model, CLI, and browser. All report values are plain text.
const fields = {
  title: 'string', severity: 'string', summary: 'string', steps: 'array',
  expected: 'string', actual: 'string', evidence: 'array', files: 'array',
  fix: 'string', tests: 'array', questions: 'array',
};
const severities = ['low', 'medium', 'high', 'critical'];

export const reportSchema = {
  type: 'object', additionalProperties: false, required: Object.keys(fields),
  properties: Object.fromEntries(Object.entries(fields).map(([field, type]) => [
    field, type === 'array' ? { type, items: { type: 'string' } }
      : field === 'severity' ? { type, enum: severities } : { type },
  ])),
};

export function validateReport(report) {
  const validString = value => typeof value === 'string' && value.length <= 32000;
  if (!report || Object.keys(report).length !== reportSchema.required.length ||
      !Object.entries(fields).every(([key, type]) => {
        const value = report[key];
        return type === 'array'
          ? Array.isArray(value) && value.length <= 100 && value.every(validString)
          : validString(value);
      }) || !report.title.trim() || !severities.includes(report.severity)) {
    throw new Error('Invalid bug report.');
  }
  return report;
}

export function toMarkdown(report) {
  const r = validateReport(report);
  const parts = [`# ${r.title}`, `**Severity** · ${r.severity}`, r.summary];
  function section(title, value, numbered = false) {
    const text = Array.isArray(value)
      ? value.map((line, i) => `${numbered ? (i + 1) + '.' : '-'} ${line}`).join('\n')
      : value;
    if (text) parts.push(`## ${title}\n\n${text}`);
  }
  section('Steps to reproduce', r.steps, true);
  section('Expected behavior', r.expected);
  section('Actual behavior', r.actual);
  section('Evidence', r.evidence);
  section('Relevant files', r.files.map(path => '`' + path.replaceAll('`', '') + '`'));
  section('Suggested fix', r.fix);
  section('Regression tests', r.tests);
  section('Open questions', r.questions);
  return parts.filter(Boolean).join('\n\n') + '\n';
}
