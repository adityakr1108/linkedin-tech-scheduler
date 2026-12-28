export function memberOtpEmail(code,bind=false,admin=false){
  if(!/^\d{8}$/.test(code))throw Error('Invalid verification code');
  const title=admin?'Sign in as Studio admin':bind?'Verify your email':'Sign in to Studio';
  const intro=admin?'Use this code to open the Studio admin workspace.':bind?'Use this code to enable email sign-in for your Studio workspace.':
    'Use this code to sign in to your personal Studio workspace.';
  const html='<!doctype html><html lang="en"><head><meta charset="utf-8">'+
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title></head>'+
    '<body style="margin:0;padding:0;background:#f4f3f0;color:#202124;font-family:Arial,Helvetica,sans-serif">'+
    '<div style="display:none;font-size:1px;line-height:1px;max-height:0;overflow:hidden;opacity:0">'+
    'Your Studio verification code expires in 10 minutes.</div>'+
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f3f0"><tr><td align="center" style="padding:36px 12px">'+
    '<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#ffffff;border:1px solid #dfddd8;border-radius:18px">'+
    '<tr><td style="padding:25px 30px 21px;border-bottom:1px solid #ebe9e5">'+
    '<table role="presentation" cellpadding="0" cellspacing="0"><tr>'+
    '<td width="38" height="38" align="center" valign="middle" style="width:38px;height:38px;background:#ff5b32;border-radius:10px;color:#18191d;font:bold 23px Arial">S</td>'+
    '<td style="padding-left:11px;color:#18191d;font:bold 24px Arial;letter-spacing:-1px">Studio<span style="color:#ff5b32">.</span></td>'+
    '</tr></table></td></tr>'+
    '<tr><td style="padding:29px 30px 24px">'+
    '<p style="margin:0 0 10px;color:#9c4129;font:bold 11px Arial;letter-spacing:1.5px;text-transform:uppercase">' +(admin?'Admin security':'Member security')+'</p>'+
    '<h1 style="margin:0 0 12px;color:#18191d;font:bold 30px/1.2 Arial;letter-spacing:-1px">'+title+'</h1>'+
    '<p style="margin:0 0 22px;color:#50535a;font:16px/1.6 Arial">'+intro+' Enter it in the browser that requested it.</p>'+
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff2ec;border:1px solid #ffd7c8;border-radius:12px">'+
    '<tr><td style="padding:15px 18px 5px;color:#8c3c26;font:bold 11px Arial;letter-spacing:1px">VERIFICATION CODE</td></tr>'+
    '<tr><td style="padding:2px 18px 16px;color:#18191d;font:bold 30px/1.3 Consolas,Menlo,monospace;letter-spacing:4px;word-break:break-all">'+code+'</td></tr></table>'+
    '<p style="margin:16px 0 0;color:#50535a;font:14px/1.55 Arial"><strong>Expires in 10 minutes.</strong> Never share this code with anyone.</p>'+
    '</td></tr><tr><td style="padding:19px 30px 23px;background:#faf9f7;border-top:1px solid #ebe9e5;border-radius:0 0 18px 18px">'+
    '<p style="margin:0 0 7px;color:#50535a;font:13px/1.5 Arial">Didn’t request this? You can safely ignore this email.</p>'+
    '<p style="margin:0;color:#696c74;font:12px/1.5 Arial">Studio · studio.adityakr1108.tech<br>Automated security email</p>'+
    '</td></tr></table></td></tr></table></body></html>';
  return {
    from:{name:'Studio',email:'no-reply@adityakr1108.tech'},
    subject:admin?'Your Studio admin sign-in code':bind?'Verify your Studio email':'Your Studio sign-in code',
    text:title+'\n\n'+intro+'\n\nVerification code: '+code+'\n\nExpires in 10 minutes. Enter it only in the browser that requested it. Never share this code. If you didn’t request it, ignore this email.\n\nStudio · studio.adityakr1108.tech',
    html
  };
}
