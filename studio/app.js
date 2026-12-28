import {typeName as name,typeOptions,typeHint} from './post-types.js';
import {drawVisual,snapshot} from './visual.js';
import {readStory} from './story.js';
import {defaults,weekdays,publishAt,publishMinutes,displayTime,draftMinutes} from './plan.js';
import {openSchedule} from './schedule-ui.js';
import {Users} from 'lucide';
import { formatPost, styles } from './post.js';
import {Image as ImageIcon, CalendarDays, ChevronUp, ListOrdered, Hash, Undo2, Monitor, Smartphone, ThumbsUp, MessageSquare, Repeat2, Send, CheckCheck, Clock3, X, ChevronLeft, ChevronRight, Plus, ArrowRight, ArrowLeft, Sparkles, WandSparkles, FileText, LogOut, RefreshCw, Mail, LockKeyhole, Check, Globe2, Search, BookOpen, Newspaper, PenLine, ClipboardCheck, CalendarClock, ShieldCheck, Copy, Ellipsis, Menu, Archive, List, FlaskConical} from 'lucide';

const $=id=>document.getElementById(id);
const app=$('app'), panel=$('panel');
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function icon(shapes,size=18){
  return '<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+
    shapes.map(([tag,a])=>'<'+tag+' '+Object.entries(a).map(([k,v])=>k+'="'+v+'"').join(' ')+'/>').join('')+'</svg>';
}
const logo='<div class="logo"><img width="32" src="/mark.svg" alt="">Studio</div>';
const avatar='<img class="avatar" src="/avatar.png" alt="Aditya Kumar">';
const li='<span class="linkedin">in</span>';
const button=(id,text,symbol,cls='')=>'<button type="button" class="'+cls+'" data-do="'+id+'">'+(symbol?icon(symbol,17):'')+text+'</button>';
const square=(id,title,symbol)=>'<button type="button" data-do="'+id+'" class="square" aria-label="'+title+'" title="'+title+'">'+icon(symbol)+'</button>';
let posts=[], route='calendar', month, today, skew=0, notice, session=false, waiting=false, checking=false;
let visualPlan=null;
const now=()=>Date.now()+skew;
const dayMs=86400000, iso=n=>new Date(n).toISOString().slice(0,10);
// Calendar math uses the date only, even for slots before 05:30 IST.
const at=day=>Date.parse(day+'T00:00:00Z');
const due=day=>byDate(day)?.deadline??publishAt(day,plan);
const timed=p=>p?displayTime(Math.floor((p.deadline+19800000)%86400000/60000)):displayTime(publishMinutes(plan));
const dateString=(day,fmt={weekday:'short',day:'numeric',month:'short'})=>new Date(at(day)).toLocaleDateString('en-GB',{...fmt,timeZone:'Asia/Kolkata'});
let plan=defaults(true);
const topic=day=>plan.paused?undefined:plan.days[new Date(at(day)).getUTCDay()]?.topic;
const scheduleLabel=()=>plan.paused?'Scheduler paused · Automatic drafts and publishing are off.':
  'Drafts at '+displayTime(draftMinutes(plan))+' IST · '+[1,2,3,4,5,6,0].filter(i=>plan.days[i]).map(i=>weekdays[i].slice(0,3)).join(', ')+' · Approved posts at '+timed();

const short=t=>t==='news'?'News':name(t);
const isOpen=p=>p.deadline>now()&&['approved','pending'].includes(p.state);
const byDate=d=>posts.find(p=>!p.test&&p.day===d);
const currentMonth=()=>today.slice(0,7)+'-01';
function slotDates(limit=60){
  const days=[];
  for(let i=0;days.length<limit&&i<366;i++){
    const day=iso(at(today)+i*dayMs);
    if((topic(day)||byDate(day))&&due(day)>now()&&due(day)<=now()+366*dayMs) days.push(day);
  }
  return days;
}
const state=p=>!p?'Planned':p.state==='claimed'?'Unconfirmed':p.state==='published'?'Published':p.state==='rejected'?'Rejected':p.state==='approved'&&now()<p.deadline+60000?'Scheduled':!isOpen(p)?'Expired':'Pending';
const chip=p=>'<span class="chip '+state(p).toLowerCase()+'">'+state(p)+'</span>';
const topicTag=t=>'<span class="topic '+(t==='news'?'news':'knowledge')+'">'+icon(t==='knowledge'?BookOpen:t==='news'?Newspaper:FileText,15)+name(t)+'</span>';
const notify=message=>{clearTimeout(notice);$('toast').textContent=message;$('toast').hidden=false;notice=setTimeout(()=>$('toast').hidden=true,4800)};
async function api(action,data){
  const res=await fetch('/api/'+action,data?{method:'POST',body:JSON.stringify(data),headers:{'Content-Type':'application/json'}}:{cache:'no-store'});
  const response=await res.json();
  if(!res.ok){
    if(res.status===401&&action!=='verify'){session=false;plan=defaults(true);posts=[];editingPost=null;panel.close();document.querySelector('.planner')?.close();panel.replaceChildren();if(location.pathname!=='/admin/login')location.replace('/admin/login');else login()}
    throw new Error(response.error||'Request failed');
  }
  return response;
}

