import {error,json} from './auth.js';
import {aiStatus,reserveAI} from './ai-access.js';
import {complete} from './writer.js';

const categories=[
  ['Readability',10,'Can a reviewer follow the extracted content?','Keep paragraphs short and use plain section headings and consistent bullets.'],
  ['Structure and chronology',10,'Can a reviewer identify sections, roles and dates?','Group experience by role and use a consistent month-and-year format.'],
  ['Bullet clarity',15,'Do the bullets describe specific actions and context?','Start with what you did, name the thing you worked on, and add relevant context.'],
  ['Impact and ownership',15,'Does the resume show responsibility and outcomes?','Describe what you owned and the outcome. Add a measured result only if you can verify it.'],
  ['Role evidence',30,'Does the resume show skills applied in work relevant to the target role?','Connect a key skill for the target role to a concrete project and explain how you used it.'],
  ['Seniority evidence',20,'Does the resume show the scope and judgment expected at the target level?','Describe a decision you made, the scope you owned, and who or what your work affected.']
];
const priorities=['high','medium','low'];
const prompt=`You are reviewing a resume for its author. Evaluate the supplied evidence, never protected traits or employer or school prestige.
Infer current designation from work history. Use the supplied target role and level, or use the current role and infer its level from scope.
Return JSON only with currentRole, targetRole, level, summary, ratings, assessments, strengths and findings.
The six ratings are in this order: readability of the extracted text; recognizable sections and dates; specificity of bullets; evidence of outcomes and ownership;
demonstrated skills for the target role; evidence of scope for the target seniority. Use 0 for absent, 1 for weak, 2 for partial, 3 for good, 4 for strong.
Give six assessments in the same order. Each has reason, quote (exact substring or empty for missing evidence), and nextStep (a concrete way to improve or preserve this category).
Give up to three strengths with heading, quote (required exact substring), and why. Use an empty strengths array if none can be supported.
Give three to six distinct findings when supported. Each has heading, category (zero-based rating index), priority (high, medium, or low), quote (exact substring or empty when no evidence exists), issue, why, fix, and rewrite (empty if unsupported).
For role fit, differentiate a skill being named from a skill demonstrated through specific work. For seniority, explain gaps in scope, ownership or decisions using the target level. Treat missing evidence as a resume gap.
Use summary to briefly explain the overall fit. Keep title and seniority grounded in explicit work history and scope. Dates or job titles alone are insufficient evidence of seniority.
Never invent metrics, employers, qualifications, dates, achievements, or responsibilities. Do not claim to test an ATS or predict hiring.
Keep each field under 240 characters. Do not echo contact details, identifiers, or links.
Copy quotes as written, including line breaks if a passage wraps. Use an empty quote when you are unsure. Put ratings first in the JSON object.`;

