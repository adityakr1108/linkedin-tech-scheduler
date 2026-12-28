import {findResumePassage} from './resume-edit.js';

export function resumeLinkUrl(value){
  if(typeof value!=='string')return '';
  try{
    const url=new URL(value);
    return ['https:','http:','mailto:','tel:'].includes(url.protocol)&&!url.username&&!url.password?url.href:'';
  }catch{return ''}
}

export function resumeLinkIcon(url){
  const {protocol,hostname}=new URL(url);
  if(protocol==='mailto:')return '✉';
  if(protocol==='tel:')return '☎';
  if(/(^|\.)linkedin\.com$/.test(hostname))return 'in';
  if(/(^|\.)github\.com$/.test(hostname))return '↗';
  if(/(^|\.)leetcode\.com$/.test(hostname))return '‹/›';
  return '↗';
}

export function resumeLinkSpans(text,links=[]){
  return links.flatMap(({label,url})=>{
    const range=findResumePassage(text,label),href=resumeLinkUrl(url);
    return range&&href?[{...range,href}]:[];
  }).sort((a,b)=>a.start-b.start)
    .filter((link,i,all)=>i===0||link.start>=all[i-1].end);
}
