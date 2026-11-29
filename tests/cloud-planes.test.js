import test from 'node:test';import assert from 'node:assert/strict';import {fitCloudPlanes,CloudPlaneHistory} from '../src/cloud-planes.js';
const walls=[];for(let i=0;i<9;i++)for(let j=0;j<7;j++){walls.push([i*.35,j*.36,2+Math.sin(i*3+j)*.012]);walls.push([3+Math.cos(i+j*3)*.01,j*.36,i*.35+2]);}
const floor=[];for(let i=0;i<9;i++)for(let j=0;j<8;j++)floor.push([i*.35,.01*Math.sin(i+j),2+j*.36]);
const noise=Array.from({length:28},(_,i)=>[Math.sin(i*21)*2,Math.cos(i*17)*1.1+1,Math.sin(i*13)*2+3]);
const fit=()=>fitCloudPlanes([...walls,...floor,...noise],[1,1.3,1]);
test('independent perpendicular walls from sparse metric cloud',()=>{const v=fit().filter(f=>f.kind==='vertical');assert.ok(v.some(f=>Math.abs(f.normal[2])>.98&&f.support>=24));assert.ok(v.some(f=>Math.abs(f.normal[0])>.98&&f.support>=24));});
test('floor from metric cloud',()=>assert.ok(fit().some(f=>f.kind==='horizontal'&&Math.abs(f.vertices[0][1])<.05)));
test('reject line, duplicates, invalid samples',()=>{assert.equal(fitCloudPlanes(Array.from({length:40},(_,i)=>[1,i*.05,2])).length,0);assert.equal(fitCloudPlanes([[0,0,0],[NaN,2,3],...Array.from({length:40},()=>[1,2,3])]).length,0);});
test('persistent IDs and independent observations before reliability',()=>{const h=new CloudPlaneHistory(),f=fit(),a=h.update(f),b=h.update(f),c=h.update(f);assert.equal(a[0].id,b[0].id);assert.equal(b[0].id,c[0].id);assert.equal(a[0].reliable,false);assert.ok(c.some(p=>p.reliable));h.clear();assert.notEqual(h.update(f)[0].id,a[0].id);});

test('upper wall edges are not a ceiling',()=>{const planes=fit().filter(f=>f.kind==='horizontal');assert.ok(planes.length>=1);assert.ok(planes.every(f=>Math.abs(f.vertices[0][1])<.05));});
