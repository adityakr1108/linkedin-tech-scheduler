import {error,json} from './auth.js';
import {aiStatus,reserveAI} from './ai-access.js';
import {complete} from './writer.js';

const categories=[
  ['Readability',10],['Structure and chronology',10],['Bullet clarity',15],
  ['Impact and ownership',15],['Role evidence',30],['Seniority evidence',20]
];
const prompt=`You are reviewing a resume for its author. Evaluate the supplied evidence, never protected traits or employer or school prestige.
Infer current designation from work history. Use the supplied target role and level, or use the current role and infer its level from scope.
Return JSON only with currentRole, targetRole, level, ratings (six integers from 0 to 4), and findings (up to six objects, sorted by priority).
The six ratings are in this order: readability of the extracted text; recognizable sections and dates; specificity of bullets; evidence of outcomes and ownership;
demonstrated skills for the target role; evidence of scope for the target seniority. Use 0 for absent, 1 for weak, 2 for partial, 3 for good, 4 for strong.
Each finding must have heading, quote (exact substring of resume or empty if evidence is missing), issue, why, fix, and rewrite (empty if unsupported).
Include a strong point and at least three distinct practical improvements when the evidence supports them.
Never invent metrics, employers, qualifications, dates, achievements, or responsibilities. Do not claim to test an ATS or predict hiring.
Keep each field under 280 characters. Do not echo contact details, identifiers, or links.`;

export function parseResumeReview(output,source){
  const raw=JSON.parse(output.replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi,''));
  const short=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
  if(!Array.isArray(raw.ratings)||raw.ratings.length!==categories.length||
    raw.ratings.some(r=>!Number.isInteger(r)||r<0||r>4)||!Array.isArray(raw.findings))throw Error('Invalid rubric');
  const findings=raw.findings.slice(0,6).flatMap(item=>{
    const quote=short(item?.quote,280),heading=short(item?.heading,100),issue=short(item?.issue,320);
    const why=short(item?.why,320),fix=short(item?.fix,460),rewrite=short(item?.rewrite,460);
    return heading&&issue&&why&&fix&&(!quote||source.includes(quote))?[{heading,quote,issue,why,fix,rewrite}]:[];
  });
  if(!findings.length)throw Error('No supported findings');
  const breakdown=categories.map(([label,max],i)=>({label,max,points:max*raw.ratings[i]/4}));
  const total=items=>items.reduce((sum,item)=>sum+item.points,0);
  return {rubric:'studio-resume-v1',currentRole:short(raw.currentRole,100)||'Unclear',targetRole:short(raw.targetRole,100)||'General',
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
  if(!await reserveAI(env,member,3))return error('Your AI allowance is unavailable. A resume review uses 3 units.',429);
  try{
    const output=await complete({AI:env.AI},prompt,{resume:text,target:data.target.trim(),level:data.level},2800);
    return json(parseResumeReview(output,text));
  }catch{return error('A reliable review could not be generated. Try again with a clearer resume.',502)}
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
