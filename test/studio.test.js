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
  click(){this.handlers.click?.();}
  change(){this.handlers.change?.();}
  focus(){}
  select(){}
}

test('standalone studio bundles the current engine and exercises demo, settings, and clear',async()=>{
  const html=await readFile(new URL('../studio/index.html',import.meta.url),'utf8');
  const engine=await readFile(new URL('../src/scrub.js',import.meta.url),'utf8');
  const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
  assert.equal(scripts.length,2);
  assert.equal(scripts[0],engine.replace(/^export\s+function\s+/gm,'function '));
  assert.match(html,/connect-src 'none'/);
  assert.doesNotMatch(html,/<script\s+src=|<link\s+[^>]*href=/i);
  const ids = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],new Element()]));
  const get=id=>ids.get(id);
  get('profile').value='balanced';get('format').value='text';get('copy').disabled=true;get('download').disabled=true;
  const context=createContext({document:{getElementById:get,createElement:()=>new Element()},TextEncoder,TextDecoder,console, navigator:{},Blob,URL,setTimeout});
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
  get('clear').click();assert.equal(get('source').value,'');assert.equal(get('output').value,'');assert.equal(get('copy').disabled,true);
});
