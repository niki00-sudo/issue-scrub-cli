import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scrub } from '../src/scrub.js';

test('ordinary diagnostic messages remain unchanged', () => {
  const input = 'INFO: build passed\r\nERROR: GPU timed out (code 0x1234)\n';
  assert.deepEqual(scrub(input), { text: input, counts: {}, total: 0 });
});

test('redacts labeled secrets and preserves JSON quotes', () => {
  const { text, total } = scrub(`{"password":"fictional pass", "api_key":"fictional-key"}\nTOKEN=demo-token`);
  assert.deepEqual(JSON.parse(text.split('\n')[0]), { password: '[REDACTED:SECRET]', api_key: '[REDACTED:SECRET]' });
  assert.match(text, /TOKEN=\[REDACTED:SECRET\]/);
  assert.equal(total, 3);
});

test('redacts common tokens, private key blocks, and headers', () => {
  const input = 'Authorization: Bearer fictional-token\r\nCookie: session=fictional\r\n' +
    `token ghp_${'A'.repeat(36)}\n` +
    '-----BEGIN RSA PRIVATE KEY-----\nfictional\n-----END RSA PRIVATE KEY-----';
  const result = scrub(input);
  assert.equal(result.total, 4);
  assert.deepEqual(result.counts, { private_key: 1, header: 2, token: 1 });
  assert.ok(!result.text.includes('fictional'));
  assert.ok(result.text.includes('\r\n'));
});

test('redacts URL credentials and usernames on Windows and Unix', () => {
  const input = 'postgres://alice:fictional@example.test/db\nC:\\Users\\Jane Doe\\project\\app.log\n/home/alice/project.log\n/Users/bob/file.txt';
  const result = scrub(input);
  assert.equal(result.text, 'postgres://[REDACTED:URL_CREDENTIALS]@example.test/db\nC:\\Users\\[REDACTED:USERNAME]\\project\\app.log\n/home/[REDACTED:USERNAME]/project.log\n/Users/[REDACTED:USERNAME]/file.txt');
  assert.equal(result.total, 4);
});

test('email, optional IPv4 and invalid addresses', () => {
  const input = 'demo@example.test from 192.0.2.10; invalid 999.1.2.3';
  assert.equal(scrub(input).text, '[REDACTED:EMAIL] from 192.0.2.10; invalid 999.1.2.3');
  assert.equal(scrub(input, { redactIp: true }).text, '[REDACTED:EMAIL] from [REDACTED:IPV4]; invalid 999.1.2.3');
});

test('second pass leaves existing redactions unchanged', () => {
  const first = scrub('Authorization: Bearer demo\npassword="demo"\nC:\\Users\\demo\\file\n/home/demo/file\ndemo@example.test');
  const second = scrub(first.text);
  assert.equal(second.text, first.text);
  assert.equal(second.total, 0);
});

test('non-text values are rejected', () => assert.throws(() => scrub(null), TypeError));

import { validateOptions } from '../src/scrub.js';

test('detects additional formats and secrets embedded in ordinary log messages', () => {
  const input = 'INFO: password=fictional\nAWS_SECRET_ACCESS_KEY=fictional-key\nclientSecret: "fake secret"\n' + 'https://example.test/a?token=fictional-query&mode=debug\n' + `glpat-${'Z'.repeat(20)}\n`;
  const r=scrub(input);
  assert.equal(r.total,5);
  assert.ok(!r.text.includes('fictional'));
  assert.ok(r.text.includes('&mode=debug'));
  assert.ok(!r.text.includes('fake secret'));
});

test('strict mode detects supported IPv6, labeled phone numbers and Luhn-valid card test numbers', () => {
  const sample='IPv6: 2001:db8::1\nIPv4: 192.0.2.10\nPhone: +1 202 555 0104\nCard: 4111 1111 1111 1111\nNot IPv6: aa:bb:cc:dd:ee:ff';
  const r=scrub(sample,{profile:'strict'});
  assert.deepEqual(r.counts,{ipv4:1,ipv6:1,payment_card:1,phone:1});
  assert.match(r.text,/aa:bb:cc:dd:ee:ff/);
  assert.equal(scrub(sample).total,0);
});

test('structured JSON masks sensitive keys regardless of value type', () => {
  const sample=JSON.stringify({password:12345, clientSecret:{nested:'dummy'}, headers:{Authorization:'dummy'}, users:[{email:'demo@example.test', role:'tester'}],meta:{keep:7}});
  const r=scrub(sample,{format:'json'});
  const parsed=JSON.parse(r.text);
  assert.equal(parsed.password,'[REDACTED:SECRET]');
  assert.equal(parsed.clientSecret,'[REDACTED:SECRET]');
  assert.equal(parsed.headers.Authorization,'[REDACTED:HEADER]');
  assert.equal(parsed.users[0].email,'[REDACTED:EMAIL]');
  assert.equal(parsed.users[0].role,'tester');
  assert.equal(parsed.meta.keep,7);
  assert.equal(r.total,4);
  assert.equal(scrub(r.text,{format:'json'}).total,0);
});

