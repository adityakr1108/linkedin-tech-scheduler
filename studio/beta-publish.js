import {validVisual} from './visual.js';
import {json,error} from './auth.js';

const api='https://api.linkedin.com/v2/';
function send(url,token,body){
  const binary=body instanceof Uint8Array;
  return fetch(url,{method:binary?'PUT':'POST',redirect:'error',signal:AbortSignal.timeout(18000),
    headers:{Authorization:'Bearer '+token,'X-Restli-Protocol-Version':'2.0.0','Content-Type':binary?'image/png':'application/json'},
    body:binary?body:JSON.stringify(body)});
}
async function upload(author,token,visual){
  const response=await send(api+'assets?action=registerUpload',token,{registerUploadRequest:{
    owner:author,recipes:['urn:li:digitalmediaRecipe:feedshare-image'],
    serviceRelationships:[{relationshipType:'OWNER',identifier:'urn:li:userGeneratedContent'}]}});
  if(!response.ok)throw Error('Registration failed');
  const {value}=await response.json();
  const url=new URL(value.uploadMechanism['com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest'].uploadUrl);
  if(!['https://api.linkedin.com','https://www.linkedin.com'].includes(url.origin)||url.username||url.password||
    !/^\/(mediaUpload|dms-uploads)\//.test(url.pathname)||!/^urn:li:digitalmediaAsset:[a-zA-Z0-9_-]+$/.test(value.asset))
    throw Error('Unexpected upload target');
  const uploaded=await send(url.href,token,Uint8Array.from(atob(visual),c=>c.charCodeAt(0)));
  if(!uploaded.ok)throw Error('Upload rejected');
  return value.asset;
}
export async function publish(env,s,data){
  if(data.confirm!==true||!validVisual(data.visual))return error('Confirm the preview before publishing.');
  const db=env.DB, args=[data.id,s.member,data.version];
  const saved=await db.prepare("UPDATE beta_posts SET status='sending',modified=? WHERE id=? AND member=? AND version=? AND status='draft' AND (mode='none')=? AND EXISTS (SELECT 1 FROM beta_sessions WHERE id=? AND member=? AND expires>?) RETURNING body")
    .bind(Date.now(),...args,Number(data.visual==='none'),s.id,s.member,Date.now()).first();
  if(!saved)return error('Refresh your calendar. This post has changed or is already being sent.',409);
  const author='urn:li:person:'+s.member;
  let status='draft';
  try{
    const content={shareCommentary:{text:saved.body},shareMediaCategory:'NONE'};
    if(data.visual!=='none'){
      const asset=await upload(author,s.token,data.visual);
      content.shareMediaCategory='IMAGE';
      content.media=[{status:'READY',media:asset}];
    }
    const live=await db.prepare('SELECT id FROM beta_sessions WHERE id=? AND member=? AND expires>?')
      .bind(s.id,s.member,Date.now()).first();
    if(!live)throw Error('Expired session');
    // Once the network request starts, an ambiguous result must never be retried automatically.
    status='unconfirmed';
    const result=await send(api+'ugcPosts',s.token,{author,lifecycleState:'PUBLISHED',
      specificContent:{'com.linkedin.ugc.ShareContent':content},
      visibility:{'com.linkedin.ugc.MemberNetworkVisibility':'PUBLIC'}});
    if(result.status===201)status='published';
    else if([400,401,403,422,429].includes(result.status))status='draft';
  }catch{/* Keep pre-upload failures editable. Never log token or provider payload. */}
  await db.prepare("UPDATE beta_posts SET status=?,version=version+1,modified=? WHERE id=? AND member=? AND version=? AND status='sending'")
    .bind(status,Date.now(),...args).run();
  return status==='published'?json({ok:true}):status==='draft'?
    error('LinkedIn did not accept this post or upload. Check your connection and review the draft.',502):
    error('Delivery unconfirmed. Check your LinkedIn profile before creating another post.',502);
}
