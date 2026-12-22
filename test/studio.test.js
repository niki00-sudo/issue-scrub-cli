import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createContext, runInContext } from 'node:vm';
import { scrub } from '../src/scrub.js';

class Element {
  constructor(){this.value='';this.textContent='';this.checked=false;this.disabled=false;this.children=[];this.handlers={};this.style={};this.classList={toggle(){},add(){},remove(){}};}
  addEventListener(name,fn){this.handlers[name]=fn;}
  replaceChildren(...kids){this.children=kids;}
  append(...kids){this.children.push(...kids);}
  click(){return this.handlers.click?.();}
  change(){return this.handlers.change?.();}
  focus(){}
  select(){}
}

test('standalone studio bundles the current engine and exercises demo, settings, and clear',async()=>{
  const html=await readFile(new URL('../studio/index.html',import.meta.url),'utf8');
  const engine=await readFile(new URL('../src/scrub.js',import.meta.url),'utf8');
  const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
  const zip=await readFile(new URL('../src/zip.js',import.meta.url),'utf8');
  assert.equal(scripts.length,3);
  assert.equal(scripts[0],engine.replace(/^export\s+function\s+/gm,'function '));
  assert.equal(scripts[1],zip.replace(/^export\s+function\s+/gm,'function '));
  assert.match(html,/connect-src 'none'/);
  assert.doesNotMatch(html,/<script\s+src=|<link\s+[^>]*href=/i);
  const ids = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],new Element()]));
  const get=id=>ids.get(id);
  get('profile').value='balanced';get('format').value='text';get('copy').disabled=true;get('download').disabled=true;
  let exportedBlob;
  const context=createContext({document:{getElementById:get,createElement:()=>new Element()},TextEncoder,TextDecoder,Uint8Array,DataView,console,navigator:{},Blob,URL:{createObjectURL(blob){exportedBlob=blob;return 'blob:synthetic';},revokeObjectURL(){}},setTimeout:fn=>fn()});
  for(const script of scripts)runInContext(script,context);
  get('demo').click();get('run').click();
  assert.ok(Number(get('total').textContent)>0);
  assert.equal(get('output').value,scrub(get('source').value).text);
  assert.equal(get('copy').disabled,false);assert.equal(get('download').disabled,false);
  const baseline=Number(get('total').textContent);
  get('profile').value='strict';get('profile').change();
  assert.equal(get('copy').disabled,true);
  get('run').click();assert.ok(Number(get('total').textContent)>baseline);
  assert.ok(get('categories').children.length>3);
  const mockFile=(name,text)=>{const bytes=new TextEncoder().encode(text);return{name,size:bytes.length,arrayBuffer:async()=>bytes.buffer};};
  get('batch-file').files=[mockFile('private-name.txt','Authorization=Bearer fictional-batch'),mockFile('another-private-name.json','{"email":"demo@example.test"}')];get('batch-file').change();
  await get('batch-run').click();assert.equal(get('batch-export').disabled,true);
  const rows=get('batch-list').children;assert.equal(rows.length,2);
  for(const row of rows){const [review,checkLabel]=row.children[2].children;const checkbox=checkLabel.children[0];assert.equal(checkbox.disabled,true);review.click();assert.equal(checkbox.disabled,false);checkbox.checked=true;checkbox.change();}
  assert.equal(get('batch-export').disabled,false);get('batch-export').click();assert.ok(exportedBlob);
  const archive=new Uint8Array(await exportedBlob.arrayBuffer());const zipText=new TextDecoder().decode(archive);assert.ok(zipText.includes('file-0001.txt'));assert.ok(zipText.includes('file-0002.json'));assert.ok(zipText.includes('batch-report.json'));assert.ok(!zipText.includes('private-name'));assert.ok(!zipText.includes('fictional-batch'));assert.ok(!zipText.includes('demo@example.test'));
  get('profile').value='balanced';get('profile').change();assert.equal(get('batch-export').disabled,true);
  get('clear').click();assert.equal(get('source').value,'');assert.equal(get('output').value,'');assert.equal(get('copy').disabled,true);
});
