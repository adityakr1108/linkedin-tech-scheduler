import {mkdir,copyFile} from 'node:fs/promises';
import {build} from 'esbuild';
await mkdir('public',{recursive:true});
await copyFile('beta.css','public/beta.css');
await copyFile('schedule.css','public/schedule.css');
// Compile the administration screens out of the public member bundle.
for(const admin of [false,true]){
  await build({entryPoints:['beta-app.js'],outfile:admin?'public/beta/tools.js':'public/beta.js',
    define:{__OWNER_TOOLS__:String(admin)},format:'esm',target:'es2022',minify:true,bundle:true});
}
for(const asset of ['index.html','style.css','avatar.png','mark.svg'])await copyFile(asset,'public/'+asset);
await copyFile('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2','public/inter.woff2');
await copyFile('node_modules/@fontsource-variable/inter/LICENSE','public/inter-license.txt');
await copyFile('node_modules/lucide/LICENSE','public/lucide-license.txt');
await build({entryPoints:['app.js'],outfile:'public/studio.js',format:'esm',target:'es2022',minify:true,bundle:true});
