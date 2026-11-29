import test from 'node:test';import assert from 'node:assert/strict';import {measure,selectHit} from '../src/measure-math.js';
test('distance is 3D, not screen pixels',()=>assert.equal(measure([[0,0,0],[3,4,0]],'line').width,5));
test('four manually selected corners yield dimensions',()=>{const m=measure([[0,0,0],[4,0,0],[4,2.7,0],[0,2.7,0]],'wall');assert.equal(m.width,4);assert.equal(m.height,2.7);assert.ok(Math.abs(m.area-10.8)<1e-8);});
test('no hit means no invented depth',()=>assert.equal(selectHit([],[0,0,0]),null));
test('select valid observed hit and exclude unspecified coordinates',()=>{const hit=selectHit([{type:'UNSPECIFIED',position:{x:0,y:0,z:-1}},{type:'FEATURE_POINT',position:{x:0,y:0,z:-2}}],[0,0,0]);assert.equal(hit.distance,2);assert.equal(hit.source,'FEATURE_POINT');});
test('a nonplanar wall warns instead of silently snapping points',()=>assert.ok(measure([[0,0,0],[4,0,0],[4,2.7,0],[0,2.7,.3]],'wall').warning));
