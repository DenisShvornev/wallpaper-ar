import {planeFromWorld,transform} from './geometry.js';
export class PlaneProvider{
 constructor(){this.ids=new WeakMap();this.next=1;}
 read(frame,space){
  const result=[];for(const p of frame.detectedPlanes??[]){
   const pose=frame.getPose(p.planeSpace,space);if(!pose||pose.emulatedPosition)continue;
   if(!this.ids.has(p))this.ids.set(p,this.next++);
   const m=pose.transform.matrix, v=Array.from(p.polygon,q=>transform(m,[q.x,q.y,q.z]));
   const plane=planeFromWorld(this.ids.get(p),v,[m[4],m[5],m[6]],p.semanticLabel??'');if(plane)result.push(plane);
  }return result;
 }
}
