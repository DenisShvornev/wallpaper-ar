import {sub,transform} from './geometry.js';
export class WallAnchor{
 constructor(w){this.wall=w;this.anchor=null;this.state='pending';this.offsets=w.corners.map(p=>sub(p,w.center));}
 async attach(frame,space){try{if(typeof frame.createAnchor!=='function')throw Error('anchors unavailable');this.anchor=await frame.createAnchor(new XRRigidTransform({x:this.wall.center[0],y:this.wall.center[1],z:this.wall.center[2]}),space);this.state='native';}catch{this.state='reference';}return this.state;}
 corners(frame,space){if(this.state!=='native')return this.wall.corners;const pose=frame.getPose(this.anchor.anchorSpace,space);return pose?this.offsets.map(p=>transform(pose.transform.matrix,p)):null;}
 dispose(){this.anchor?.delete();}
}
