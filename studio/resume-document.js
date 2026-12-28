import {findResumePassage} from './resume-edit.js';
import {resumeLinkUrl} from './resume-links.js';

const headings=/^(?:(?:career|professional|technical|relevant|work|academic)\s+)*(?:summary|profile|skills|experience|employment|education|projects?|certifications?|achievements?|awards?|publications?|languages|interests|volunteering|references|training|honors|coursework)\s*:?$/i;
const bullet=/^\s*[•▪◦‣·]\s*|^\s*[-*]\s+/;
const dateRange=/\b(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+)?(?:19|20)\d{2}\s*[-–—]\s*(?:present|current|(?:[A-Za-z]{3,9}\s+)?(?:19|20)\d{2})\b/i;

export function resumeBlockType(text,first=false){
  const value=text.trim();
  if(headings.test(value))return 'heading';
  if(first&&value.length<=70&&!/[@\d]/.test(value))return 'title';
  if(bullet.test(value))return 'bullet';
  if(dateRange.test(value))return 'entry';
  return 'body';
}

export function resumeBlocks(text){
  const lines=text.replace(/\r\n?/g,'\n').trim().split('\n');
  let beforeSections=true;
  return lines.map((text,index)=>{
    const type=resumeBlockType(text,index===0);
    if(type==='heading'||type==='entry'||type==='bullet')beforeSections=false;
    return {text,type:beforeSections&&type==='body'&&/[@|]|https?:|linkedin\.com|github\.com/i.test(text)?'contact':type};
  });
}

export function pdfResumeBlocks(items,width,firstPage,previous=null,annotations=[]){
  const anchors=annotations.flatMap(annotation=>{
    const url=resumeLinkUrl(annotation.url);
    return annotation.subtype==='Link'&&url&&Array.isArray(annotation.rect)?[{url,rect:annotation.rect}]:[];
  });
  const rows=[];
  for(const item of items){
    if(typeof item.str!=='string'||!item.str.trim())continue;
    const [,,,,x,y]=item.transform;
    let row=rows.find(candidate=>Math.abs(candidate.y-y)<2);
    if(!row){row={y,items:[]};rows.push(row)}
    const end=x+item.width;
    const anchor=anchors.find(({rect:[left,bottom,right,top]})=>y>=bottom-2&&y<=top+2&&
      Math.min(end,right)-Math.max(x,left)>=item.width*.55&&item.width>0);
    row.items.push({x,end,size:item.height,font:item.fontName,url:anchor?.url,text:item.str.replace(/[\uE000-\uF8FF]/gu,'').trim()});
  }
  const ordered=rows.sort((a,b)=>b.y-a.y).map(row=>({...row,items:row.items.filter(item=>item.text).sort((a,b)=>a.x-b.x)}))
    .filter(row=>row.items.length);
  const middle=width/2;
  const paired=ordered.filter(({items})=>items.some(item=>item.end<middle-9)&&items.some(item=>item.x>middle+9)&&
    !items.some(item=>item.x<=middle+9&&item.end>=middle-9));
  const twoColumns=paired.length>=5&&paired.length>=ordered.length*.45;
  const flow=twoColumns?[...ordered.map(row=>({...row,items:row.items.filter(item=>item.x<=middle)})),
    ...ordered.map(row=>({...row,items:row.items.filter(item=>item.x>middle)}))].filter(row=>row.items.length):ordered;
  const blocks=[];
  let prev=previous,beforeSections=firstPage;
  for(const {items:rowItems,y} of flow){
    const join=segments=>segments.map(item=>item.text).join(' ').replace(/\s+([,.;:!?])/g,'$1');
    const contactRow=beforeSections&&rowItems.some(item=>item.url||/^\+\d/.test(item.text));
    const items=contactRow?rowItems.filter((item,index)=>{
      const next=rowItems[index+1];
      return !(Array.from(item.text).length===1&&!item.url&&!/[|+\p{N}]/u.test(item.text)&&next&&
        next.font!==item.font&&(next.url||/^\+\d/.test(next.text))&&next.x-item.end<12);
    }):rowItems;
    const raw=join(items);
    const left=items[0].x,right=items.at(-1).end,size=Math.max(...items.map(item=>item.size));
    let type=resumeBlockType(raw,firstPage&&blocks.length===0);
    const centered=Math.abs((left+right)/2-middle)<width*.07;
    if(type==='heading'||type==='entry'||type==='bullet')beforeSections=false;
    if(beforeSections&&centered&&type==='body')type='contact';
    // A wrapped list continuation shares the text indent and leading, while each job starts a new dated row.
    const sameParagraph=type==='body'&&prev?.block.type==='bullet'&&left>=prev.left-1&&
      y<prev.y&&prev.y-y<=Math.max(17,size*1.6);
    const pageContinuation=!blocks.length&&!firstPage&&type==='body'&&prev?.block.type==='bullet'&&left>prev.left+2;
    if(sameParagraph||pageContinuation){
      const tail=prev.block.text;
      const hyphenJoin=/[\p{L}]-$/u.test(tail)&&/^\p{Ll}/u.test(raw);
      prev.block.text=tail+(hyphenJoin?'':' ')+raw;
      prev={...prev,y};
      continue;
    }
    let text=raw;
    if(!twoColumns&&(type==='entry'||(type==='body'&&prev?.block.type==='entry'))){
      const split=items.findIndex((item,index)=>index>0&&item.x-items[index-1].end>=22&&item.x>=width*.5);
      if(split>0&&right>=width*.78){
        text=join(items.slice(0,split))+'\t'+join(items.slice(split));
        if(type==='body')type='detail';
      }
    }
    const block={text,type};
    const links=[];
    for(let i=0;i<items.length;i++){
      const item=items[i];
      if(item.url){
        const run=[item];
        while(items[i+1]?.url===item.url)run.push(items[++i]);
        links.push({label:join(run),url:item.url});
      }else if(type==='contact'&&/^\+\d[\d(). -]{6,}$/.test(item.text)){
        links.push({label:item.text,url:'tel:'+item.text.replace(/[^+\d]/g,'')});
      }
    }
    if(links.length)block.links=links;
    blocks.push(block);
    prev={block,left,y};
  }
  return {blocks,last:prev};
}

export const resumeDocumentText=blocks=>blocks.map(block=>block.text).join('\n');

export function resumeHighlights(blocks,findings){
  const text=resumeDocumentText(blocks);
  const ranges=findings.flatMap((finding,index)=>{
    const range=findResumePassage(text,finding.quote);
    return range?[{...range,index}]:[];
  });
  let offset=0;
  return blocks.map(block=>{
    const start=offset;
    offset+=block.text.length+1;
    return ranges.filter(range=>range.start<offset-1&&range.end>start)
      .map(range=>({start:Math.max(0,range.start-start),end:Math.min(block.text.length,range.end-start),index:range.index}));
  });
}

export function replaceResumePassage(blocks,range,rewrite){
  let offset=0;
  const updated=[];
  for(const block of blocks){
    const start=offset,end=start+block.text.length;
    offset=end+1;
    if(end<range.start||start>=range.end){updated.push(block);continue}
    const prefix=block.text.slice(0,Math.max(0,range.start-start));
    const suffix=block.text.slice(Math.min(block.text.length,range.end-start));
    if(start<=range.start&&end>=range.start){
      const lines=(prefix+rewrite+suffix).split('\n');
      updated.push(...lines.map((text,index)=>({...(!index?block:{}),text,type:index?'body':block.type})));
    }else if(suffix){
      updated.at(-1).text+=suffix;
    }
  }
  return updated;
}