test('structured JSON preserves prototype-like keys without modifying Object.prototype', () => {
  const r=scrub('{"__proto__":{"custom":"kept"},"constructor":{"password":"dummy"}}',{format:'json'});
  const parsed=JSON.parse(r.text);
  assert.equal(parsed.__proto__.custom,'kept');
  assert.equal(parsed.constructor.password,'[REDACTED:SECRET]');
  assert.equal({}.custom,undefined);
});

test('JSON Lines sanitizes each record while retaining line endings', () => {
  const input='{"email":"demo@example.test"}\r\n\r\n{"token":"dummy"}\n';
  const r=scrub(input,{format:'jsonl'});
  assert.equal(r.text,'{"email":"[REDACTED:EMAIL]"}\r\n\r\n{"token":"[REDACTED:SECRET]"}\n');
  assert.equal(r.total,2);
  assert.throws(()=>scrub('{"valid":1}\nnot json',{format:'jsonl'}),/Invalid JSON/);
});

test('custom values are literal and do not mutate existing markers', () => {
  const r=scrub('internal.example and foo+bar; password=secret123; REDACTED',{customLiterals:['internal.example','foo+bar','REDACTED']});
  assert.equal(r.text,'[REDACTED:CUSTOM] and [REDACTED:CUSTOM]; password=[REDACTED:SECRET]; [REDACTED:CUSTOM]');
  assert.deepEqual(r.counts,{secret:1,custom:3});
});

test('invalid options and malformed JSON are rejected', () => {
  assert.throws(()=>validateOptions({profile:'unknown'}));
  assert.throws(()=>validateOptions({customLiterals:['x']}));
  assert.throws(()=>validateOptions({redactIp:'true'}));
  assert.throws(()=>validateOptions({typo:true}));
  assert.throws(()=>scrub('{bad',{format:'json'}),/Invalid JSON/);
});

test('inline HTTP header values are completely removed',()=>{
  const r=scrub('INFO request Authorization: Bearer fictional-session-value\nDEBUG Cookie: session=fictional; other=private');
  assert.equal(r.text,'INFO request Authorization: [REDACTED:HEADER]\nDEBUG Cookie: [REDACTED:HEADER]');
  assert.equal(r.total,2);
});

test('equals-sign and folded authorization headers remove complete credentials',()=>{
  const input='Authorization=Bearer fictional-auth-value\r\nAuthorization: Bearer fictional-first-part\r\n  fictional-second-part\r\nINFO: preserved\r\nTRACE Cookie=session=fictional-cookie; other=fictional-second-cookie';
  const r=scrub(input);
  assert.equal(r.text,'Authorization=[REDACTED:HEADER]\r\nAuthorization: [REDACTED:HEADER]\r\nINFO: preserved\r\nTRACE Cookie=[REDACTED:HEADER]');
  assert.equal(r.counts.header,3);assert.equal(scrub(r.text).total,0);
});

test('sensitive JSON keys are sanitized without overwriting collisions',()=>{
  const input=JSON.stringify({'demo1@example.test':'first','demo2@example.test':'second','[REDACTED:EMAIL]':'existing','[REDACTED:EMAIL]#2':'existing2',nested:{'other@example.test':7,normal:'kept'}});
  const r=scrub(input,{format:'json'});const obj=JSON.parse(r.text);
  assert.equal(obj['[REDACTED:EMAIL]'],'existing');assert.equal(obj['[REDACTED:EMAIL]#2'],'existing2');assert.equal(obj['[REDACTED:EMAIL]#3'],'first');assert.equal(obj['[REDACTED:EMAIL]#4'],'second');
  assert.equal(obj.nested['[REDACTED:EMAIL]'],7);assert.equal(obj.nested.normal,'kept');assert.equal(r.counts.email,3);assert.equal(scrub(r.text,{format:'json'}).total,0);
  assert.ok(!r.text.includes('example.test'));
});

test('strict structured card detection masks numeric cards and explicitly named fields',()=>{
  const input='{"cardNumber":4111111111111111,"other":4111111111111111,"pan":1234567890123456789,"customerId":12345,"nested":[4111111111111111]}';
  const r=scrub(input,{format:'json',profile:'strict'}), obj=JSON.parse(r.text);
  assert.equal(obj.cardNumber,'[REDACTED:PAYMENT_CARD]');assert.equal(obj.other,'[REDACTED:PAYMENT_CARD]');assert.equal(obj.pan,'[REDACTED:PAYMENT_CARD]');assert.equal(obj.customerId,12345);assert.equal(obj.nested[0],'[REDACTED:PAYMENT_CARD]');assert.equal(r.counts.payment_card,4);
  assert.equal(JSON.parse(scrub(input,{format:'json'}).text).cardNumber,4111111111111111);
});
