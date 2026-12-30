// Assemble only the already-built local browser application. No network or lifecycle installation.
import fs from 'node:fs';
import path from 'node:path';
import { DEVELOPMENT_ICON_OVERRIDES } from './lib/brand-assets.ts';
const root = path.resolve(import.meta.dirname, '..');
const server = path.join(root,'apps/server');
const web = path.join(root,'apps/web/dist');
const target = path.join(server,'dist/client');
if (!fs.existsSync(path.join(server,'dist/bin.mjs')) || !fs.existsSync(path.join(web,'index.html'))) {
  throw Error('Build the pinned server and web packages first.');
}
if (fs.existsSync(target)) throw Error('Refusing to overwrite existing dist/client; rebuild server dist first.');
for (const item of DEVELOPMENT_ICON_OVERRIDES) {
  const suffix = path.relative(path.join('dist','client'), item.targetRelativePath);
  if (suffix.startsWith('..') || path.isAbsolute(suffix) || !fs.existsSync(path.join(root,item.sourceRelativePath)) || !fs.existsSync(path.join(web,suffix))) throw Error('Missing expected development icon.');
}
fs.cpSync(web,target,{recursive:true,errorOnExist:true,force:false});
for(const {sourceRelativePath,targetRelativePath} of DEVELOPMENT_ICON_OVERRIDES) fs.copyFileSync(path.join(root,sourceRelativePath),path.join(server,targetRelativePath));
console.log('Built web application copied to server dist/client with upstream development icons.');
