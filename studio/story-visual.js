import {readStory} from './story.js';
import {typeName} from './post-types.js';

function routineStory(copy){
  if(!/\b(interview|interviews)\b/i.test(copy))return null;
  const rules=[
    [/feedback|reflect|debrief/i,'Feedback review'],
    [/mock.*design|design.*mock/i,'Design mock'],
    [/coding.*mock|mock.*coding/i,'Coding mock'],
    [/coding|algorithm|leetcode|hackerrank/i,'Coding practice'],
    [/backend.*project|build.*project/i,'Backend project'],
    [/system design|design study/i,'System design'],
    [/behavio[u]?ral|star method/i,'Behavioral prep'],
    [/mock interview/i,'Mock interview']
  ];
  const duration=/(?:\b(?:one|two|three|four|five|six|seven|\d+)\s*)?(?:\d+(?:\.\d+)?\s*[-‑– ]\s*)?(?:minutes?|mins?|hours?|hrs?|days?|evenings?|sessions?)(?:\s+(?:a|per|each)\s+(?:week|day|evening))?/gi;
  const steps=[];
  for(const sentence of copy.split(/\n+|(?<=[.!?])\s+/)){
    const rule=rules.find(([pattern])=>pattern.test(sentence));
    const times=[...sentence.matchAll(duration)].map(m=>m[0].trim());
    if(!rule||!times.length||steps.some(s=>s.label===rule[1]))continue;
    const timing=times.slice(0,2).map(t=>t.replace(/(\d+)[-‑–]minutes?\b/i,'$1 min')
      .replace(/(\d+)[-‑–]hours?\b/i,'$1 hr')).join(' · ');
    const concepts=[...sentence.matchAll(/\b(algorithms?|data structures?|patterns?|architecture|scalability|consistency|trade-offs?|leadership|conflict|impact)\b/gi)]
      .map(m=>m[0]).filter((v,i,a)=>a.findIndex(x=>x.toLowerCase()===v.toLowerCase())===i);
    const expanded=timing+(concepts.length?' · '+concepts[0]:'');
    const detail=expanded.length<=45?expanded:timing;
    if(detail.length<=45)steps.push({label:rule[1],detail});
    if(steps.length===4)break;
  }
  return steps.length>=2?{kind:'schedule',title:'Interview prep routine',steps}:null;
}
// Older drafts use only concise, identifiable concepts from their own text.
export function fallbackStory(text,topic){
  const copy=text.replace(/^Source:.*$/gim,'').replace(/https?:\/\/\S+/gi,'').trim();
  if(/\b(redis|cache|caching)\b/i.test(copy)&&/\b(ttl|expir\w*|time.to.live)\b/i.test(copy)){
    return {kind:'comparison',title:'Cache freshness vs. database load',steps:[
      {label:'Long expiry',detail:'Fewer refreshes, with more time for stale values.'},
      {label:'Short expiry',detail:'Fresher values, with more frequent database reads.'}
    ]};
  }
  const routine=routineStory(copy);
  if(routine)return routine;
  const steps=[...copy.matchAll(/^(?:[•→]|\d+[.)])\s+([^\n]+?)\s+—\s+([^\n]+)$/gmu)]
    .map(m=>({label:m[1].trim(),detail:m[2].trim()}))
    .filter(s=>s.label.length<=20&&s.detail.length<=55&&!/[\u2026]/.test(s.detail)).slice(0,3);
  if(steps.length<2)return null;
  const title=steps.slice(0,2).map(s=>s.label).join(' vs. ');
  return {kind:'flow',title:title.length<=42?title:typeName(topic),steps};
}

