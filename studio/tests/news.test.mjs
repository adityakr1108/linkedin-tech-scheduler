import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchNews,chooseNews} from '../news.js';

test('research accepts recent first-party items and ignores unsafe or stale entries',async t=>{
  const now=Date.parse('2026-12-24T12:00:00Z');
  const item=(url,date,title)=>'<item><title>'+title+'</title><link>'+url+'</link><pubDate>'+date+'</pubDate><description><![CDATA['+'A documented database change. '.repeat(8)+']]></description></item>';
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    assert.equal(options.redirect,'manual');
    return new Response(url.includes('github')?
    item('https://github.blog/changelog/new','Thu, 24 Dec 2026 10:00:00 GMT','Database release')+
    item('https://evil.example/','Thu, 24 Dec 2026 10:00:00 GMT','Unsafe')+
    item('https://github.blog/old','Thu, 01 Oct 2026 10:00:00 GMT','Old'):'<rss/>');
  });
  const items=await fetchNews(now);
  assert.equal(items.length,1);
  assert.equal(chooseNews(items,'latest tech news').url,'https://github.blog/changelog/new');
  assert.equal(chooseNews(items,'database').url,items[0].url);
  assert.equal(chooseNews(items,'astronomy'),undefined);
  assert.equal(chooseNews(items,'',new Set([items[0].url])),undefined);
});
