import {send,upload} from './beta-publish.js';

const windowMs=10*60000;
const api='https://api.linkedin.com/v2/ugcPosts';

async function notify(env,row,reason){
  const marked=await env.DB.prepare("UPDATE reviews SET source=json_set(source,'$.publishNotice',?) WHERE id=? AND json_extract(source,'$.publishNotice') IS NULL RETURNING id")
    .bind(reason,row.id).first();
  if(!marked)return;
  try{
    await env.MAIL.send({from:{name:'Aditya Studio',email:'contact@adityakr1108.tech'},to:env.STUDIO_OWNER,
      subject:'Studio publishing needs attention',
      text:'Your post for '+row.day+' could not be confirmed. '+reason+
        ' Open https://studio.adityakr1108.tech and check LinkedIn before rescheduling.'});
  }catch{console.error('studio_publish_notification_failed')}
}

export async function publishDue(env,time=Date.now()){
  if(env.OWNER_PUBLISHING_ENABLED!=='true')return;
  const member=env.STUDIO_MEMBER?.trim(),token=env.LINKEDIN_ACCESS_TOKEN?.trim();
  if(!member||!token||!env.STUDIO_OWNER||!env.MAIL){
    console.error('studio_publisher_configuration_missing');return;
  }
  const now=Date.now();
  const uncertain=await env.DB.prepare("SELECT id,day FROM reviews WHERE member=? AND test=0 AND state='claimed' AND deadline<? AND deadline>=? AND json_extract(source,'$.publishNotice') IS NULL LIMIT 20")
    .bind(member,now-windowMs,now-86400000).all();
  for(const row of uncertain.results)await notify(env,row,'Delivery is unconfirmed. Check LinkedIn before rescheduling.');
  // Never catch up an old publication after the bounded window.
  const stale=await env.DB.prepare("SELECT id,day FROM reviews WHERE member=? AND test=0 AND state='approved' AND deadline<? AND deadline>=? AND json_extract(source,'$.publishNotice') IS NULL AND NOT EXISTS(SELECT 1 FROM owner_schedules WHERE member=reviews.member AND json_extract(plan,'$.paused')=1) LIMIT 20")
    .bind(member,now-windowMs,now-86400000).all();
  for(const row of stale.results)await notify(env,row,'The publishing window expired.');
  const due=await env.DB.prepare("SELECT id,day,body,visual,version FROM reviews WHERE member=? AND test=0 AND state='approved' AND deadline<=? AND deadline>=? AND NOT EXISTS(SELECT 1 FROM owner_schedules WHERE member=reviews.member AND json_extract(plan,'$.paused')=1) LIMIT 5")
    .bind(member,now,now-windowMs).all();
  for(const row of due.results){
    const claim=await env.DB.prepare("UPDATE reviews SET state='claimed' WHERE id=? AND version=? AND state='approved' AND NOT EXISTS(SELECT 1 FROM owner_schedules WHERE member=reviews.member AND json_extract(plan,'$.paused')=1) RETURNING id")
      .bind(row.id,row.version).first();
    if(!claim)continue;
    const author='urn:li:person:'+member;
    let started=false;
    try{
      const content={shareCommentary:{text:row.body},shareMediaCategory:'NONE'};
      if(row.visual){
        const asset=await upload(author,token,row.visual);
        content.shareMediaCategory='IMAGE';content.media=[{status:'READY',media:asset}];
      }
      started=true;
      const result=await send(api,token,{author,lifecycleState:'PUBLISHED',
        specificContent:{'com.linkedin.ugc.ShareContent':content},
        visibility:{'com.linkedin.ugc.MemberNetworkVisibility':'PUBLIC'}});
      if(result.status===201){
        await env.DB.prepare("UPDATE reviews SET state='published' WHERE id=? AND version=? AND state='claimed'")
          .bind(row.id,row.version).run();
      }else if(result.status===429){
        // An explicit rate-limit rejection can be retried on the next tick.
        await env.DB.prepare("UPDATE reviews SET state='approved' WHERE id=? AND version=? AND state='claimed'")
          .bind(row.id,row.version).run();
      }else if([400,401,403,422].includes(result.status)){
        await env.DB.prepare("UPDATE reviews SET state='rejected' WHERE id=? AND version=? AND state='claimed'")
          .bind(row.id,row.version).run();
        await notify(env,row,'LinkedIn rejected the request (HTTP '+result.status+').');
      }else await notify(env,row,'LinkedIn delivery is unconfirmed. Check your profile.');
    }catch{
      if(!started){
        await env.DB.prepare("UPDATE reviews SET state='approved' WHERE id=? AND version=? AND state='claimed'")
          .bind(row.id,row.version).run();
      }else{
        await notify(env,row,'LinkedIn delivery is unconfirmed. Check your profile.');
      }
    }
  }
}
