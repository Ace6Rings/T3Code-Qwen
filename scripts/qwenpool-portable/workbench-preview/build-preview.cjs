// SPDX-License-Identifier: AGPL-3.0-only; Author/Maintainer: Ace6Rings (AI-assisted development)
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const here=__dirname,read=n=>fs.readFileSync(path.join(here,n),'utf8').replace(/\r\n?/g,'\n');
const css=read('style.css'),logic=read('logic.js'),app=read('app.js');
const hash=s=>"'sha256-"+crypto.createHash('sha256').update(s,'utf8').digest('base64')+"'";
const csp="default-src 'none'; connect-src 'none'; img-src 'none'; base-uri 'none'; form-action 'none'; style-src "+hash(css)+"; script-src "+hash(logic)+" "+hash(app);
const html=read('template.html').replace('__CSP__',csp).replace('__CSS__',css).replace('__LOGIC__',logic).replace('__APP__',app);
fs.writeFileSync(path.join(here,'index.html'),html,'utf8');

