const $ = id=>document.getElementById(id);
const ui=Object.fromEntries(['profile','format','ip','phone','cards','literals','demo','clear','run','total','kinds','size','source','output','source-lines','output-lines','out-format','categories','empty','result-state','status','open','file','copy','download','drop-zone','batch-open','batch-file','batch-run','batch-export','batch-status','batch-list'].map(id=>[id,$(id)]));
const LIMIT=1024*1024, BATCH_INPUT_LIMIT=8*LIMIT, BATCH_EXPORT_LIMIT=32*LIMIT, BATCH_FILES=25;
const supported=new Set(['txt','log','json','jsonl','ndjson','csv','md','xml','yaml','yml']);
let current=null, inputEpoch=0, batchEpoch=0, batchFiles=[], batchResults=[];
const demo='INFO: Client connected from 192.0.2.10\nEmail: developer@example.test\nAuthorization=Bearer fictional-token\nAPI_KEY=fictional-key\nURL: https://example.test/api?token=fictional-query-secret&id=42\nLog path: C:\\Users\\Jane Doe\\AppData\\Local\\app.log\nIPv6: 2001:db8::1\nPhone: +1 202 555 0104\nERROR: Example request timed out (code 0x1234)\n';
const label=Object.freeze({private_key:'Private keys',header:'Sensitive headers',url_credentials:'URL credentials',query_secret:'URL query secrets',token:'Provider tokens',jwt:'JWTs',secret:'Credential fields',username:'Path usernames',email:'Email addresses',ipv4:'IPv4 addresses',ipv6:'IPv6 addresses',payment_card:'Possible payment cards',phone:'Possible phone numbers',custom:'Custom values'});
const bytes=value=>new TextEncoder().encode(value), byteCount=value=>bytes(value).length;
function status(text,error=false){ui.status.textContent=text;ui.status.classList.toggle('error',error);}
function batchStatus(text,error=false){ui['batch-status'].textContent=text;ui['batch-status'].classList.toggle('error',error);}
function lines(text){return text?text.split(/\r?\n/).length:0;}
function formatBytes(n){return n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KiB':(n/1048576).toFixed(1)+' MiB';}
function extension(name){return name.includes('.')?name.split('.').pop().toLowerCase():'txt';}
function formatFor(ext){return ext==='json'?'json':ext==='jsonl'||ext==='ndjson'?'jsonl':'text';}
function refreshInput(){const text=ui.source.value;ui.size.textContent=formatBytes(byteCount(text));ui['source-lines'].textContent=lines(text)+' lines';}
function resetResult(){current=null;ui.output.value='';ui.total.textContent='—';ui.kinds.textContent='—';ui['output-lines'].textContent='0 lines';ui['result-state'].textContent='Awaiting scan';ui.categories.replaceChildren();ui.empty.classList.remove('hidden');ui.empty.textContent='Run redaction to view counts by detected category.';ui.copy.disabled=true;ui.download.disabled=true;}
function invalidate(){refreshInput();resetResult();status('');}
function options(){return{profile:ui.profile.value,format:ui.format.value,redactIp:ui.ip.checked,redactPhone:ui.phone.checked,redactCards:ui.cards.checked,customLiterals:ui.literals.value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean)};}
function setFormat(){ui['out-format'].textContent=({text:'Text',json:'JSON',jsonl:'JSON Lines'})[ui.format.value];}
function renderCounts(result){ui.categories.replaceChildren();const rows=Object.entries(result.counts).sort((a,b)=>b[1]-a[1]);ui.empty.classList.toggle('hidden',rows.length>0);ui.empty.textContent='No supported patterns matched. Manual review is still required.';for(const [kind,n] of rows){const item=document.createElement('div');item.className='cat';const name=document.createElement('span');name.className='cat-name';name.textContent=label[kind]??kind;const count=document.createElement('span');count.className='cat-count';count.textContent=String(n);const bar=document.createElement('div');bar.className='bar';const fill=document.createElement('i');fill.style.width=(100*n/Math.max(...rows.map(row=>row[1])))+'%';bar.append(fill);item.append(name,count,bar);ui.categories.append(item);}}
function renderResult(result){current=result;ui.output.value=result.text;ui.total.textContent=String(result.total);ui.kinds.textContent=String(Object.keys(result.counts).length);ui['output-lines'].textContent=lines(result.text)+' lines';ui['result-state'].textContent='Scan complete';ui.copy.disabled=false;ui.download.disabled=false;renderCounts(result);}
function safeError(error){const safe=['Invalid JSON input','Invalid profile','Invalid format','Structured input exceeds maximum nesting depth','Custom literals must be single-line strings of 3–128 characters, maximum 50'];return safe.includes(error.message)?error.message:'Unable to process the input.';}
function run(){resetResult();const source=ui.source.value;if(!source){status('Add input to redact.',true);return;}if(byteCount(source)>LIMIT){status('Input exceeds the 1 MiB limit. Use the CLI for larger files.',true);return;}if(source.includes('\0')){status('Binary input is not supported.',true);return;}try{const result=scrub(source,options());renderResult(result);status(result.total?'Redaction complete. Review the output carefully.':'No supported matches found. Review the output carefully.');}catch(error){resetResult();status(safeError(error),true);}}
async function loadFile(file){if(!file)return;const epoch=++inputEpoch;invalidate();if(file.size>LIMIT){status('File exceeds the 1 MiB limit.',true);return;}try{const data=await file.arrayBuffer();if(epoch!==inputEpoch)return;const text=new TextDecoder('utf-8',{fatal:true}).decode(data);if(text.includes('\0'))throw new Error('binary');ui.source.value=text;ui.format.value=formatFor(extension(file.name));setFormat();invalidate();status('File loaded. Choose settings, then redact.');}catch{if(epoch===inputEpoch)status('Only valid UTF-8 text files are supported.',true);}}
function saveBlob(blob,name){const url=URL.createObjectURL(blob);const anchor=document.createElement('a');anchor.href=url;anchor.download=name;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function updateBatchButtons(){const all=batchResults.length===batchFiles.length&&batchResults.length>0&&batchResults.every(r=>r.status==='ok'&&r.reviewed);ui['batch-export'].disabled=!all;}
function renderBatch(){
  ui['batch-list'].replaceChildren();
  for(let i=0;i<batchFiles.length;i++){
    const file=batchFiles[i],r=batchResults[i];const row=document.createElement('div');row.className='batch-row';
    const info=document.createElement('div'),name=document.createElement('div'),detail=document.createElement('div');name.className='batch-name';name.textContent=file.name;detail.className='batch-detail';detail.textContent=r?.outputName?`${r.outputName} · ${formatBytes(file.size)}`:formatBytes(file.size);info.append(name,detail);
    const state=document.createElement('span');state.className='batch-status';state.textContent=r?.status==='ok'?`${r.result.total} matches`:r?.status==='failed'?'Failed':'Pending';if(r?.status==='failed')state.classList.add('error');
    const controls=document.createElement('div');controls.className='batch-actions';
    if(r?.status==='ok'){
      const review=document.createElement('button');review.textContent='Review';
      const checkLabel=document.createElement('label');checkLabel.className='check';const check=document.createElement('input');check.type='checkbox';check.checked=r.reviewed;check.disabled=!r.opened;const caption=document.createElement('span');caption.textContent='Reviewed';checkLabel.append(check,caption);
      review.addEventListener('click',()=>{inputEpoch++;r.opened=true;check.disabled=false;ui.source.value=r.source;ui.format.value=r.format;setFormat();refreshInput();renderResult(r.result);status('Inspect the full output, then mark this file reviewed.');ui['drop-zone'].scrollIntoView?.({behavior:'smooth',block:'start'});});
      check.addEventListener('change',()=>{r.reviewed=check.checked;updateBatchButtons();});controls.append(review,checkLabel);
    }
    row.append(info,state,controls);ui['batch-list'].append(row);
  }
  updateBatchButtons();
}
function invalidateBatch(){batchEpoch++;batchResults=[];ui['batch-run'].disabled=!batchFiles.length;renderBatch();batchStatus(batchFiles.length?'Settings changed. Redact the selected files again.':'No files selected · 1 MiB per file · 8 MiB total');}
function setBatch(files){batchEpoch++;batchFiles=[];batchResults=[];ui['batch-run'].disabled=true;renderBatch();
  if(!files.length){batchStatus('No files selected · 1 MiB per file · 8 MiB total');return;}
  if(files.length>BATCH_FILES||files.some(f=>f.size>LIMIT)||files.reduce((n,f)=>n+f.size,0)>BATCH_INPUT_LIMIT){batchStatus('Choose up to 25 files, 1 MiB each and 8 MiB total.',true);return;}
  if(files.some(f=>!supported.has(extension(f.name)))){batchStatus('Select supported UTF-8 log, text, or structured files only.',true);return;}
  batchFiles=[...files];ui['batch-run'].disabled=false;renderBatch();batchStatus(`${batchFiles.length} files selected. Redact the batch to start review.`);
}
async function scanBatch(){
  if(!batchFiles.length)return;
  const epoch=++batchEpoch,files=[...batchFiles],rules=options();batchResults=[];
  try{validateOptions(rules);}catch(error){renderBatch();batchStatus(safeError(error),true);return;}
  ui['batch-run'].disabled=true;renderBatch();batchStatus(`Processing ${files.length} files locally…`);let outputBytes=0;
  for(let i=0;i<files.length;i++){
    const file=files[i],ext=extension(file.name),format=formatFor(ext),outputName=`file-${String(i+1).padStart(4,'0')}.${ext}`;
    try{const array=await file.arrayBuffer();if(epoch!==batchEpoch)return;if(array.byteLength>LIMIT)throw new Error('File too large');const source=new TextDecoder('utf-8',{fatal:true}).decode(array);if(source.includes('\0'))throw new Error('Binary file');const result=scrub(source,{...rules,format});const length=byteCount(result.text);if(outputBytes+length>BATCH_EXPORT_LIMIT-65536)throw new Error('Export too large');outputBytes+=length;batchResults.push({status:'ok',source,format,outputName,result,opened:false,reviewed:false});}
    catch{if(epoch!==batchEpoch)return;batchResults.push({status:'failed',outputName});}
  }
  if(epoch!==batchEpoch)return;ui['batch-run'].disabled=false;renderBatch();const failed=batchResults.filter(r=>r.status==='failed').length, matches=batchResults.reduce((sum,r)=>sum+(r.result?.total??0),0);batchStatus(failed?`${failed} files failed. ZIP export is disabled; select valid input files and retry.`:`${files.length} files processed · ${matches} matches. Review and confirm each file before exporting.`,failed>0);
}
function exportBatch(){if(ui['batch-export'].disabled)return;try{const aggregate={files:batchResults.length,total:0,counts:{},results:[]};const entries=batchResults.map(r=>{aggregate.total+=r.result.total;for(const [kind,n] of Object.entries(r.result.counts))aggregate.counts[kind]=(aggregate.counts[kind]??0)+n;aggregate.results.push({file:r.outputName,total:r.result.total,counts:r.result.counts});return{name:r.outputName,bytes:bytes(r.result.text)};});entries.push({name:'batch-report.json',bytes:bytes(JSON.stringify(aggregate,null,2)+'\n')});saveBlob(new Blob([createZip(entries)],{type:'application/zip'}),'issuescrub-batch.zip');batchStatus('Sanitized ZIP export requested. Only the processed files and counts-only report are included.');}catch{batchStatus('Unable to export the batch. Reduce its size and retry.',true);}}
ui.profile.addEventListener('change',()=>{const strict=ui.profile.value==='strict';ui.ip.checked=strict;ui.phone.checked=strict;ui.cards.checked=strict;invalidate();invalidateBatch();});
ui.format.addEventListener('change',()=>{setFormat();invalidate();});
for(const id of ['ip','phone','cards'])ui[id].addEventListener('change',()=>{invalidate();invalidateBatch();});
ui.source.addEventListener('input',()=>{inputEpoch++;invalidate();});ui.literals.addEventListener('input',()=>{invalidate();invalidateBatch();});
ui.demo.addEventListener('click',()=>{inputEpoch++;ui.source.value=demo;ui.format.value='text';setFormat();invalidate();status('Synthetic demo loaded.');});
ui.clear.addEventListener('click',()=>{inputEpoch++;ui.source.value='';ui.literals.value='';ui.file.value='';ui['batch-file'].value='';setBatch([]);invalidate();status('Workspace cleared.');});
ui.run.addEventListener('click',run);ui.open.addEventListener('click',()=>ui.file.click());ui.file.addEventListener('change',()=>{loadFile(ui.file.files[0]);ui.file.value='';});
ui['drop-zone'].addEventListener('dragover',event=>{event.preventDefault();ui['drop-zone'].classList.add('dragging');});ui['drop-zone'].addEventListener('dragleave',()=>ui['drop-zone'].classList.remove('dragging'));
ui['drop-zone'].addEventListener('drop',event=>{event.preventDefault();ui['drop-zone'].classList.remove('dragging');if(event.dataTransfer.files.length===1)loadFile(event.dataTransfer.files[0]);else if(event.dataTransfer.files.length>1)setBatch([...event.dataTransfer.files]);});
ui.copy.addEventListener('click',async()=>{if(!current)return;try{await navigator.clipboard.writeText(current.text);status('Redacted output copied.');}catch{ui.output.focus();ui.output.select();status('Output selected. Press Ctrl+C or Command+C to copy.');}});
ui.download.addEventListener('click',()=>{if(!current)return;const suffix=ui.format.value==='json'?'json':ui.format.value==='jsonl'?'jsonl':'txt';saveBlob(new Blob([current.text],{type:'text/plain;charset=utf-8'}),'issue-scrubbed.'+suffix);status('Redacted file export requested.');});
ui['batch-open'].addEventListener('click',()=>ui['batch-file'].click());ui['batch-file'].addEventListener('change',()=>{setBatch([...ui['batch-file'].files]);ui['batch-file'].value='';});ui['batch-run'].addEventListener('click',scanBatch);ui['batch-export'].addEventListener('click',exportBatch);
refreshInput();setFormat();setBatch([]);
