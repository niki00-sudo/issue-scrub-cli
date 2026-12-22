import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createZip, crc32 } from '../src/zip.js';
const enc=new TextEncoder(),dec=new TextDecoder();
test('stored ZIP has valid CRC, local entry headers, central directory, and end record',()=>{
  const data=enc.encode('123456789');assert.equal(crc32(data),0xcbf43926);
  const entries=[{name:'file-0001.txt',bytes:data},{name:'batch-report.json',bytes:enc.encode('{"total":0}')}];const zip=createZip(entries),v=new DataView(zip.buffer);let p=0;
  for(const e of entries){assert.equal(v.getUint32(p,true),0x04034b50);assert.equal(v.getUint32(p+14,true),crc32(e.bytes));const n=v.getUint16(p+26,true),s=v.getUint32(p+18,true);assert.equal(dec.decode(zip.slice(p+30,p+30+n)),e.name);assert.deepEqual(zip.slice(p+30+n,p+30+n+s),e.bytes);p+=30+n+s;}
  const end=zip.length-22;assert.equal(v.getUint32(p,true),0x02014b50);assert.equal(v.getUint32(end,true),0x06054b50);assert.equal(v.getUint16(end+10,true),2);assert.equal(v.getUint32(end+16,true),p);
});
test('ZIP refuses traversal, arbitrary names and duplicate entries',()=>{
 const bytes=enc.encode('x');for(const name of ['../secret.txt','customer-private.txt','folder/file-0001.txt'])assert.throws(()=>createZip([{name,bytes}]));assert.throws(()=>createZip([{name:'file-0001.txt',bytes},{name:'file-0001.txt',bytes}]));
});
