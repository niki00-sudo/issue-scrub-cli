#!/usr/bin/env node
import { readFile, writeFile, stat } from 'node:fs/promises';
import { scrub, validateOptions } from '../src/scrub.js';
import { runBatch } from '../src/batch.js';

const LIMIT = 16 * 1024 * 1024;
const VERSION = '0.3.0';
const HELP = `IssueScrub ${VERSION} — local log redaction\n\nUsage:\n  issue-scrub [file | -] [options]\n  issue-scrub --batch <directory> --output-dir <new-directory> [options]\n\nOptions:\n  -o, --output <file>    Write to a NEW file; never overwrite\n  --report              Counts-only JSON report on stderr\n  --check               Report only; exit 2 when matches are found\n  --batch <directory>    Process supported files; auto-detect JSON/JSONL\n  --output-dir <new-dir> Create a NEW output directory outside input\n  --recursive           Include subdirectories in batch mode\n  --profile <name>       balanced (default) or strict\n  --format <format>      text (default), json, or jsonl\n  --config <file>        JSON rule configuration; CLI flags take precedence\n  --ip                  Include IPv4 and supported IPv6 forms\n  --help                Show help\n  --version             Show version\n\nRead UTF-8 from stdin if no file is given. Always review output.\n`;
const safeMessages = new Set(['Expected an option value','Unknown option; use --help','Only one input is supported','Input must be a regular file','Input exceeds the 16 MiB limit','Binary input is not supported','Invalid JSON input','Invalid profile','Invalid format','Unknown redaction option','Redaction toggles must be boolean','Invalid rule configuration','Rule configuration exceeds 64 KiB','--check cannot be used with --output','Structured input exceeds maximum nesting depth','Options must be an object','Custom literals must be single-line strings of 3–128 characters, maximum 50','Batch mode cannot use positional input or --output','Batch mode requires --output-dir unless using --check','--check cannot be used with --output-dir','--output-dir and --recursive require --batch','Batch input must be a directory','Batch output must be outside the input directory','Batch directory depth exceeds 16','Batch directory exceeds 10000 entries','Batch input exceeds the 128 MiB total limit','Batch supports a maximum of 500 files','No supported files found in batch directory']);
function args(argv) {
  const opts = { input:'-', report:false, check:false, rules:{} };
  let inputSeen = false;
  const next = (i) => {
    if (!argv[i+1] || argv[i+1].startsWith('-')) throw new Error('Expected an option value');
    return argv[i+1];
  };
  for (let i=0;i<argv.length;i++) {
    const v=argv[i];
    if (v==='-h'||v==='--help') return {help:true};
    if (v==='--version') return {version:true};
    if (v==='--report') opts.report=true;
    else if (v==='--check') opts.check=true;
    else if (v==='--ip') opts.rules.redactIp=true;
    else if (v==='--profile') {opts.rules.profile=next(i);i++;}
    else if (v==='--format') {opts.rules.format=next(i);i++;}
    else if (v==='--config') {opts.config=next(i);i++;}
    else if (v==='--batch') {if(opts.batch)throw new Error('Expected an option value');opts.batch=next(i);i++;}
    else if (v==='--output-dir') {if(opts.outputDir)throw new Error('Expected an option value');opts.outputDir=next(i);i++;}
    else if (v==='--recursive') opts.recursive=true;
    else if (v==='-o'||v==='--output') {if(opts.output)throw new Error('Expected an option value');opts.output=next(i);i++;}
    else if (v.startsWith('-')&&v!=='-') throw new Error('Unknown option; use --help');
    else {if(inputSeen)throw new Error('Only one input is supported');opts.input=v;inputSeen=true;}
  }
  if(opts.check&&opts.output)throw new Error('--check cannot be used with --output');
  if(opts.batch){
    if(inputSeen||opts.output)throw new Error('Batch mode cannot use positional input or --output');
    if(opts.check&&opts.outputDir)throw new Error('--check cannot be used with --output-dir');
    if(!opts.check&&!opts.outputDir)throw new Error('Batch mode requires --output-dir unless using --check');
  }else if(opts.outputDir||opts.recursive)throw new Error('--output-dir and --recursive require --batch');
  return opts;
}
async function readInput(input) {
  if(input!=='-'){
    const metadata=await stat(input);
    if(!metadata.isFile())throw new Error('Input must be a regular file');
    if(metadata.size>LIMIT)throw new Error('Input exceeds the 16 MiB limit');
    return readFile(input);
  }
  const chunks=[];let size=0;
  for await(const chunk of process.stdin){size+=chunk.length;if(size>LIMIT)throw new Error('Input exceeds the 16 MiB limit');chunks.push(chunk);}
  return Buffer.concat(chunks);
}
async function loadConfig(path){
  if(!path)return {};
  const metadata=await stat(path);
  if(!metadata.isFile())throw new Error('Input must be a regular file');
  if(metadata.size>65536)throw new Error('Rule configuration exceeds 64 KiB');
  const bytes=await readFile(path);
  if(bytes.length>65536)throw new Error('Rule configuration exceeds 64 KiB');
  let config;
  try{config=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new Error('Invalid rule configuration');}
  validateOptions(config);
  return config;
}
async function main(){
  const opts=args(process.argv.slice(2));
  if(opts.help)return process.stdout.write(HELP);
  if(opts.version)return process.stdout.write(VERSION+'\n');
  const rules={...await loadConfig(opts.config),...opts.rules};
  validateOptions(rules);
  if(opts.batch){
    const summary=await runBatch({inputDir:opts.batch,outputDir:opts.outputDir,rules,recursive:opts.recursive,check:opts.check});
    process.stderr.write(JSON.stringify(summary)+'\n');
    if(summary.files.failed)process.exitCode=1;
    else if(opts.check&&summary.total>0)process.exitCode=2;
    return;
  }
  const input=await readInput(opts.input);
  if(input.length>LIMIT)throw new Error('Input exceeds the 16 MiB limit');
  const content=new TextDecoder('utf-8',{fatal:true}).decode(input);
  if(content.includes('\0'))throw new Error('Binary input is not supported');
  const result=scrub(content,rules);
  if(!opts.check){if(opts.output)await writeFile(opts.output,result.text,{flag:'wx',encoding:'utf8',mode:0o600});else process.stdout.write(result.text);}
  if(opts.report||opts.check)process.stderr.write(JSON.stringify({total:result.total,counts:result.counts})+'\n');
  if(opts.check&&result.total>0)process.exitCode=2;
}
main().catch(error=>{
  const message=safeMessages.has(error.message)?error.message:error.code==='EEXIST'?'Output already exists; choose a new filename':error.code==='ERR_ENCODING_INVALID_ENCODED_DATA'?'Input is not valid UTF-8':'Unable to read or write input/output';
  process.stderr.write(`issue-scrub: ${message}\n`);process.exitCode=1;
});