// Layered vector publication mark on an isometric grid.
function graphic(){
  let paths='';
  for(let i=-16;i<=16;i++){
    paths+='<path d="M-400 '+(i*36-200)+'l800 400m-800 0l800 -400"/>';
  }
  const sheet='M-224 -3 Q-232 1 -224 5 L-9 115 Q0 119 9 115 L224 5 Q232 1 224 -3 L9 -112 Q0 -116 -9 -112Z';
  let layers='';
  for(let i=0;i<3;i++){
    const y=80-i*78;
    layers+='<g transform="translate(0 '+y+')"><path d="'+sheet+'" fill="url(#sheet'+i+')" stroke="'+['#b24725','#fc7648','#ffbd94'][i]+'" stroke-width="1.5"/>';
    for(let s=1;s<=8;s++) layers+='<path d="'+sheet+'" transform="scale('+(1-s*.093)+')" fill="none" stroke="#ffe5ca" opacity="'+(i===2?.32:.13)+'"/>';
    layers+='</g>';
  }
  return '<svg class="art" aria-hidden="true" viewBox="-320 -245 640 490"><defs><radialGradient id="fade"><stop offset=".35" stop-color="white"/><stop offset="1" stop-color="black"/></radialGradient><mask id="mask"><rect x="-360" y="-300" width="720" height="600" fill="url(#fade)"/></mask>'+
    [['#542319','#181515'],['#eb5023','#6c2217'],['#ff955c','#ff471b']].map(([a,b],i)=>'<linearGradient id="sheet'+i+'" x2="0.92" y2="0.33"><stop stop-color="'+a+'"/><stop offset="1" stop-color="'+b+'"/></linearGradient>').join('')+
    '</defs><g mask="url(#mask)" opacity=".19" stroke="#ff9472" fill="none">'+paths+'</g><g stroke="#ff926c" fill="none" opacity=".6" stroke-dasharray="3 6"><path d="M0-244V247M-227-140V152M227-140V152"/></g>'+layers+
    '<g fill="#ffd5c4"><circle cx="-227" cy="-76" r="4"/><circle cx="227" cy="-76" r="4"/><circle cy="39" r="4"/><circle cy="196" r="3"/></g></svg>';
}

