import {typeName,typeHint,typeOptions} from './post-types.js';
import {openSchedule} from './schedule-ui.js';
import {defaults} from './plan.js';
import {drawVisual,snapshot} from './visual.js';
import {readStory} from './story.js';
import {composeMarkup,setupComposer} from './member-composer.js';
import {firstAvailableDay,nextMonth} from './member-dates.js';
import {ChevronLeft,ChevronRight,LogOut,Plus,CalendarDays,ArrowRight,Sparkles,Trash2,X,Globe,Check,Copy,LockKeyhole,Send,Layers3,ClipboardCheck,CalendarClock,CheckCheck,Archive,FlaskConical,Menu,Clock3,PenLine} from 'lucide';

const $=id=>document.getElementById(id);
const app=$('app'), panel=$('panel'), notice=$('notice');
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const icon=parts=>'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+parts.map(([name,a])=>'<'+name+' '+Object.entries(a).map(([k,v])=>k+'="'+v+'"').join(' ')+'/>').join('')+'</svg>';
const logo='<a class="brand" href="/beta"><img src="/mark.svg" width="30" alt="">Studio</a>';
const btn=(id,label,glyph,cls='')=>'<button id="'+id+'" class="'+cls+'">'+(glyph?icon(glyph):'')+label+'</button>';
const pretty=(day,format={weekday:'short',day:'numeric',month:'short'})=>new Date(day+'T12:00:00').toLocaleDateString('en-GB',format);
const dateKey=date=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
const today=dateKey(new Date()),initials=()=>esc(user.split(/\s+/).slice(0,2).map(v=>v.charAt(0)).join('').toUpperCase());
let month=today.slice(0,7),user='',tag='',posts=[],defaultType='custom',busy=false,timer;
let memberView='calendar',listPage=0,listRequest=0,memberPlan;
let emailReady=false,connected=false,ai={status:'approved'};
const publicStudio=app.dataset.public==='true';
const route=location.pathname, incoming=new URLSearchParams(location.hash.slice(1)).get('invite')||'';
const message=new URLSearchParams(location.search).get('notice');
const inviteKey='studio-pending-invitation';
// Keep the invitation through refreshes and failed OAuth attempts in this tab.
if(/^[a-f0-9]{64}$/.test(incoming))sessionStorage.setItem(inviteKey,incoming);
if(message==='invite')sessionStorage.removeItem(inviteKey);
const invite=/^[a-f0-9]{64}$/.test(incoming)?incoming:(sessionStorage.getItem(inviteKey)||'');
history.replaceState(null,'',route);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
function note(text){
  clearTimeout(timer);
  if(panel.open&&$('feedback')){$('feedback').textContent=text;return}
  notice.hidden=false;notice.textContent=text;timer=setTimeout(()=>notice.hidden=true,5500);
}
async function call(action,data={}){
  const r=await fetch('/beta/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,tag})});
  const result=await r.json();
  if(!__OWNER_TOOLS__&&r.status===401&&tag){
    tag='';user='';posts=[];panel.close();document.querySelector('.planner')?.close();panel.replaceChildren();login();
    throw Error('Your session has ended. Sign in again to continue.');
  }
  if(!r.ok)throw Object.assign(Error(result.error||'Please try again.'),{status:r.status});
  return result;
}
function listen(id,fn){
  $(id).onclick=async e=>{
    if(busy)return;
    const button=e.currentTarget;
    busy=true;button.disabled=true;
    try{await fn()}catch(err){note(err.message)}finally{busy=false;button.disabled=false}
  };
}
function shell(content,tools=''){
  app.innerHTML='<header><div>'+logo+'<nav>'+tools+'</nav></div></header>'+content;
}
const memberViews={
  calendar:['Calendar',CalendarDays],queue:['Review queue',ClipboardCheck],
  scheduled:['Scheduled',CalendarClock],published:['Published',CheckCheck],
  all:['All posts',Archive],tests:['Test drafts',FlaskConical]
};
function memberFrame(content,view){
  memberView=view;
  const nav=key=>{
    const [label,glyph]=memberViews[key];
    return '<button type="button" data-view="'+key+'" class="member-nav '+(view===key?'active':'')+'" '+(view===key?'aria-current="page"':'')+'>'+icon(glyph)+label+'</button>';
  };
  app.innerHTML='<div class="member-shell"><aside class="member-sidebar"><div class="member-links">'+
    '<a class="member-brand" href="/beta"><img src="/mark.svg" width="32" alt="">Studio</a>'+
    '<div class="member-channel"><span class="member-li">in</span><span>LinkedIn<small>Personal profile</small></span></div>'+
    '<h4>Workspace</h4><nav aria-label="Workspace">'+['calendar','queue','scheduled','published','all'].map(nav).join('')+'</nav>'+
    '<h4>Tools</h4><nav aria-label="Tools"><button type="button" data-tool="write" class="member-nav">'+icon(Sparkles)+'AI writer</button>'+(publicStudio?'<button type="button" data-tool="resume" class="member-nav">'+icon(ClipboardCheck)+'Resume review</button>':'')+nav('tests')+
    '<button type="button" data-tool="schedule" class="member-nav">'+icon(CalendarClock)+'Scheduler</button></nav></div>'+
    '<button class="member-profile" id="account"><b class="avatar">'+initials()+'</b><span>'+esc(user)+'<small>Member</small></span>'+icon(LogOut)+'</button></aside>'+
    '<button class="member-shade" aria-label="Close navigation"></button><main class="member-main">'+
    '<div class="member-crumb"><button class="member-menu" aria-label="Open navigation">'+icon(Menu)+'</button><span>Studio</span>'+icon(ChevronRight)+
    '<strong>'+memberViews[view][0]+'</strong><small>'+icon(Clock3)+' IST</small></div>'+content+'</main></div>';
  const frame=app.querySelector('.member-shell');
  app.querySelector('.member-menu').onclick=()=>frame.classList.toggle('menu-open');
  app.querySelector('.member-shade').onclick=()=>frame.classList.remove('menu-open');
  $('account').onclick=account;
  for(const b of app.querySelectorAll('[data-view]'))b.onclick=()=>{
    if(b.dataset.view!==memberView){listPage=0;showMemberView(b.dataset.view).catch(err=>note(err.message))}
    else frame.classList.remove('menu-open');
  };
  for(const b of app.querySelectorAll('[data-tool]'))b.onclick=()=>{
    frame.classList.remove('menu-open');
    if(b.dataset.tool==='resume')openResume();
    else if(b.dataset.tool==='schedule')openMemberSchedule();
    else {startMemberWriter().catch(err=>note(err.message))}
  };
}
async function startMemberWriter(){
  if(publicStudio&&ai.status!=='approved'){AIRequest();return}
  await startMemberPost(today.slice(0,7),true);
}
async function startMemberPost(startMonth,writer=false,custom=false){
  let target=startMonth;
  for(let i=0;i<12;i++,target=nextMonth(target)){
    const {posts:existing}=await call('calendar',{month:target});
    const day=firstAvailableDay(target,today,existing);
    if(day){edit(day,writer,null,custom);return}
  }
  note('Choose an available date on the calendar to write a draft.');
}
function openMemberSchedule(){
  if(publicStudio&&ai.status!=='approved'&&memberPlan?.paused){AIRequest();return}
  openSchedule(memberPlan,false,async next=>{
    await call('schedule',{plan:next});
    note(next.paused?'Scheduler paused':'Schedule saved');
    if(memberView==='calendar')calendar().catch(err=>note(err.message));
  });
}
const privacyLink='<a href="/beta/privacy" target="_blank" rel="noopener">Privacy and terms</a>';
function privacy(){
  shell('<article class="paper narrow"><span class="eyebrow">MEMBER STUDIO</span><h1>Privacy and terms</h1>'+
    '<p>Aditya Kumar operates this private beta. By connecting, you agree to use it only for your own LinkedIn profile and content you have the right to share.</p>'+
    '<h2>When you sign in</h2><p>LinkedIn provides your member ID, display name and posting authorization on each sign-in. Studio uses your ID to keep your workspace separate. Your session lasts up to 12 hours. Studio encrypts the LinkedIn publishing token until it expires or you disconnect your workspace. Signing out ends your session. Expired tokens and codes are cleared hourly.</p>'+
    '<h2>Member directory</h2><p>To manage beta access, the owner can see your LinkedIn display name, join date, last sign-in, last Studio activity, session status and number of confirmed posts. Your name is stored separately in encrypted form and refreshed at sign-in. The directory retains the latest activity time and does not show your post text or tokens. Delete your workspace to remove this information.</p>'+
    '<h2>What stays in Studio</h2><p>Cloudflare hosts Studio and stores your membership, a keyed hash of your verified sign-in email, consent date, calendar text, post types, image choices and publishing status until you delete your account or the owner removes your membership. The owner can revoke access and end all sessions while keeping your workspace for later restoration. Approved members can use Workers AI to analyze extracted resume text and generate draft posts. We remove common contact details before a resume review. The original file is processed locally and is not stored by Studio. AI writing sends your post type, source notes and optional perspective to Workers AI. If it is unavailable, Studio may send those details to Groq to complete the request. The scheduler may also send your preferences, notes and recent openings to these providers to prepare private drafts even when signed out. Pause in Scheduler to stop future runs.</p>'+
    '<h2>When you publish</h2><p>Review and explicitly choose Schedule post or Publish now to share the selected text and graphic. Scheduled posts use your connected LinkedIn account at the time you choose. Saving a draft alone never publishes it.</p>'+
    '<h2>Leave the beta</h2><p>Choose Account → Delete workspace to remove your Studio data and sessions. You can also revoke access in LinkedIn settings. Deleting Studio data leaves posts already on LinkedIn in place. For access or deletion requests, contact <a href="mailto:contact@adityakr1108.tech">contact@adityakr1108.tech</a>.</p></article>');
}
function authFrame(content){
  app.innerHTML='<div class="member-auth"><section class="auth-story" aria-label="About Studio">'+
    '<div class="auth-brand"><img src="/mark.svg" width="36" height="36" alt=""><strong>Studio<span>.</span></strong><small>Private beta</small></div>'+
    '<div class="auth-story-body"><div class="auth-kicker"><i></i> PUBLISHING WORKSPACE</div>'+
    '<h2>Plan with clarity.<br>Publish with confidence<span>.</span></h2>'+
    '<p>Your space to write, review and manage LinkedIn posts.</p>'+
    '<div class="auth-art" aria-hidden="true"><div class="art-grid"></div>'+
    '<div class="art-card art-draft"><div class="art-icon">'+icon(PenLine)+'</div><div><small>01 / WRITE</small><strong>Draft your post</strong></div></div>'+
    '<div class="art-card art-review"><div class="art-icon">'+icon(ClipboardCheck)+'</div><div><small>02 / REVIEW</small><strong>Check your preview</strong></div></div>'+
    '<div class="art-card art-publish"><div class="art-icon">'+icon(Send)+'</div><div><small>03 / SHARE</small><strong>Publish when ready</strong></div></div></div></div>'+
    '<div class="auth-story-footer">STUDIO WORKSPACE <span>·</span> PRIVATE ACCESS</div></section>'+
    '<section class="auth-entry"><div class="auth-entry-top"><span>'+icon(LockKeyhole)+' Secure workspace</span></div>'+
    '<div class="auth-form-wrap">'+content+'</div><div class="auth-footer">'+privacyLink+'</div></section></div>';
}
function authSubmit(id,fn){
  const form=$(id);
  form.onsubmit=async e=>{
    e.preventDefault();
    if(busy)return;
    const button=form.querySelector('[type=submit]'),feedback=$('authFeedback');
    busy=true;button.disabled=true;feedback.textContent='';
    try{await fn()}catch(err){if(feedback.isConnected)feedback.textContent=err.message;else note(err.message)}
    finally{busy=false;button.disabled=false}
  };
}
const authError='<div id="authFeedback" class="auth-feedback" role="alert"></div>';
function login(){
  const hint={linked:'This LinkedIn account is already connected to another workspace. Sign in to that workspace or use a different LinkedIn account.',revoked:'Your Studio access has been revoked. Contact the owner to request access again.',invite:'Your invitation is missing, expired or already used. Ask the owner for a fresh private link.',token:'LinkedIn could not exchange the sign-in code. Try again.',permissions:'LinkedIn did not grant the required posting permission.',identity:'LinkedIn could not provide your profile identity.',failed:'Studio could not complete sign-in. Please try again.',expired:'Sign-in expired or was cancelled. Please try again.'}[message];
  if(invite||message){linkedinLogin(hint);return}
  emailLogin('',publicStudio&&route==='/signup');
}
function linkedinLogin(hint=''){
  authFrame('<div class="auth-overline">'+icon(LockKeyhole)+(invite?' PRIVATE INVITATION':' LINKEDIN CONNECTION')+'</div>'+
    '<h1>'+(invite?'Join Studio':'Connect with LinkedIn')+'<span>.</span></h1>'+
    '<p class="auth-lead">'+(invite?'Your invitation is ready. Connect your LinkedIn profile to create your personal workspace.':(publicStudio?'Create an account or sign in with LinkedIn.':'Use the LinkedIn account connected to your Studio workspace.'))+'</p>'+
    '<form id="linkedinForm" class="auth-form"><div class="auth-disclosure">Studio uses your LinkedIn ID and posting permission. The owner can manage access and see your display name, sign-in and activity dates, session status and published post count.</div>'+
    '<label class="agree"><input id="consent" type="checkbox" required><span>I agree to the '+privacyLink+' and authorize Studio to use my LinkedIn account.</span></label>'+
    (hint?'<p class="auth-feedback" role="alert">'+esc(hint)+'</p>':'')+
    '<button type="submit" class="auth-primary">'+icon(ArrowRight)+' Continue with LinkedIn</button>'+authError+'</form>'+
    (!invite?'<button id="emailPath" class="auth-link">Sign in with email code '+icon(ArrowRight)+'</button>':'<p class="auth-help">This invitation can be used once.</p>'));
  if($('emailPath'))$('emailPath').onclick=()=>emailLogin('',publicStudio&&route==='/signup');
  authSubmit('linkedinForm',async()=>{
    const result=await call('start',{invite,consent:true,notice:'directory-v1'});location.assign(result.url);
  });
}
function emailLogin(email='',signup=false){
  authFrame('<div class="auth-overline">'+icon(LockKeyhole)+' MEMBER SIGN-IN</div>'+
    '<h1>'+(email?'Check your inbox':signup?'Create an account':'Welcome to Studio')+'<span>.</span></h1>'+
    '<p class="auth-lead">'+(email?'If this email is registered, a verification code has been sent. Enter it below to continue.':'Sign in to your personal workspace with a secure email code.')+'</p>'+
    '<form id="emailForm" class="auth-form">'+(email?
      '<label for="emailCode">Verification code</label><input id="emailCode" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{8}" maxlength="8" placeholder="00000000" required><small>Codes expire after 10 minutes.</small>':
      '<label for="emailAddress">Email address</label><input id="emailAddress" type="email" autocomplete="email" placeholder="you@example.com" required><small>Use your email to get a verification code.</small>'+
      (signup?'<label>Full name<input id="signupName" autocomplete="name" required maxlength="90"></label><label>Mobile number<input id="signupMobile" type="tel" autocomplete="tel" required maxlength="24"></label><label>Current role<input id="signupRole" autocomplete="organization-title" required maxlength="90"></label><label class="agree"><input id="signupConsent" type="checkbox" required><span>I agree to the '+privacyLink+'</span></label>':''))+
    '<button type="submit" class="auth-primary">'+icon(ArrowRight)+(email?' Sign in':' Send sign-in code')+'</button>'+authError+'</form>'+
    (email?'<button id="changeEmail" class="auth-link">'+icon(ChevronLeft)+' Use a different email</button>':
      '<div class="auth-divider"><span>or</span></div><button id="linkedinPath" class="auth-secondary"><b class="member-li">in</b> Continue with LinkedIn</button>'+
      (publicStudio?'<a class="auth-link" href="'+(signup?'/login':'/signup')+'">'+(signup?'Already a member? Sign in':'New to Studio? Create an account')+'</a>':'<p class="auth-help">New to Studio? Open the private invitation sent by the owner.</p>')));
  if($('changeEmail'))$('changeEmail').onclick=()=>emailLogin('',signup);
  if($('linkedinPath'))$('linkedinPath').onclick=()=>linkedinLogin();
  authSubmit('emailForm',async()=>{
    if(email){await call('email-verify',{code:$('emailCode').value.trim()});location.replace('/beta')}
    else{
      const details=signup?{signup:{name:$('signupName').value,mobile:$('signupMobile').value,role:$('signupRole').value},consent:$('signupConsent').checked}:{};
      await call('email-request',{email:$('emailAddress').value.trim(),...details});emailLogin('sent',signup);
    }
  });
}
function invitations(){
  shell('<article class="paper narrow"><span class="eyebrow">OWNER TOOLS</span><h1>Invite a member<span>.</span></h1>'+
    '<p>Each link admits one LinkedIn account and expires in 24 hours. Share it privately with its intended recipient.</p>'+
    btn('issue','Create invitation',Plus,'primary')+'<div id="link" hidden><label>Private invitation<input id="url" readonly></label>'+btn('copy','Copy link',Copy)+'</div></article>','<a href="/beta/members">Members</a> · <a href="/admin">Workspace</a>');
  listen('issue',async()=>{const result=await call('invite');$('link').hidden=false;$('url').value=result.url});
  listen('copy',async()=>{await navigator.clipboard.writeText($('url').value);note('Invitation copied')});
}
const status={draft:'Draft',published:'Published',unconfirmed:'Check LinkedIn',sending:'Sending'};
const postStatus=p=>p.schedule_error?'Needs attention':p.scheduled_at?'Scheduled':status[p.status]||p.status;
async function calendar(target=month){
  const result=await call('calendar',{month:target});
  sessionStorage.removeItem(inviteKey);
  if(tag&&tag!==result.tag){location.reload();return}
  const plan=result.plan||defaults(false);
  emailReady=!!result.emailReady;connected=!!result.connected;ai=result.ai||{status:'approved'};
  memberPlan=plan;
  ({tag,posts,name:user,defaultType='custom'}=result);month=target;
  const start=new Date(month+'-01T12:00:00');
  start.setDate(1-(start.getDay()+6)%7);
  let cells=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(s=>'<strong>'+s+'</strong>').join('');
  for(let i=0;i<35||i%7!==0||start.getMonth()+1===Number(month.slice(-2));i++){
    const day=dateKey(start),post=posts.find(p=>p.day===day);
    const rule=!plan.paused&&Date.parse(day+'T'+String(plan.hour).padStart(2,'0')+':00:00+05:30')>Date.now()&&plan.days[start.getDay()];
    cells+=day.startsWith(month)?'<button data-day="'+day+'" aria-label="'+esc(pretty(day)+' '+(post?.body||'New draft'))+'" class="'+(day===today?'today':'')+'"><b>'+start.getDate()+'</b>'+
      (post?'<span class="'+post.status+'"><em>'+postStatus(post)+'</em>'+esc(post.body.split('\n')[0])+'</span>':rule?'<span class="planned"><em>Planned</em>'+typeName(rule.topic)+'</span>':'')+'</button>':'<i></i>';
    start.setDate(start.getDate()+1);
  }
  const list=posts.map(p=>'<button class="row" data-day="'+p.day+'"><small>'+pretty(p.day)+' · '+typeName(p.topic)+' · '+postStatus(p)+'</small><strong>'+esc(p.body.split('\n')[0])+'</strong></button>').join('');
  memberFrame('<section class="wrap member-calendar">'+(!emailReady?'<div class="member-email-prompt"><span>Set up email sign-in to return with a one-time code.</span>'+btn('setupEmail','Set up email',ArrowRight)+'</div>':'')+
    '<div class="bar"><div><div class="cal-eyebrow">'+icon(CalendarDays)+' MEMBER WORKSPACE</div><h1>My calendar<span>.</span></h1><p>Plan, review and publish your LinkedIn posts.</p></div>'+
    '<div class="plan-actions">'+btn('planner',plan.paused?'Scheduler · Off':'Scheduler',CalendarDays)+btn('custom','Custom post',PenLine)+btn('create','New post',Plus,'primary')+'</div>'+'</div><div class="layout"><section class="paper"><div class="toolbar"><h2>'+pretty(month+'-01',{month:'long',year:'numeric'})+'</h2><nav>'+
    btn('today','Today')+'<button id="prev" aria-label="Previous month">'+icon(ChevronLeft)+'</button><button id="next" aria-label="Next month">'+icon(ChevronRight)+'</button></nav></div>'+
    '<div class="grid">'+cells+'</div><div class="cal-legend"><span><i></i> Planned</span><span><i></i> Draft</span><span><i></i> Published</span></div></section><section class="paper agenda"><div class="agenda-head"><div class="cal-eyebrow">'+icon(Layers3)+' MONTHLY AGENDA</div><h2>This month <small>'+posts.length+'</small></h2></div>'+
    (list||'<div class="empty">'+icon(CalendarDays)+'<strong>No posts planned yet</strong><p>Choose a date on the calendar or create your first draft.</p></div>')+'</section></div></section>','calendar');
  const move=delta=>{const d=new Date(month+'-01T12:00:00');d.setMonth(d.getMonth()+delta);return calendar(dateKey(d).slice(0,7))};
  listen('prev',()=>move(-1));listen('next',()=>move(1));listen('today',()=>calendar(today.slice(0,7)));
  listen('planner',()=>openSchedule(plan,false,async next=>{
    await call('schedule',{plan:next});
    note(next.paused?'Scheduler paused':'Schedule saved');
    calendar().catch(err=>note(err.message));
  }));
  listen('create',()=>startMemberPost(month));
  listen('custom',()=>startMemberPost(month,false,true));
  if($('setupEmail'))listen('setupEmail',()=>emailSetup());
  for(const b of document.querySelectorAll('[data-day]'))b.onclick=()=>{if(!busy)edit(b.dataset.day,false,posts.find(p=>p.day===b.dataset.day)||null)};
}
async function showMemberView(view,page=0){
  const request=++listRequest;
  if(view==='calendar'){await calendar();return}
  if(view==='tests'){practice();return}
  const result=await call('posts',{view,page});
  if(request!==listRequest)return;
  posts=result.posts;listPage=page;
  const descriptions={
    queue:'Your saved drafts, ready for review and approval.',
    scheduled:'Review upcoming drafts and posts approved for a publishing time.',
    published:'Posts confirmed on your LinkedIn profile.',
    all:'Your saved drafts and publishing history.'
  };
  const rows=posts.map(p=>'<button type="button" class="member-post" data-id="'+esc(p.id)+'"><span><small>'+pretty(p.day)+' · '+typeName(p.topic)+'</small><strong>'+esc(p.body.split('\n')[0])+'</strong></span><em class="member-status '+p.status+'">'+postStatus(p)+'</em>'+icon(ChevronRight)+'</button>').join('');
  memberFrame('<section class="member-content"><div class="bar"><div><div class="cal-eyebrow">'+icon(memberViews[view][1])+' WORKSPACE</div><h1>'+memberViews[view][0]+'<span>.</span></h1><p>'+descriptions[view]+'</p></div>'+btn('create','New post',Plus,'primary')+'</div>'+
    '<section class="paper member-list"><div class="member-list-head"><h2>Posts</h2><small>'+posts.length+' on this page</small></div>'+
    (rows||'<div class="empty">'+icon(memberViews[view][1])+'<strong>No posts here yet</strong><p>Create a draft to get started.</p></div>')+'</section>'+
    (page||result.more?'<div class="member-pages"><button id="older" '+(!page?'disabled':'')+'>Previous</button><small>Page '+(page+1)+'</small><button id="newer" '+(!result.more?'disabled':'')+'>Next</button></div>':'')+'</section>',view);
  listen('create',()=>startMemberPost(today.slice(0,7)));
  for(const b of app.querySelectorAll('[data-id]'))b.onclick=()=>{const p=posts.find(p=>p.id===b.dataset.id);if(p)edit(p.day,false,p)};
  if($('older')){listen('older',()=>showMemberView(view,page-1));listen('newer',()=>showMemberView(view,page+1))}
}
let practiceDrafts=[];
function practice(){
  memberFrame('<section class="member-content"><div class="bar"><div><div class="cal-eyebrow">'+icon(FlaskConical)+' TOOLS</div><h1>Test drafts<span>.</span></h1><p>Try ideas privately in this tab. Practice drafts cannot be published and disappear on refresh.</p></div>'+btn('practiceNew','New test draft',Plus,'primary')+'</div>'+
    '<section class="paper member-list"><div class="member-list-head"><h2>Practice workspace</h2><small>'+practiceDrafts.length+' drafts</small></div>'+
    (practiceDrafts.map((p,i)=>'<button class="member-post" data-practice="'+i+'"><strong>'+esc(p.split('\n')[0])+'</strong>'+icon(ChevronRight)+'</button>').join('')||
    '<div class="empty">'+icon(FlaskConical)+'<strong>No test drafts yet</strong><p>Use this space to experiment with your writing.</p></div>')+'</section></section>','tests');
  listen('practiceNew',()=>practiceEdit());
  for(const b of app.querySelectorAll('[data-practice]'))b.onclick=()=>practiceEdit(Number(b.dataset.practice));
}
function practiceEdit(index){
  modal('Test draft','<p>Practice stays in this tab and cannot be published.</p><label>Post text<textarea id="practiceText" rows="8" maxlength="2900"></textarea></label><footer>'+
    (index!==undefined?btn('practiceDelete','Delete',Trash2,'danger'):'')+btn('practiceSave','Save test draft',Check,'primary')+'</footer>');
  $('practiceText').value=practiceDrafts[index]||'';
  listen('practiceSave',()=>{
    const body=$('practiceText').value.trim();
    if(!body){$('feedback').textContent='Enter some text first.';return}
    if(index===undefined)practiceDrafts.unshift(body);else practiceDrafts[index]=body;
    panel.close();practice();note('Test draft saved in this tab');
  });
  if(index!==undefined)listen('practiceDelete',()=>{practiceDrafts.splice(index,1);panel.close();practice()});
}
function modal(title,body){
  panel.className='';
  panel.innerHTML='<div class="toolbar"><h2>'+title+'</h2><button aria-label="Close" id="close">'+icon(X)+'</button></div>'+body+'<div id="feedback" role="alert"></div>';
  if(!panel.open)panel.showModal();
  $('close').onclick=()=>{if(!busy)panel.close()};
  panel.oncancel=e=>{if(busy)e.preventDefault()};
}
function account(){
  modal('Account','<h2>'+esc(user)+'</h2><p>LinkedIn personal profile · '+privacyLink+'</p>'+
    '<p>'+(emailReady?'Email sign-in is enabled.':'Verify an email to sign in with a code next time.')+'</p>'+
    btn('setupEmail',emailReady?'Change sign-in email':'Set up email sign-in',ArrowRight)+'<hr><p>'+(connected?'LinkedIn is connected for publishing.':'Reconnect LinkedIn to publish.')+'</p>'+
    btn('reconnect',connected?'Reconnect LinkedIn':'Connect LinkedIn',ArrowRight)+'<hr>'+btn('out','Sign out',LogOut)+'<hr><p>Deleting this workspace removes all drafts, calendar entries and sign-ins. Posts on LinkedIn stay public. You will need another invitation to rejoin.</p>'+btn('delete','Delete workspace',Trash2,'danger'));
  listen('setupEmail',emailSetup);
  listen('reconnect',async()=>{
    const result=await call('start',{consent:true,notice:'directory-v1',connect:publicStudio});location.assign(result.url);
  });
  listen('out',async()=>{await call('logout');location.replace('/login')});
  listen('delete',async()=>{if(confirm('Permanently delete your Studio workspace and all saved posts?')){await call('disconnect',{confirm:true});location.replace('/login')}});
}
function emailSetup(){
  modal('Set up email sign-in','<p>Verify an email address to sign in to this workspace with a one-time code.</p>'+
    '<label>Email address<input id="bindEmail" type="email" autocomplete="email" placeholder="you@example.com"></label>'+
    '<footer>'+btn('sendBind','Send verification code',ArrowRight,'primary')+'</footer>');
  listen('sendBind',async()=>{
    await call('email-bind-request',{email:$('bindEmail').value.trim()});
    modal('Verify email','<p>Enter the 8-digit code sent to your email.</p><label>Verification code<input id="bindCode" inputmode="numeric" autocomplete="one-time-code" maxlength="8"></label>'+
      '<footer>'+btn('confirmBind','Verify email',Check,'primary')+'</footer>');
    listen('confirmBind',async()=>{
      await call('email-bind-verify',{code:$('bindCode').value.trim()});
      emailReady=true;panel.close();await calendar();note('Email sign-in enabled');
    });
  });
}
function edit(day,writer=false,row=null,custom=false){
  if(row?.scheduled_at&&!row.schedule_error&&row.status==='draft'){reviewPost(row);return}
  if(row&&row.status!=='draft'){
    modal(status[row.status],'<p>'+pretty(day)+' · '+typeName(row.topic)+'</p><div class="copy">'+esc(row.body)+'</div>'+
      (row.status!=='published'?'<p>Check your LinkedIn profile before making another post.</p>':''));
    return;
  }
  modal(row?'Edit draft':'New post',composeMarkup(row,day,user,initials(),writer)+
    '<footer class="member-compose-footer">'+(row?btn('remove','Delete',Trash2,'danger'):'')+
    btn('save','Save draft',Check)+btn('review','Review post',ArrowRight,'primary')+'</footer>');
  panel.classList.add('member-composer');
  if(row?.schedule_error)$('feedback').textContent=row.schedule_error;
  let visualPlan=readStory(row?.visual_plan);
  panel.querySelector('.member-compose-footer').prepend($('feedback'));
  $('mode').value=row?.mode||'auto';
  $('kind').value=row?.topic||(custom?'custom':defaultType);
  function draw(){
    const news=$('kind').value==='news';
    $('researchOption').hidden=!news;
    $('notes').placeholder=news&&$('research').checked?'Optional topic, e.g. Kubernetes or databases':'';
    if(!news||!$('research').checked)$('notes').placeholder=typeHint($('kind').value);
    const value=$('body').value.trim(),mode=$('mode').value;
    $('copy').textContent=value||'Your preview will appear here.';
    const image=$('image');image.hidden=!value||mode==='none';
    if(!image.hidden)drawVisual(image,value,$('kind').value,mode,user,visualPlan);
  }
  $('mode').onchange=draw;$('kind').onchange=draw;$('research').onchange=draw;setupComposer(panel,draw);
  $('body').addEventListener('input',()=>{visualPlan=null;draw()});
  $('kind').addEventListener('change',()=>{visualPlan=null;draw()});
  listen('write',async()=>{
    if(publicStudio&&ai.status!=='approved'){note('Save your draft, then open AI writer from the sidebar to request access.');return}
    if($('body').value&&!confirm('Replace the editor text with a new draft?'))return;
    $('feedback').textContent='Writing…';
    const topic=$('kind').value,notes=$('notes').value,perspective=$('perspective').value,original=$('body').value;
    const research=topic==='news'&&$('research').checked;
    if(research)$('feedback').textContent='Finding a recent announcement and writing…';
    const result=await call('write',{notes,perspective,topic,research,style:$('writingStyle').value});
    if(topic!==$('kind').value||notes!==$('notes').value||perspective!==$('perspective').value||original!==$('body').value){note('Your inputs changed. Generate a fresh draft.');return}
    $('body').value=result.body;$('body').dispatchEvent(new Event('input'));visualPlan=readStory(result.visual);draw();$('feedback').textContent='Draft ready.';
  });
  if(row)listen('remove',async()=>{
    if(!confirm('Delete this draft?'))return;
    await call('remove',{id:row.id,version:row.version});panel.close();await calendar();
  });
  async function save(review){
    const {row:saved}=await call('save',{topic:$('kind').value,id:row?.id,version:row?.version,day:$('date').value,body:$('body').value,mode:$('mode').value,visualPlan});
    await calendar(saved.day.slice(0,7));
    if(review)reviewPost(saved);else{panel.close();note('Draft saved')}
  }
  listen('save',()=>save(false));listen('review',()=>save(true));
}
function reviewPost(row){
  const time=row.scheduled_at?new Date(row.scheduled_at+19800000).toISOString().slice(11,16):'09:00';
  modal('Review post','<p>Review the public post for <strong>'+esc(user)+'</strong>. Choose when to share it.</p>'+
    '<section class="preview"><div class="copy">'+esc(row.body)+'</div><canvas id="final"></canvas></section>'+
    '<label>Publish time · '+pretty(row.day)+' · IST<input id="publishTime" type="time" value="'+time+'" required></label>'+
    '<p>Scheduling approves this exact text and graphic for the selected time. The recurring scheduler prepares drafts for review.</p><footer>'+btn('back','Edit draft')+
    (row.scheduled_at&&!row.schedule_error?btn('cancelScheduled','Cancel schedule'):'')+
    (connected?btn('publish','Publish now',Send)+btn('schedulePost',row.scheduled_at?'Update schedule':'Schedule post',CalendarClock,'primary'):btn('connectBeforePublishing','Connect LinkedIn to publish',ArrowRight,'primary'))+'</footer>');
  const image=$('final');
  if(row.mode==='none')image.hidden=true;else drawVisual(image,row.body,row.topic,row.mode,user,readStory(row.visual_plan));
  listen('back',()=>edit(row.day,false,{...row,scheduled_at:null}));
  if($('cancelScheduled'))listen('cancelScheduled',async()=>{
    await call('unschedule',{id:row.id,version:row.version});
    panel.close();await calendar();note('Schedule cancelled. Draft kept.');
  });
  if(!connected){listen('connectBeforePublishing',account);return}
  listen('schedulePost',async()=>{
    if(!$('publishTime').reportValidity())return;
    const selectedTime=$('publishTime').value,at=Date.parse(row.day+'T'+selectedTime+':00+05:30');
    if(!Number.isFinite(at)||at<=Date.now()){note('Choose a future time. Edit the draft to change its date.');return}
    if(!confirm('Schedule this exact post for '+pretty(row.day)+' at '+selectedTime+' IST?'))return;
    await call('schedule-post',{id:row.id,version:row.version,at,visual:snapshot(image,row.mode),confirm:true});
    panel.close();await calendar(row.day.slice(0,7));note('Post scheduled for '+selectedTime+' IST');
  });
  listen('publish',async()=>{
    const visual=snapshot(image,row.mode);
    let message='Published on LinkedIn';
    try{await call('publish',{id:row.id,version:row.version,visual,confirm:true})}
    catch(err){message=err.status?err.message:'Delivery unconfirmed. Check LinkedIn before trying again.'}
    panel.close();note(message);await calendar();
  });
}
function AIRequest(){
  modal('AI access','<p id="feedback">Your calendar and manual posting remain available.</p>'+
    (ai.status==='pending'?'<p>Your request is waiting for the owner.</p>':
     ai.status==='suspended'?'<p>Your AI access is suspended. Contact the Studio owner.</p>':
     '<label>How will you use AI in Studio?<textarea id="aiReason" rows="4" maxlength="500"></textarea></label>'+
     '<footer>'+btn('sendAIRequest','Request AI access',ArrowRight,'primary')+'</footer>'));
  if($('sendAIRequest'))listen('sendAIRequest',async()=>{
    ai=await call('ai-request',{reason:$('aiReason').value});
    AIRequest();
  });
}

function openResume(){
  if(ai.status!=='approved'){AIRequest();return}
  modal('Resume review','<p>Get a score and concrete fixes for your target role. A review uses <strong>3 AI units</strong>.</p>'+
    '<p>The original file stays in your browser. Studio sends extracted text to Workers AI after removing common contact details.</p>'+
    '<label>Resume<input id="resumeFile" type="file" accept=".pdf,.docx"></label>'+
    '<details><summary>Paste text instead</summary><label>Resume text<textarea id="resumeText" maxlength="9000" rows="5"></textarea></label></details>'+
    '<label>Target role (optional)<input id="resumeTarget" maxlength="100" placeholder="Use the current role on my resume"></label>'+
    '<label>Target seniority<select id="resumeLevel"><option value="">Infer from resume</option><option>Entry</option><option>Mid</option><option>Senior</option><option>Lead</option></select></label>'+
    '<p id="feedback" role="status"></p><footer>'+btn('careerFacts','Approved career facts',ClipboardCheck)+btn('runResume','Review resume',Sparkles,'primary')+'</footer>');
  listen('careerFacts',openCareerFacts);
  listen('runResume',async()=>{
    $('feedback').textContent='Reading your resume…';
    const file=$('resumeFile').files[0],pasted=$('resumeText').value.trim();
    const target=$('resumeTarget').value,level=$('resumeLevel').value;
    const text=file?await (await import('/resume-parser.js')).extractResume(file):pasted;
    if(text.length<120){note('Upload a resume or paste at least 120 characters.');return}
    $('feedback').textContent='Reviewing the resume…';
    const review=await call('resume-review',{text,target,level});
    showResume(review);
  });
}

function showResume(report){
  modal('Resume review','<section class="resume-score"><strong>'+esc(report.score)+'/100</strong><p>'+
    esc(report.targetRole)+' · '+esc(report.level)+'</p><small>Current role · '+esc(report.currentRole)+'</small></section>'+
    '<p>Resume quality '+esc(report.quality)+'/50 · Role fit '+esc(report.fit)+'/50</p>'+
    '<dl class="resume-breakdown">'+report.breakdown.map(r=>'<div><dt>'+esc(r.label)+'</dt><dd>'+esc(r.points)+'/'+esc(r.max)+'</dd></div>').join('')+'</dl>'+
    '<h2>What to improve</h2>'+report.findings.map(f=>'<section class="resume-finding"><h3>'+esc(f.heading)+'</h3>'+
      (f.quote?'<blockquote>'+esc(f.quote)+'</blockquote>':'')+'<p>'+esc(f.issue)+'</p><p><strong>Why it matters</strong> '+esc(f.why)+
      '</p><p><strong>How to fix it</strong> '+esc(f.fix)+'</p>'+
      (f.rewrite?'<p><strong>Suggested rewrite</strong> '+esc(f.rewrite)+'</p>':'')+'</section>').join('')+
    '<footer>'+btn('reviewAgain','Review another resume',ArrowRight)+btn('careerFacts','Approved career facts',ClipboardCheck,'primary')+'</footer>');
  listen('reviewAgain',openResume);listen('careerFacts',openCareerFacts);
}

async function openCareerFacts(){
  const {facts}=await call('career-facts');
  modal('Approved career facts','<p>Save a fact in wording you are comfortable sharing publicly. Then choose Approved career facts as a scheduler source.</p>'+
    facts.map((fact,i)=>'<div class="resume-finding"><p>'+esc(fact.body)+'</p>'+btn('removeFact'+i,'Remove',Trash2)+'</div>').join('')+
    '<label>Public-ready fact<textarea id="newFact" rows="4" maxlength="650"></textarea></label>'+
    '<label class="agree"><input id="factMilestone" type="checkbox"> This is a confirmed milestone I can announce</label>'+
    '<label class="agree"><input id="factApproved" type="checkbox"> Approve this wording for private post drafts</label>'+
    '<p id="feedback" role="status"></p><footer>'+btn('saveFact','Save fact',Check,'primary')+'</footer>');
  facts.forEach((fact,i)=>listen('removeFact'+i,async()=>{
    if(!confirm('Remove this fact from future drafts and unschedule any pending post that used it? Saved text stays in your drafts.'))return;
    await call('career-facts',{remove:fact.id});await openCareerFacts();
  }));
  listen('saveFact',async()=>{
    await call('career-facts',{body:$('newFact').value,milestone:$('factMilestone').checked,approved:$('factApproved').checked});
    await openCareerFacts();
  });
}

async function ownerAI(page=0){
  const {requests}=await call('ai-manage',{page});
  shell('<article class="paper wrap directory"><h1>AI access requests</h1><p>AI approval is separate from manual posting.</p>'+
    (requests.length?requests.map((r,i)=>'<section class="resume-finding"><h2>Member #'+esc(r.number)+' · '+esc(r.status)+'</h2><p>'+esc(r.reason)+'</p>'+
    '<label>Monthly allowance<input id="allowance'+i+'" type="number" min="1" max="500" value="'+esc(r.allowance||20)+'"></label>'+
    '<footer>'+btn('approveAI'+i,'Approve / update',Check,'primary')+btn('declineAI'+i,'Decline')+btn('suspendAI'+i,'Suspend')+'</footer></section>').join(''):'<p>No requests.</p>')+
    '<footer>'+btn('aiPrevious','Previous page',ChevronLeft)+btn('aiNext','Next page',ChevronRight)+'</footer></article>','<a href="/beta/members">Members</a>');
  $('aiPrevious').disabled=page===0;$('aiNext').disabled=requests.length<50;
  listen('aiPrevious',()=>ownerAI(page-1));listen('aiNext',()=>ownerAI(page+1));
  requests.forEach((r,i)=>{
    for(const [prefix,value] of [['approveAI','approved'],['declineAI','declined'],['suspendAI','suspended']]){
      listen(prefix+i,async()=>{
        await call('ai-manage',{member:r.member,status:value,updated:r.updated,allowance:value==='approved'?Number($('allowance'+i).value):0});
        await ownerAI(page);note('AI access updated');
      });
    }
  });
}

function manageMember(m,page,last,removing=false){
  const operation=removing?'remove':m.revokedAt?'restore':'revoke';
  const label={remove:'Remove member',restore:'Restore access',revoke:'Revoke access'}[operation];
  const explanation={
    revoke:'Revoking access signs the member out on every device and blocks sign-in, even with another invitation. Their drafts and calendar stay in Studio. You can restore access later.',
    restore:'This member can sign in again with LinkedIn and continue using their saved drafts. They won’t need another invitation.',
    remove:'This permanently deletes the member’s Studio account, drafts and publishing history. They’ll need a new invitation to return. Existing LinkedIn posts are unaffected.'
  };
  modal(removing?'Remove member?':'Manage access',
    '<div class="memberIdentity"><strong>'+esc(m.name)+'</strong><small>Member #'+m.number+' · '+(m.revokedAt?'Access revoked':m.signedIn?'Signed in':'Signed out')+'</small></div>'+
    '<p>'+explanation[operation]+'</p>'+
    (removing?'<label>Type REMOVE to confirm<input id="confirmRemoval" autocomplete="off" spellcheck="false"></label>':'')+
    '<footer class="accessActions">'+(removing?'':btn('removeMember','Remove member',Trash2,'danger'))+
    btn('cancelAccess','Cancel')+btn('confirmAccess',label,null,removing?'destructive':'primary')+'</footer>');
  listen('cancelAccess',()=>panel.close());
  if(removing){
    $('confirmAccess').disabled=true;
    $('confirmRemoval').oninput=()=>{$('confirmAccess').disabled=busy||$('confirmRemoval').value!=='REMOVE'};
    $('confirmRemoval').focus();
  }else listen('removeMember',()=>manageMember(m,page,last,true));
  listen('confirmAccess',async()=>{
    await call('access',{operation,number:m.number,ref:m.ref,confirm:true,confirmation:$('confirmRemoval')?.value});
    panel.close();panel.replaceChildren();
    await directory(removing&&last&&page?page-1:page);
    note(m.name+' · '+({remove:'Member removed',restore:'Access restored',revoke:'Access revoked'})[operation]);
  });
}
async function directory(page=0){
  const tools='<a href="/admin">Owner workspace</a>';
  let result;
  try{result=await call('members',{page})}
  catch(err){
    shell('<article class="paper narrow"><h1>Members<span>.</span></h1><p>'+esc(err.message)+'</p><p><a href="/admin/login">Open the owner workspace</a></p></article>',tools);
    return;
  }
  const {total,signedIn,invitations,revoked=0,members,size}=result;
  const time=value=>value?new Date(value).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}):'—';
  const stat=(title,n)=>'<section class="paper"><small>'+title+'</small><strong>'+n+'</strong></section>';
  const cell=(title,content)=>'<td data-label="'+title+'">'+content+'</td>';
  const rows=members.map(m=>'<tr><th scope="row"><strong>'+esc(m.name)+'</strong><small>Member #'+m.number+'</small></th>'+
    cell('Status','<span class="session '+(m.revokedAt?'revoked':m.signedIn?'live':'')+'">'+(m.revokedAt?'Revoked':m.signedIn?'Signed in':'Signed out')+'</span>')+
    cell('Joined',time(m.joined))+cell('Last sign-in',time(m.lastLogin))+cell('Last activity',time(m.lastSeen))+
    cell('Published',m.published)+cell('Access','<button class="manage" id="manage-'+m.number+'" aria-label="Manage access for '+esc(m.name)+'">Manage</button>')+'</tr>').join('');
  shell('<section class="wrap directory"><div class="bar"><div><h1>Members<span>.</span></h1><p>Private beta · All times in India Standard Time</p></div><nav>'+
    btn('reload','Refresh')+(publicStudio?'<a href="/beta/ai-requests">AI access requests</a> ':'')+'<a class="invite" href="/beta/invites">'+icon(Plus)+' Invite a member</a></nav></div>'+
    '<div class="stats">'+stat('Members',total)+stat('Signed in',signedIn)+stat('Access revoked',revoked)+stat('Open invitations',invitations)+'</div>'+
    '<section class="paper">'+(rows?'<table><thead><tr><th>Member</th><th>Status</th><th>Joined</th><th>Last sign-in</th><th>Last activity</th><th>Published</th><th>Access</th></tr></thead><tbody>'+rows+'</tbody></table>':
      '<div class="empty">'+icon(LockKeyhole)+'<strong>No members have joined yet</strong><p>Members appear here after they sign in with LinkedIn using an invitation.</p></div>')+'</section>'+
    (total>size||page?'<footer>'+btn('older','Previous',ChevronLeft)+' Page '+(page+1)+' '+btn('newer','Next',ChevronRight)+'</footer>':'')+
    '<p class="directory-help">Signed in means a session is still valid. Last activity shows the latest recorded Studio action, rounded to about a minute. Published counts posts confirmed through Studio.</p></section>',tools);
  listen('reload',()=>directory(page));
  for(const m of members)listen('manage-'+m.number,()=>manageMember(m,page,members.length===1));
  if($('older')){
    $('older').disabled=!page;$('newer').disabled=(page+1)*size>=total;
    listen('older',()=>directory(page-1));listen('newer',()=>directory(page+1));
  }
}
if(__OWNER_TOOLS__){
  if(route==='/beta/members')directory();
  else if(route==='/beta/invites')invitations();
  else if(route==='/beta/ai-requests')ownerAI().catch(err=>note(err.message));
  // Clear sensitive content before a page can enter the browser's back/forward cache.
  window.addEventListener('pagehide',()=>{app.replaceChildren();panel.replaceChildren();notice.replaceChildren()});
}
else if(route==='/beta/privacy')privacy();
else calendar().then(()=>{
  if(route==='/login'||route==='/signup'){location.replace('/beta');return}
  if(message==='linked')note('That LinkedIn account is already linked to another Studio workspace.');
}).catch(err=>err.status===401?login():note(err.message));
