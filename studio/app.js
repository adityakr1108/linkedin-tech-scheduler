import {CalendarDays, ListFilter, CheckCheck, Clock3, X, ChevronLeft, ChevronRight, Plus, ArrowRight, ArrowLeft, Sparkles, WandSparkles, FileText, LogOut, RefreshCw, Mail, LockKeyhole, Check, Globe2, Search, BookOpen, Newspaper, PenLine, CircleCheck, History, ClipboardCheck, CalendarClock, ShieldCheck, BadgeCheck, Copy, Ellipsis, TriangleAlert, Menu, Archive, List, FlaskConical} from 'lucide';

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
const now=()=>Date.now()+skew;
const dayMs=86400000, iso=n=>new Date(n).toISOString().slice(0,10);
const at=day=>Date.parse(day+'T09:00:00+05:30');
const dateString=(day,fmt={weekday:'short',day:'numeric',month:'short'})=>new Date(at(day)).toLocaleDateString('en-GB',{...fmt,timeZone:'Asia/Kolkata'});
const topic=day=>({1:'knowledge',4:'news'})[new Date(at(day)).getUTCDay()];
const name=t=>t==='knowledge'?'Engineering lesson':'Tech news';
const short=t=>t==='knowledge'?'Lesson':'News';
const isOpen=p=>p.deadline>now()&&['approved','pending'].includes(p.state);
const byDate=d=>posts.find(p=>!p.test&&p.day===d);
const currentMonth=()=>today.slice(0,7)+'-01';
function slotDates(limit=60){
  const days=[];
  for(let i=0;days.length<limit&&i<366;i++){
    const day=iso(at(today)+i*dayMs);
    if(topic(day)&&at(day)>now()&&at(day)<=now()+366*dayMs) days.push(day);
  }
  return days;
}
const state=p=>!p?'Planned':p.state==='claimed'?'Unconfirmed':p.state==='published'?'Published':p.state==='rejected'?'Rejected':p.state==='approved'&&now()<p.deadline+60000?'Scheduled':!isOpen(p)?'Expired':'Pending';
const chip=p=>'<span class="chip '+state(p).toLowerCase()+'">'+state(p)+'</span>';
const topicTag=t=>'<span class="topic '+t+'">'+icon(t==='knowledge'?BookOpen:Newspaper,15)+name(t)+'</span>';
const notify=message=>{clearTimeout(notice);$('toast').textContent=message;$('toast').hidden=false;notice=setTimeout(()=>$('toast').hidden=true,4800)};
async function api(action,data){
  const res=await fetch('/api/'+action,data?{method:'POST',body:JSON.stringify(data),headers:{'Content-Type':'application/json'}}:{cache:'no-store'});
  const response=await res.json();
  if(!res.ok){
    if(res.status===401&&action!=='verify'){session=false;posts=[];editingPost=null;panel.close();panel.replaceChildren();login()}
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
  '<section><form id="login"><div class="mobileLogo">'+logo+'</div><span class="lock">'+icon(code?Mail:LockKeyhole,23)+'</span><h2>'+(code?'Check your inbox':'Sign in to Studio')+'</h2><p>'+(code?'If the address matches the owner account, an 8-digit code is on its way. It expires in 10 minutes.':'Enter your owner email to receive a one-time sign-in code.')+'</p>'+
  '<label for="credential">'+(code?'Verification code':'Email address')+'</label><input required id="credential" '+(code?'class="code" inputmode="numeric" pattern="[0-9]{8}" maxlength="8" autocomplete="one-time-code" placeholder="00000000"':'type="email" autocomplete="email" placeholder="you@example.com"')+'><div class="error" id="loginError" role="alert">'+esc(message)+'</div>'+
  '<button class="primary wide" type="submit">'+(code?'Verify and sign in':'Send sign-in code')+icon(ArrowRight)+'</button>'+
  (code?button('back','Use another email or resend',ArrowLeft,'quiet wide'):'<small>'+icon(ShieldCheck,15)+' Private workspace · Owner access only</small>')+'</form></section></main>';
  $('login').onsubmit=async e=>{
    e.preventDefault();
    const b=e.target.querySelector('[type=submit]');b.disabled=true;
    const value=$('credential').value.trim();
    $('loginError').textContent='';
    try{
      if(code){await api('verify',{code:value});await load()}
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
    posts=result.posts;skew=result.now-Date.now();today=iso(now()+19800000);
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
  app.innerHTML='<div class="shell"><aside class="sidebar">'+logo+'<div class="channel">'+li+'<span>LinkedIn<small>Personal profile</small></span></div><h4>Workspace</h4><nav>'+['calendar','queue','scheduled','published','all'].map(nav).join('')+'</nav><h4>Tools</h4><nav>'+button('generate','AI writer',Sparkles,'navitem')+nav('tests')+'</nav>'+
    '<div class="profile">'+avatar+'<span>Aditya Kumar<small>Owner</small></span>'+square('logout','Sign out',LogOut)+'</div></aside>'+
    '<button aria-label="Close navigation" class="shade" data-do="menu"></button><main class="main"><div class="crumb"><div class="mobileMenu">'+square('menu','Open navigation',Menu)+'</div><span>Studio</span>'+icon(ChevronRight,14)+'<strong>'+views[route][0]+'</strong><div class="tools">'+icon(Clock3,15)+' <span>India Standard Time</span> IST '+square('refresh','Refresh posts',RefreshCw)+'</div></div>'+
    '<section class="workspace"><header><div><h1>'+(calendar?'Publishing calendar':views[route][0])+'</h1><p>'+(calendar?'Mondays and Thursdays at 9:00 AM IST.':({queue:'Review drafts before the 9:00 AM publishing window.',scheduled:'Only these approved versions can go live.',published:'Posts confirmed by LinkedIn.',all:'Your draft and publishing history.',tests:'Practice reviews expire after one hour and can never publish.'}[route]))+'</p></div>'+
    '<div class="actions">'+button('generate','Generate with AI',Sparkles,'secondary')+button('new','New post',Plus,'primary')+'</div></header>'+
    (calendar?calendarView():postList())+'</section></main></div>';
  if(!calendar){$('search').oninput=filter;filter()}
}
function calendarView(){
  const first=at(month), start=first-((new Date(first).getUTCDay()+6)%7)*dayMs;
  const next=Date.UTC(+month.slice(0,4),+month.slice(5,7),1,3,30);
  const weeks=Math.ceil((next-start)/(dayMs*7));
  let cells='';
  for(let i=0;i<weeks*7;i++){
    const day=iso(start+i*dayMs), p=byDate(day), kind=topic(day), future=at(day)>now();
    const free=kind&&future&&!p&&slot(day);
    const cls='cell '+(day===today?'today ':'')+(day.slice(0,7)!==month.slice(0,7)?'other ':'')+(p||free?'enabled':'');
    const tag=p||free?'<span class="event '+(p?'real '+state(p).toLowerCase():kind)+'">'+(p?icon(state(p)==='Pending'?Clock3:state(p)==='Rejected'?X:Check,13):'<i></i>')+'<span>'+(p?state(p):short(kind))+'</span></span>':'';
    cells+='<button type="button" class="'+cls+'" '+(p||free?'data-do="'+(p?'post:'+p.id:'new:'+day)+'"':'disabled')+' title="'+dateString(day)+(p?' · '+state(p):free?' · Create '+name(kind):'')+'"><span class="number">'+Number(day.slice(-2))+'</span>'+tag+'</button>';
  }
  const upcoming=slotDates(20).filter(day=>byDate(day)?.state!=='rejected').slice(0,4);
  const pending=posts.filter(p=>!p.test&&state(p)==='Pending').sort((a,b)=>a.deadline-b.deadline);
  return '<div class="calendar-layout"><section class="card month"><div class="monthbar"><h2>'+dateString(month,{month:'long',year:'numeric'})+'</h2><div class="actions">'+button('today','Today',null,'secondary compact')+square('prev','Previous month',ChevronLeft)+square('next','Next month',ChevronRight)+'</div></div>'+
    '<div class="week">'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(s=>'<span>'+s+'</span>').join('')+'</div><div class="grid">'+cells+'</div>'+
    '<footer><span class="key knowledge"><i></i>Engineering lesson</span><span class="key news"><i></i>Tech news</span><span class="key approved"><i></i>Approved</span></footer></section>'+
    '<aside class="rail"><section class="card upcoming"><h2>Up next</h2>'+upcoming.map(day=>{
      const p=byDate(day), t=topic(day);
      return '<button class="uprow" data-do="'+(p?'post:'+p.id:'new:'+day)+'"><span class="datebox">'+dateString(day,{month:'short'})+'<b>'+Number(day.slice(-2))+'</b></span><span class="upinfo">'+topicTag(t)+'<small>'+dateString(day,{weekday:'short'})+' · 9:00 AM</small>'+(p?chip(p):'')+'</span>'+icon(ChevronRight,16)+'</button>';
    }).join('')+'</section><section class="card reviewbox"><h2>Review queue <span>'+pending.length+'</span></h2>'+
    (pending.length?'<p>'+esc(pending[0].body.slice(0,100))+'…</p>'+button('view:queue','Review drafts',ArrowRight,'secondary compact'):
      '<p>No posts waiting for approval. New drafts arrive at 8:00 AM on publishing days.</p>')+'</section></aside></div>';
}
function slot(day){return at(day)<=now()+366*dayMs}
function postList(){
  return '<section class="card list"><label class="search">'+icon(Search)+'<input type="search" id="search" aria-label="Search posts" placeholder="Search posts"></label><div id="rows"></div></section>';
}
function filter(){
  const q=$('search').value.toLowerCase().trim();
  const list=posts.filter(p=>(route==='tests'?p.test:!p.test&&(route==='all'||state(p)===({queue:'Pending',scheduled:'Scheduled',published:'Published'}[route])))&&(p.body+' '+p.day+' '+name(p.topic)).toLowerCase().includes(q));
  if(['queue','scheduled'].includes(route))list.reverse();
  $('rows').innerHTML=list.map(p=>'<button class="row" data-do="post:'+esc(p.id)+'">'+
    '<span class="details">'+topicTag(p.topic)+'<strong>'+esc(p.body.slice(0,125))+'</strong><small>'+dateString(p.day,{day:'numeric',month:'short',year:'numeric'})+(p.test?' · Test':' · 9:00 AM IST')+' · v'+p.version+'</small></span>'+chip(p)+icon(ChevronRight)+'</button>').join('')||
    '<div class="empty">'+icon(q?Search:FileText,32)+'<h2>'+(q?'No matches':({queue:'Your queue is clear',scheduled:'No approved posts yet',published:'No publications yet',tests:'No active tests',all:'No posts yet'}[route]))+'</h2><p>'+(q?'Try a different word.':route==='tests'?'Run test-email in GitHub Actions to preview an email.':'Open the calendar to plan your next post.')+'</p>'+button('view:calendar','Open calendar',CalendarDays,'secondary')+'</div>';
}

let editingPost,dirty=false,selectedDate;
function openPost(p=null,day='',writer=false,edit=false){
  const choices=slotDates(110).filter(d=>!byDate(d));
  if(!p&&!choices.length){notify('No open publishing slots this year.');return}
  selectedDate=p?.day||day||choices[0];
  const editable=!p||edit, active=p&&isOpen(p);
  editingPost=p; dirty=false;
  const title=editable?(p?'Edit post':writer?'AI writer':'New post'):p.test?'Practice draft':'Post details';
  const choose='<label for="day">Publishing slot</label><select id="day">'+choices.map(d=>'<option value="'+d+'" '+(d===selectedDate?'selected':'')+'>'+dateString(d,{weekday:'short',day:'numeric',month:'short',year:'numeric'})+' · '+short(topic(d))+' · 9 AM</option>').join('')+'</select>';
  panel.innerHTML='<div class="paneltitle"><h2>'+title+'</h2>'+square('close','Close',X)+'</div>'+
    '<div class="split"><div class="formside">'+(p?'<div class="line">'+topicTag(p.topic)+chip(p)+'</div><h3>'+dateString(p.day,{weekday:'long',day:'numeric',month:'long',year:'numeric'})+'</h3><p>'+(p.test?'Test only · Cannot publish':'9:00 AM IST · Version '+p.version)+'</p>':choose)+
    (editable?'<div id="ai" '+(writer?'':'hidden')+'><label for="notes">Topic &amp; source notes</label><textarea id="notes" maxlength="2500" rows="4" placeholder="Add key facts, a technical idea or a source excerpt. Include a link if you want it in the post."></textarea><small>Paste the facts here. AI does not open links.</small>'+
    button('write','Generate draft',Sparkles,'dark wide')+'</div><div class="line"><label for="body">Post text</label>'+button('ai','AI writer',WandSparkles,'quiet compact')+'</div>'+
    '<textarea id="body" maxlength="2900" rows="9" placeholder="What would you like to share?"></textarea><small id="length"></small>'+
    '<p class="note">'+(p?.state==='approved'?'Saving clears your approval. ':'')+'Check the preview and save before approving. Verify any AI-generated claims.</p>':
    '<p class="note">'+(active?(p.state==='approved'?'This version is approved. Withdraw approval to put it back in the queue.':'Review the exact text in the preview. Only an approved version can publish.'):'This version is read-only.')+'</p>'+
    (p.state==='claimed'?'<p>LinkedIn receipt unconfirmed. Check your profile before reposting.</p>':'')+
    button('copy','Copy post',Copy,'secondary compact'))+'</div>'+
    '<div class="preview"><div class="line"><span>LinkedIn preview</span>'+li+'</div><section class="social"><div class="socialhead">'+avatar+
    '<div><strong>Aditya Kumar</strong><small>Backend Developer</small><small>Just now · '+icon(Globe2,12)+'</small></div>'+icon(Ellipsis)+'</div><div id="text"></div></section></div></div>'+
    '<div class="panelbottom"><div id="feedback" role="alert"></div><div class="actions">'+
    (editable?button('cancel','Cancel',null,'secondary')+button('save','Save for review',Check,'primary'):
      active?button('reject','Reject',X,'danger')+button('edit','Edit',PenLine,'secondary')+button('rewrite','Regenerate',RefreshCw,'secondary')+
      (p.state==='approved'?button('withdraw','Withdraw approval',null,'dark'):button('approve',p.test?'Test approval':'Approve',Check,'primary')):button('close','Done',null,'secondary'))+'</div></div>';
  if(editable){
    const body=$('body');
    body.value=p?.body||'';
    const preview=()=>{
      $('text').textContent=body.value||'Your post will appear here.';
      $('length').textContent=body.value.length+' / 2900 characters';
    };
    preview();
    body.oninput=()=>{dirty=true;preview()};
    $('notes').oninput=()=>{dirty=true};
    if($('day'))$('day').onchange=e=>selectedDate=e.target.value;
    if(writer&&p)$('notes').value=p.body.slice(0,2500);
  } else $('text').textContent=p.body;
  if(!panel.open)panel.showModal();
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
  if(key==='reject'&&!confirm('Reject this post? This decision is final for this slot.'))return;
  if(key==='write'&&$('notes').value.trim().length<15){$('feedback').textContent='Add at least 15 characters of source notes.';return}
  if(key==='write'&&$('body').value.trim()&&!confirm(p?.state==='approved'?'Withdraw approval now and generate a new draft? You will need to approve again even if generation fails.':'Replace the editor text with a new draft? The saved version will stay unchanged until you save.'))return;
  if(key==='approve'&&!p.test&&!confirm('Approve this exact text for '+dateString(p.day)+' at 9 AM IST?'))return;
  waiting=true;
  const buttons=panel.querySelectorAll('button,textarea,select');
  buttons.forEach(b=>b.disabled=true);
  $('feedback').textContent=key==='write'?'Drafting…':'Saving…';
  try{
    if(key==='write'){
      if(p?.state==='approved'){
        const {row}=await api('withdraw',{id:p.id,version:p.version});
        Object.assign(p,row);
        posts=posts.map(item=>item.id===p.id?p:item);
        panel.querySelector('.chip').outerHTML=chip(p);
        panel.querySelector('.formside h3 + p').textContent=p.test?'Test only · Cannot publish':'9:00 AM IST · Version '+p.version;
        panel.querySelector('.note').textContent='Approval withdrawn. Review and approve again before publishing.';
        render();
      }
      const result=await api('generate',{notes:$('notes').value,topic:topic(selectedDate)});
      $('body').value=result.body;$('body').oninput();
      $('feedback').textContent='Draft ready. Check all facts before saving.';
      $('body').scrollIntoView({block:'nearest'});return;
    }
    const body=$('body')?.value;
    const result=await api(key==='save'?(p?'edit':'create'):key,{id:p?.id,version:p?.version,day:selectedDate,body});
    dirty=false;
    const row=result.row;
    posts=[row,...posts.filter(a=>a.id!==row.id)].sort((a,b)=>b.day.localeCompare(a.day));
    if(!p)month=row.day.slice(0,7)+'-01';
    render();
    if(key==='save')openPost(row);
    else panel.close();
    notify(({save:'Draft saved. Approval required.',approve:row.test?'Practice approval recorded.':'Post approved for 9 AM IST.',reject:'Post rejected.',withdraw:'Approval withdrawn.'})[key]);
  }catch(e){if(panel.open)$('feedback').textContent=e.message;else notify(e.message)}
  finally{waiting=false;buttons.forEach(b=>b.disabled=false)}
}
document.addEventListener('click',async e=>{
  const target=e.target.closest('[data-do]');
  if(!target||waiting)return;
  const [action,arg]=target.dataset.do.split(':');
  const p=editingPost;
  try{
    if(action==='back')login();
    if(action==='menu')document.querySelector('.shell').classList.toggle('showmenu');
    if(action==='logout'){await api('logout',{});posts=[];editingPost=null;panel.replaceChildren();login()}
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
    if(action==='ai'){$('ai').hidden=!$('ai').hidden;if(!$('ai').hidden)$('notes').focus()}
    if(['write','save','approve','reject','withdraw'].includes(action))await modify(action);
    if(action==='copy'){await navigator.clipboard.writeText(p.body);$('feedback').textContent='Copied'}
  }catch(err){notify(err.message)}
});
const refresh=()=>{if(session&&!panel.open&&!document.hidden&&!$('search')?.value)load().catch(e=>{if(session)notify(e.message)})};
document.addEventListener('visibilitychange',refresh);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
setInterval(refresh,60000);
load().catch(e=>{if(!$('login'))login(false,e.message)});
