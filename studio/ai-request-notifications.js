import {directoryName} from './directory-name.js';
import {sendStudioEmail} from './public-email.js';

const reviewUrl='https://studio.adityakr1108.tech/beta/ai-requests';
const retryWindow=23*3600000;
const escapeHtml=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

function requestEmail({name,number,reason,requested_at,units}){
  const member=(name||'Member')+' · #'+number;
  const time=new Date(requested_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST';
  const title=units?'New extra AI usage request':'New AI access request';
  const requested=units?units+' extra AI '+(units===1?'unit':'units'):'AI access';
  return {
    subject:title+' in Studio',
    text:`${member} requested ${requested} on ${time}.\n\nReason\n${reason}\n\nReview the request in Studio\n${reviewUrl}`,
    html:`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <body style="margin:0;background:#f4f3f0;color:#18191d;font:16px/1.6 Arial,sans-serif">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
      <table role="presentation" cellpadding="0" cellspacing="0" width="560" style="width:100%;max-width:560px;background:#fff;border:1px solid #e5e3e0;border-radius:16px;text-align:left">
      <tr><td style="padding:20px 26px;border-bottom:1px solid #e5e3e0;font:bold 24px Arial">Studio<span style="color:#f2542e">.</span></td></tr>
      <tr><td style="padding:24px 26px"><h1 style="font:bold 26px Arial;margin:0 0 12px">${title}</h1>
      <p style="margin:0 0 18px"><strong>${escapeHtml(member)}</strong><br>Requested ${requested}<br><span style="color:#58595f">${escapeHtml(time)}</span></p>
      <div style="background:#f7f6f4;border-radius:10px;padding:14px 16px;overflow-wrap:anywhere"><strong>Reason for request</strong>
      <p style="margin:6px 0 0">${escapeHtml(reason).replaceAll('\n','<br>')}</p></div>
      <p style="margin:18px 0">Open the admin workspace to review the request and check the shared AI budget.</p>
      <a href="${reviewUrl}" style="display:inline-block;background:#ff5b32;color:#18191d;text-decoration:none;font-weight:bold;padding:10px 16px;border-radius:8px">Review request</a></td></tr>
      <tr><td style="padding:14px 26px;border-top:1px solid #e5e3e0;font-size:13px;color:#58595f">Studio admin notification</td></tr>
      </table></td></tr></table></body></html>`
  };
}

export async function queueAIRequest(env,member,requestedAt){
  try{
    const row=await env.DB.prepare('SELECT id FROM beta_ai_notifications WHERE member=? AND requested_at=?')
      .bind(member,requestedAt).first();
    if(row)await env.OTP_QUEUE.send({aiRequest:row.id});
  }catch{console.warn('studio_ai_notification_enqueue_failed')}
}

export async function queueExtraAIRequest(env,id){
  try{await env.OTP_QUEUE.send({aiExtraRequest:id})}
  catch{console.warn('studio_ai_notification_enqueue_failed')}
}

export async function retryAIRequests(env){
  const now=Date.now(),cutoff=now-retryWindow;
  await env.DB.prepare('DELETE FROM beta_ai_notifications WHERE requested_at<=?').bind(cutoff).run();
  const {results}=await env.DB.prepare('SELECT id FROM beta_ai_notifications ORDER BY id LIMIT 50').all();
  if(results.length)await env.OTP_QUEUE.sendBatch(results.map(row=>({body:{aiRequest:row.id}})));
  if(env.STUDIO_PUBLIC_SIGNUP!=='true')return;
  const {results:extra}=await env.DB.prepare(`SELECT request_id FROM beta_ai_extra_usage e
    JOIN beta_ai_grants g USING(member) JOIN beta_members m USING(member)
    WHERE e.month=? AND e.status='pending' AND e.notified=0 AND e.updated>? AND g.status='approved' AND m.revoked_at IS NULL
    ORDER BY e.updated LIMIT 50`).bind(new Date(now).toISOString().slice(0,7),cutoff).all();
  if(extra.length)await env.OTP_QUEUE.sendBatch(extra.map(row=>({body:{aiExtraRequest:row.request_id}})));
}

export async function deliverAIRequests(messages,env){
  for(const message of messages){
    const extra=message.body.aiExtraRequest,id=extra||message.body.aiRequest;
    try{
      const row=extra?await env.DB.prepare(`SELECT e.updated AS requested_at,m.rowid AS number,e.member,d.display_name,
        m.consent AS lastLogin,e.reason,e.requested AS units FROM beta_ai_extra_usage e
        JOIN beta_ai_grants g USING(member) JOIN beta_members m USING(member) LEFT JOIN beta_directory d USING(member)
        WHERE e.request_id=? AND e.month=? AND e.status='pending' AND e.notified=0
        AND g.status='approved' AND m.revoked_at IS NULL AND e.updated>?`)
        .bind(id,new Date().toISOString().slice(0,7),Date.now()-retryWindow).first()
        :await env.DB.prepare(`SELECT n.requested_at,m.rowid AS number,n.member,d.display_name,m.consent AS lastLogin,g.reason
        FROM beta_ai_notifications n JOIN beta_ai_grants g USING(member) JOIN beta_members m USING(member)
        LEFT JOIN beta_directory d USING(member) WHERE n.id=? AND n.requested_at=g.updated
        AND g.status='pending' AND m.revoked_at IS NULL AND n.requested_at>?`)
        .bind(id,Date.now()-retryWindow).first();
      if(row){
        const response=await sendStudioEmail(env,env.STUDIO_OWNER.trim(),requestEmail({...row,name:await directoryName(env,row)}),'studio-ai-request/'+id);
        if(!response.ok){
          console.warn('studio_ai_notification_rejected',response.status);
          message.retry({delaySeconds:60});
          continue;
        }
      }
      if(extra){
        if(row)await env.DB.prepare('UPDATE beta_ai_extra_usage SET notified=1 WHERE request_id=?').bind(id).run();
      }else await env.DB.prepare('DELETE FROM beta_ai_notifications WHERE id=?').bind(id).run();
      message.ack();
    }catch{
      console.warn('studio_ai_notification_delivery_failed');
      message.retry({delaySeconds:60});
    }
  }
}
