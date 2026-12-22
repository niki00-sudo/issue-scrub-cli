import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runBatch } from '../src/batch.js';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const cli=fileURLToPath(new URL('../bin/issue-scrub.js',import.meta.url));
async function withFixture(fn){const temp=await mkdtemp(join(tmpdir(),'issue-scrub-batch-'));const input=join(temp,'input');await mkdir(input);try{await fn(temp,input);}finally{await rm(temp,{recursive:true,force:true});}}

test('batch auto-detects formats, anonymizes filenames and writes counts-only reports',async()=>withFixture(async(temp,input)=>{
  const out=join(temp,'out');await writeFile(join(input,'A-private-name.log'),'Authorization=Bearer fictional-value');await writeFile(join(input,'b.json'),'{"demo@example.test":"safe","password":"fictional"}');await writeFile(join(input,'ignored.bin'),Buffer.from([0,1]));await writeFile(join(input,'.hidden.log'),'password=fictional');
  const r=await runBatch({inputDir:input,outputDir:out,rules:{profile:'strict'}});assert.equal(r.files.total,2);assert.equal(r.files.skipped,2);assert.equal(r.files.failed,0);assert.equal(r.total,3);
  assert.deepEqual((await readdir(out)).sort(),['batch-report.json','file-0001.log','file-0002.json']);
  assert.equal(await readFile(join(input,'A-private-name.log'),'utf8'),'Authorization=Bearer fictional-value');
  assert.equal(await readFile(join(out,'file-0001.log'),'utf8'),'Authorization=[REDACTED:HEADER]');
  const report=await readFile(join(out,'batch-report.json'),'utf8');assert.ok(!report.includes('private-name'));assert.ok(!report.includes('fictional'));assert.ok(!report.includes('example.test'));
}));

test('batch rejects an existing output directory or output inside the source',async()=>withFixture(async(temp,input)=>{
  const out=join(temp,'out');await mkdir(out);await writeFile(join(input,'a.txt'),'safe');
  await assert.rejects(runBatch({inputDir:input,outputDir:out}),{code:'EEXIST'});
  await assert.rejects(runBatch({inputDir:input,outputDir:join(input,'sub')}),/outside the input/);
}));

test('recursive scan skips symlinks, tracks failed records, and preserves successful outputs',async()=>withFixture(async(temp,input)=>{
  const out=join(temp,'out'),sub=join(input,'sub');await mkdir(sub);await writeFile(join(sub,'a.txt'),'password=fictional');await writeFile(join(input,'bad.json'),'{bad');await writeFile(join(input,'clean.log'),'safe');
  try{await symlink(join(input,'clean.log'),join(input,'alias.log'),'file');}catch(error){if(!['EPERM','EACCES','ENOSYS'].includes(error.code))throw error;}
  const r=await runBatch({inputDir:input,outputDir:out,recursive:true});assert.equal(r.files.total,3);assert.equal(r.files.failed,1);assert.equal(r.files.succeeded,2);assert.equal(r.total,1);assert.equal((await readdir(out)).length,3);
}));

test('batch CLI check mode outputs counts only, exits 2, and creates no files',async()=>withFixture(async(temp,input)=>{
  await writeFile(join(input,'a.log'),'password=fictional');const r=spawnSync(process.execPath,[cli,'--batch',input,'--check'],{encoding:'utf8'});
  assert.equal(r.status,2,r.stderr);assert.equal(r.stdout,'');assert.equal(JSON.parse(r.stderr).total,1);assert.ok(!r.stderr.includes('fictional'));assert.deepEqual(await readdir(temp),['input']);
}));

test('batch CLI rejects incompatible output arguments',async()=>withFixture(async(temp,input)=>{
  const r=spawnSync(process.execPath,[cli,'--batch',input,'--check','--output-dir',join(temp,'out')],{encoding:'utf8'});assert.equal(r.status,1);assert.match(r.stderr,/cannot be used/);
}));
