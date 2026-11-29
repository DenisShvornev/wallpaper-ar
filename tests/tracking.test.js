import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createDepthEstimator} from '../src/local-depth.js';
import {MeasurementTracking} from '../src/tracking.js';
import {readWorldPoints} from '../src/drift-anchor.js';

const camera = new T.PerspectiveCamera(60,0.7,0.01,100);
const frame = {position:{x:0,y:0,z:0},rotation:{x:0,y:0,z:0,w:1},
  intrinsics:camera.projectionMatrix.toArray(), trackingStatus:'NORMAL'};
// A ring leaves the reticle empty. These fixtures exercise geometry only.
const ring = Array.from({length:24},(_,i)=>{
  const a=2*Math.PI*i/24;
  const u=.138*Math.cos(a), v=.138*Math.sin(a), z=1/(.5+.18*u-.09*v);
  return {id:i+1,confidence:1,position:{x:u*z,y:v*z,z:-z}};
});
const detect = createDepthEstimator(T);
const hit = (cloud, sdk=[], pose=frame)=>detect(pose,readWorldPoints(cloud),sdk);
const sdkHit = (z,type='DETECTED_SURFACE')=>({type,position:{x:0,y:0,z}});
const fresh = (tracker,time,cloud=ring,overrides={})=>tracker.update({...frame,worldPoints:cloud,...overrides},{videoTime:time/1000,repeatFrame:false},time);

test('sloping local support yields a centre intersection without a central feature',()=>{
  const h=hit(ring);
  assert.equal(h.source,'LOCAL_PLANE');
  assert.ok(Math.abs(h.distance-2)<1e-8);
});
test('reticle follows off-axis projection, translation and camera rotation',()=>{
  const intrinsics=[...frame.intrinsics];intrinsics[8]=.19;intrinsics[9]=-.08;
  const orientation=new T.Quaternion().setFromEuler(new T.Euler(.2,.8,-.4));
  const position=new T.Vector3(2,-.4,3);
  const world=p=>new T.Vector3(p.x-p.z*intrinsics[8]/intrinsics[0],p.y-p.z*intrinsics[9]/intrinsics[5],p.z).applyQuaternion(orientation).add(position);
  const h=hit(ring.map(p=>({...p,position:world(p.position)})),[],{position,rotation:orientation,intrinsics});
  assert.ok(new T.Vector3(...h.point).distanceTo(world({x:0,y:0,z:-2}))<1e-8);
});
test('rejects sparse, behind-camera, one-sided and collinear support',()=>{
  for(const cloud of [[],ring.slice(0,5),ring.slice(0,12),ring.map(p=>({...p,position:{...p.position,y:0}})),
    ring.map(p=>({...p,position:{...p.position,z:2}}))]) assert.equal(hit(cloud),null);
});
test('refuses foreground at the reticle, depth edges and inconsistent SDK triangles',()=>{
  assert.equal(hit([...ring,{id:500,confidence:1,position:{x:.005,y:0,z:-1}}]),null);
  const layers=ring.map((p,i)=>i%2?p:{...p,position:new T.Vector3().copy(p.position).multiplyScalar(.7)});
  assert.equal(hit(layers,[sdkHit(-2)]),null);
  assert.equal(hit(ring,[sdkHit(-1)]),null);
});
test('uses corroborated SDK triangles and ignores estimates and unsupported floor hits',()=>{
  assert.equal(hit(ring,[sdkHit(-2)]).source,'DETECTED_SURFACE');
  for(const type of ['DETECTED_SURFACE','FEATURE_POINT','ESTIMATED_SURFACE'])assert.equal(hit([],[sdkHit(-2,type)]),null);
  const near=Array.from({length:5},(_,i)=>({id:i+1,confidence:1,position:{
    x:.09*Math.cos(i*2*Math.PI/5),y:.09*Math.sin(i*2*Math.PI/5),z:-2}}));
  assert.equal(hit(near,[sdkHit(-2)]).source,'DETECTED_SURFACE');
  assert.equal(hit(near,[sdkHit(-2,'FEATURE_POINT')]),null);
});
test('refuses bad projection or pose',()=>{
  for(const overrides of [{intrinsics:[]},{intrinsics:Array(16).fill(0)},{position:{x:NaN,y:0,z:0}},
    {rotation:{x:0,y:0,z:0,w:0}}])assert.equal(hit(ring,[],{...frame,...overrides}),null);
});

const sparseTarget = [
  {x:.003,y:0,z:-2}, {x:.06,y:.02,z:-2.004}, {x:.015,y:.075,z:-1.995}
].map((position,i)=>({id:101+i,confidence:1,position}));
const wideRing = ring.map(p=>({...p,position:{x:p.position.x*1.5,y:p.position.y*1.5,z:p.position.z}}));

test('a small directly observed target is usable without an SDK surface triangle',()=>{
  const tracker=new MeasurementTracking(T,()=>[]);
  // Off-target landmarks give the drift anchor a baseline, not a target depth.
  const context=ring.map(p=>({...p,position:{...p.position,x:p.position.x+1.2}}));
  fresh(tracker,20,[...context,...sparseTarget]);
  const placed=tracker.place(21);
  assert.equal(placed?.source,'WORLD_POINT');
  assert.deepEqual(placed.point,[.003,0,-2]);
  assert.equal(hit(sparseTarget,[sdkHit(-4)]).source,'WORLD_POINT');
  assert.equal(hit(sparseTarget,[sdkHit(-1)]),null);
});
test('a blank patch bounded just outside the inner support radius yields a plane hit',()=>{
  assert.ok(Math.abs(hit(wideRing)?.distance-2)<1e-8);
});
test('direct landmark and wider plane paths still reject ambiguous or insufficient depth',()=>{
  const obstacle={id:500,confidence:1,position:{x:.01,y:0,z:-1}};
  for(const cloud of [sparseTarget.slice(0,2),[...sparseTarget,obstacle],[...wideRing,obstacle],
    wideRing.slice(0,12),wideRing.map(p=>({...p,position:new T.Vector3().copy(p.position).multiplyScalar(3)}))]){
    assert.equal(hit(cloud),null);
  }
});
test('stale taps, repeat frames, tracking loss and reused IDs across a restart',()=>{
  const tracker=new MeasurementTracking(T,()=>[]);
  fresh(tracker,0);
  assert.ok(tracker.place(5));
  tracker.update({...frame,worldPoints:ring},{videoTime:0,repeatFrame:true},100);
  assert.equal(tracker.place(151),null);
  fresh(tracker,155,ring,{trackingStatus:'LIMITED'});
  assert.equal(tracker.place(156),null);
  fresh(tracker,165,ring,{trackingReason:'INITIALIZING'});
  fresh(tracker,185);
  assert.equal(tracker.place(186),null);
  tracker.clear();
  fresh(tracker,210);
  assert.ok(tracker.place(211));
  fresh(tracker,30);
  assert.equal(tracker.place(32),null);
});
test('fresh hit cannot extend an old measurement in a disjoint map; confirmed return restores it',()=>{
  const tracker=new MeasurementTracking(T,()=>[]);
  fresh(tracker,0);assert.ok(tracker.place(1));
  const other=ring.map(p=>({...p,id:p.id+100}));
  fresh(tracker,20,other);assert.equal(tracker.place(21),null);
  for(let t=60;t<=420;t+=40)fresh(tracker,t);
  assert.ok(tracker.place(421));
  fresh(tracker,430,other);assert.equal(tracker.place(431),null);
});
