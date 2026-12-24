const hour=3600000;
const feeds=['https://github.blog/changelog/feed/','https://blog.cloudflare.com/rss/'];
const decode=s=>s.replace(/<!\[CDATA\[|\]\]>/g,'').replace(/<[^>]*>/g,' ')
  .replaceAll('&amp;','&').replaceAll('&quot;','"').replaceAll('&#39;',"'").replace(/\s+/g,' ').trim();

// Fixed first-party feeds only. Member input never controls a fetch URL.
export async function fetchNews(now=Date.now()){
  const groups=await Promise.all(feeds.map(async feed=>{
    try{
      const res=await fetch(feed,{redirect:'manual',signal:AbortSignal.timeout(9000)});
      if(!res.ok)return [];
      const xml=(await res.text()).slice(0,1500000),items=[];
      for(const [,entry] of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)){
        const field=tag=>decode(entry.match(new RegExp('<'+tag+'[^>]*>([\\s\\S]*?)</'+tag+'>','i'))?.[1]||'');
        const url=field('link'),date=Date.parse(field('pubDate')),title=field('title'),text=field('description');
        if(!(date<=now&&date>=now-7*24*hour)||!title||text.length<100||
          !url.startsWith(new URL(feed).origin+'/')||/[\s<>\\]/.test(url))continue;
        items.push({url,date,notes:title+'\n'+text.slice(0,1400)});
      }
      return items;
    }catch{return []}
  }));
  return groups.flat().sort((a,b)=>b.date-a.date);
}

const stop=new Set('the latest news technology tech new regarding about development field developments please want some post write generate current on for and with from updates update recent ai'.split(' '));
export function chooseNews(items,query='',used=new Set()){
  const words=[...new Set(query.toLowerCase().match(/[a-z0-9]{3,}/g)||[])].filter(w=>!stop.has(w));
  const fresh=items.filter(x=>!used.has(x.url));
  if(!words.length)return fresh[0];
  return fresh.map(item=>({item,score:words.filter(w=>item.notes.toLowerCase().includes(w)).length}))
    .filter(x=>x.score>0).sort((a,b)=>b.score-a.score||b.item.date-a.item.date)[0]?.item;
}
