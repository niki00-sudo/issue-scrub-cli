import { readdir, lstat, stat, realpath, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, relative, isAbsolute, dirname, basename, extname, join } from 'node:path';
import { scrub, validateOptions } from './scrub.js';

const FILE_LIMIT = 16 * 1024 * 1024;
const TOTAL_LIMIT = 128 * 1024 * 1024;
const OUTPUT_LIMIT = 256 * 1024 * 1024;
const MAX_FILES = 500;
const MAX_ENTRIES = 10000;
const ALLOWED = new Set(['.txt','.log','.json','.jsonl','.ndjson','.csv','.md','.xml','.yaml','.yml']);
const inside = (root, target) => { const r=relative(root,target); return r===''||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+(process.platform==='win32'?'\\':'/'))); };
const formatFor = ext => ext==='.json'?'json':ext==='.jsonl'||ext==='.ndjson'?'jsonl':'text';
const safeName = (index,ext) => 'file-'+String(index+1).padStart(4,'0')+ext;

/** Process a bounded local directory into a new output folder. Reports contain
 * ordinal filenames and counts, never original filenames or original text.
 * Directory trees must not be modified concurrently during processing.
 */
export async function runBatch({inputDir,outputDir,rules={},recursive=false,check=false}) {
  validateOptions(rules);
  if(typeof inputDir!=='string'||!inputDir)throw new Error('Batch input must be a directory');
  if(check&&outputDir)throw new Error('--check cannot be used with --output-dir');
  if(!check&&(typeof outputDir!=='string'||!outputDir))throw new Error('Batch mode requires --output-dir unless using --check');
  const root=await realpath(inputDir);
  if(!(await stat(root)).isDirectory())throw new Error('Batch input must be a directory');
  let target;
  if(!check){
    const requested=resolve(outputDir);
    // Resolve existing parent so a symlinked output parent cannot point inside input.
    const parent=await realpath(dirname(requested));
    target=join(parent,basename(requested));
    if(inside(root,target))throw new Error('Batch output must be outside the input directory');
  }
  const files=[];let skipped=0,seen=0,totalBytes=0;
  async function collect(dir,depth){
    if(depth>16)throw new Error('Batch directory depth exceeds 16');
    const entries=await readdir(dir,{withFileTypes:true});
    entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
    for(const entry of entries){
      if(++seen>MAX_ENTRIES)throw new Error('Batch directory exceeds 10000 entries');
      const path=join(dir,entry.name);
      if(entry.name.startsWith('.')||entry.isSymbolicLink()){skipped++;continue;}
      if(entry.isDirectory()){if(recursive)await collect(path,depth+1);else skipped++;continue;}
      const ext=extname(entry.name).toLowerCase();
      if(!entry.isFile()||!ALLOWED.has(ext)){skipped++;continue;}
      const meta=await lstat(path);
      if(!meta.isFile()||meta.isSymbolicLink()){skipped++;continue;}
      totalBytes+=meta.size;
      if(totalBytes>TOTAL_LIMIT)throw new Error('Batch input exceeds the 128 MiB total limit');
      if(files.length>=MAX_FILES)throw new Error('Batch supports a maximum of 500 files');
      files.push({path,ext,size:meta.size});
    }
  }
  await collect(root,0);
  if(!files.length)throw new Error('No supported files found in batch directory');
  if(!check)await mkdir(target,{mode:0o700}); // exclusive; refuses existing target
  const summary={files:{total:files.length,succeeded:0,failed:0,skipped},total:0,counts:{},results:[]};
  let processedBytes=0, emittedBytes=0;
  for(let i=0;i<files.length;i++){
    const {path,ext,size}=files[i], file=safeName(i,ext);
    try {
      if(size>FILE_LIMIT)throw new Error('Input exceeds the 16 MiB limit');
      const current=await lstat(path);
      if(!current.isFile()||current.isSymbolicLink()||current.size>FILE_LIMIT)throw new Error('Input changed or exceeds file limit');
      if(!inside(root,await realpath(path)))throw new Error('Input changed');
      const bytes=await readFile(path);
      processedBytes+=bytes.length;
      if(bytes.length>FILE_LIMIT||processedBytes>TOTAL_LIMIT)throw new Error('Input exceeds batch limit');
      const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
      if(text.includes('\0'))throw new Error('Binary input is not supported');
      const result=scrub(text,{...rules,format:rules.format??formatFor(ext)});
      if(!check){const length=Buffer.byteLength(result.text,'utf8');if(emittedBytes+length>OUTPUT_LIMIT)throw new Error('Batch output exceeds 256 MiB');await writeFile(join(target,file),result.text,{flag:'wx',mode:0o600,encoding:'utf8'});emittedBytes+=length;}
      summary.files.succeeded++;
      summary.total+=result.total;
      for(const [kind,count] of Object.entries(result.counts))summary.counts[kind]=(summary.counts[kind]??0)+count;
      summary.results.push({file,status:'ok',total:result.total,counts:result.counts});
    } catch {
      summary.files.failed++;
      summary.results.push({file,status:'failed'});
    }
  }
  if(!check)await writeFile(join(target,'batch-report.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx',mode:0o600,encoding:'utf8'});
  return summary;
}
