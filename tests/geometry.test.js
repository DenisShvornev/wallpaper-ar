import test from 'node:test';import assert from 'node:assert/strict';import {planeFromWorld,resolveWall} from '../src/geometry.js';import {WallTracker} from '../src/tracker.js';
const P=(id,v,n,label)=>planeFromWorld(id,v,n,label);
function room(){return [P(1,[[0,0,0],[4,0,0],[4,2.7,0],[0,2.7,0]],[0,0,1],'wall'),P(2,[[0,0,0],[0,0,3],[0,2.7,3],[0,2.7,0]],[1,0,0],'wall'),P(3,[[4,0,0],[4,0,3],[4,2.7,3],[4,2.7,0]],[1,0,0],'wall'),P(4,[[0,0,0],[4,0,0],[4,0,3],[0,0,3]],[0,1,0],'floor'),P(5,[[0,2.7,0],[4,2.7,0],[4,2.7,3],[0,2.7,3]],[0,1,0],'ceiling')];}
const camera={position:[2,1.4,2],forward:[0,0,-1]};
test('world coordinates: independent wall, width height area',()=>{const p=room(),w=resolveWall(p[0],p);assert.equal(w.complete,true);assert.equal(w.width,4);assert.equal(w.height,2.7);assert.equal(w.area,10.8);assert.equal(new Set(Object.values(w.sources)).size,4);});
test('incomplete wall cannot be measured',()=>{const p=room();assert.equal(resolveWall(p[0],p.slice(0,4)).complete,false);});
test('partially occluded edges recover from nearby intersections',()=>{const p=room();p[0]=P(1,[[.12,.1,0],[3.85,.1,0],[3.85,2.6,0],[.12,2.6,0]],[0,0,1],'wall');const w=resolveWall(p[0],p);assert.equal(w.complete,true);assert.equal(w.width,4);assert.equal(w.height,2.7);});
test('semantic furniture rejected',()=>{assert.equal(P(9,[[0,0,0],[1,0,0],[1,2,0],[0,2,0]],[0,0,1],'cabinet'),null);});
test('no instant capture, stable after 3s',()=>{const tr=new WallTracker();assert.equal(tr.update(room(),camera,0).stable,false);let w;for(let t=120;t<=3120;t+=120)w=tr.update(room(),camera,t);assert.equal(w.stable,true);assert.equal(w.id,1);});
test('tracking loss resets confidence window',()=>{const tr=new WallTracker();for(let t=0;t<=2880;t+=120)tr.update(room(),camera,t);tr.update(room(),null,3000);assert.equal(tr.update(room(),camera,3120).stable,false);});
test('unrelated parallel surfaces do not create side boundary',()=>{const p=room();p[1]=P(2,[[0,0,.2],[4,0,.2],[4,2.7,.2],[0,2.7,.2]],[0,0,1]);assert.equal(resolveWall(p[0],p).complete,false);});
test('dimensions changing over tolerance prevent capture',()=>{const tr=new WallTracker();let w;for(let t=0;t<=3120;t+=120){const p=room(), shift=(t%240===0)?0:.12;p[2]=P(3,[[4+shift,0,0],[4+shift,0,3],[4+shift,2.7,3],[4+shift,2.7,0]],[1,0,0]);w=tr.update(p,camera,t);}assert.equal(w.stable,false);});
test('does not automatically lock a wall behind the camera',()=>{const tr=new WallTracker();let w;for(let t=0;t<=3120;t+=120)w=tr.update(room(),{...camera,forward:[0,0,1]},t);assert.equal(w.stable,false);});
