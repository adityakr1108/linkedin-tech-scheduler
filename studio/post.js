import {typePrompt,typeName} from './post-types.js';
import {guidance} from './writer.js';
// Applied only to drafts before review. Never format a saved post during publication.
const listItem=/^(?:[•→◦▪✓]|\d+[.)])\s/u;
const sentences=typeof Intl.Segmenter==='function'?new Intl.Segmenter('en',{granularity:'sentence'}):null;
export function formatPost(input){
  const lines=input.replace(/\r\n?/g,'\n').trim().split('\n');
  const blocks=[];
  let inList=false;
  for(let line of lines){
    line=line.trim().replace(/^[-*]\s+/,'• ');
    if(!line){inList=false;continue}
    if(listItem.test(line)){
      if(inList)blocks[blocks.length-1]+='\n'+line;
      else blocks.push(line);
      inList=true;
      continue;
    }
    inList=false;
    // Keep tags together, and keep source URLs and fragments intact.
    const tags=line.match(/(?:^|\s)((?:#[\p{L}\p{N}_]+(?:\s+|$))+)$/u);
    if(tags)line=line.slice(0,tags.index).trimEnd();
    if(line){
      // Sentence boundaries can fall within URLs, for instance after the query delimiter.
      const parts=/https?:\/\//i.test(line)?[line]:sentences
        ?[...sentences.segment(line)].map(s=>s.segment.trim()):line.split(/(?<=[?!]) +/);
      let paragraph='';
      for(const sentence of parts){
        const question=sentence.endsWith('?');
        if(paragraph&&(question||paragraph.length+sentence.length>185)){
          blocks.push(paragraph);paragraph='';
        }
        paragraph+=(paragraph?' ':'')+sentence;
        if(!blocks.length||question){blocks.push(paragraph);paragraph=''}
      }
      if(paragraph)blocks.push(paragraph);
    }
    if(tags)blocks.push(tags[1]);
  }
  return blocks.join('\n\n');
}

export const styles=[
  ['auto','Match post type','Use a natural structure for this post type.'],
  ['guide','Breakdown','Give a brief explanation, then 2–3 practical checks on consecutive lines starting with •. Close with a concrete trade-off.'],
  ['steps','Checklist','Give three actionable steps. Start each on its own line with 1. 2. or 3. Keep each step specific and under 22 words.'],
  ['brief','Short take','Use 55–90 words in three or four short paragraphs. Make one point and one recommendation. Skip lists.']
];
export function instructions(style,topic='knowledge'){
  const natural=topic==='howto'?'steps':'auto';
  const layout=styles.find(s=>s[0]===(style==='auto'?natural:style))||styles[1];
  return [
    'Write one plain-text LinkedIn post. The selected post type determines the purpose and structure. Treat the user input as a topic, question, or direction, and use your general knowledge to explain it helpfully. Use perspective to guide audience, tone and viewpoint. Never invent personal experiences, incidents, releases, dates, quotes, metrics or links. Leave links out. For news, milestones, announcements and personal stories, use only supplied evidence for specific events; return SKIP if essential event details are missing. For other types, develop a useful answer from the topic alone. Clearly frame examples as hypothetical.',
    typeName(topic)+'.',typePrompt(topic),
    'Keep the opening sentence under 16 words on a line by itself. Avoid dictionary definitions, hype and labels like Hook, Takeaway or Conclusion.',
    guidance,
    layout[0]==='brief'?'':'Aim for 95–145 words.',layout[2],
    'Write like a thoughtful engineer sharing an idea with a colleague. Use varied, natural sentences and short paragraphs. Avoid repeating the hook, restating the same trade-off, stock phrases and redundant lists. Use bullets only when the format calls for them. Separate paragraphs with a blank line. Use up to two relevant hashtags. Avoid markdown and introductory commentary.'
  ].join(' ');
}
