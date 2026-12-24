import {validType} from './post-types.js';
export const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
export const contexts={library:'Engineering library',news:'Latest tech news',notes:'My own notes'};
export const formats={auto:'Match post type',guide:'Breakdown',steps:'Checklist',brief:'Short take'};
export const images={auto:'Auto graphic',cover:'Headline cover',none:'Text only'};
export function defaults(owner){
  return {paused:!owner,hour:8,days:[null,{topic:'knowledge',context:'library'},null,null,{topic:'news',context:'news'},null,null],
    notes:'',perspective:'',style:'auto',mode:'auto',revision:''};
}
export function validatePlan(input,owner){
  if(!input||typeof input.paused!=='boolean'||!Number.isInteger(input.hour)||input.hour<0||input.hour>23||
    (owner&&input.hour!==8)||!Array.isArray(input.days)||input.days.length!==7||
    !Object.keys(formats).includes(input.style)||!Object.keys(images).includes(input.mode)||
    typeof input.notes!=='string'||input.notes.length>2000||typeof input.perspective!=='string'||input.perspective.length>240||
    typeof input.revision!=='string'||input.revision.length>64)return null;
  const {paused,hour,style,mode,revision}=input,notes=input.notes.trim(),perspective=input.perspective.trim();
  for(const rule of input.days){
    if(rule===null)continue;
    if(!validType(rule?.topic)||!Object.keys(contexts).includes(rule.context)||
      (rule.context==='notes'&&notes.length<20))return null;
  }
  if(!paused&&!input.days.some(Boolean))return null;
  return {paused,hour,style,mode,notes,perspective,revision,days:input.days.map(r=>r&&({topic:r.topic,context:r.context}))};
}
