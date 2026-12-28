import JSZip from 'jszip';

const xml=value=>String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'')
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const xmlns='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const header='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const styles={
  title:'<w:keepNext/><w:spacing w:after="160"/>',
  heading:'<w:keepNext/><w:spacing w:before="210" w:after="60"/><w:outlineLvl w:val="0"/>',
  bullet:'<w:ind w:left="290" w:hanging="210"/>',
  body:''
};

export function createResumeDocx(blocks){
  const zip=new JSZip();
  zip.file('[Content_Types].xml',header+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels',header+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  const paragraphs=blocks.flatMap(block=>block.text.split('\n').map(text=>{
    const type=Object.hasOwn(styles,block.type)?block.type:'body';
    const strong=type==='title'||type==='heading';
    const value=type==='bullet'&&!/^\s*(?:[•▪◦‣·]|[-*]\s)/.test(text)?'• '+text:text;
    return '<w:p><w:pPr>'+styles[type]+'</w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>'+
      (strong?'<w:b/>':'')+'<w:sz w:val="'+(type==='title'?38:type==='heading'?25:21)+'"/></w:rPr>'+
      '<w:t xml:space="preserve">'+xml(value)+'</w:t></w:r></w:p>';
  })).join('');
  zip.file('word/document.xml',header+'<w:document xmlns:w="'+xmlns+'"><w:body>'+paragraphs+
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="850" w:right="880" w:bottom="850" w:left="880"/></w:sectPr></w:body></w:document>');
  return zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
}
