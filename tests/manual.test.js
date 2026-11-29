import test from 'node:test';import assert from 'node:assert/strict';import {triangulate,wallFromPoints,unit,sub,compareMaps} from '../src/manual-math.js';
const target=[0,1,-2],a=[-.5,1,0],b=[.5,1,0],ray=o=>({origin:o,dir:unit(sub(target,o))});
test('two actual viewing rays recover known depth',()=>{assert.ok(triangulate(ray(a),ray(b)).point.every((v,i)=>Math.abs(v-target[i])<1e-8));});
test('reject zero baseline and mismatched rays',()=>{assert.ok(triangulate(ray(a),ray(a)).error);assert.ok(triangulate(ray(a),{origin:b,dir:[0,.4,-1]}).error);});
test('four corners yield real dimensions and area',()=>{const w=wallFromPoints([[0,0,0],[4,0,0],[4,2.7,0],[0,2.7,0]]);assert.equal(w.width,4);assert.equal(w.height,2.7);assert.ok(Math.abs(w.area-10.8)<1e-8);});
test('reject crossed and noncoplanar corners',()=>{assert.ok(wallFromPoints([[0,0,0],[4,2.7,0],[4,0,0],[0,2.7,0]]).error);assert.ok(wallFromPoints([[0,0,0],[4,0,0],[4,2.7,0],[0,2.7,.3]]).error);});
test('detect map displacement',()=>{assert.equal(compareMaps(new Map([[1,[0,0,0]]]),new Map([[1,[1,0,0]]])).median,1);});
