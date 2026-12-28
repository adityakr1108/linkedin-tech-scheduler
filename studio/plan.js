import {validType} from './post-types.js';
export const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
export const contexts={library:'Engineering library',news:'Latest tech news',notes:'My own notes',career:'Approved career facts'};
export const formats={auto:'Match post type',guide:'Breakdown',steps:'Checklist',brief:'Short take'};
export const images={auto:'Auto graphic',cover:'Headline cover',none:'Text only'};
export function clockText(minutes){
  return String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
}
export function displayTime(minutes){
  const hour=Math.floor(minutes/60);
  return (hour%12||12)+clockText(minutes).slice(2)+(hour<12?' AM':' PM');
}
export const draftMinutes=plan=>plan.hour*60+(plan.minute??0);
export const publishMinutes=plan=>plan.publishMinutes??540;
export const memberPublishMinutes=plan=>plan.publishMinutes??Math.max(540,Math.min(1439,(plan.hour+1)*60));
export const publishAt=(day,plan)=>Date.parse(day+'T'+clockText(publishMinutes(plan))+':00+05:30');
export function defaults(owner){
  return {paused:!owner,hour:8,...(owner?{minute:0,publishMinutes:540}:{reviewDays:0}),days:[null,{topic:'knowledge',context:'library'},null,null,{topic:'news',context:'news'},null,null],
    notes:'',perspective:'',style:'auto',mode:'auto',revision:''};
}
export function validatePlan(input,owner){
  if(!input||typeof input.paused!=='boolean'||!Number.isInteger(input.hour)||input.hour<0||input.hour>23||
    !Array.isArray(input.days)||input.days.length!==7||
    !Object.keys(formats).includes(input.style)||!Object.keys(images).includes(input.mode)||
    typeof input.notes!=='string'||input.notes.length>2000||typeof input.perspective!=='string'||input.perspective.length>240||
    typeof input.revision!=='string'||input.revision.length>64)return null;
  const {paused,hour,style,mode,revision}=input,notes=input.notes.trim(),perspective=input.perspective.trim();
  const minute=input.minute??0,publish=publishMinutes(input);
  if(owner&&(!Number.isInteger(minute)||minute<0||minute>59||!Number.isInteger(publish)||
    publish>=1440||publish<=hour*60+minute))return null;
  const reviewDays=input.reviewDays??0,memberPublish=memberPublishMinutes(input);
  if(!owner&&(!Number.isInteger(reviewDays)||reviewDays<0||reviewDays>30||
    !Number.isInteger(memberPublish)||memberPublish<0||memberPublish>=1440||
    (!reviewDays&&memberPublish<=hour*60)))return null;
  for(const rule of input.days){
    if(rule===null)continue;
    if(!validType(rule?.topic)||!Object.keys(contexts).includes(rule.context)||(owner&&rule.context==='career')||
      (rule.context==='notes'&&notes.length<20))return null;
  }
  if(!paused&&!input.days.some(Boolean))return null;
  return {paused,hour,...(owner?{minute,publishMinutes:publish}:{reviewDays,publishMinutes:memberPublish}),style,mode,notes,perspective,revision,days:input.days.map(r=>r&&({topic:r.topic,context:r.context}))};
}
