import JSZip from 'jszip';

const xml=value=>String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'')
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const xmlns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const header='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const styles={
  title:'<w:spacing w:after="60"/><w:jc w:val="center"/>',
  contact:'<w:spacing w:after="35"/><w:jc w:val="center"/>',
  heading:'<w:spacing w:before="145" w:after="42"/><w:outlineLvl w:val="0"/>',
  entry:'<w:spacing w:before="95" w:after="10"/>',
  detail:'<w:spacing w:after="12"/>',
  bullet:'<w:spacing w:after="32" w:line="228" w:lineRule="auto"/><w:ind w:left="290" w:hanging="190"/>',
  body:'<w:spacing w:after="12"/>'
};

export function createResumeDocx(blocks,paper='a4'){
  const zip=new JSZip();
  const [width,height]=paper==='letter'?[12240,15840]:[11906,16838];
  const margin=560;
  zip.file('[Content_Types].xml',header+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels',header+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  const paragraphs=blocks.flatMap(block=>block.text.split('\n').map(text=>{
    const type=Object.hasOwn(styles,block.type)?block.type:'body';
    const strong=['title','heading','entry'].includes(type);
    const keepNext=strong||type==='contact'?'<w:keepNext/>':'';
    const value=type==='bullet'&&!/^\s*(?:[•▪◦‣·]|[-*]\s)/.test(text)?'• '+text:text;
    const tabs=value.includes('\t')?'<w:tabs><w:tab w:val="right" w:pos="'+(width-2*margin)+'"/></w:tabs>':'';
    const content=value.split('\t').map(part=>'<w:t xml:space="preserve">'+xml(part)+'</w:t>').join('<w:tab/>');
    return '<w:p><w:pPr>'+keepNext+tabs+styles[type]+'</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>'+
      (strong?'<w:b/>':'')+'<w:sz w:val="'+(type==='title'?42:type==='heading'?23:20)+'"/></w:rPr>'+
      content+'</w:r></w:p>';
  })).join('');
  zip.file('word/document.xml',header+'<w:document xmlns:w="'+xmlns+'"><w:body>'+paragraphs+
    '<w:sectPr><w:pgSz w:w="'+width+'" w:h="'+height+'"/><w:pgMar w:top="480" w:right="'+margin+'" w:bottom="480" w:left="'+margin+'"/></w:sectPr></w:body></w:document>');
  return zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
}
