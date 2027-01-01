// SPDX-License-Identifier: MIT
// Author/Maintainer: Ace6Rings (AI-assisted development)
import assert from "node:assert/strict";
import { test } from "node:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { resolvePortableProfile, verifyPortableProfile, portableBackendEnvironment }
  from "../../apps/desktop/src/app/PortableProfile.ts";
const base={root:"C:\\QwenPoolPortable",userData:"C:\\QwenPoolPortable\\electron",t3Home:"C:\\QwenPoolPortable\\t3home",isPackaged:true,isDevelopment:false,platform:"win32",telemetryEnabled:"false",doNotTrack:"1"};
test("explicit separate release paths only",()=>{
 const p=resolvePortableProfile(base);
 assert.equal(p.electron,base.userData);
 assert.equal(p.t3Home,base.t3Home);
 assert.notEqual(p.workspace,p.providerHome);
 assert.notEqual(p.appData,p.localAppData);
 assert.equal(p.skills,"C:\\QwenPoolPortable\\skills");
});
test("reject mismatch, legacy, relative, UNC, drive root, development, non-Windows",()=>{
 for(const fix of [{userData:undefined},{t3Home:undefined},{userData:"C:\\legacy"},{t3Home:"C:\\legacy"},{root:"relative"},{root:"\\\\host\\share"},{root:"C:\\"},{root:"C:\\x\\..\\QwenPoolPortable"},{root:"C:\\x:stream"},{isDevelopment:true},{isPackaged:false},{platform:"linux"},{telemetryEnabled:"true"},{doNotTrack:undefined}])
  assert.throws(()=>resolvePortableProfile({...base,...fix}));
});
test("strict child env excludes inherited credentials, global PATH and telemetry",()=>{
 const p=resolvePortableProfile(base);
 const env=portableBackendEnvironment(p,{SystemRoot:"C:\\Windows",PATH:"C:\\Users\\someone\\tools",HOME:"C:\\Users\\someone",OPENAI_API_KEY:"secret",ANTHROPIC_API_KEY:"secret",T3CODE_OTLP_HEADERS:"secret"});
 assert.equal(env.HOME,p.providerHome);
 assert.equal(env.USERPROFILE,p.providerHome);
 assert.equal(env.T3CODE_HOME,p.t3Home);
 assert.equal(env.OPENCODE_CONFIG_DIR,p.opencode);
 assert.equal(env.T3CODE_DISABLE_AUTO_UPDATE,"1");
 assert.equal(env.DO_NOT_TRACK,"1");
 assert.equal(env.T3CODE_TELEMETRY_ENABLED,"false");
 for(const k of ["OPENAI_API_KEY","ANTHROPIC_API_KEY","T3CODE_OTLP_HEADERS"])assert.equal(env[k],undefined);
 assert.ok(!env.PATH.includes("someone"));
 assert.throws(()=>portableBackendEnvironment(p,{SystemRoot:"\\\\host\\share"}));
});
test("provisioned profile marker and all named ordinary directories required",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"qwenpool-portable-layout-"));
 const p=resolvePortableProfile({...base,root,userData:path.join(root,"electron"),t3Home:path.join(root,"t3home")});
 try {
  assert.throws(()=>verifyPortableProfile(p));
  for(const dir of Object.values(p))if(dir!==root)fs.mkdirSync(dir);
  const marker=path.join(root,"qwenpool-portable-layout.json");
  fs.writeFileSync(marker,'{"schema":1,"mode":"qwenpool-portable"}\n',{flag:"wx"});
  verifyPortableProfile(p);
  fs.writeFileSync(marker,"bad");
  assert.throws(()=>verifyPortableProfile(p));
 } finally {
  // Only fixture files created here; no recursive deletion or user state.
  const marker=path.join(root,"qwenpool-portable-layout.json");
  if(fs.existsSync(marker))fs.unlinkSync(marker);
  for(const dir of Object.values(p).reverse())if(dir!==root && fs.existsSync(dir))fs.rmdirSync(dir);
  fs.rmdirSync(root);
 }
});
