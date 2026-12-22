import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/issue-scrub.js', import.meta.url));
const run = (args, input) => spawnSync(process.execPath, [cli, ...args], { input, encoding: 'utf8' });

test('stdin report uses stderr without exposing the original data', () => {
  const r = run(['--report'], 'password=fictional\n');
  assert.equal(r.status, 0);
  assert.equal(r.stdout, 'password=[REDACTED:SECRET]\n');
  assert.deepEqual(JSON.parse(r.stderr), { total: 1, counts: { secret: 1 } });
});

test('reads a file, creates a new output, and refuses overwrite', () => {
  const dir = mkdtempSync(join(tmpdir(), 'issue-scrub-'));
  try {
    const input = join(dir, 'input.txt');
    const output = join(dir, 'output.txt');
    writeFileSync(input, 'contact demo@example.test');
    const r = run([input, '--output', output]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(output, 'utf8'), 'contact [REDACTED:EMAIL]');
    assert.equal(readFileSync(input, 'utf8'), 'contact demo@example.test');
    assert.notEqual(run([input, '-o', output]).status, 0);
    assert.notEqual(run([input, '-o', input]).status, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('rejects unknown options, binary data, and invalid UTF-8', () => {
  assert.notEqual(run(['--unknown']).status, 0);
  assert.notEqual(run([], Buffer.from([0, 1, 2])).status, 0);
  assert.notEqual(run([], Buffer.from([0xff, 0xfe])).status, 0);
});

test('help and version are available without reading stdin', () => {
  assert.match(run(['--help']).stdout, /Usage:/);
  assert.equal(run(['--version']).stdout.trim(), '0.3.0');
});


test('check mode emits only a report and exits 2 for matches', () => {
  const r = run(['--check'], 'password=fictional\n');
  assert.equal(r.status,2);
  assert.equal(r.stdout,'');
  assert.equal(JSON.parse(r.stderr).total,1);
  assert.ok(!r.stderr.includes('fictional'));
  const clean=run(['--check'],'INFO: started');
  assert.equal(clean.status,0);
  assert.equal(clean.stdout,'');
});

test('config is loaded from a local file and explicit CLI format overrides it', () => {
  const dir=mkdtempSync(join(tmpdir(),'issue-scrub-'));
  try {
    const config=join(dir,'rules.json');
    writeFileSync(config,JSON.stringify({format:'json',customLiterals:['fictional internal name']}));
    const r=run(['--config',config,'--format','text'], 'INFO: fictional internal name');
    assert.equal(r.status,0,r.stderr);
    assert.equal(r.stdout,'INFO: [REDACTED:CUSTOM]');
  }finally{rmSync(dir,{recursive:true,force:true});}
});