export function drawStory(canvas,story,topic,author){
  canvas.width=1200;canvas.height=760;
  const c=canvas.getContext('2d'),bg='#10151c',panel='#1b242e',line='#33414e',
    white='#f6f4ef',muted='#bfccd8',accent=topic==='news'?'#76d9f5':'#ff7548';
  const box=(x,y,w,h,r,fill,stroke)=>{
    c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=fill;c.fill();
    if(stroke){c.strokeStyle=stroke;c.lineWidth=2;c.stroke()}
  };
  const stroke=(points,color,width=4)=>{
    c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));
    c.strokeStyle=color;c.lineWidth=width;c.stroke();
  };
  const text=(s,x,y,size,color,weight=600,align='left')=>{
    c.font=weight+' '+size+'px Arial, sans-serif';c.fillStyle=color;c.textAlign=align;c.fillText(s,x,y);
  };
  const wrap=(s,x,y,w,size,color,weight=500,max=3,height=Infinity)=>{
    const top=y-size;
    let rows,actual=size;
    const measure=()=>{
      c.font=weight+' '+actual+'px Arial, sans-serif';
      const result=[''];
      for(const word of s.trim().split(/\s+/)){
        const next=(result.at(-1)+' '+word).trim();
        if(result.at(-1)&&c.measureText(next).width>w)result.push(word);
        else result[result.length-1]=next;
      }
      return result;
    };
    rows=measure();
    while((rows.length>max||rows.some(r=>c.measureText(r).width>w)||
      actual+(rows.length-1)*actual*1.18>height)&&actual>10){
      actual--;rows=measure();
    }
    rows.forEach((r,i)=>text(r,x,top+actual+i*actual*1.18,actual,color,weight));
    return rows.length;
  };
  c.lineCap='round';c.lineJoin='round';box(0,0,1200,760,0,bg);
  for(let y=18;y<750;y+=28)for(let x=18;x<1200;x+=28){c.fillStyle='#202b35';c.fillRect(x,y,2,2)}
  box(60,43,38,38,11,accent);
  stroke([[70,62],[79,53],[88,62],[79,71],[70,62]],bg,3);
  text(topic==='news'?'TECH NEWS':'STUDIO NOTES',113,71,22,accent,700);
  const name=(author||'Aditya Kumar').toUpperCase();
  let nameSize=21;
  c.font='700 '+nameSize+'px Arial, sans-serif';
  while(c.measureText(name).width>490&&nameSize>10){nameSize--;c.font='700 '+nameSize+'px Arial, sans-serif'}
  text(name,1138,71,nameSize,white,700,'right');
  stroke([[60,105],[1140,105]],line,2);
  wrap(story.title,60,174,1080,49,white,700,2,112);
  if(story.kind==='schedule'){
    const count=story.steps.length;
    for(let i=0;i<count;i++){
      const wide=count===3&&i===2;
      const x=60+(i%2)*552,y=270+Math.floor(i/2)*184;
      const w=wide?1080:528,h=count===2?300:164;
      box(x,y,w,h,22,panel,line);
      box(x+20,y+20,42,42,12,'#382b28');
      const mark=story.steps[i].label.toLowerCase();
      const path=points=>stroke(points.map(([a,b])=>[x+a,y+b]),accent,2.7);
      if(/cod|algorithm|program/.test(mark)){
        path([[34,34],[28,41],[34,48]]);path([[48,34],[54,41],[48,48]]);path([[44,32],[38,50]]);
      }else if(/feedback|review|reflect|behavior/.test(mark)){
        path([[29,33],[53,33],[53,46],[39,46],[33,51],[33,46],[29,46],[29,33]]);
        path([[34,38],[48,38]]);path([[34,42],[44,42]]);
      }else if(/mock|time|interview/.test(mark)){
        c.beginPath();c.arc(x+41,y+41,11,0,Math.PI*2);c.strokeStyle=accent;c.lineWidth=2.7;c.stroke();
        path([[41,34],[41,41],[47,44]]);
      }else if(/project|build|design|system/.test(mark)){
        path([[29,37],[41,31],[53,37],[41,43],[29,37]]);
        path([[29,42],[41,48],[53,42]]);path([[29,47],[41,53],[53,47]]);
      }else{
        path([[30,34],[52,34],[52,50],[30,50],[30,34]]);path([[30,40],[52,40]]);
      }
      text('0'+(i+1),x+w-20,y+43,20,accent,700,'right');
      wrap(story.steps[i].label,x+78,y+48,w-145,28,white,700,1,38);
      wrap(story.steps[i].detail,x+22,y+99,w-44,23,muted,500,count===2?5:2,count===2?175:61);
    }
    stroke([[60,667],[1140,667]],line,2);
    text('Studio',60,716,25,white,700);
    text('ROUTINE AT A GLANCE',1140,716,20,muted,700,'right');
    canvas.setAttribute('aria-label',[story.title,...story.steps.map(s=>s.label+': '+s.detail)].join('. '));
    return;
  }
  const n=story.steps.length, gap=story.kind==='comparison'?24:48;
  const w=(1080-gap*(n-1))/n, y=310, h=315;
  const glyph=(label,x,cy,index)=>{
    // Draw a symbol for the named component when its meaning is clear.
    const clock=/time|expir|ttl|fresh|long|short|delay|wait/i.test(label);
    const db=/data|store|database|cache|redis|read|write|persist/i.test(label);
    const path=points=>stroke(points.map(([a,b])=>[x+a,cy+b]),accent,3);
    const frame=(a,b,w,h,r=5)=>box(x+a,cy+b,w,h,r,'#273542',accent);
    if(clock){
      c.beginPath();c.arc(x,cy,28,0,Math.PI*2);c.strokeStyle=accent;c.lineWidth=4;c.stroke();
      stroke([[x,cy-17],[x,cy],[x+14,cy+9]],accent);
    }else if(db){
      for(let i=0;i<3;i++)box(x-28,cy-25+i*18,56,13,5,i===0?accent:'#273542',accent);
    }else if(/client|browser|user|request|app/i.test(label)){
      frame(-28,-21,56,38);
      path([[-14,25],[14,25]]);path([[0,17],[0,25]]);
      path([[-21,-13],[21,-13]]);
    }else if(/server|service|pod|worker|api/i.test(label)){
      for(const dy of [-25,-6,13]){
        frame(-26,dy,52,14,4);
        box(x-19,cy+dy+4,6,6,3,accent);
        path([[0,dy+7],[18,dy+7]]);
      }
    }else if(/queue|broker|message|event|outbox/i.test(label)){
      for(let i=0;i<3;i++)frame(-27+i*19,-16,14,32,4);
      path([[-26,23],[25,23],[17,16]]);
    }else if(/code|model|generate|process|transform|algorithm/i.test(label)){
      path([[-11,-17],[-26,0],[-11,17]]);path([[11,-17],[26,0],[11,17]]);
      path([[6,-23],[-6,23]]);
    }else{
      text(String(index+1).padStart(2,'0'),x,cy+8,23,accent,700,'center');
    }
  };
  for(let i=0;i<n;i++){
    const x=60+i*(w+gap), step=story.steps[i];
    box(x,y,w,h,22,panel,line);
    const expiry=story.kind==='comparison'&&/cache|freshness|expiry|ttl/i.test(story.title+' '+step.label);
    if(expiry){
      // Illustrative timelines show one long lifetime or frequent refreshes.
      const short=/short|frequent|low|brief/i.test(step.label);
      const width=w-48,segments=short?4:1,gapSize=5,segment=(width-gapSize*(segments-1))/segments;
      for(let j=0;j<segments;j++){
        box(x+24+j*(segment+gapSize),y+40,segment,18,6,'#394956');
        box(x+24+j*(segment+gapSize),y+40,segment*(short ? .76 : .62),18,6,accent);
      }
      text(short?'Frequent refresh':'Longer lifetime',x+24,y+84,19,muted,600);
    }else{
      box(x+23,y+23,64,64,18,'#263541');
      glyph(step.label,x+55,y+55,i);
    }
    if(!expiry)text('0'+(i+1),x+w-24,y+49,19,accent,700,'right');
    wrap(step.label,x+24,y+133,w-48,31,white,700,2,62);
    stroke([[x+24,y+176],[x+w-24,y+176]],line,2);
    wrap(step.detail,x+24,y+211,w-48,23,muted,500,4,105);
    if(i<n-1&&story.kind!=='comparison'){
      const mid=x+w+gap/2;
      stroke([[mid-14,y+152],[mid+12,y+152],[mid+4,y+144]],accent,3);
    }
  }
  stroke([[60,667],[1140,667]],line,2);
  text('Studio',60,716,25,white,700);
  text(story.kind==='comparison'?'SIDE BY SIDE':story.kind==='cause'?'CAUSE & EFFECT':'HOW IT WORKS',1140,716,20,muted,700,'right');
  canvas.setAttribute('aria-label',[story.title,...story.steps.map(s=>s.label+': '+s.detail)].join('. '));
}
export function storyFor(text,topic,plan){
  const story=readStory(plan);
  // Prefer a routine extracted from the post over a generic legacy flow.
  if(story&&story.steps.every(s=>/^(context|mechanism|impact)$/i.test(s.label))){
    return fallbackStory(text,topic)||null;
  }
  return story||fallbackStory(text,topic);
}
