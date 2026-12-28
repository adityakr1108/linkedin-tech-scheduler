import {error,json} from './auth.js';
import {aiStatus,reserveAI} from './ai-access.js';
import {complete} from './writer.js';

const categories=[
  ['Readability',10,'Can a reviewer follow the extracted content?'],
  ['Structure and chronology',10,'Can a reviewer identify sections, roles and dates?'],
  ['Bullet clarity',15,'Do the bullets describe specific actions and context?'],
  ['Impact and ownership',15,'Does the resume show responsibility and outcomes?'],
  ['Role evidence',30,'Does the resume show skills applied in work relevant to the target role?'],
  ['Seniority evidence',20,'Does the resume show the scope and judgment expected at the target level?']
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
Keep each field under 240 characters. Do not echo contact details, identifiers, or links.`;

export function parseResumeReview(output,source){
  const raw=JSON.parse(output.replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi,''));
  const short=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
  if(!Array.isArray(raw.ratings)||raw.ratings.length!==categories.length||
    raw.ratings.some(r=>!Number.isInteger(r)||r<0||r>4)||!Array.isArray(raw.findings)||
    !Array.isArray(raw.assessments)||raw.assessments.length!==categories.length||
    !Array.isArray(raw.strengths)||!short(raw.summary,280))throw Error('Invalid rubric');
  const verifiedQuote=(value)=>typeof value==='string'&&(value===''||source.includes(value))?value:null;
  const strengths=raw.strengths.slice(0,3).flatMap(item=>{
    const heading=short(item?.heading,100),quote=verifiedQuote(item?.quote),why=short(item?.why,280);
    return heading&&quote&&why?[{heading,quote,why}]:[];
  });
  const findings=raw.findings.slice(0,6).flatMap(item=>{
    const quote=verifiedQuote(item?.quote),heading=short(item?.heading,100),issue=short(item?.issue,320);
    const why=short(item?.why,320),fix=short(item?.fix,460),rewrite=short(item?.rewrite,460);
    const category=Number.isInteger(item?.category)?categories[item.category]?.[0]:null;
    return heading&&issue&&why&&fix&&quote!==null&&category&&priorities.includes(item.priority)?
      [{heading,quote,issue,why,fix,rewrite:quote?rewrite:'',category,priority:item.priority}]:[];
  }).sort((a,b)=>priorities.indexOf(a.priority)-priorities.indexOf(b.priority));
  if(!findings.length)throw Error('No supported findings');
  const breakdown=categories.map(([label,max,criterion],i)=>{
    const item=raw.assessments[i],reason=short(item?.reason,280),nextStep=short(item?.nextStep,280);
    const quote=verifiedQuote(item?.quote);
    if(!reason||!nextStep||quote===null)throw Error('Invalid assessment evidence');
    return {label,max,criterion,rating:raw.ratings[i],points:max*raw.ratings[i]/4,reason,quote,nextStep};
  });
  const total=items=>items.reduce((sum,item)=>sum+item.points,0);
  return {rubric:'studio-resume-v2',summary:short(raw.summary,280),strengths,currentRole:short(raw.currentRole,100)||'Unclear',targetRole:short(raw.targetRole,100)||'General',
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
  try{
    const target=data.target.trim();
    const output=await complete({AI:env.AI},prompt,{resume:text,target,level:data.level},4600);
    const report=parseResumeReview(output,text);
    return json({...report,targetRole:target||report.targetRole,level:data.level||report.level});
  }catch{return error('Studio could not generate a complete review. Try again or paste the resume text if the file is difficult to read.',502)}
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
