#!/usr/bin/env node
// node tools/validate-level.mjs levels/<id>.json   checks one level
// node tools/validate-level.mjs --all              checks levels/index.json and every level in it
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { checkLevel } from './level-rules.mjs';

const read = (file) => {
  try { return { data: JSON.parse(readFileSync(file, 'utf8')) }; }
  catch (error) { return { problem: error instanceof SyntaxError ? `not valid JSON (${error.message})` : `cannot be read (${error.code ?? error.message})` }; }
};
const check = (file) => {
  const { data, problem } = read(file);
  return problem ? [problem] : checkLevel(data, basename(file, '.json'));
};

const arg = process.argv[2];
let problems = [];
if (!arg || process.argv.length > 3) problems = ['usage: node tools/validate-level.mjs levels/<id>.json'];
else if (arg !== '--all') problems = check(arg);
else {
  const { data, problem } = read('levels/index.json');
  if (problem) problems = [`levels/index.json: ${problem}`];
  else if (!Array.isArray(data) || !data.length) problems = ['levels/index.json: must be a list with at least one level'];
  else data.forEach((entry, i) => {
    if (typeof entry?.id !== 'string' || typeof entry?.name !== 'string') return problems.push(`levels/index.json[${i}]: must be {"id", "name"}`);
    const file = `levels/${entry.id}.json`, found = check(file);
    if (!found.length && read(file).data.name !== entry.name) found.push(`name differs from levels/index.json[${i}]`);
    problems.push(...found.map((p) => `${file}: ${p}`));
  });
}
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log('ok');
