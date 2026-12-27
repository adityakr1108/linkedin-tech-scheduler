import {validVisual} from './visual.js';
import {json,error} from './auth.js';

const api='https://api.linkedin.com/v2/';
class LinkedInError extends Error{
  constructor(stage,status){super('LinkedIn request rejected');this.stage=stage;this.status=status}
}
function check(response,stage){
  if(!response.ok)throw new LinkedInError(stage,response.status);
}
function rejection(stage,status){
  if(status===401)return 'LinkedIn authorization expired. Open Account → Reconnect LinkedIn, then review your draft.';
  if(status===403)return 'LinkedIn denied '+(stage==='post'?'publishing':'image access')+'. Reconnect LinkedIn and check posting permissions.';
  if(status===429)return 'LinkedIn rate limit reached. Wait before trying again.';
  if([400,422].includes(status))return stage==='post'
    ?'LinkedIn rejected the post format. Review the text and attachment before trying again.'
    :'LinkedIn rejected the image upload. Review the attachment or choose Text only.';
  return 'LinkedIn could not complete '+(stage==='post'?'publishing':'the image upload')+'. Try again later.';
}
export function send(url,token,body){
  const binary=body instanceof Uint8Array;
  return fetch(url,{method:binary?'PUT':'POST',redirect:'manual',signal:AbortSignal.timeout(18000),
    headers:{Authorization:'Bearer '+token,'X-Restli-Protocol-Version':'2.0.0','Content-Type':binary?'image/png':'application/json'},
    body:binary?body:JSON.stringify(body)});
}
export async function upload(author,token,visual){
  const response=await send(api+'assets?action=registerUpload',token,{registerUploadRequest:{
    owner:author,recipes:['urn:li:digitalmediaRecipe:feedshare-image'],
    serviceRelationships:[{relationshipType:'OWNER',identifier:'urn:li:userGeneratedContent'}]}});
  check(response,'register-image');
  const {value}=await response.json();
  const url=new URL(value.uploadMechanism['com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest'].uploadUrl);
  if(!['https://api.linkedin.com','https://www.linkedin.com'].includes(url.origin)||url.username||url.password||
    !/^\/(mediaUpload|dms-uploads)\//.test(url.pathname)||!/^urn:li:digitalmediaAsset:[a-zA-Z0-9_-]+$/.test(value.asset))
    throw Error('Unexpected upload target');
  const uploaded=await send(url.href,token,Uint8Array.from(atob(visual),c=>c.charCodeAt(0)));
  check(uploaded,'upload-image');
  return value.asset;
}
export async function publish(env,s,data){
  if(data.confirm!==true||!validVisual(data.visual))return error('Confirm the preview before publishing.');
  const db=env.DB, args=[data.id,s.member,data.version];
  const saved=await db.prepare("UPDATE beta_posts SET status='sending',modified=? WHERE id=? AND member=? AND version=? AND status='draft' AND (mode='none')=? AND EXISTS (SELECT 1 FROM beta_sessions WHERE id=? AND member=? AND expires>?) RETURNING body")
    .bind(Date.now(),...args,Number(data.visual==='none'),s.id,s.member,Date.now()).first();
  if(!saved)return error('Refresh your calendar. This post has changed or is already being sent.',409);
  const author='urn:li:person:'+(s.subject||s.member);
  let status='draft',message='';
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
    else if([400,401,403,422,429].includes(result.status)){
      status='draft';
      throw new LinkedInError('post',result.status);
    }else console.warn('studio_linkedin_publish_failed','post',result.status);
  }catch(err){
    // Log only the operation and HTTP status. Provider bodies can contain private data.
    const stage=err instanceof LinkedInError?err.stage:status==='unconfirmed'?'post':'preparation';
    const code=err instanceof LinkedInError?err.status:0;
    console.warn('studio_linkedin_publish_failed',stage,code);
    if(status==='draft')message=rejection(stage,code);
  }
  await db.prepare("UPDATE beta_posts SET status=?,version=version+1,modified=? WHERE id=? AND member=? AND version=? AND status='sending'")
    .bind(status,Date.now(),...args).run();
  return status==='published'?json({ok:true}):status==='draft'?
    error(message||'LinkedIn could not complete the request. Review the draft before trying again.',502):
    error('Delivery unconfirmed. Check your LinkedIn profile before creating another post.',502);
}