function login(code=false,message=''){
  session=false;
  app.innerHTML='<main class="signin"><aside>'+logo+'<div class="scene">'+graphic()+'</div><div class="intro"><h1>Publishing studio<span>.</span></h1><p>Plan, review and schedule your LinkedIn posts.</p></div></aside>'+
  '<section><form id="login"><div class="mobileLogo">'+logo+'</div><span class="lock">'+icon(code?Mail:LockKeyhole,23)+'</span><h2>'+(code?'Check your inbox':'Admin sign-in')+'</h2><p>'+(code?'If the address matches the owner account, an 8-digit code is on its way. It expires in 10 minutes.':'Enter your owner email to receive a one-time sign-in code.')+'</p>'+
  '<label for="credential">'+(code?'Verification code':'Email address')+'</label><input required id="credential" '+(code?'class="code" inputmode="numeric" pattern="[0-9]{8}" maxlength="8" autocomplete="one-time-code" placeholder="00000000"':'type="email" autocomplete="email" placeholder="you@example.com"')+'><div class="error" id="loginError" role="alert">'+esc(message)+'</div>'+
  '<button class="primary wide" type="submit">'+(code?'Verify and sign in':'Send sign-in code')+icon(ArrowRight)+'</button>'+
  (code?button('back','Use another email or resend',ArrowLeft,'quiet wide'):'<small>'+icon(ShieldCheck,15)+' Private workspace · Owner access only</small>')+'</form></section></main>';
  $('login').onsubmit=async e=>{
    e.preventDefault();
    const b=e.target.querySelector('[type=submit]');b.disabled=true;
    const value=$('credential').value.trim();
    $('loginError').textContent='';
    try{
      if(code){
        await api('verify',{code:value});
        location.replace(new URLSearchParams(location.search).get('next')==='ai-requests'?'/beta/ai-requests':'/admin');
      }
      else{await api('request',{email:value});login(true);$('credential').focus()}
    }catch(err){if($('loginError'))$('loginError').textContent=err.message}
    finally{b.disabled=false}
  };
}
async function load(){
  if(checking)return;
  checking=true;
  try{
    const result=await api('list');
    plan=result.plan||defaults(true);posts=result.posts;skew=result.now-Date.now();today=iso(now()+19800000);
    if(!session){month=currentMonth();route='calendar'}
    session=true;render()
  }finally{checking=false}
}
const views={calendar:['Calendar',CalendarDays],queue:['Review queue',ClipboardCheck],scheduled:['Scheduled',CalendarClock],published:['Published',CheckCheck],all:['All posts',Archive],tests:['Test drafts',FlaskConical]};
function nav(k){
  const [title,sym]=views[k], count=posts.filter(p=>!p.test&&state(p)==='Pending').length;
  return button('view:'+k,title+(k==='queue'&&count?'<em>'+count+'</em>':''),sym,'navitem '+(route===k?'active':''));
}
function render(){
  const calendar=route==='calendar';
  app.innerHTML='<div class="shell"><aside class="sidebar"><div class="sidebarLinks">'+logo+'<div class="channel">'+li+'<span>LinkedIn<small>Personal profile</small></span></div><h4>Workspace</h4><nav aria-label="Workspace">'+['calendar','queue','scheduled','published','all'].map(nav).join('')+'</nav><h4>Tools</h4><nav aria-label="Tools">'+button('generate','AI writer',Sparkles,'navitem') +nav('tests')+button('planner',plan.paused?'Scheduler · Paused':'Scheduler',CalendarClock,'navitem')+'</nav>'+
    '<h4 id="adminLabel">Administration</h4><nav aria-labelledby="adminLabel">'+
    '<a class="navitem" href="/beta/members">'+icon(Users,17)+'Members</a></nav></div>'+
    '<div class="profile">'+avatar+'<span>Aditya Kumar<small>Owner</small></span>'+square('logout','Sign out',LogOut)+'</div></aside>'+
    '<button aria-label="Close navigation" class="shade" data-do="menu"></button><main class="main"><div class="crumb"><div class="mobileMenu">'+square('menu','Open navigation',Menu)+'</div><span>Studio</span>'+icon(ChevronRight,14)+'<strong>'+views[route][0]+'</strong><div class="tools">'+icon(Clock3,15)+' <span>India Standard Time</span> IST '+square('refresh','Refresh posts',RefreshCw)+'</div></div>'+
    '<section class="workspace"><header><div><h1>'+(calendar?'Publishing calendar':views[route][0])+'</h1><p>'+(calendar?scheduleLabel():({queue:'Approve each draft before its publishing time (IST).',scheduled:'Only these approved versions can go live.',published:'Posts confirmed by LinkedIn.',all:'Your draft and publishing history.',tests:'Generate a private test draft through GitHub Actions. Test drafts expire after one hour.'}[route]))+'</p></div>'+
    '<div class="actions">'+(route==='tests'?button('test-draft','Run test workflow',FlaskConical,'primary'):
      button('generate','Generate with AI',Sparkles,'secondary')+button('new','New post',Plus,'primary'))+'</div></header>'+
    (calendar?calendarView():postList())+'</section></main></div>';
  if(!calendar){$('search').oninput=filter;filter()}
}
function calendarView(){
  const first=at(month), start=first-((new Date(first).getUTCDay()+6)%7)*dayMs;
  const next=Date.UTC(+month.slice(0,4),+month.slice(5,7),1);
  const weeks=Math.ceil((next-start)/(dayMs*7));
  let cells='';
  for(let i=0;i<weeks*7;i++){
    const day=iso(start+i*dayMs), p=byDate(day), kind=topic(day), future=due(day)>now();
    const free=future&&!p&&slot(day);
    const cls='cell '+(day===today?'today ':'')+(day.slice(0,7)!==month.slice(0,7)?'other ':'')+(p||free?'enabled':'');
    const tag=p||(free&&kind)?'<span class="event '+(p?'real '+state(p).toLowerCase():kind==='news'?'news':'knowledge')+'">'+(p?icon(state(p)==='Pending'?Clock3:state(p)==='Rejected'?X:Check,13):'<i></i>')+'<span>'+(p?state(p):short(kind))+'</span></span>':'';
    cells+='<button type="button" class="'+cls+'" '+(p||free?'data-do="'+(p?'post:'+p.id:'new:'+day)+'"':'disabled')+' title="'+dateString(day)+(p?' · '+state(p):free?' · Create '+(kind?name(kind):'custom post'):'')+'"><span class="number">'+Number(day.slice(-2))+'</span>'+tag+'</button>';
  }
  const upcoming=slotDates(20).filter(day=>byDate(day)?.state!=='rejected').slice(0,4);
  const pending=posts.filter(p=>!p.test&&state(p)==='Pending').sort((a,b)=>a.deadline-b.deadline);
  return '<div class="calendar-layout"><section class="card month"><div class="monthbar"><h2>'+dateString(month,{month:'long',year:'numeric'})+'</h2><div class="actions">'+button('today','Today',null,'secondary compact')+square('prev','Previous month',ChevronLeft)+square('next','Next month',ChevronRight)+'</div></div>'+
    '<div class="week">'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(s=>'<span>'+s+'</span>').join('')+'</div><div class="grid">'+cells+'</div>'+
    '<footer><span class="key knowledge"><i></i>Planned</span><span class="key news"><i></i>Tech news</span><span class="key approved"><i></i>Approved</span></footer></section>'+
    '<aside class="rail"><section class="card upcoming"><h2>Up next</h2>'+(plan.paused?'<p>On hold until you resume the scheduler.</p>':'')+upcoming.map(day=>{
      const p=byDate(day), t=p?.topic||topic(day);
      return '<button class="uprow" data-do="'+(p?'post:'+p.id:'new:'+day)+'"><span class="datebox">'+dateString(day,{month:'short'})+'<b>'+Number(day.slice(-2))+'</b></span><span class="upinfo">'+topicTag(t)+'<small>'+dateString(day,{weekday:'short'})+' · '+timed(p)+'</small>'+(p?chip(p):'')+'</span>'+icon(ChevronRight,16)+'</button>';
    }).join('')+'</section><section class="card reviewbox"><h2>Review queue <span>'+pending.length+'</span></h2>'+
    (pending.length?'<p>'+esc(pending[0].body.slice(0,100))+'…</p>'+button('view:queue','Review drafts',ArrowRight,'secondary compact'):
      '<p>No posts waiting for approval.</p>')+'</section></aside></div>';
}
function slot(day){return due(day)<=now()+366*dayMs}
function postList(){
  return '<section class="card list"><label class="search">'+icon(Search)+'<input type="search" id="search" aria-label="Search posts" placeholder="Search posts"></label><div id="rows"></div></section>';
}
function filter(){
  const q=$('search').value.toLowerCase().trim();
  const list=posts.filter(p=>(route==='tests'?p.test:!p.test&&(route==='all'||state(p)===({queue:'Pending',scheduled:'Scheduled',published:'Published'}[route])))&&(p.body+' '+p.day+' '+name(p.topic)).toLowerCase().includes(q));
  if(['queue','scheduled'].includes(route))list.reverse();
  $('rows').innerHTML=list.map(p=>'<button class="row" data-do="post:'+esc(p.id)+'">'+
    '<span class="details">'+topicTag(p.topic)+'<strong>'+esc(p.body.slice(0,125))+'</strong><small>'+dateString(p.day,{day:'numeric',month:'short',year:'numeric'})+(p.test?' · Test':' · '+timed(p)+' IST')+' · v'+p.version+'</small></span>'+chip(p)+icon(ChevronRight)+'</button>').join('')||
    '<div class="empty">'+icon(q?Search:FileText,32)+'<h2>'+(q?'No matches':({queue:'Your queue is clear',scheduled:'No approved posts yet',published:'No publications yet',tests:'No active tests',all:'No posts yet'}[route]))+'</h2><p>'+(q?'Try a different word.':route==='tests'?'Run a test workflow to create a draft and send a private review email.':'Open the calendar to plan your next post.')+'</p>'+button('view:calendar','Open calendar',CalendarDays,'secondary')+'</div>';
}

