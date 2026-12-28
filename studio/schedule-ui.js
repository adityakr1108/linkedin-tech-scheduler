import {weekdays,contexts,formats,images,clockText,displayTime,draftMinutes,publishMinutes,memberPublishMinutes} from './plan.js';
import {typeOptions} from './post-types.js';

const options=map=>Object.entries(map).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('');
const order=[1,2,3,4,5,6,0];
const hours=Array.from({length:24},(_,h)=>(h%12||12)+':00 '+(h<12?'AM':'PM'));
export function openSchedule(plan,owner,save,{careerFacts,requestAccess}={}){
  const dlg=document.createElement('dialog');
  dlg.className='planner';
  dlg.setAttribute('aria-labelledby','plan-title');
  const off=plan.paused;
  dlg.innerHTML=`
    <div class="plan-head"><h2 id="plan-title">Scheduler</h2><button type="button" aria-label="Close scheduler">×</button></div>
    <div class="plan-body">
      <div class="plan-status"><div><strong>${off?'Paused':'Active'}</strong>
      <p>${off?'No automatic AI usage'+(owner?', reminders or publishing':'')+'. Your existing drafts stay in Studio.':
      owner?'Drafts at '+displayTime(draftMinutes(plan))+'. Only approved posts publish at '+displayTime(publishMinutes(plan))+' IST.':'Private drafts only. You choose when to publish.'}</p></div>
      ${off?'':'<button id="pause-plan" type="button">Pause schedule</button>'}</div>
      <p id="plan-last" hidden></p>
      ${owner?`<h3>Review &amp; publishing · IST</h3>
      <div class="plan-prefs plan-times">
        <label>Create draft for review<input type="time" id="plan-review" required></label>
        <label>Publish if approved<input type="time" id="plan-publish" required></label>
      </div>
      <p id="plan-window" aria-live="polite"></p>
      <p>Approve manually before publishing. Set times at least 70 minutes ahead for the hourly check. Existing posts keep their deadlines until you edit and save them.</p>`: `
      <h3>Review &amp; publishing · IST</h3>
      <div class="plan-prefs plan-times">
        <label>Prepare draft<select id="review-lead"><option value="0">On the publishing day</option><option value="1">1 day before</option><option value="2">2 days before</option><option value="custom">Custom</option></select></label>
        <label id="review-custom" hidden>Days before publishing<input id="review-days" type="number" min="3" max="30" step="1"></label>
        <label>Draft time<select id="plan-hour">${options(hours)}</select></label>
        <label>Preferred publish time<input type="time" id="plan-member-publish" required></label>
      </div>
      <p>Studio puts the draft in your Review queue on the review day. Open it to preview the post and approve a publishing time.</p>
      ${requestAccess?'<button id="plan-ai-access" type="button">Request AI access</button>':''}
      ${careerFacts?'<button id="plan-career-facts" type="button">Manage career facts</button>':''}`}
      <div class="plan-week"><h3>${owner?'Weekly plan':'Weekly publishing days'}</h3><button type="button" id="all-days">Every day</button></div>
      <div class="plan-grid plan-labels"><span>Day</span><span>Post type</span><span>Source</span></div>
      ${order.map(i=>`<div class="plan-grid plan-row"><label><input type="checkbox" value="${i}">${weekdays[i].slice(0,3)}</label>
        <select aria-label="${weekdays[i]} post type">${typeOptions()}</select>
        <select aria-label="${weekdays[i]} source">${options(owner?Object.fromEntries(Object.entries(contexts).filter(([key])=>key!=='career')):contexts)}</select></div>`).join('')}
      <p>Studio skips dates that already have a post. Missed drafts won’t run later.</p>
      <label id="plan-source">Source notes for all “My own notes” days<textarea id="plan-notes" rows="4" maxlength="2000" placeholder="Add at least 20 characters of facts, examples or project details."></textarea></label>
      <h3>Draft preferences</h3>
      <div class="plan-prefs">
        <label>Writing style<select id="plan-style">${options(formats)}</select></label>
        <label>Attachment<select id="plan-image">${options(images)}</select></label>
      </div>
      <label>Audience &amp; perspective <small>Optional</small><textarea rows="2" id="plan-angle" maxlength="240" placeholder="For example, explain trade-offs to developers building their first API."></textarea></label>
    </div>
    <div class="plan-foot"><span role="alert"></span>${off?'<button id="keep-off">Save paused</button>':''}
    <button id="save-plan" ${requestAccess?'disabled':''}>${off?(plan.revision?'Save &amp; resume':'Enable schedule'):'Save changes'}</button></div>`;
  document.body.append(dlg);
  const get=s=>dlg.querySelector(s);
  const rows=[...dlg.querySelectorAll('.plan-row')].map(row=>{
    const check=row.querySelector('input'),day=Number(check.value),[type,source]=row.querySelectorAll('select');
    const rule=plan.days[day];
    check.checked=!!rule;
    type.value=rule?.topic||'knowledge';
    source.value=rule?.context||'library';
    return {check,day,type,source};
  });
  const sync=()=>{
    for(const {check,type,source} of rows)type.disabled=source.disabled=!check.checked;
    get('#plan-source').hidden=!rows.some(r=>r.check.checked&&r.source.value==='notes');
    if(!owner){
      const custom=get('#review-lead').value==='custom';
      get('#review-custom').hidden=!custom;
      get('#review-days').required=custom;
    }
  };
  dlg.onchange=sync;
  get('#all-days').onclick=()=>{for(const r of rows)r.check.checked=true;sync()};
  const minutes=id=>get(id).valueAsNumber/60000;
  function updateWindow(){
    const gap=minutes('#plan-publish')-minutes('#plan-review');
    const valid=Number.isInteger(gap)&&gap>0;
    const hint=get('#plan-window');
    hint.textContent=valid?'Review window · '+[gap>=60?Math.floor(gap/60)+' hr':'',gap%60?gap%60+' min':''].filter(Boolean).join(' '):
      'Choose a publishing time later on the same day.';
    hint.classList.toggle('invalid',!valid);
    return valid;
  }
  if(owner){
    get('#plan-review').value=clockText(draftMinutes(plan));
    get('#plan-publish').value=clockText(publishMinutes(plan));
    get('#plan-review').oninput=get('#plan-publish').oninput=updateWindow;
    updateWindow();
  }else{
    const days=plan.reviewDays??0;
    get('#plan-hour').value=plan.hour;
    get('#plan-member-publish').value=clockText(memberPublishMinutes(plan));
    get('#review-lead').value=days<=2?String(days):'custom';
    get('#review-days').value=days>2?days:3;
    if(careerFacts)get('#plan-career-facts').onclick=()=>{if(!saving){dlg.close();careerFacts()}};
    if(requestAccess)get('#plan-ai-access').onclick=()=>{if(!saving){dlg.close();requestAccess()}};
  }
  get('#plan-angle').value=plan.perspective;
  get('#plan-notes').value=plan.notes;
  get('#plan-style').value=plan.style;
  get('#plan-image').value=plan.mode;
  if(plan.lastDay){
    get('#plan-last').hidden=false;
    get('#plan-last').textContent='Last run · '+plan.lastDay+' · '+plan.outcome;
  }
  let saving=false;
  async function submit(paused,immediate=false){
    if(saving)return;
    const warn=get('[role="alert"]');
    const next={...plan,paused};
    if(!immediate){
      next.days=Array(7).fill(null);
      for(const {check,day,type,source} of rows)if(check.checked)next.days[day]={topic:type.value,context:source.value};
      if(!paused&&!next.days.some(Boolean)){warn.textContent='Select at least one day.';return}
      next.notes=get('#plan-notes').value.trim();
      if(!get('#plan-source').hidden&&next.notes.length<20){
        warn.textContent='Add at least 20 characters of source notes.';get('#plan-notes').focus();return;
      }
      next.perspective=get('#plan-angle').value.trim();
      if(owner){
        if(!updateWindow()){get('#plan-publish').focus();return}
        const review=minutes('#plan-review');
        next.hour=Math.floor(review/60);
        next.minute=review%60;
        next.publishMinutes=minutes('#plan-publish');
      }else{
        next.hour=Number(get('#plan-hour').value);
        next.publishMinutes=minutes('#plan-member-publish');
        const lead=get('#review-lead').value;
        next.reviewDays=lead==='custom'?get('#review-days').valueAsNumber:Number(lead);
        if(lead==='custom'&&!get('#review-days').reportValidity()){return}
        if(!Number.isInteger(next.publishMinutes)||(!next.reviewDays&&next.publishMinutes<=next.hour*60)){
          warn.textContent='For same-day review, choose a publishing time after the draft time.';return;
        }
      }
      next.style=get('#plan-style').value;
      next.mode=get('#plan-image').value;
    }
    saving=true;
    dlg.setAttribute('aria-busy','true');
    warn.textContent='';
    try{await save(next);dlg.close()}
    catch(err){warn.textContent=err.message}
    finally{saving=false;dlg.removeAttribute('aria-busy')}
  }
  if(off)get('#keep-off').onclick=()=>submit(true);
  else get('#pause-plan').onclick=()=>submit(true,true);
  get('#save-plan').onclick=()=>submit(false);
  get('.plan-head button').onclick=()=>{if(!saving)dlg.close()};
  dlg.oncancel=e=>{if(saving)e.preventDefault()};
  const cleanup=()=>{window.removeEventListener('pagehide',cleanup);dlg.remove()};
  dlg.onclose=cleanup;
  window.addEventListener('pagehide',cleanup);
  sync();
  dlg.showModal();
}
