import test from 'node:test';import assert from 'node:assert/strict';import {measure} from '../src/measure-math.js';
test('distance is 3D, not screen pixels',()=>assert.equal(measure([[0,0,0],[3,4,0]],'line').width,5));
test('four manually selected corners yield dimensions',()=>{const m=measure([[0,0,0],[4,0,0],[4,2.7,0],[0,2.7,0]],'wall');assert.equal(m.width,4);assert.equal(m.height,2.7);assert.ok(Math.abs(m.area-10.8)<1e-8);});
test('a nonplanar wall warns instead of silently snapping points',()=>assert.ok(measure([[0,0,0],[4,0,0],[4,2.7,0],[0,2.7,.3]],'wall').warning));