let undoText=null;

function composer(writer){
  return '<div class="line editorHeading"><label for="body">Post text</label>'+
    button('ai','AI writer',Sparkles,'quiet compact')+'</div>'+
    '<section id="ai" '+(writer?'':'hidden')+'><div class="line"><label for="notes">Topic &amp; source notes</label>'+
    square('ai','Collapse AI writer',ChevronUp)+'</div>'+
    '<textarea id="notes" rows="3" maxlength="2900"></textarea>'+
    '<div class="notesHelp">'+button('useText','Use post text',FileText,'quiet compact')+'</div>'+
    '<label>Your perspective (optional)<input id="perspective" maxlength="240" placeholder="A team lead writing to new managers"></label>'+
    '<div class="aiActions"><select id="writingStyle" aria-label="Writing style">'+
    styles.map(([key,title])=>'<option value="'+key+'">'+title+'</option>').join('')+'</select>'+
    button('write','Generate draft',Sparkles,'dark')+'</div></section>'+
    '<section class="editor"><div class="edittools" role="group" aria-label="Post formatting">'+
    button('format','Format post',WandSparkles,'quiet compact')+'<span class="divider"></span>'+
    square('bullets','Bulleted list',List)+square('numbered','Numbered list',ListOrdered)+
    square('hashtag','Insert hashtag',Hash)+square('undoEdit','Undo last change',Undo2)+'</div>'+
    '<textarea id="body" maxlength="2900" rows="10" placeholder="What would you like to share?"></textarea>'+
    '<div class="editorMeta"><small id="words"></small><small id="length"></small></div></section>';
}

