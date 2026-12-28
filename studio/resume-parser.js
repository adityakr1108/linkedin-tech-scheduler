import {pdfResumeBlocks,resumeBlocks,resumeDocumentText} from './resume-document.js';
import {getDocument,GlobalWorkerOptions} from 'pdfjs-dist/legacy/build/pdf.mjs';
import mammoth from 'mammoth/mammoth.browser.js';
import {createWorker} from 'tesseract.js';

GlobalWorkerOptions.workerSrc='/resume-pdf-worker.mjs';
function checkDocx(buffer){
  const data=new DataView(buffer),size=data.byteLength;
  // Read central-directory sizes before passing the archive to the XML parser.
  let end=size-22;
  while(end>=Math.max(0,size-65557)&&data.getUint32(end,true)!==0x06054b50)end--;
  if(end<Math.max(0,size-65557)||data.getUint16(end+4,true)!==0||data.getUint16(end+6,true)!==0)throw Error('Choose a valid DOCX.');
  let offset=data.getUint32(end+16,true),expanded=0;
  const count=data.getUint16(end+10,true);
  if(!count||count>250)throw Error('The DOCX contains too many entries.');
  for(let i=0;i<count;i++){
    if(offset+46>end||data.getUint32(offset,true)!==0x02014b50)throw Error('Choose a valid DOCX.');
    expanded+=data.getUint32(offset+24,true);
    if(expanded>12*1024*1024||data.getUint16(offset+8,true)&1)throw Error('The DOCX is unusually large or encrypted.');
    offset+=46+data.getUint16(offset+28,true)+data.getUint16(offset+30,true)+data.getUint16(offset+32,true);
  }
}

export async function extractResumeDocument(file){
  if(!file?.size||file.size>2*1024*1024)throw Error('Choose a PDF or DOCX up to 2 MB.');
  const buffer=await file.arrayBuffer();
  let blocks=[],paper='a4';
  if(new TextDecoder().decode(buffer.slice(0,5))==='%PDF-'){
    const job=getDocument({data:buffer,isEvalSupported:false,useSystemFonts:false});
    let ocr,scanned=0;
    try{
      const pdf=await job.promise;
      if(pdf.numPages>8)throw Error('Use a resume with at most eight pages.');
      let previous=null;
      for(let i=1;i<=pdf.numPages;i++){
        const page=await pdf.getPage(i);
        const layout=page.getViewport({scale:1});
        if(i===1&&Math.abs(layout.width-612)<12&&Math.abs(layout.height-792)<12)paper='letter';
        const {items}=await page.getTextContent();
        if(items.map(item=>item.str||'').join('').replace(/[^A-Za-z0-9]/g,'').length<20){
          if(++scanned>4)throw Error('Use a resume with at most four scanned pages, or paste the text.');
          ocr??=await createWorker('eng',1,{workerPath:'/ocr/worker.min.js',
            corePath:'/ocr/tesseract-core-lstm.wasm.js',langPath:'/ocr',workerBlobURL:false,cacheMethod:'none'});
          const viewport=page.getViewport({scale:Math.min(2.5,2200/Math.max(layout.width,layout.height))});
          const canvas=document.createElement('canvas');
          canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
          await page.render({canvas,viewport}).promise;
          const {data}=await ocr.recognize(canvas);
          canvas.width=canvas.height=0;
          if(data.confidence<65||data.text.trim().length<20)throw Error('A scanned page is too unclear. Upload a clearer copy or paste your resume.');
          blocks.push(...resumeBlocks(data.text).map((block,index)=>i>1&&index===0&&block.type==='title'?{...block,type:'body'}:block));
          previous=null;
        }else{
          const parsed=pdfResumeBlocks(items,layout.width,i===1,previous,await page.getAnnotations());
          blocks.push(...parsed.blocks);
          previous=parsed.last;
        }
      }
    }finally{await Promise.all([job.destroy(),ocr?.terminate()])}
  }else if(/\.docx$/i.test(file.name)){
    checkDocx(buffer);
    blocks=resumeBlocks((await mammoth.extractRawText({arrayBuffer:buffer})).value);
  }else throw Error('Choose a PDF or DOCX.');
  const text=resumeDocumentText(blocks).trim();
  if(text.length<120||text.length>9000)throw Error('Use a readable resume between 120 and 9,000 characters.');
  return {blocks,paper};
}
