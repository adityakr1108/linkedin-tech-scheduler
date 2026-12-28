import {resumeLinkIcon,resumeLinkSpans} from './resume-links.js';
import {findResumePassage} from './resume-edit.js';
import {resumeBlocks,resumeDocumentText,resumeHighlights,replaceResumePassage} from './resume-document.js';
import {typeName,typeHint,typeOptions} from './post-types.js';
import {openSchedule} from './schedule-ui.js';
import {clockText,defaults,memberPublishMinutes} from './plan.js';
import {findTemplate} from './post-templates.js';
import {drawVisual,snapshot} from './visual.js';
import {readStory} from './story.js';
import {composeMarkup,setupComposer} from './member-composer.js';
import {firstAvailableDay,nextMonth} from './member-dates.js';
import {ChevronLeft,ChevronRight,LogOut,Plus,CalendarDays,ArrowRight,Sparkles,Trash2,X,Globe,Check,Copy,LockKeyhole,Send,Layers3,ClipboardCheck,CalendarClock,CheckCheck,Archive,Menu,Clock3,PenLine,UserRound} from 'lucide';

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
matchMedia('(max-width:920px)').addEventListener('change',event=>{
  if(!event.matches)app.querySelector('.menu-open .member-menu-close')?.click();
});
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
  all:['All posts',Archive]
};
function memberFrame(content,view){
  memberView=view;
  const nav=key=>{
    const [label,glyph]=memberViews[key];
    return '<button type="button" data-view="'+key+'" class="member-nav '+(view===key?'active':'')+'" '+(view===key?'aria-current="page"':'')+'>'+icon(glyph)+label+'</button>';
  };
  app.innerHTML='<div class="member-shell"><aside class="member-sidebar" id="memberNavigation" aria-label="Studio navigation"><div class="member-sidebar-heading">'+
    '<a class="member-brand" href="/beta"><img src="/mark.svg" width="32" alt="">Studio</a>'+
    '<button type="button" class="member-menu-close" aria-label="Close navigation">'+icon(X)+'</button></div><div class="member-links">'+
    '<div class="member-channel"><span class="member-li">in</span><span>LinkedIn<small>Personal profile</small></span></div>'+
    '<h4>Workspace</h4><nav aria-label="Workspace">'+['calendar','queue','scheduled','published','all'].map(nav).join('')+'</nav>'+
    '<h4>Tools</h4><nav aria-label="Tools"><button type="button" data-tool="write" class="member-nav">'+icon(Sparkles)+'AI writer</button>'+(publicStudio?'<button type="button" data-tool="resume" class="member-nav">'+icon(ClipboardCheck)+'Resume review</button>':'')+
    '<button type="button" data-tool="schedule" class="member-nav">'+icon(CalendarClock)+'Scheduler</button></nav></div>'+
    '<button type="button" class="member-profile" id="account" aria-label="Open my profile"><b class="avatar">'+initials()+'</b><span>'+esc(user)+'<small>Member</small></span>'+icon(UserRound)+'</button></aside>'+
    '<div class="member-shade" aria-hidden="true"></div><main class="member-main">'+
    '<div class="member-crumb"><button type="button" class="member-menu" aria-label="Open navigation" aria-controls="memberNavigation" aria-expanded="false">'+icon(Menu)+'</button><span>Studio</span>'+icon(ChevronRight)+
    '<strong>'+memberViews[view][0]+'</strong><small>'+icon(Clock3)+' IST</small></div>'+content+'</main></div>';
  const frame=app.querySelector('.member-shell');
  const sidebar=$('memberNavigation'),menu=frame.querySelector('.member-menu'),close=frame.querySelector('.member-menu-close');
  const main=frame.querySelector('.member-main');
  function setMenu(open){
    if(open===frame.classList.contains('menu-open'))return;
    frame.classList.toggle('menu-open',open);
    menu.setAttribute('aria-expanded',String(open));
    main.inert=open;
    if(open)close.focus();
    else if(menu.getClientRects().length)menu.focus();
  }
  menu.onclick=()=>setMenu(true);
  close.onclick=frame.querySelector('.member-shade').onclick=()=>setMenu(false);
  sidebar.onkeydown=event=>{
    if(event.key==='Escape')setMenu(false);
  };
  $('account').onclick=()=>{setMenu(false);profile().catch(err=>note(err.message))};
  for(const b of app.querySelectorAll('[data-view]'))b.onclick=()=>{
    setMenu(false);
    if(b.dataset.view!==memberView){listPage=0;showMemberView(b.dataset.view).catch(err=>note(err.message))}
  };
  for(const b of app.querySelectorAll('[data-tool]'))b.onclick=()=>{
    setMenu(false);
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
  openSchedule(memberPlan||defaults(false),false,async next=>{
    const result=await call('schedule',{plan:next});
    memberPlan=result.plan;
    note(next.paused?'Scheduler paused':'Schedule saved');
    if(memberView==='calendar')calendar().catch(err=>note(err.message));
  },{
    careerFacts:publicStudio&&ai.status==='approved'?openCareerFacts:null,
    requestAccess:publicStudio&&ai.status!=='approved'?AIRequest:null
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
const status={draft:'Draft',scheduled:'Scheduled',published:'Published',unconfirmed:'Check LinkedIn',sending:'Sending',needsAttention:'Needs attention'};
const postState=p=>p.schedule_error?'needsAttention':p.status==='draft'&&p.scheduled_at?'scheduled':p.status;
const postStatus=p=>status[postState(p)]||p.status;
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
    const label=post?postStatus(post)+' · '+post.body.split('\n')[0]:rule?'Planned · '+typeName(rule.topic):'New draft';
    cells+=day.startsWith(month)?'<button data-day="'+day+'" aria-label="'+esc(pretty(day)+' · '+label)+'" class="'+(day===today?'today':'')+'"><b>'+start.getDate()+'</b>'+
      (post?'<span class="'+postState(post)+'"><em>'+postStatus(post)+'</em>'+esc(post.body.split('\n')[0])+'</span>':rule?'<span class="planned"><em>Planned</em>'+typeName(rule.topic)+'</span>':'')+'</button>':'<i></i>';
    start.setDate(start.getDate()+1);
  }
  const list=posts.map(p=>'<button class="row" data-day="'+p.day+'"><small>'+pretty(p.day)+' · '+typeName(p.topic)+' · '+postStatus(p)+'</small><strong>'+esc(p.body.split('\n')[0])+'</strong></button>').join('');
  const emailDismissal='studio-hide-email-setup:'+tag;
  memberFrame('<section class="wrap member-calendar">'+(!emailReady&&!sessionStorage.getItem(emailDismissal)?
    '<div class="member-email-prompt"><span>Set up email sign-in to return with a one-time code.</span>'+btn('setupEmail','Set up email',ArrowRight)+
    '<button type="button" id="dismissEmailSetup" aria-label="Dismiss email setup reminder">'+icon(X)+'</button></div>':'')+
    '<div class="bar"><div><div class="cal-eyebrow">'+icon(CalendarDays)+' MEMBER WORKSPACE</div><h1>My calendar<span>.</span></h1><p>Plan, review and publish your LinkedIn posts.</p></div>'+
    '<div class="plan-actions">'+btn('planner',plan.paused?'Scheduler · Off':'Scheduler',CalendarDays)+btn('custom','Custom post',PenLine)+btn('create','New post',Plus,'primary')+'</div>'+'</div><div class="layout"><section class="paper"><div class="toolbar"><h2>'+pretty(month+'-01',{month:'long',year:'numeric'})+'</h2><nav>'+
    btn('today','Today')+'<button id="prev" aria-label="Previous month">'+icon(ChevronLeft)+'</button><button id="next" aria-label="Next month">'+icon(ChevronRight)+'</button></nav></div>'+
    '<div class="grid">'+cells+'</div><div class="cal-legend"><span class="planned"><i></i> Planned</span><span class="draft"><i></i> Draft</span><span class="scheduled"><i></i> Scheduled</span><span class="published"><i></i> Published</span></div></section><section class="paper agenda"><div class="agenda-head"><div class="cal-eyebrow">'+icon(Layers3)+' MONTHLY AGENDA</div><h2>This month <small>'+posts.length+'</small></h2></div>'+
    (list||'<div class="empty">'+icon(CalendarDays)+'<strong>No posts planned yet</strong><p>Choose a date on the calendar or create your first draft.</p></div>')+'</section></div></section>','calendar');
  const move=delta=>{const d=new Date(month+'-01T12:00:00');d.setMonth(d.getMonth()+delta);return calendar(dateKey(d).slice(0,7))};
  listen('prev',()=>move(-1));listen('next',()=>move(1));listen('today',()=>calendar(today.slice(0,7)));
  listen('planner',openMemberSchedule);
  listen('create',()=>startMemberPost(month));
  listen('custom',()=>startMemberPost(month,false,true));
  if($('setupEmail')){
    listen('setupEmail',emailSetup);
    $('dismissEmailSetup').onclick=event=>{
      sessionStorage.setItem(emailDismissal,'1');
      event.currentTarget.closest('.member-email-prompt').remove();
      $('planner').focus();
    };
  }
  for(const b of document.querySelectorAll('[data-day]'))b.onclick=()=>{if(!busy)edit(b.dataset.day,false,posts.find(p=>p.day===b.dataset.day)||null)};
}
async function showMemberView(view,page=0){
  const request=++listRequest;
  if(view==='calendar'){await calendar();return}
  const result=await call('posts',{view,page});
  if(request!==listRequest)return;
  posts=result.posts;listPage=page;
  const descriptions={
    queue:'Your saved drafts, ready for review and approval.',
    scheduled:'Review upcoming drafts and posts approved for a publishing time.',
    published:'Posts confirmed on your LinkedIn profile.',
    all:'Your saved drafts and publishing history.'
  };
  const rows=posts.map(p=>'<button type="button" class="member-post" data-id="'+esc(p.id)+'"><span><small>'+pretty(p.day)+' · '+typeName(p.topic)+'</small><strong>'+esc(p.body.split('\n')[0])+'</strong></span><em class="member-status '+postState(p)+'">'+postStatus(p)+'</em>'+icon(ChevronRight)+'</button>').join('');
  memberFrame('<section class="member-content"><div class="bar"><div><div class="cal-eyebrow">'+icon(memberViews[view][1])+' WORKSPACE</div><h1>'+memberViews[view][0]+'<span>.</span></h1><p>'+descriptions[view]+'</p></div>'+btn('create','New post',Plus,'primary')+'</div>'+
    '<section class="paper member-list"><div class="member-list-head"><h2>Posts</h2><small>'+posts.length+' on this page</small></div>'+
    (rows||'<div class="empty">'+icon(memberViews[view][1])+'<strong>No posts here yet</strong><p>Create a draft to get started.</p></div>')+'</section>'+
    (page||result.more?'<div class="member-pages"><button id="older" '+(!page?'disabled':'')+'>Previous</button><small>Page '+(page+1)+'</small><button id="newer" '+(!result.more?'disabled':'')+'>Next</button></div>':'')+'</section>',view);
  listen('create',()=>startMemberPost(today.slice(0,7)));
  for(const b of app.querySelectorAll('[data-id]'))b.onclick=()=>{const p=posts.find(p=>p.id===b.dataset.id);if(p)edit(p.day,false,p)};
  if($('older')){listen('older',()=>showMemberView(view,page-1));listen('newer',()=>showMemberView(view,page+1))}
}
function modal(title,body){
  panel.className='';
  panel.innerHTML='<div class="toolbar"><h2>'+title+'</h2><button aria-label="Close" id="close">'+icon(X)+'</button></div>'+body+'<div id="feedback" role="alert"></div>';
  if(!panel.open)panel.showModal();
  $('close').onclick=()=>{if(!busy)panel.close()};
  panel.oncancel=e=>{if(busy)e.preventDefault()};
}
async function profile(){
  const result=await call('profile');
  const {activity,streak,activeDays,ai:usage,totals,upcoming}=result;
  const extra=usage.extra;
  const waiting=extra?.status==='pending',cooldown=extra?.retryAt>Date.now();
  const canRequest=extra?.available>0&&!waiting&&!cooldown;
  const extraStatus=waiting?extra.requested+' extra units requested · Waiting for owner approval':
    extra?.status==='declined'?'Your last request was declined.'+(cooldown?' You can request again 24 hours after the decision.':''):
    extra?.approved?extra.approved+' extra units approved this month.':'';
  const stats=[['Active days',activeDays],['Current streak',streak+' days'],['Posts published',totals.publish||0],['Scheduled in period',totals['schedule-post']||0]];
  modal('My profile','<div class="memberIdentity"><strong>'+esc(user)+'</strong><small>'+(connected?'LinkedIn connected':'LinkedIn disconnected')+'</small></div>'+
    '<h3>Last 30 days</h3><div class="profile-stats">'+stats.map(([label,value])=>'<div><small>'+label+'</small><strong>'+value+'</strong></div>').join('')+'</div>'+
    '<div class="profile-activity" aria-label="Daily activity">'+activity.map(day=>'<span class="'+(day.count?'active':'')+'" title="'+day.date+' · '+day.count+' actions" aria-label="'+day.date+' · '+day.count+' actions"></span>').join('')+'</div>'+
    '<p><small>'+ (totals.save||0)+' draft saves · '+(totals.write||0)+' AI drafts · '+(totals['resume-review']||0)+' resume reviews · IST</small></p><p><small>'+esc(upcoming||0)+' upcoming scheduled posts</small></p>'+
    '<h3>Monthly AI usage</h3><p>'+ (usage.status==='approved'&&usage.allowance!==null?
      esc(usage.used)+' used · '+Math.max(0,usage.allowance-usage.used)+' remaining of '+esc(usage.allowance)+' units':
      usage.status==='approved'?'AI access is enabled.':'AI access · '+esc(aiLabels[usage.status]||'No active approval'))+'</p>'+
    (extraStatus?'<p><small>'+esc(extraStatus)+'</small></p>':'')+
    '<footer>'+(canRequest?btn('profileExtra','Request extra AI units',Sparkles,'primary'):'')+btn('profileAccount','Account settings',ArrowRight)+'</footer>');
  if(canRequest)listen('profileExtra',()=>openExtraAI(extra.available));
  listen('profileAccount',account);
}
function openExtraAI(available){
  modal('Request extra AI units','<p>You can request up to '+esc(available)+' more '+(available===1?'unit':'units')+
    ' this month. Approved units expire when the monthly allowance resets.</p>'+
    '<label>Extra units<input id="extraUnits" type="number" min="1" max="'+esc(available)+'" step="1" required></label>'+
    '<label>What do you need them for?<textarea id="extraReason" rows="4" minlength="8" maxlength="500" required placeholder="Tell the owner what you plan to work on."></textarea></label>'+
    '<footer>'+btn('extraBack','Back to profile',ChevronLeft)+btn('submitExtra','Send request',ArrowRight,'primary')+'</footer>');
  listen('extraBack',profile);
  listen('submitExtra',async()=>{
    if(!$('extraUnits').reportValidity()||!$('extraReason').reportValidity())return;
    await call('ai-extra-request',{units:$('extraUnits').valueAsNumber,reason:$('extraReason').value});
    await profile();
    note('Extra AI usage request sent.');
  });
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
  $('mode').onchange=draw;$('kind').onchange=draw;$('research').onchange=draw;setupComposer(panel,draw,row?.template);
  $('body').addEventListener('input',()=>{visualPlan=null;$('replaceDraft').hidden=true;draw()});
  $('kind').addEventListener('change',()=>{visualPlan=null;draw()});
  async function generateDraft(replace=false){
    if(publicStudio&&ai.status!=='approved'){note('Save your draft, then open AI writer from the sidebar to request access.');return}
    if($('body').value.trim()&&!findTemplate($('body').value)&&!replace){$('replaceDraft').hidden=false;$('replaceDraftConfirm').focus();return}
    $('replaceDraft').hidden=true;
    $('feedback').textContent='Writing…';
    const topic=$('kind').value,notes=$('notes').value,perspective=$('perspective').value,original=$('body').value;
    const research=topic==='news'&&$('research').checked;
    if(research)$('feedback').textContent='Finding a recent announcement and writing…';
    const template=$('postTemplate').value;
    const result=await call('write',{notes,perspective,topic,research,template,style:$('writingStyle').value});
    if(topic!==$('kind').value||notes!==$('notes').value||perspective!==$('perspective').value||original!==$('body').value||template!==$('postTemplate').value){note('Your inputs changed. Generate a fresh draft.');return}
    $('body').value=result.body;$('body').dispatchEvent(new Event('input'));visualPlan=readStory(result.visual);draw();$('feedback').textContent='Draft ready.';
  }
  listen('write',()=>generateDraft());
  listen('replaceDraftConfirm',()=>generateDraft(true));
  listen('keepDraft',()=>{$('replaceDraft').hidden=true;$('body').focus()});
  if(row)listen('remove',async()=>{
    if(!confirm('Delete this draft?'))return;
    await call('remove',{id:row.id,version:row.version});panel.close();await calendar();
  });
  async function save(review){
    const {row:saved}=await call('save',{topic:$('kind').value,id:row?.id,version:row?.version,day:$('date').value,body:$('body').value,mode:$('mode').value,template:$('postTemplate').value,visualPlan});
    await calendar(saved.day.slice(0,7));
    if(review)reviewPost(saved);else{panel.close();note('Draft saved')}
  }
  listen('save',()=>save(false));listen('review',()=>save(true));
}
function reviewPost(row){
  const time=row.scheduled_at?new Date(row.scheduled_at+19800000).toISOString().slice(11,16):clockText(memberPublishMinutes(memberPlan||defaults(false)));
  modal('Review post','<p>Review the public post for <strong>'+esc(user)+'</strong>. Choose when to share it.</p>'+
    '<section class="preview"><div class="copy">'+esc(row.body)+'</div><canvas id="final"></canvas></section>'+
    '<label>Publish time · '+pretty(row.day)+' · IST<input id="publishTime" type="time" value="'+time+'" required></label>'+
    '<p>Confirm this post and preview to schedule it for the selected time.</p><footer>'+btn('back','Edit draft')+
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
  modal('Resume review','<div class="resume-start"><p>Upload a resume to find what to improve for your next role.</p>'+
    '<label class="resume-upload">Resume file<input id="resumeFile" type="file" accept=".pdf,.docx"><small>PDF or DOCX · up to 2 MB</small></label>'+
    '<details><summary>Paste resume text instead</summary><label>Resume text<textarea id="resumeText" maxlength="9000" rows="5"></textarea></label></details>'+
    '<div class="resume-target-fields"><label>Target role <small>Optional</small><input id="resumeTarget" maxlength="100" placeholder="e.g. Backend Engineer"></label>'+
    '<label>Target seniority<select id="resumeLevel"><option value="">Infer from resume</option><option>Entry</option><option>Mid</option><option>Senior</option><option>Lead</option></select></label></div>'+
    '<footer>'+btn('runResume','Review resume',Sparkles,'primary')+'</footer></div>');
  panel.classList.add('resume-intake');
  listen('runResume',async()=>{
    $('feedback').textContent='Reading your resume…';
    const file=$('resumeFile').files[0],pasted=$('resumeText').value.trim();
    const target=$('resumeTarget').value,level=$('resumeLevel').value;
    const document=file?await (await import('/resume-parser.js')).extractResumeDocument(file):{blocks:resumeBlocks(pasted),paper:'a4'};
    const {blocks,paper}=document;
    const text=resumeDocumentText(blocks);
    if(text.length<120||text.length>9000){note('Use a resume between 120 and 9,000 characters.');return}
    $('feedback').textContent='Reviewing your resume…';
    const filename=(file?.name||'Resume').replace(/\.(pdf|docx)$/i,'')+'-revised';
    showResume(await call('resume-review',{text,target,level}),{text,target,level,original:text,blocks,filename,paper});
  });
}

function showResume(report,draft){
  const ratings=['Absent','Weak','Partial','Good','Strong'];
  const blockquote=quote=>quote?'<blockquote>'+esc(quote)+'</blockquote>':'';
  const category=r=>'<details class="resume-category"><summary><span>'+esc(r.label)+'</span><span>'+esc(r.points)+' / '+esc(r.max)+'</span></summary>'+
    '<p><strong>'+esc(ratings[r.rating])+'</strong> · '+esc(r.criterion)+'</p><p>'+esc(r.reason)+'</p>'+
    blockquote(r.quote)+'<p><strong>Next step</strong> '+esc(r.nextStep)+'</p></details>';
  const finding=(f,i)=>'<section class="resume-finding"><div class="resume-finding-title"><h4>'+esc(f.heading)+'</h4>'+
    '<span class="resume-priority priority-'+esc(f.priority)+'">'+esc(f.priority)+' priority</span></div><small>'+esc(f.category)+'</small>'+
    (f.quote?'<div class="resume-evidence"><strong>From your resume</strong>'+blockquote(f.quote)+'</div>':'')+
    '<p><strong>Problem</strong> '+esc(f.issue)+'</p><p><strong>Why it matters</strong> '+esc(f.why)+'</p>'+
    '<p><strong>How to fix it</strong> '+esc(f.fix)+'</p>'+
    (f.rewrite?'<div class="resume-rewrite"><strong>Suggested wording</strong><p>'+esc(f.rewrite)+'</p></div>':'')+
    '<div class="resume-finding-actions">'+btn('locateResume'+i,f.quote?'Find in document':'Open document',PenLine)+
    (f.rewrite&&findResumePassage(draft.text,f.quote)?btn('applyResume'+i,'Apply wording',Check):'')+'</div></section>';
  modal('Resume review','<div class="resume-workspace">'+
    '<section class="resume-report" id="resumeReport" aria-label="Resume feedback"><section class="resume-score"><div><strong>'+esc(report.score)+'/100</strong>'+
    '<p>'+esc(report.targetRole)+' · '+esc(report.level)+'</p><small>Current role · '+esc(report.currentRole)+'</small></div>'+
    '<div class="resume-score-split"><span>Resume quality <b>'+esc(report.quality)+'/50</b></span><span>Role and seniority fit <b>'+esc(report.fit)+'/50</b></span></div></section>'+
    '<p class="resume-summary">'+esc(report.summary)+'</p>'+
    '<section class="resume-priorities"><h3>What to fix first</h3>'+report.findings.map(finding).join('')+'</section>'+
    (report.strengths.length?'<details class="resume-support"><summary>What already works</summary>'+report.strengths.map(item=>'<article class="resume-finding"><h4>'+esc(item.heading)+'</h4>'+
      blockquote(item.quote)+'<p>'+esc(item.why)+'</p></article>').join('')+'</details>':'')+
    '<details class="resume-support"><summary>Score breakdown</summary><p class="resume-method">Studio weights six category ratings to score the evidence for your selected role.</p>'+
    '<div class="resume-categories">'+report.breakdown.map(category).join('')+'</div></details></section>'+
    '<section class="resume-edit-pane" aria-labelledby="resume-edit-title"><h3 id="resume-edit-title">Editable resume</h3>'+
    '<p>Edit on the page. Highlighted passages link to feedback.</p>'+
    (/[\uFFFD\uE000-\uF8FF]/u.test(draft.text)?'<p>Some characters did not convert cleanly. Check symbols and contact details before downloading.</p>':'')+
    '<div class="resume-format-tools"><label for="resumeLineStyle">Line style</label><select id="resumeLineStyle" disabled>'+
    '<option value="body">Body text</option><option value="heading">Section heading</option><option value="title">Name or title</option><option value="contact">Contact line</option><option value="entry">Job or project heading</option><option value="detail">Entry details</option><option value="bullet">Bullet</option></select></div>'+
    '<div class="resume-document-scroll"><div id="resumeDraft" class="resume-document" aria-label="Editable resume page"></div></div>'+
    '<p class="resume-draft-state" id="resumeDraftState" role="status">Current review matches this document.</p>'+
    '<footer>'+btn('resumeDocx','Download DOCX')+btn('resumePdf','Save as PDF')+btn('reviewAgain','Review edits',Sparkles,'primary')+'</footer></section></div>');
  panel.classList.add('resume-workbench');
  panel.scrollTop=0;
  $('close').insertAdjacentHTML('beforebegin',btn('focusResume','Focus editor',PenLine,'resume-focus-toggle'));
  const focusToggle=$('focusResume');
  focusToggle.setAttribute('aria-controls','resumeReport');
  focusToggle.setAttribute('aria-pressed','false');
  listen('focusResume',()=>{
    const focused=panel.classList.toggle('resume-focus');
    focusToggle.setAttribute('aria-pressed',String(focused));
    $('resumeReport').hidden=focused;
    panel.scrollTop=0;
  });
  const editor=$('resumeDraft'),editStatus=$('resumeDraftState'),lineStyle=$('resumeLineStyle');
  let savedText=draft.original,formatted=false,activeLine=null;
  const cleanLine=value=>value.replace(/\r\n?/g,'\n').replace(/\u00a0/g,' ');
  const readBlocks=()=>[...editor.children].map(line=>({
    text:cleanLine(line.dataset.split?[...line.children].map(part=>part.innerText).join('\t'):line.innerText),
    type:line.dataset.type,links:line.dataset.links?JSON.parse(line.dataset.links):[]
  }));
  const readText=()=>resumeDocumentText(readBlocks());
  const canClose=()=>!busy&&((readText()===savedText&&!formatted)||confirm('Close this review and discard changes since your last download?'));
  $('close').onclick=()=>{if(canClose())panel.close()};
  panel.oncancel=event=>{if(!canClose())event.preventDefault()};
  const checkDraft=()=>{
    const changed=readText().trim()!==draft.text.trim();
    $('reviewAgain').disabled=!changed;
    editStatus.textContent=changed?'Document edited. The score is from your last review.':'Current review matches this document.';
  };
  const hasMarker=text=>/^\s*(?:[\u2022\u25aa\u25e6\u2023\u00b7]|[-*]\s)/.test(text);
  function renderDocument(container,blocks,editing){
    const highlights=editing?resumeHighlights(blocks,report.findings):[];
    container.replaceChildren();
    for(const [index,block] of blocks.entries()){
      const line=document.createElement('div');
      line.className='resume-line';
      line.dataset.type=block.type;
      line.dataset.marker=hasMarker(block.text);
      if(block.links?.length)line.dataset.links=JSON.stringify(block.links);
      const links=resumeLinkSpans(block.text,block.links);
      const spans=highlights[index]||[];
      const tab=block.text.indexOf('\t');
      const paint=(element,from,to,label)=>{
        if(editing){
          element.contentEditable='plaintext-only';
          element.spellcheck=true;
          element.setAttribute('role','textbox');
          element.setAttribute('aria-label',label);
        }
        const relevant=spans.filter(span=>span.start<to&&span.end>from);
        const boundaries=[...new Set([from,to,...[...relevant,...links].filter(span=>span.start<to&&span.end>from)
          .flatMap(span=>[Math.max(from,span.start),Math.min(to,span.end)])])].sort((a,b)=>a-b);
        let activeLink=null,anchor=null;
        for(let i=0;i<boundaries.length-1;i++){
          const start=boundaries[i],end=boundaries[i+1];
          const matching=relevant.filter(span=>span.start<=start&&span.end>=end);
          const link=links.find(span=>span.start<=start&&span.end>=end);
          if(link!==activeLink){
            activeLink=link;
            anchor=null;
            if(link){
              anchor=document.createElement('a');
              anchor.className='resume-link';
              anchor.href=link.href;
              anchor.target='_blank';
              anchor.rel='noopener noreferrer';
              if(block.type==='contact')anchor.dataset.icon=resumeLinkIcon(link.href);
              element.append(anchor);
            }
          }
          const content=block.text.slice(start,end),parent=anchor||element;
          if(matching.length){
            const mark=document.createElement('mark');
            mark.textContent=content;
            mark.dataset.findings=matching.map(span=>span.index).join(' ');
            mark.title=matching.map(span=>report.findings[span.index].heading).join(' · ');
            parent.append(mark);
          }else parent.append(document.createTextNode(content));
        }
      };
      const label='Resume line '+(index+1);
      if(tab>=0){
        line.dataset.split='true';
        const left=document.createElement('span'),right=document.createElement('span');
        paint(left,0,tab,label);
        paint(right,tab+1,block.text.length,label+' date or location');
        line.append(left,right);
      }else paint(line,0,block.text.length,label);
      container.append(line);
    }
  }
  function locate(index,quote){
    renderDocument(editor,readBlocks(),true);
    const marks=[...editor.querySelectorAll('mark')].filter(mark=>mark.dataset.findings.split(' ').includes(String(index)));
    const first=marks[0],line=first?.parentElement||editor.firstElementChild;
    const field=first?.closest('[contenteditable]')||line?.querySelector('[contenteditable]')||line;
    field?.focus();
    first?.scrollIntoView({block:'nearest'});
    if(!first){
      if(quote)editStatus.textContent='The passage is missing or repeated. Edit it directly on the page.';
      return;
    }
    for(const mark of marks)mark.classList.add('resume-evidence-active');
    const selection=window.getSelection(),range=document.createRange();
    range.selectNodeContents(first);
    selection.removeAllRanges();
    selection.addRange(range);
  }
  renderDocument(editor,draft.blocks||resumeBlocks(draft.text),true);
  editor.addEventListener('focusin',event=>{
    activeLine=event.target.closest('.resume-line');
    if(activeLine){lineStyle.value=activeLine.dataset.type;lineStyle.disabled=false}
  });
  lineStyle.onchange=()=>{
    if(!activeLine?.isConnected)return;
    activeLine.dataset.type=lineStyle.value;
    formatted=true;
    editStatus.textContent='Formatting updated.';
  };
  editor.addEventListener('input',event=>{
    if(event.target.matches('.resume-line'))event.target.dataset.marker=hasMarker(event.target.innerText);
    checkDraft();
  });
  checkDraft();

  report.findings.forEach((finding,i)=>{
    listen('locateResume'+i,()=>locate(i,finding.quote));
    if(!$('applyResume'+i))return;
    listen('applyResume'+i,()=>{
      const blocks=readBlocks(),text=resumeDocumentText(blocks),range=findResumePassage(text,finding.quote);
      if(!range){editStatus.textContent='The passage has changed or is repeated. Edit it directly on the page.';return}
      if(text.length-(range.end-range.start)+finding.rewrite.length>9000){
        editStatus.textContent='Shorten the document to 9,000 characters before applying this wording.';return;
      }
      renderDocument(editor,replaceResumePassage(blocks,range,finding.rewrite),true);
      checkDraft();
    });
  });
  listen('resumeDocx',async()=>{
    const blocks=readBlocks();
    const {createResumeDocx}=await import('/resume-export.js');
    const bytes=await createResumeDocx(blocks,draft.paper);
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}));
    const link=document.createElement('a');
    link.href=url;link.download=draft.filename+'.docx';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
    savedText=resumeDocumentText(blocks);formatted=false;
    note('Editable Word document downloaded.');
  });
  listen('resumePdf',()=>{
    const printed=document.createElement('div');
    printed.className='resume-document resume-print-root';
    printed.dataset.paper=draft.paper||'a4';
    renderDocument(printed,readBlocks(),false);
    document.body.append(printed);
    document.body.classList.add('printing-resume');
    const title=document.title;
    document.title=draft.filename;
    try{window.print()}
    finally{document.title=title;printed.remove();document.body.classList.remove('printing-resume')}
  });
  listen('reviewAgain',async()=>{
    const blocks=readBlocks(),text=resumeDocumentText(blocks).trim();
    if(text.length<120||text.length>9000){note('Use a resume between 120 and 9,000 characters.');return}
    if(text===draft.text.trim())return;
    editor.inert=true;
    editStatus.textContent='Reviewing your edits…';
    try{showResume(await call('resume-review',{text,target:draft.target,level:draft.level}),
      {...draft,text,blocks,original:savedText})}
    finally{editor.inert=false;if(editor.isConnected)checkDraft()}
  });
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

const adminTime=value=>value?new Date(value).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'}):'—';
const aiLabels={pending:'Pending',approved:'Approved',declined:'Declined',suspended:'Suspended'};
const adminNav=current=>[['/beta/members','Members',Layers3],...(publicStudio?[['/beta/ai-requests','AI access',Sparkles]]:[])]
  .map(([url,label,glyph])=>'<a href="'+url+'"'+(url===current?' aria-current="page"':'')+'>'+icon(glyph)+label+'</a>').join('');
const adminNavHeader='<a class="owner-back" href="/admin">Owner workspace '+icon(ArrowRight)+'</a>';
const adminAvatar=name=>'<span class="admin-avatar" aria-hidden="true">'+esc((name||'Member').trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase())+'</span>';
function adminPage(title,description,actions,content){
  shell('<section class="wrap admin-area directory"><nav class="admin-tabs" aria-label="Administration">'+adminNav(route)+'</nav>'+
    '<div class="admin-heading"><div><h1>'+title+'</h1><p>'+description+'</p></div><div class="admin-actions">'+actions+'</div></div>'+
    content+'</section>',adminNavHeader);
}
function decideAI(request,status,reload){
  const canGrant=status==='approved';
  const title=canGrant?(request.status==='approved'?'Update monthly allowance':'Approve AI access'):
    status==='declined'?'Decline AI access?':'Suspend AI access?';
  const name=request.name||'Member #'+request.number;
  modal(title,'<div class="memberIdentity"><strong>'+esc(name)+'</strong><small>Member #'+esc(request.number)+'</small></div>'+
    (canGrant?'<label for="aiAllowance">Monthly AI allowance</label><input id="aiAllowance" type="number" min="1" max="500" step="1" value="'+esc(request.allowance||20)+'"><p>Choose between 1 and 500 AI units per month.</p>':
      '<p>'+esc(name)+' will be unable to use AI features. They can still write and publish posts manually.</p>')+
    '<p id="feedback" role="status"></p><footer>'+btn('cancelAI','Cancel')+btn('confirmAI',title.replace('?',''),canGrant?Check:null,canGrant?'primary':'destructive')+'</footer>');
  listen('cancelAI',()=>panel.close());
  listen('confirmAI',async()=>{
    const input=$('aiAllowance');
    if(input&&!input.reportValidity())return;
    await call('ai-manage',{member:request.member,status,updated:request.updated,allowance:input?Number(input.value):0});
    panel.close();
    await reload();
    note(canGrant?(request.status==='approved'?'Monthly allowance updated.':'AI access approved.'):'AI access '+status+'.');
  });
}
async function ownerAI(page=0,filter='all'){
  const {requests,hasMore,counts,budget,pendingExtra}=await call('ai-manage',{page,filter});
  if(page&&!requests.length)return ownerAI(page-1,filter);
  const filters=[['all','All',Object.values(counts).reduce((total,count)=>total+count,0)],
    ['extra','Extra units',pendingExtra],
    ...Object.entries(aiLabels).map(([key,label])=>[key,label,counts[key]||0])];
  const tabs=filters.map(([key,label,count])=>'<button id="ai-filter-'+key+'" aria-pressed="'+(key===filter)+'">'+label+' <span>'+count+'</span></button>').join('');
  const cards=requests.map((r,i)=>{
    const name=r.name||'Member #'+r.number;
    const status=aiLabels[r.status];
    const allowance=r.allowance+r.extraApproved;
    return '<article class="admin-request"><div class="admin-request-head"><div class="admin-person">'+adminAvatar(name)+
      '<div><h2>'+esc(name)+'</h2><small>Member #'+esc(r.number)+'</small></div></div>'+
      '<span class="session ai-'+r.status+'">'+status+'</span></div>'+
      '<div class="admin-reason"><small>Reason for requesting access</small><p>'+esc(r.reason)+'</p></div>'+
      '<div class="admin-request-meta"><span>'+ (r.status==='pending'?'Requested ':'Updated ')+adminTime(r.updated)+' IST</span>'+
      '<span>'+ (r.status==='approved'?esc(r.used)+' used · '+Math.max(0,allowance-r.used)+' remaining of '+esc(allowance)+' units':'')+'</span></div>'+
      (r.extraRequest?'<div class="admin-reason"><strong>'+esc(r.extraUnits)+' extra '+(r.extraUnits===1?'unit':'units')+
        ' requested</strong><p>'+esc(r.extraReason)+'</p><small>'+adminTime(r.extraUpdated)+' IST · '+esc(r.extraApproved)+' extra units already approved this month</small>'+
        '<div class="admin-request-actions">'+btn('declineExtra'+i,'Decline extra units')+
        btn('approveExtra'+i,'Approve '+r.extraUnits+' '+(r.extraUnits===1?'unit':'units'),Check,'primary')+'</div></div>':'')+
      '<div class="admin-request-actions">'+(r.status==='pending'?btn('declineAI'+i,'Decline'):'')+
        (r.status==='approved'?btn('suspendAI'+i,'Suspend access'):'')+
        btn('approveAI'+i,r.status==='approved'?'Edit allowance':r.status==='suspended'?'Restore AI access':'Approve access',Check,'primary')+'</div></article>';
  }).join('');
  adminPage('AI access requests','Review member requests and manage monthly AI allowances.',btn('refreshAI','Refresh'),
    '<div class="admin-budget"><strong>Shared AI budget</strong><span>'+budget.remaining+' units remaining · '+budget.used+' of '+budget.limit+' used this month</span></div>'+
    '<div class="admin-list-tools"><nav class="admin-filters" aria-label="Filter AI access requests">'+tabs+'</nav><small>All times in IST</small></div>'+
    (cards?'<div class="admin-requests">'+cards+'</div>':'<div class="paper empty">'+icon(ClipboardCheck)+'<strong>'+ (filter==='all'?'No AI access requests yet':filter==='extra'?'No pending extra usage requests':'No '+aiLabels[filter].toLowerCase()+' requests')+'</strong></div>')+
    (page||hasMore?'<footer class="admin-pagination">'+btn('aiPrevious','Previous',ChevronLeft)+'<span>Page '+(page+1)+'</span>'+btn('aiNext','Next',ChevronRight)+'</footer>':''));
  listen('refreshAI',()=>ownerAI(page,filter));
  for(const [key] of filters)listen('ai-filter-'+key,()=>ownerAI(0,key));
  if($('aiPrevious')){
    $('aiPrevious').disabled=!page;
    $('aiNext').disabled=!hasMore;
    listen('aiPrevious',()=>ownerAI(page-1,filter));
    listen('aiNext',()=>ownerAI(page+1,filter));
  }
  requests.forEach((request,i)=>{
    if(request.extraRequest){
      $('approveExtra'+i).disabled=request.extraUnits>budget.remaining;
      for(const [action,status] of [['approve','approved'],['decline','declined']]){
        listen(action+'Extra'+i,async()=>{
          await call('ai-manage',{extraRequest:request.extraRequest,status});
          await ownerAI(page,filter);
          note(status==='approved'?'Extra units approved for this month.':'Extra usage request declined.');
        });
      }
    }
    for(const [action,status] of [['approve','approved'],['decline','declined'],['suspend','suspended']]){
      const id=action+'AI'+i;
      if($(id))listen(id,()=>decideAI(request,status,()=>ownerAI(page,filter)));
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
  const tools=adminNavHeader;
  let result;
  try{result=await call('members',{page})}
  catch(err){
    shell('<article class="paper narrow"><h1>Members<span>.</span></h1><p>'+esc(err.message)+'</p><p><a href="/admin/login">Open the owner workspace</a></p></article>',tools);
    return;
  }
  const {total,signedIn,invitations,revoked=0,members,size}=result;
  const stat=(title,n)=>'<section class="paper"><small>'+title+'</small><strong>'+n+'</strong></section>';
  const cell=(title,content)=>'<td data-label="'+title+'">'+content+'</td>';
  const rows=members.map(m=>'<tr><th scope="row"><div class="admin-person">'+adminAvatar(m.name)+'<div><strong>'+esc(m.name)+'</strong><small>Member #'+m.number+'</small></div></div></th>'+
    cell('Status','<span class="session '+(m.revokedAt?'revoked':m.signedIn?'live':'')+'">'+(m.revokedAt?'Revoked':m.signedIn?'Signed in':'Signed out')+'</span>')+
    cell('Joined',adminTime(m.joined))+cell('Last sign-in',adminTime(m.lastLogin))+cell('Last activity',adminTime(m.lastSeen))+
    cell('Published',m.published)+cell('Access','<button class="manage" id="manage-'+m.number+'" aria-label="Manage access for '+esc(m.name)+'">Manage</button>')+'</tr>').join('');
  adminPage('Members','Manage workspace access, sessions and invitations.',
    btn('reload','Refresh')+'<a class="invite" href="/beta/invites">'+icon(Plus)+' Invite a member</a>',
    '<div class="stats">'+stat('Members',total)+stat('Signed in',signedIn)+stat('Access revoked',revoked)+stat('Open invitations',invitations)+'</div>'+
    '<section class="paper admin-table"><div class="admin-table-heading"><h2>Member directory</h2><small>All times in IST</small></div>'+
    (rows?'<table><thead><tr><th>Member</th><th>Status</th><th>Joined</th><th>Last sign-in</th><th>Last activity</th><th>Published</th><th>Access</th></tr></thead><tbody>'+rows+'</tbody></table>':
      '<div class="empty">'+icon(LockKeyhole)+'<strong>No members have joined yet</strong></div>')+'</section>'+
    (total>size||page?'<footer class="admin-pagination">'+btn('older','Previous',ChevronLeft)+'<span>Page '+(page+1)+'</span>'+btn('newer','Next',ChevronRight)+'</footer>':''));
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
