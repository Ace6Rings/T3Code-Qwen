// SPDX-License-Identifier: AGPL-3.0-only; Author/Maintainer: Ace6Rings
'use strict';
const {createHash,randomBytes}=require('node:crypto');
const MAX_BYTES=8192;
const digestFor=t=>createHash('sha256').update(t,'utf8').digest('hex');
function validateReview(text,digest){
  // Reject invisible/ambiguous control encodings rather than silently transforming.
  if(typeof text!=='string'||!text.trim()||Buffer.byteLength(text,'utf8')>MAX_BYTES||
    /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/u.test(text)||
    Array.from(text).some(c=>c.length===1&&/[\ud800-\udfff]/u.test(c))||
    typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest)||digestFor(text)!==digest)throw Error('Exact review text unavailable');
  return Object.freeze({text,digest});
}
function makeReviewSession({text,digest,nonce=randomBytes(24).toString('hex')}){
  const body=validateReview(text,digest);
  if(typeof nonce!=='string'||!/^[a-f0-9]{48}$/.test(nonce))throw Error('Invalid review identity');
  let ready=false,done=false,epoch=0;
  return {
    offer(){if(ready||done)return null;ready=true;return Object.freeze({...body,nonce,epoch});},
    decide(v){
      if(done||!ready||!v||typeof v!=='object'||Array.isArray(v)||
        Object.keys(v).length!==4||!['nonce','digest','epoch','approved'].every(k=>Object.hasOwn(v,k))||
        v.nonce!==nonce||v.digest!==digest||v.epoch!==epoch||typeof v.approved!=='boolean')return null;
      done=true;return {digest:v.approved?digest:null};
    },
    invalidate(){done=true;epoch++;},
  };
}
module.exports={MAX_BYTES,digestFor,validateReview,makeReviewSession};

