import {findResumePassage} from './resume-edit.js';

const headings=/^(?:(?:career|professional|technical|relevant|work|academic)\s+)*(?:summary|profile|skills|experience|employment|education|projects?|certifications?|achievements?|awards?|publications?|languages|interests|volunteering|references|training|honors|coursework)\s*:?$/i;
const bullet=/^\s*[•▪◦‣·]\s*|^\s*[-*]\s+/;

export function resumeBlocks(text){
  const lines=text.replace(/\r\n?/g,'\n').trim().split('\n');
  return lines.map((text,index)=>{
    const value=text.trim();
    const type=index===0&&value.length<=70&&!/[@\d]/.test(value)?'title':
      headings.test(value)?'heading':bullet.test(value)?'bullet':'body';
    return {text,type};
  });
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
      updated.push(...lines.map((text,index)=>({text,type:index? 'body':block.type})));
    }else if(suffix){
      updated.at(-1).text+=suffix;
    }
  }
  return updated;
}
