const utf=new TextEncoder();
const bytes=value=>Uint8Array.from(atob(value),char=>char.charCodeAt(0));

export async function directoryName(env,row){
  if(!row.display_name)return null;
  try{
    const [iv,cipher]=row.display_name.split('.');
    const key=await crypto.subtle.importKey('raw',bytes(env.BETA_SESSION_KEY),'AES-GCM',false,['decrypt']);
    const context=utf.encode(JSON.stringify(['directory-v1',row.member,row.lastLogin]));
    const decoded=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(iv),additionalData:context},key,bytes(cipher));
    return JSON.parse(new TextDecoder().decode(decoded));
  }catch{return null}
}
