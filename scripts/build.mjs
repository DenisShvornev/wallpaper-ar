import {cp,mkdir,rm,readFile,writeFile,access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const dest=path.join(root,'dist');
await rm(dest,{recursive:true,force:true});await mkdir(dest,{recursive:true});
for(const name of ['index.html','styles.css','manifest.webmanifest','sw.js','src','icons'])await cp(path.join(root,name),path.join(dest,name),{recursive:true});
let selected;
for(const name of ['viro-web-renderer-next','viro-web-renderer']){
 const dir=path.join(root,'node_modules','@reactvision',name);
 try{const pkg=JSON.parse(await readFile(path.join(dir,'package.json'),'utf8'));for(const asset of ['dist/index.js','slam/tinyvio-slam.js','slam/tinyvio-slam.wasm','wasm/viro-web.wasm'])await access(path.join(dir,asset));selected={dir,version:pkg.version};break;}catch{}
}
if(!selected)throw Error('No complete Viro Web SDK installed');
const vendor=path.join(dest,'vendor','viro-04');await mkdir(vendor,{recursive:true});await cp(selected.dir,vendor,{recursive:true});
await writeFile(path.join(vendor,'version.js'),'export const SDK_VERSION='+JSON.stringify(selected.version)+';\n');
console.log('Build ready: dist/ — Viro SDK '+selected.version);
if(selected.version!=='1.4.0')console.warn('SDK 1.4.0 was not available at install; retained 1.3.0 fallback with application-level recovery changes.');
