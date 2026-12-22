// Dependency-free ZIP (stored entries only) for bounded, sanitized Studio exports.
const ZIP_LIMIT = 32*1024*1024;
const ZIP_NAME = /^(?:file-\d{4}\.(?:txt|log|json|jsonl|ndjson|csv|md|xml|yaml|yml)|batch-report\.json)$/;
const CRC_TABLE = new Uint32Array(256);
for(let n=0;n<256;n++){let c=n;for(let bit=0;bit<8;bit++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;CRC_TABLE[n]=c>>>0;}
export function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=CRC_TABLE[(c^b)&255]^(c>>>8);return(c^0xffffffff)>>>0;}
export function createZip(entries){
  if(!Array.isArray(entries)||entries.length<1||entries.length>26)throw new TypeError('ZIP supports 1–26 entries');
  const used=new Set(), enc=new TextEncoder();let offset=0,centralSize=0,total=0;
  const records=entries.map(({name,bytes})=>{
    if(typeof name!=='string'||!ZIP_NAME.test(name)||used.has(name))throw new TypeError('Invalid or duplicate ZIP filename');
    if(!(bytes instanceof Uint8Array))throw new TypeError('Expected byte data');
    used.add(name);total+=bytes.length;if(total>ZIP_LIMIT)throw new TypeError('Batch export exceeds 32 MiB');
    const filename=enc.encode(name),record={filename,bytes,crc:crc32(bytes),offset};offset+=30+filename.length+bytes.length;centralSize+=46+filename.length;return record;
  });
  const centralOffset=offset, output=new Uint8Array(centralOffset+centralSize+22), view=new DataView(output.buffer);
  const u16=(p,v)=>view.setUint16(p,v,true),u32=(p,v)=>view.setUint32(p,v,true);
  const dosDate=((2026-1980)<<9)|(1<<5)|1;
  for(const r of records){const p=r.offset;u32(p,0x04034b50);u16(p+4,20);u16(p+6,0x800);u16(p+8,0);u16(p+10,0);u16(p+12,dosDate);u32(p+14,r.crc);u32(p+18,r.bytes.length);u32(p+22,r.bytes.length);u16(p+26,r.filename.length);u16(p+28,0);output.set(r.filename,p+30);output.set(r.bytes,p+30+r.filename.length);}
  let pos=centralOffset;
  for(const r of records){u32(pos,0x02014b50);u16(pos+4,20);u16(pos+6,20);u16(pos+8,0x800);u16(pos+10,0);u16(pos+12,0);u16(pos+14,dosDate);u32(pos+16,r.crc);u32(pos+20,r.bytes.length);u32(pos+24,r.bytes.length);u16(pos+28,r.filename.length);u16(pos+30,0);u16(pos+32,0);u16(pos+34,0);u16(pos+36,0);u32(pos+38,0);u32(pos+42,r.offset);output.set(r.filename,pos+46);pos+=46+r.filename.length;}
  u32(pos,0x06054b50);u16(pos+4,0);u16(pos+6,0);u16(pos+8,records.length);u16(pos+10,records.length);u32(pos+12,centralSize);u32(pos+16,centralOffset);u16(pos+20,0);return output;
}