function dateControls(){
  const min=iso(at(today)+(publishAt(today,plan)<=now()?dayMs:0)),max=iso(now()+19800000+366*dayMs);
  return '<div class="schedule"><label>Post date · '+timed()+' IST<input type="date" id="day" required min="'+min+'" max="'+max+'" value="'+selectedDate+'"></label>'+
    '<label>Post type<select id="kind">'+typeOptions()+'</select></label></div>';
}
function postTopic(){return $('kind')?.value||editingPost?.topic||topic(selectedDate)||'knowledge'}
function syncDate(){
  selectedDate=$('day').value;
  const taken=byDate(selectedDate);
  $('day').setCustomValidity(taken&&taken.id!==editingPost?.id?'A post already exists on this date.':'');
  $('feedback').textContent=$('day').validationMessage;
}
function artPicker(){
  return '<div class="artOptions"><label for="artMode">Attachment</label><select id="artMode">'+
    '<option value="auto">Auto · diagram or cover</option><option value="cover">Headline cover</option><option value="none">Text only</option></select>'+
    button('seeArt','View image',ImageIcon,'secondary compact')+'</div>';
}
function renderArt(value){
  const canvas=$('visual'),mode=$('artMode')?.value;
  canvas.hidden=!mode||mode==='none'||!value.trim();
  if($('artMode'))panel.querySelector('[data-do="seeArt"]').hidden=canvas.hidden;
  if(!canvas.hidden)drawVisual(canvas,value,postTopic(),mode,null,visualPlan);
  const thumb=$('thumbnail');
  if(thumb){
    thumb.hidden=canvas.hidden;
    if(!canvas.hidden)thumb.getContext('2d').drawImage(canvas,0,0,thumb.width,thumb.height);
  }
}

function feedCard(){
  return '<div class="preview"><div class="line"><span>'+li+' LinkedIn preview</span>'+
    '<div class="devices">'+square('desktop','Desktop preview',Monitor)+square('phone','Phone preview',Smartphone)+'</div></div>'+
    '<section class="social"><div class="socialhead">'+avatar+
    '<div><strong>Aditya Kumar</strong><small>Backend Developer</small><small>Just now · '+icon(Globe2,12)+'</small></div>'+icon(Ellipsis)+'</div>'+
    '<div id="text" dir="auto"></div><canvas id="visual" role="img" hidden></canvas><img id="archivedArt" alt="Approved attachment" hidden><div class="socialActions" aria-hidden="true">'+
    [[ThumbsUp,'Like'],[MessageSquare,'Comment'],[Repeat2,'Repost'],[Send,'Send']].map(([sym,label])=>'<span>'+icon(sym,17)+label+'</span>').join('')+'</div></section></div>';
}

