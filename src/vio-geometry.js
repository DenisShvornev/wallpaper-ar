import {add,sub,mul,cross,dot,norm,unit,planeFromWorld} from './geometry.js';
// tinyvio pose confidence Full = 3; Normal = 3. Never treat unscaled 6DoF as metric.
export const metricPose=(state,quality,detail)=>state===3&&Number.isFinite(quality)&&quality>=.5&&detail?.confidence===3&&detail?.reason===0;
export function rotate(q,v){const t=mul(cross(q.slice(0,3),v),2);return add(v,add(mul(t,q[3]),cross(q.slice(0,3),t)));}
export function planeFrame(normal){const n=unit(normal),d=n[1];if(d>0.999999)return [0,0,0,1];if(d<-.999999)return [0,0,1,0];const a=cross([0,1,0],n),q=[...a,1+d],len=Math.hypot(...q);return q.map(x=>x/len);}
const vec=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite);
export function convertVioPlanes(anchors,minConfidence=.65,{preview=false}={}){
 const out=[];
 for(const a of anchors??[]){
  if(!a.id||!vec(a.center,3)||!vec(a.normal,3)||norm(a.normal)<.9||!Number.isFinite(a.confidence)||a.confidence<minConfidence)continue;
  const n=unit(a.normal),q=planeFrame(n);
  const polygon=Array.isArray(a.polygon)&&a.polygon.length>=3&&a.polygon.every(p=>vec(p,2))?a.polygon:null;
  if(!polygon&&(!Number.isFinite(a.width)||!Number.isFinite(a.height)||a.width<=0||a.height<=0))continue;
  const w=a.width/2,h=a.height/2,local=polygon??[[-w,-h],[w,-h],[w,h],[-w,h]];
  const vertices=local.map(([x,z])=>add(a.center,rotate(q,[x,0,z])));
  // Do not assume that horizontal surfaces are floor/ceiling; geometry verifies intersections.
  const p=planeFromWorld(String(a.id),vertices,n,'',preview?{minWidth:.12,minHeight:.12}:undefined);if(p)out.push({...p,observedPolygon:!!polygon,detectorConfidence:a.confidence});
 }
 return out;
}
export function cameraFromVio(pose){
 if(!pose||!vec(pose.position,3)||!vec(pose.quaternion,4)||Math.abs(Math.hypot(...pose.quaternion)-1)>.05)return null;
 return {position:pose.position,forward:unit(rotate(pose.quaternion,[0,0,-1])),emulated:false};
}