function resumeQuote(value,source){
  const quote=typeof value==='string'?value.trim():'';
  if(!quote||quote.length>400)return '';
  if(source.includes(quote))return quote;
  // PDF text extraction can replace a visual line wrap with whitespace.
  const words=quote.split(/\s+/);
  const pattern=words.map(word=>word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\s+');
  return source.match(new RegExp(pattern))?.[0]||'';
}

export function parseResumeReview(output,source){
  const raw=JSON.parse(output.slice(output.indexOf('{'),output.lastIndexOf('}')+1));
  const short=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
  const ratings=Array.isArray(raw?.ratings)?raw.ratings.map(value=>typeof value==='string'&&/^[0-4]$/.test(value.trim())?Number(value):value):[];
  if(ratings.length!==categories.length||ratings.some(r=>!Number.isInteger(r)||r<0||r>4))throw Error('Invalid rubric ratings');
  const entries=value=>Array.isArray(value)?value:[];
  const strengths=entries(raw.strengths).slice(0,3).flatMap(item=>{
    const heading=short(item?.heading,100),quote=resumeQuote(item?.quote,source),why=short(item?.why,280);
    return heading&&quote&&why?[{heading,quote,why}]:[];
  });
  const findings=entries(raw.findings).slice(0,6).flatMap(item=>{
    const quote=resumeQuote(item?.quote,source),heading=short(item?.heading,100),issue=short(item?.issue,320);
    const why=short(item?.why,320),fix=short(item?.fix,460),rewrite=short(item?.rewrite,460);
    const category=Number.isInteger(item?.category)?categories[item.category]?.[0]:null;
    const priority=priorities.includes(item?.priority)?item.priority:'medium';
    return heading&&issue&&why&&fix&&(!short(item?.quote,400)||quote)?
      [{heading,quote,issue,why,fix,rewrite:quote?rewrite:'',category:category||'Resume feedback',priority}]:[];
  }).sort((a,b)=>priorities.indexOf(a.priority)-priorities.indexOf(b.priority));
  const assessments=entries(raw.assessments);
  const breakdown=categories.map(([label,max,criterion,guidance],i)=>{
    const item=assessments[i],quote=resumeQuote(item?.quote,source);
    const usable=!short(item?.quote,400)||quote;
    const reason=(usable&&short(item?.reason,280))||'A verified explanation was unavailable for this rating.';
    const nextStep=(usable&&short(item?.nextStep,280))||guidance;
    return {label,max,criterion,rating:ratings[i],points:max*ratings[i]/4,reason,quote,nextStep};
  });
  if(!findings.length){
    for(const item of [...breakdown].sort((a,b)=>a.rating-b.rating||b.max-a.max).slice(0,2)){
      findings.push({heading:'Review '+item.label.toLowerCase(),category:item.label,priority:item.rating<2?'high':'medium',
        quote:item.quote,issue:item.reason,why:item.criterion,fix:item.nextStep,rewrite:''});
    }
  }
  const total=items=>items.reduce((sum,item)=>sum+item.points,0);
  return {rubric:'studio-resume-v2',summary:short(raw.summary,280)||'Start with the priority items, then expand the score breakdown for each rating.',strengths,currentRole:short(raw.currentRole,100)||'Unclear',targetRole:short(raw.targetRole,100)||'General',
    level:short(raw.level,40)||'Unclear',score:Math.round(total(breakdown)),quality:total(breakdown.slice(0,4)),
    fit:total(breakdown.slice(4)),breakdown,findings};
}

export async function reviewResume(env,member,data){
  if(typeof data.text!=='string'||data.text.trim().length<120||data.text.length>9000||
    typeof data.target!=='string'||data.target.length>100||!['','Entry','Mid','Senior','Lead'].includes(data.level))
    return error('Upload a readable resume and enter a valid target role.');
  const status=await aiStatus(env,member);
  if(status.status!=='approved')return error('Request AI access before reviewing a resume.',403);
  // Redact common contact details a second time at the provider boundary.
  const text=data.text.trim().replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g,'[email removed]')
    .replace(/https?:\/\/\S+/gi,'[link removed]').replace(/(?:\+?\d[ ().-]*){10,}/g,'[number removed]');
  if(!await reserveAI(env,member,3))return error('A resume review is unavailable within the current AI allowance. Check your usage in My profile.',429);
  const target=data.target.trim();
  const material={resume:text,target,level:data.level};
  const provider={AI:env.AI};
  let report;
  let stage='provider';
  try{
    const output=await complete(provider,prompt,material,4600);
    stage='output';
    report=parseResumeReview(output,text);
  }
  catch(err){
    const reason=stage==='provider'?'provider_failed':err instanceof SyntaxError?'invalid_json':'invalid_ratings';
    console.warn('studio_resume_review_retry',reason);
    try{
      const concise=prompt+' For this response omit assessments and strengths. Return six ratings, a summary, and up to three concise findings.';
      report=parseResumeReview(await complete(provider,concise,material,2400),text);
    }catch{
      console.warn('studio_resume_review_recovery_failed');
      return error(stage==='provider'?'The AI service could not finish the review. Try again shortly.':
        'The AI response was incomplete. Try reviewing the resume again.',502);
    }
  }
  return json({...report,targetRole:target||report.targetRole,level:data.level||report.level});
}

export async function careerFacts(env,member,data){
  if(data.remove){
    if(typeof data.remove!=='string'||data.remove.length>36)return error('Choose a career fact.');
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM beta_publications WHERE member=? AND post IN
        (SELECT post FROM beta_fact_drafts d JOIN beta_career_facts f ON f.id=d.fact WHERE f.id=? AND f.member=?)
        AND EXISTS(SELECT 1 FROM beta_posts p WHERE p.id=beta_publications.post AND p.status='draft')`)
        .bind(member,data.remove,member),
      env.DB.prepare('DELETE FROM beta_career_facts WHERE id=? AND member=?').bind(data.remove,member)
    ]);
  }else if(data.body!==undefined){
    const body=typeof data.body==='string'?data.body.trim():'';
    if(body.length<20||body.length>650||data.approved!==true)return error('Confirm a public-ready fact of 20–650 characters.');
    const row=await env.DB.prepare(`INSERT INTO beta_career_facts(id,member,body,milestone,created)
      SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM beta_career_facts WHERE member=?) < 25 RETURNING id`)
      .bind(crypto.randomUUID(),member,body,Number(data.milestone===true),Date.now(),member).first();
    if(!row)return error('Remove an old fact before saving another.',409);
  }
  const {results}=await env.DB.prepare('SELECT id,body,milestone FROM beta_career_facts WHERE member=? ORDER BY created DESC')
    .bind(member).all();
  return json({facts:results});
}
