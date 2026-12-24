import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker/index.js';
import { parseMedal, findMedalLinks } from '../shared/medal.js';

const clip = 'https://medal.tv/games/roblox/clips/1BUhu96M1fAZRoMCeB8?invite=abc';
function setup() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8'));
  const DB = {prepare(query) {
    return {bind(...args) {
      return {first:async () => sql.prepare(query).get(...args),
        run:async () => ({meta:{changes:Number(sql.prepare(query).run(...args).changes)}})};
    }};
  }};
  const env = {DB, API_KEY:'test-secret', PUBLIC_URL:'https://medal.itzfisher.org'};
  const request = (path, method='GET', body, authenticated=true) => worker.fetch(new Request(env.PUBLIC_URL+path, {
    method, headers: authenticated ? {Authorization:'Bearer test-secret'} : {},
    body: body === undefined ? undefined : JSON.stringify(body)
  }), env);
  return {request, close:() => sql.close()};
}
test('accepts Medal URLs, keeps invite, removes utm, rejects non-Medal and malformed URLs', () => {
  assert.equal(parseMedal(clip+'&utm_source=discord').destination, clip);
  assert.equal(parseMedal('https://medal.tv/clips/1BUhu96M1fAZRoMCeB8?invite=abc').key, parseMedal(clip).key);
  for (const url of ['https://medal.tv.evil.com/clips/abcd', 'https://medal.tv@evil.com/clips/abcd','https://evil.com','https://medal.tv/login','http://medal.tv/clips/abcd','https://medal.tv:444/clips/abcd']) assert.equal(parseMedal(url),null);
  assert.deepEqual(findMedalLinks('hey <'+clip+'> and '+clip+'.'), [clip]);
});
test('auth, creation, deduplication, redirect and statistics', async t => {
  const {request,close}=setup(); t.after(close);
  assert.equal((await request('/api/shorten','POST',{url:clip},false)).status,401);
  assert.equal((await request('/api/shorten','POST',{url:'https://evil.com'})).status,400);
  const response=await request('/api/shorten','POST',{url:clip});
  assert.equal(response.status,201);
  const fresh=await response.json();
  assert.match(fresh.code,/^[a-z0-9]{6}$/);
  const existing=await (await request('/api/shorten','POST',{url:clip})).json();
  assert.equal(existing.code,fresh.code); assert.equal(existing.existing,true);
  const redirect=await request('/'+fresh.code,'GET',undefined,false);
  assert.equal(redirect.status,302); assert.equal(redirect.headers.get('Location'),clip);
  await request('/'+fresh.code,'HEAD',undefined,false);
  assert.equal((await (await request('/api/stats/'+fresh.code)).json()).clicks,1);
  assert.equal((await request('/api/stats/'+fresh.code,'GET',undefined,false)).status,401);
  assert.equal((await request('/missing')).status,404);
});
test('custom aliases, conflicts, reserved codes and separate invite variants', async t => {
  const {request,close}=setup(); t.after(close);
  assert.equal((await request('/api/shorten','POST',{url:clip,alias:'api'})).status,400);
  const first=await (await request('/api/shorten','POST',{url:clip,alias:'mm2-ace'})).json();
  assert.equal(first.code,'mm2-ace');
  assert.equal((await request('/api/shorten','POST',{url:clip,alias:'another'})).status,409);
  const other=clip.replace('invite=abc','invite=def');
  assert.equal((await request('/api/shorten','POST',{url:other,alias:'mm2-ace'})).status,409);
  assert.equal((await request('/api/shorten','POST',{url:other,alias:'mm2-other'})).status,201);
});
