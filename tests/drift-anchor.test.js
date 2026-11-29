import test from 'node:test';import assert from 'node:assert/strict';import {apply,inverse,register,DriftAnchor,readWorldPoints} from '../src/drift-anchor.js';
const ref=new Map(Array.from({length:36},(_,i)=>[i+1,[(i%6)*.32,Math.floor(i/6)*.29,Math.sin(i*1.7)*.4]]));
const f={yaw:.13,t:[.18,-.07,.23]},cur=new Map([...ref].map(([i,p])=>[i,apply(f,p)]));for(let i=1;i<=7;i++)cur.set(i,[5+i,4,3]);
const close=(a,b,e=1e-7)=>Math.hypot(...a.map((v,i)=>v-b[i]))<e;
test('rigid correction rejects outliers',()=>{const r=register(ref,cur);assert.ok(r);assert.ok(close(r.transform.t,f.t));assert.ok(Math.abs(r.transform.yaw-f.yaw)<1e-7);});
test('inverse and metric length invariant',()=>{assert.ok(close(inverse(f,apply(f,[1,2,3])),[1,2,3]));assert.ok(Math.abs(Math.hypot(...apply(f,[4,2,0]).map((v,i)=>v-apply(f,[0,0,0])[i]))-Math.sqrt(20))<1e-9);});
test('reject no overlap and changed scale',()=>{assert.equal(register(ref,new Map([[100,[0,0,0]]])),null);assert.equal(register(ref,new Map([...ref].map(([i,p])=>[i,p.map(x=>x*1.4)]))),null);});
test('reject duplicate IDs',()=>assert.equal(readWorldPoints([{id:1,confidence:1,position:{x:1,y:2,z:3}},{id:1,confidence:1,position:{x:2,y:2,z:3}}]).size,0));
test('confirm fit in background and hold last transform when landmarks vanish',()=>{const a=new DriftAnchor();a.capture(ref);a.update(cur);assert.ok(close(a.toWorld([1,2,3]),[1,2,3]));a.update(cur);assert.ok(close(a.toWorld([1,2,3]),apply(f,[1,2,3])));a.update(new Map());assert.ok(close(a.toWorld([1,2,3]),apply(f,[1,2,3])));});

test('return to original landmarks overrides a larger drifted extension',()=>{
 const anchor=new DriftAnchor();
 anchor.capture(ref);
 const extended=new Map(ref);
 for(let i=0;i<120;i++)extended.set(100+i,[(i%10)*.12,Math.floor(i/10)*.1,-1]);
 anchor.update(extended);anchor.update(extended);
 const returned=new Map(extended);
 for(const [id,p] of ref)returned.set(id,apply(f,p));
 anchor.update(returned);
 assert.equal(anchor.supports(returned),false);
 anchor.update(returned);
 assert.equal(anchor.supports(returned),true);
 assert.ok(close(anchor.toWorld([1,2,3]),apply(f,[1,2,3])));
 assert.equal(anchor.lastFit.original,true);
});
