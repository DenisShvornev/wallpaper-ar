// Desktop CPU microbenchmark of the application update, excluding SDK SLAM/render.
import {performance} from 'node:perf_hooks';
import * as T from 'three';
import {MeasurementTracking} from '../src/tracking.js';
import {register,readWorldPoints} from '../src/drift-anchor.js';
const camera=new T.PerspectiveCamera(60,.75,.01,100);
const frame={position:camera.position, rotation:camera.quaternion, intrinsics:camera.projectionMatrix.toArray(),
  trackingStatus:'NORMAL',worldPoints:Array.from({length:512},(_,i)=>{
    const a=i*2.399963, r=.5*Math.sqrt((i+.5)/512);
    return {id:i+1,confidence:1,position:{x:2*r*Math.cos(a),y:2*r*Math.sin(a),z:-2}};
  })};
const map=readWorldPoints(frame.worldPoints);
function benchmark(name,work) {
  const samples=[];
  for(let i=0;i<650;i++){
    const start=performance.now();
    work(i);
    if(i>=50)samples.push(performance.now()-start);
  }
  samples.sort((a,b)=>a-b);
  console.log(name, JSON.stringify({count:samples.length, medianMs:samples[299], p95Ms:samples[569]}));
}
benchmark('512-ID registration',()=>{if(!register(map,map))throw Error('Expected registration');});
const tracking=new MeasurementTracking(T,()=>[]);
benchmark('512-landmark update with periodic registration',i=>{
  tracking.update(frame,{videoTime:i/30,repeatFrame:false},i*1000/30);
  if (!i && !tracking.place(0))throw Error('Expected reference capture');
  if (!tracking.hit)throw Error('Expected supported local plane');
});
