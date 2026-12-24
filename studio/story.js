// A compact, independently readable explanation for the graphic.
export function validStory(value){
  if(!value||typeof value!=='object'||!['flow','comparison','cause','schedule'].includes(value.kind)||
    typeof value.title!=='string'||!value.title.trim()||value.title.length>55||
    !Array.isArray(value.steps)||value.steps.length<2||value.steps.length>(value.kind==='schedule'?4:3))return null;
  const clean=s=>typeof s==='string'&&s.trim()&&!/[\x00-\x1f<>]/.test(s)?s.trim():null;
  const title=clean(value.title);
  const steps=value.steps.map(s=>({label:clean(s?.label),detail:clean(s?.detail)}));
  if(!title||steps.some(s=>!s.label||s.label.length>24||!s.detail||s.detail.length>72))return null;
  return {kind:value.kind,title,steps};
}
export function readStory(value){
  if(typeof value==='string'){try{return validStory(JSON.parse(value))}catch{return null}}
  return validStory(value);
}

const visualBrief='Create a visual that communicates the key idea independently. Use a short, specific title of at most 38 characters. '+
  'Choose "flow", "comparison", "cause" or "schedule". Use 2–3 meaningful steps, or 2–4 for a routine or timetable. '+
  'Each step has a label of at most 18 characters and a detail of at most 45 characters. '+
  'Use concrete terms, actions, contrasts or durations from the post. Every word must earn its place. '+
  'Avoid generic labels such as Context, Mechanism and Impact. Never copy a full paragraph or use ellipses. '+
  'Return the visual as a JSON object with kind, title and steps [{label,detail}].';
function strongVisual(value){
  const story=validStory(value);
  if(!story||story.title.length>42||story.steps.some(s=>s.label.length>20||s.detail.length>55)||
    /…|\.\.\./.test(story.title)||story.steps.some(s=>/…|\.\.\./.test(s.detail))||
    story.steps.every(s=>/^(context|mechanism|impact|overview|key points)$/i.test(s.label)))return null;
  return story;
}

export async function writeStory(complete,env,prompt,material){
  const result=await complete(env,prompt+
    ' Return a JSON object with "body" and "visual". The body is the plain-text post. '+
    'The visual field contains the following plan. '+visualBrief+' '+
    'Use only supported facts. Summarize concepts in fresh short phrases instead of copying sentences from the body. '+
    'For general topics, develop a helpful explanation from general knowledge. Return SKIP only when the requested type requires specific event evidence that is missing.',
    material);
  if(result==='SKIP')return {body:'SKIP',visual:null};
  try{
    const parsed=JSON.parse(result.replace(/^```(?:json)?\s*|\s*```$/gi,''));
    if(typeof parsed.body!=='string')throw Error();
    let visual=strongVisual(parsed.visual);
    // Repair a weak plan once without regenerating the approved text.
    if(!visual){
      try{
        const repair=await complete(env,visualBrief+' Return JSON only. Use only facts in the supplied post.',{body:parsed.body});
        visual=strongVisual(JSON.parse(repair.replace(/^```(?:json)?\s*|\s*```$/gi,'')));
      }catch{/* The renderer can still use a local fallback. */}
    }
    return {body:parsed.body,visual};
  }catch{
    // Older models can return plain text. Never treat malformed JSON as a post.
    if(/^[`{]/.test(result.trim()))throw Error('Invalid draft response');
    return {body:result,visual:null};
  }
}
