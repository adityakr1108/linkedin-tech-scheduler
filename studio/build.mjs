import {mkdir,copyFile} from 'node:fs/promises';
import {build} from 'esbuild';
await mkdir('public',{recursive:true});
for(const asset of ['index.html','style.css','avatar.png','mark.svg'])await copyFile(asset,'public/'+asset);
await copyFile('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2','public/inter.woff2');
await copyFile('node_modules/@fontsource-variable/inter/LICENSE','public/inter-license.txt');
await copyFile('node_modules/lucide/LICENSE','public/lucide-license.txt');
await build({entryPoints:['app.js'],outfile:'public/studio.js',format:'esm',target:'es2022',minify:true,bundle:true});
