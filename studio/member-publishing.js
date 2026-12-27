import {savedMemberConnection} from './beta.js';
import {send,upload} from './beta-publish.js';

export async function nextMemberPublication(db){
  const row=await db.prepare("SELECT MIN(q.publish_at) AS at FROM beta_publications q JOIN beta_posts p ON p.id=q.post AND p.version=q.version WHERE q.failure IS NULL AND p.status='draft'").first();
  return row?.at??null;
}

export async function publishMemberDue(env,now=Date.now()){
  const db=env.DB;
  const due=await db.prepare("SELECT q.*,p.body FROM beta_publications q JOIN beta_posts p ON p.id=q.post AND p.version=q.version WHERE q.failure IS NULL AND q.publish_at<=? AND p.status='draft' ORDER BY q.publish_at LIMIT 5")
    .bind(now).all();
  for(const row of due.results){
    const fail=message=>db.prepare('UPDATE beta_publications SET failure=? WHERE post=? AND version=?')
      .bind(message,row.post,row.version).run();
    if(now-row.publish_at>600000){await fail('Publishing window expired. Review and schedule again.');continue}
    let connection;
    try{connection=await savedMemberConnection(env,row.member)}catch{}
    if(!connection){await fail('Reconnect LinkedIn in Account before scheduling again.');continue}
    const claim=await db.prepare("UPDATE beta_posts SET status='sending' WHERE id=? AND member=? AND version=? AND status='draft' AND EXISTS(SELECT 1 FROM beta_publications q JOIN beta_members m ON m.member=q.member WHERE q.post=beta_posts.id AND q.version=beta_posts.version AND q.failure IS NULL AND m.revoked_at IS NULL) RETURNING id")
      .bind(row.post,row.member,row.version).first();
    if(!claim)continue;
    let status='draft',failure='Image preparation failed. Review the attachment.';
    try{
      const {subject,token}=connection;
      const author='urn:li:person:'+subject;
      const content={shareCommentary:{text:row.body},shareMediaCategory:'NONE'};
      if(row.visual!=='none'){
        const asset=await upload(author,token,row.visual);
        content.shareMediaCategory='IMAGE';content.media=[{status:'READY',media:asset}];
      }
      status='unconfirmed';
      const result=await send('https://api.linkedin.com/v2/ugcPosts',token,{author,lifecycleState:'PUBLISHED',
        specificContent:{'com.linkedin.ugc.ShareContent':content},visibility:{'com.linkedin.ugc.MemberNetworkVisibility':'PUBLIC'}});
      if(result.status===201)status='published';
      else if([400,401,403,422,429].includes(result.status)){
        status='draft';failure='LinkedIn rejected publishing (HTTP '+result.status+'). Review and schedule again.';
      }
    }catch{}
    if(status==='draft'){
      await db.prepare("UPDATE beta_posts SET status='draft' WHERE id=? AND version=? AND status='sending'").bind(row.post,row.version).run();
      await fail(failure);
    }else{
      await db.prepare("UPDATE beta_posts SET status=?,version=version+1,modified=? WHERE id=? AND version=? AND status='sending'")
        .bind(status,now,row.post,row.version).run();
    }
  }
}
