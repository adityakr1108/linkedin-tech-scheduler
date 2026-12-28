import {mkdir,copyFile} from 'node:fs/promises';
import {build} from 'esbuild';
await mkdir('public/ocr',{recursive:true});
for(const asset of ['worker.min.js','worker.min.js.LICENSE.txt'])await copyFile('node_modules/tesseract.js/dist/'+asset,'public/ocr/'+asset);
for(const asset of ['tesseract-core-lstm.wasm.js','tesseract-core-lstm.wasm','LICENSE'])await copyFile('node_modules/tesseract.js-core/'+asset,'public/ocr/'+asset);
await copyFile('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz','public/ocr/eng.traineddata.gz');
await copyFile('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs','public/resume-pdf-worker.mjs');
await build({entryPoints:['resume-parser.js'],outfile:'public/resume-parser.js',format:'esm',target:'es2022',minify:true,bundle:true});
await build({entryPoints:['resume-export.js'],outfile:'public/resume-export.js',format:'esm',target:'es2022',minify:true,bundle:true});
await copyFile('beta.css','public/beta.css');
await copyFile('schedule.css','public/schedule.css');
// Compile the administration screens out of the public member bundle.
for(const admin of [false,true]){
  await build({entryPoints:['beta-app.js'],outfile:admin?'public/beta/tools.js':'public/beta.js',
    external:['/resume-parser.js','/resume-export.js'],define:{__OWNER_TOOLS__:String(admin)},format:'esm',target:'es2022',minify:true,bundle:true});
}
for(const asset of ['index.html','home.html','home.css','home.js','style.css','loading.css','avatar.png','mark.svg'])await copyFile(asset,'public/'+asset);
await copyFile('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2','public/inter.woff2');
await copyFile('node_modules/@fontsource-variable/inter/LICENSE','public/inter-license.txt');
await copyFile('node_modules/lucide/LICENSE','public/lucide-license.txt');
await build({entryPoints:['app.js'],outfile:'public/studio.js',format:'esm',target:'es2022',minify:true,bundle:true});
