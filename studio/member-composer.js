import {Check,Sparkles,ChevronUp,ChevronLeft,Monitor,Smartphone,Globe,Ellipsis,ThumbsUp,MessageSquare,Repeat2,Send,WandSparkles,List,ListOrdered,Hash,Undo2,FileText} from 'lucide';
import {formatPost,styles} from './post.js';
import {typeOptions} from './post-types.js';
import {templates,validTemplate,templateText,findTemplate} from './post-templates.js';
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const icon=parts=>'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+parts.map(([tag,a])=>'<'+tag+' '+Object.entries(a).map(([k,v])=>k+'="'+v+'"').join(' ')+'/>').join('')+'</svg>';
const button=(id,label,glyph,cls='')=>'<button type="button" id="'+id+'" class="'+cls+'" aria-label="'+label+'">'+icon(glyph)+(cls.includes('square')?'':label)+'</button>';
export function composeMarkup(row,day,user,initials,writer){
  return '<div class="member-split"><div class="member-formside">'+
    '<div class="member-schedule"><label>Publish date for this post<input id="date" type="date" value="'+day+'"></label><label>Post type<select id="kind">'+typeOptions()+'</select></label></div>'+
    '<label>Post template<select id="postTemplate"><option value="">Choose a template</option>'+Object.entries(templates).map(([key,[label]])=>'<option value="'+key+'">'+label+'</option>').join('')+'</select></label>'+
    '<label class="member-art">Image layout<select id="mode"><option value="auto">Auto · diagram or cover</option><option value="cover">Headline cover</option><option value="none">Text only</option></select></label>'+
    '<div class="member-editor-heading"><label for="body">Post text</label>'+button('toggleAI','AI writer',Sparkles,'member-quiet')+'</div>'+
    '<section id="memberAI" class="member-ai" '+(writer?'':'hidden')+'><div class="member-editor-heading"><label for="notes">Topic &amp; source notes</label>'+button('collapseAI','Collapse AI writer',ChevronUp,'member-square')+'</div>'+
    '<label id="researchOption" class="member-research" hidden><input id="research" type="checkbox" checked><span>Research recent tech news<small>Search GitHub and Cloudflare announcements and attach the source.</small></span></label>'+
    '<textarea id="notes" rows="3" maxlength="2900" aria-label="Topic or instructions"></textarea>'+
    '<label>Your perspective (optional)<input id="perspective" maxlength="240" placeholder="A team lead writing to new managers"></label>'+
    '<div class="member-ai-actions"><select id="writingStyle" aria-label="Writing style">'+styles.map(([k,t])=>'<option value="'+k+'">'+t+'</option>').join('')+'</select>'+button('write','Generate draft',Sparkles,'member-dark')+'</div>'+
    '<div id="replaceDraft" class="member-ai-actions" hidden><span>Replace your current draft with a new one?</span><button id="keepDraft" type="button">Keep editing</button>'+button('replaceDraftConfirm','Replace draft',Check,'member-dark')+'</div></section>'+
    '<section class="member-editor"><div class="member-edittools" role="group" aria-label="Formatting">'+button('format','Format post',WandSparkles,'member-quiet')+
    '<i></i>'+button('bullets','Bulleted list',List,'member-square')+button('numbered','Numbered list',ListOrdered,'member-square')+
    button('hashtag','Insert hashtag',Hash,'member-square')+button('undoEdit','Undo formatting',Undo2,'member-square')+'</div>'+
    '<textarea id="body" maxlength="2900" placeholder="What would you like to share?">'+esc(row?.body)+'</textarea>'+
    '<div class="member-editor-meta"><small id="wordCount"></small><small id="charCount"></small></div></section>'+
    '<p class="member-editor-note">Review your draft and preview before publishing.</p></div>'+
    '<section class="member-preview"><div class="member-preview-head"><strong><b class="member-li">in</b> LinkedIn preview</strong>'+
    '<div class="member-devices">'+button('desktopPreview','Desktop preview',Monitor,'member-square')+button('phonePreview','Phone preview',Smartphone,'member-square')+'</div></div>'+
    '<div class="member-social"><div class="member-social-head"><b class="avatar">'+initials+'</b><div><strong>'+esc(user)+'</strong><small>Personal profile</small><small>Just now · '+icon(Globe)+'</small></div>'+icon(Ellipsis)+'</div>'+
    '<div id="copy" class="copy"></div><canvas id="image" aria-label="Post graphic" hidden></canvas>'+
    '<div class="member-social-actions" aria-hidden="true">'+[[ThumbsUp,'Like'],[MessageSquare,'Comment'],[Repeat2,'Repost'],[Send,'Send']].map(([g,t])=>'<span>'+icon(g)+t+'</span>').join('')+'</div></div></section></div>'+
    '<div class="member-pane-tabs"><button id="writeTab">Write</button><button id="previewTab">Preview</button></div>';
}
export function setupComposer(panel,draw,savedTemplate){
  const $=id=>document.getElementById(id);
  const body=$('body');
  let previous=null,selected=validTemplate(savedTemplate)?savedTemplate:findTemplate(body.value);
  $('postTemplate').value=selected;
  const update=()=>{
    $('wordCount').textContent=(body.value.trim().match(/\S+/g)||[]).length+' words';
    $('charCount').textContent=body.value.length+' / 2900';
    draw();
  };
  const set=text=>{previous=body.value;body.value=text;body.dispatchEvent(new Event('input'))};
  $('toggleAI').onclick=()=>{$('memberAI').hidden=!$('memberAI').hidden;if(!$('memberAI').hidden)$('notes').focus()};
  $('collapseAI').onclick=()=>{$('memberAI').hidden=true;$('toggleAI').focus()};
  $('format').onclick=()=>set(formatPost(body.value));
  $('postTemplate').onchange=event=>{
    const value=event.target.value;
    if(!value){selected='';return}
    if(!validTemplate(value)||(body.value.trim()&&!findTemplate(body.value)&&!confirm('Replace the current text with the template?'))){
      event.target.value=selected;
      return;
    }
    selected=value;
    $('mode').value=templates[value][1];
    set(templateText(value));
    body.focus();
  };
  const insert=(prefix,numbered=false)=>{
    const a=body.selectionStart,b=body.selectionEnd,sel=body.value.slice(a,b);
    const lines=(sel||'').split('\n').map((line,i)=>(numbered?(i+1)+'. ':prefix)+line).join('\n');
    set(body.value.slice(0,a)+lines+body.value.slice(b));body.focus();body.setSelectionRange(a,a+lines.length);
  };
  $('bullets').onclick=()=>insert('• ');
  $('numbered').onclick=()=>insert('',true);
  $('hashtag').onclick=()=>insert('#');
  $('undoEdit').onclick=()=>{if(previous!==null){const old=previous;set(old);body.focus()}};
  $('writeTab').onclick=()=>{panel.classList.remove('show-member-preview');tabs()};
  $('previewTab').onclick=()=>{panel.classList.add('show-member-preview');tabs()};
  function tabs(){
    $('writeTab').setAttribute('aria-pressed',String(!panel.classList.contains('show-member-preview')));
    $('previewTab').setAttribute('aria-pressed',String(panel.classList.contains('show-member-preview')));
  }
  $('desktopPreview').onclick=()=>device(false);
  $('phonePreview').onclick=()=>device(true);
  function device(phone){
    panel.classList.toggle('member-phone',phone);
    $('desktopPreview').setAttribute('aria-pressed',String(!phone));
    $('phonePreview').setAttribute('aria-pressed',String(phone));
  }
  body.addEventListener('input',update);
  tabs();device(false);update();
}
