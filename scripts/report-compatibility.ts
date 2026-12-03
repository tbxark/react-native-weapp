import { readFile } from 'node:fs/promises';

const inputs = process.argv.slice(2);
if (!inputs.length)
  throw new Error('Usage: node --import tsx scripts/report-compatibility.ts app=path/to/compatibility-report.json ...');
const samples = new Set<string>();
const gaps = new Map<string, { module: string; name: string; samples: Set<string> }>();
for (const input of inputs) {
  const separator = input.indexOf('=');
  if (separator < 1 || separator === input.length - 1)
    throw new Error('Each report must be labeled app=path; use the same app label for Mini Program and Web outputs');
  const sample = input.slice(0, separator);
  const report = JSON.parse(await readFile(input.slice(separator + 1), 'utf8'));
  if (report.version !== 1 || !Array.isArray(report.missingExports))
    throw new Error(`Unsupported compatibility report: ${input}`);
  samples.add(sample);
  for (const gap of report.missingExports) {
    if (!gap || typeof gap.module !== 'string' || !gap.module || typeof gap.name !== 'string' || !gap.name)
      throw new Error(`Invalid missing export in ${input}`);
    const key = JSON.stringify([gap.module, gap.name]);
    if (!gaps.has(key)) gaps.set(key, { module: gap.module, name: gap.name, samples: new Set<string>() });
    gaps.get(key)!.samples.add(sample);
  }
}
const missingExports = [...gaps.values()]
  .map((gap) => ({ module: gap.module, name: gap.name, frequency: gap.samples.size, samples: [...gap.samples].sort() }))
  .sort(
    (left, right) =>
      right.frequency - left.frequency ||
      left.module.localeCompare(right.module) ||
      left.name.localeCompare(right.name),
  );
console.log(JSON.stringify({ samples: [...samples].sort(), missingExports }, null, 2));