function updatePreview(value){
  renderArt(value);
  const text=$('text');
  text.replaceChildren();
  text.classList.toggle('emptyText',!value.trim());
  if(!value.trim())text.textContent='Your post will appear here.';
  else{
    // Display links and tags as text. Never give draft content access to the DOM.
    const tokens=/(https?:\/\/[^\s<>]+|(?<![\p{L}\p{N}_])#[\p{L}\p{N}_]+)/giu;
    for(const [i,part] of value.split(tokens).entries()){
      if(i%2){
        const span=document.createElement('span');
        span.textContent=part;
        text.append(span);
      }else text.append(part);
    }
  }
  if($('length')){
    const count=value.match(/\S+/g)?.length||0;
    $('words').textContent=count+' word'+(count===1?'':'s');
    $('length').textContent=value.length+' / 2900';
    panel.querySelector('[data-do="undoEdit"]').hidden=undoText===null;
    panel.querySelector('[data-do="useText"]').hidden=!value.trim();
  }
}

function displayPane(mobilePreview,phone){
  panel.classList.toggle('showPreview',mobilePreview);
  panel.classList.toggle('phonePreview',phone);
  for(const [action,pressed] of Object.entries({desktop:!phone,phone,compose:!mobilePreview,show:mobilePreview})){
    panel.querySelector('[data-do="'+action+'"]')?.setAttribute('aria-pressed',String(pressed));
  }
}

function formatSelection(action){
  const body=$('body'), before=body.value;
  let start=body.selectionStart,end=body.selectionEnd,insert;
  if(action==='undoEdit'){
    if(undoText===null)return;
    insert=undoText;start=0;end=before.length;
  }else if(action==='format'){
    if(!before.trim()){$('feedback').textContent='Write or paste your post first.';body.focus();return}
    insert=formatPost(before);start=0;end=before.length;
  }else if(action==='hashtag'){
    const selection=before.slice(start,end).trim().replace(/^#/,'').replace(/\s+/g,'');
    insert=(start&&!/\s/.test(before[start-1])?' ':'')+'#'+selection;
  }else{
    start=before.slice(0,start).lastIndexOf('\n')+1;
    if(end===start||before[end-1]!=='\n'){
      const stop=before.indexOf('\n',end);end=stop===-1?before.length:stop;
    }else end--;
    const rows=before.slice(start,end).split('\n');
    const numbered=action==='numbered', marker=numbered?/^\d+\.\s/:/^•\s/;
    const remove=rows.every(row=>marker.test(row));
    insert=rows.map((line,i)=>(remove?'':numbered?(i+1)+'. ':'• ')+line.replace(/^(?:•|-|\d+\.)\s/,'')).join('\n');
  }
  if(before.length+insert.length-(end-start)>body.maxLength){$('feedback').textContent='Shorten the post before adding formatting.';return}
  if(insert===before.slice(start,end)){$('feedback').textContent='Spacing is already tidy.';return}
  undoText=action==='undoEdit'?null:before;
  body.setRangeText(insert,start,end,'end');
  if(action==='format'||action==='undoEdit'){body.setSelectionRange(0,0);body.scrollTop=0}
  body.focus({preventScroll:true});
  dirty=true;
  updatePreview(body.value);
  $('feedback').textContent='';
}

let editingPost,dirty=false,selectedDate;
function openPost(p=null,day='',writer=false,edit=false){
  visualPlan=readStory(p?.visual_plan);
  const choices=slotDates(110).filter(d=>!byDate(d));
  selectedDate=p?.day||day||choices[0]||iso(at(today)+dayMs);
  const editable=!p||edit, active=p&&isOpen(p);
  editingPost=p; dirty=false;undoText=null;
  const title=editable?(p?'Edit post':writer?'AI writer':'New post'):p.test?'Practice draft':'Post details';
  const choose=dateControls();
  panel.innerHTML='<div class="paneltitle"><h2>'+title+'</h2>'+square('close','Close',X)+'</div>'+
    '<div class="paneTabs">'+button('compose',editable?'Write':'Details',PenLine)+button('show','Preview',Globe2)+'</div>'+
    '<div class="split"><div class="formside">'+(p&&(!editable||p.test)?'<div class="line">'+topicTag(p.topic)+chip(p)+'</div><h3>'+dateString(p.day,{weekday:'long',day:'numeric',month:'long',year:'numeric'})+'</h3><p>'+(p.test?'Test only · Cannot publish':timed(p)+' IST · Version '+p.version)+'</p>':choose)+
    (editable||p.state==='pending'?artPicker():'')+
    (editable?composer(writer)+(p?.state==='approved'?'<p class="note">Saving clears your approval.</p>':''):
    (p.state==='pending'?'<canvas id="thumbnail" width="900" height="570" aria-hidden="true" hidden></canvas>':'')+
    '<p class="note">'+(active?(p.state==='approved'?'This version is approved. Withdraw approval to put it back in the queue.':'Check the words and attachment before approving this version.'):'This version is read-only.')+'</p>'+
    (p.state==='claimed'?'<p>LinkedIn receipt unconfirmed. Check your profile before reposting.</p>':'')+
    button('copy','Copy post',Copy,'secondary compact'))+'</div>'+
    feedCard()+'</div>'+
    '<div class="panelbottom"><div id="feedback" role="alert"></div><div class="actions">'+
    (editable?button('cancel','Cancel',null,'secondary')+button('save','Save for review',Check,'primary'):
      active?button('reject','Reject',X,'danger')+button('edit','Edit',PenLine,'secondary')+button('rewrite','Regenerate',RefreshCw,'secondary')+
      (p.state==='approved'?button('withdraw','Withdraw approval',null,'dark'):button('approve',p.test?'Test approval':'Approve',Check,'primary')):button('close','Done',null,'secondary'))+'</div></div>';
  if(editable){
    const body=$('body');
    body.value=p?.body||'';
    body.oninput=()=>{dirty=true;undoText=null;visualPlan=null;updatePreview(body.value);$('feedback').textContent=''};
    $('notes').oninput=()=>{dirty=true};
    if($('day')){
      $('kind').value=p?.topic||topic(selectedDate)||'knowledge';syncDate();
      let chosen=!!p;
      $('day').onchange=()=>{
        dirty=true;syncDate();
        if(!chosen&&!body.value&&!$('notes').value){
          $('kind').value=topic(selectedDate)||'knowledge';
          $('notes').placeholder=typeHint(postTopic());
        }
        renderArt(body.value);
      };
      $('kind').onchange=()=>{chosen=true;dirty=true;$('notes').placeholder=typeHint(postTopic());renderArt(body.value)};
    }
    $('notes').placeholder=typeHint(postTopic());
    $('perspective').oninput=()=>{dirty=true};
    if(writer&&p)$('notes').value=p.body;
  }
  if($('artMode')){
    $('artMode').value=p?.visual_mode||'auto';
    $('artMode').onchange=()=>{if(editable)dirty=true;renderArt($('body')?.value??p.body)};
  }else if(p?.has_visual){
    const img=$('archivedArt');
    api('image',{id:p.id,version:p.version}).then(({visual})=>{
      img.src='data:image/png;base64,'+visual;img.hidden=false;
    }).catch(()=>{if(img.isConnected)$('feedback').textContent='Unable to load the approved image. Refresh to retry.'});
  }
  displayPane(!editable,false);
  updatePreview(p?.body||'');
  if(!panel.open)panel.showModal();
  if(writer&&!p)$('notes').focus();
  panel.scrollTop=0;
}
function closePanel(){
  if(waiting)return false;
  if(dirty&&!confirm('Discard unsaved changes?'))return false;
  panel.close();dirty=false;return true;
}
panel.addEventListener('cancel',e=>{e.preventDefault();closePanel()});
async function modify(key){
  if(waiting)return;
  const p=editingPost;
  if(key==='save'&&$('day')){syncDate();if(!$('day').reportValidity()){displayPane(false,false);return}}
  if(key==='reject'&&!confirm('Reject this post? This decision is final for this slot.'))return;
  if(key==='write'&&$('body').value.trim()&&!confirm(p?.state==='approved'?'Withdraw approval now and generate a new draft? You will need to approve again even if generation fails.':'Replace the editor text with a new draft? The saved version will stay unchanged until you save.'))return;
  if(key==='approve'&&!p.test&&!confirm('Approve this post '+($('artMode').value==='none'?'without an image':'with the previewed image')+' for '+dateString(p.day)+' at '+timed(p)+' IST?'))return;
  waiting=true;
  const buttons=panel.querySelectorAll('button,textarea,select,input');
  buttons.forEach(b=>b.disabled=true);
  $('feedback').textContent=key==='write'?'Drafting…':'Saving…';
  try{
    if(key==='write'){
      if(p?.state==='approved'){
        const {row}=await api('withdraw',{id:p.id,version:p.version});
        Object.assign(p,row);
        posts=posts.map(item=>item.id===p.id?p:item);
        if(p.test)panel.querySelector('.chip').outerHTML=chip(p);
        panel.querySelector('.note').textContent='Approval withdrawn. Review and approve again before publishing.';
        render();
      }
      const result=await api('generate',{id:p?.id,notes:$('notes').value,perspective:$('perspective').value,topic:postTopic(),style:$('writingStyle').value});
      undoText=$('body').value||null;
      dirty=true;
        $('body').value=result.body;visualPlan=readStory(result.visual);updatePreview(result.body);
      $('body').setSelectionRange(0,0);$('body').scrollTop=0;
      $('ai').hidden=true;
      panel.querySelector('.formside').scrollTop=0;
      panel.querySelector('.preview').scrollTop=0;
      $('feedback').textContent='Draft ready. Review the facts before saving.';
      return;
    }
    const body=$('body')?.value;
    const result=await api(key==='save'?(p?'edit':'create'):key,{id:p?.id,version:p?.version,day:p?.test?undefined:selectedDate,topic:postTopic(),body,
        mode:$('artMode')?.value,visualPlan,visual:key==='approve'?snapshot($('visual'),$('artMode').value):undefined});
    dirty=false;
    const row=result.row;
    posts=[row,...posts.filter(a=>a.id!==row.id)].sort((a,b)=>b.day.localeCompare(a.day));
    if(key==='save')month=row.day.slice(0,7)+'-01';
    render();
    if(key==='save'){openPost(row);$('feedback').textContent='Saved for review. Approval required.'}
    else panel.close();
    if(key!=='save')notify(({save:'Draft saved. Approval required.',approve:row.test?'Practice approval recorded.':'Post approved for '+timed(row)+' IST.',reject:'Post rejected.',withdraw:'Approval withdrawn.'})[key]);
  }catch(e){if(panel.open)$('feedback').textContent=e.message;else notify(e.message)}
  finally{waiting=false;buttons.forEach(b=>b.disabled=false)}
}
document.addEventListener('click',async e=>{
  const target=e.target.closest('[data-do]');
  if(!target||waiting)return;
  const [action,arg]=target.dataset.do.split(':');
  const p=editingPost;
  try{
    if(action==='planner'){
      document.querySelector('.shell').classList.remove('showmenu');
      openSchedule(plan,true,async next=>{
        plan=(await api('schedule',{plan:next})).plan;
        render();notify(plan.paused?'Scheduler paused':'Schedule saved');
      });
    }
    if(action==='test-draft'){
      panel.className='workflowDialog';
      panel.innerHTML='<div class="paneltitle"><h2>Run test workflow</h2>'+square('close','Close',X)+'</div>'+
        '<div class="workflowForm"><p>GitHub Actions creates a test draft here and sends a review email to the owner. The test draft cannot be published.</p>'+
        '<label>Topic<select id="testWorkflowTopic"><option value="knowledge">Engineering lesson</option><option value="news">Tech news</option></select></label>'+
        '<p id="testWorkflowStatus" role="status"></p><div class="actions">'+button('dispatch-test','Run workflow',FlaskConical,'primary')+'</div></div>';
      panel.showModal();
    }
    if(action==='dispatch-test'){
      const state=$('testWorkflowStatus');
      waiting=true;target.disabled=true;state.textContent='Requesting a GitHub Actions run…';
      try{
        await api('run-test-draft',{topic:$('testWorkflowTopic').value});
        state.textContent='Workflow requested. Refresh Test drafts after the run finishes.';
        target.remove();
      }catch(err){state.textContent=err.message;target.disabled=false}
      finally{waiting=false}
    }
    if(action==='back')login();
    if(action==='menu')document.querySelector('.shell').classList.toggle('showmenu');
    if(action==='logout'){await api('logout',{});plan=defaults(true);posts=[];editingPost=null;panel.replaceChildren();location.replace('/admin/login')}
    if(action==='refresh'){await load();notify('Posts refreshed')}
    if(action==='view'){route=arg;render()}
    if(action==='prev'||action==='next'||action==='today'){
      const d=new Date(at(month));d.setUTCMonth(d.getUTCMonth()+(action==='prev'?-1:1));
      month=action==='today'?currentMonth():iso(d);render()
    }
    if(action==='post')openPost(posts.find(p=>p.id===arg));
    if(['new','generate'].includes(action)){document.querySelector('.shell').classList.remove('showmenu');openPost(null,arg,action==='generate')}
    if(action==='edit'||action==='rewrite')openPost(p,p.day,action==='rewrite',true);
    if(action==='rewrite')await modify('write');
    if(action==='cancel'&&closePanel()&&p)openPost(p);
    if(action==='close')closePanel();
    if(['format','bullets','numbered','hashtag','undoEdit'].includes(action))formatSelection(action);
    if(action==='phone'||action==='desktop')displayPane(panel.classList.contains('showPreview'),action==='phone');
    if(action==='compose'||action==='show')displayPane(action==='show',false);
    if(action==='seeArt'){
      displayPane(true,panel.classList.contains('phonePreview'));
      $('visual').scrollIntoView({block:'center'});
    }
    if(action==='useText'){
      if($('notes').value.trim()&&!confirm('Replace your notes with the current post text?'))return;
      $('notes').value=$('body').value;$('notes').focus();
    }
    if(action==='ai'){$('ai').hidden=!$('ai').hidden;if(!$('ai').hidden)$('notes').focus()}
    if(['write','save','approve','reject','withdraw'].includes(action))await modify(action);
    if(action==='copy'){await navigator.clipboard.writeText(p.body);$('feedback').textContent='Copied'}
  }catch(err){notify(err.message)}
});
const refresh=()=>{if(session&&!document.querySelector('dialog[open]')&&!document.hidden&&!$('search')?.value)load().catch(e=>{if(session)notify(e.message)})};
document.addEventListener('visibilitychange',refresh);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
setInterval(refresh,60000);
load().catch(e=>{if(!$('login'))login(false,e.message)});
