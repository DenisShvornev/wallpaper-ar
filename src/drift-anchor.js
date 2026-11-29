// Gravity-aligned rigid registration. The absolute-scale engine is Y-up.
// All measurement points live in one fixed reference frame. Only its render
// transform changes; there is never a separate offset or scale per corner.
const valid=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite);
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const median=a=>{const b=[...a].sort((x,y)=>x-y);return b[Math.floor(b.length/2)]??Infinity;};
export const identity=()=>({yaw:0,t:[0,0,0]});
export function apply(f,p){const c=Math.cos(f.yaw),s=Math.sin(f.yaw);return [c*p[0]-s*p[2]+f.t[0],p[1]+f.t[1],s*p[0]+c*p[2]+f.t[2]];}
export function inverse(f,p){const x=p[0]-f.t[0],z=p[2]-f.t[2],c=Math.cos(f.yaw),s=Math.sin(f.yaw);return [c*x+s*z,p[1]-f.t[1],-s*x+c*z];}
export function readWorldPoints(raw){
 const m=new Map(),duplicate=new Set();
 if(!Array.isArray(raw)||raw.length>8192)return m;
 for(const v of raw){
  const id=v?.id,p=[v?.position?.x,v?.position?.y,v?.position?.z];
  if(!Number.isSafeInteger(id)||id<=0||!valid(p)||p.some(x=>Math.abs(x)>1000)||!Number.isFinite(v.confidence)||v.confidence<=0)continue;
  if(m.has(id)){duplicate.add(id);continue;}m.set(id,p);
 }
 for(const id of duplicate)m.delete(id);
 return m;
}
function fit(rows){
 if(rows.length<2)return null;
 const a=[0,0,0],b=[0,0,0];for(const [p,q] of rows)for(let k=0;k<3;k++){a[k]+=p[k]/rows.length;b[k]+=q[k]/rows.length;}
 let c=0,s=0,spread=0;for(const [p,q] of rows){const x=p[0]-a[0],z=p[2]-a[2],u=q[0]-b[0],v=q[2]-b[2];c+=x*u+z*v;s+=x*v-z*u;spread+=x*x+z*z;}
 if(spread/rows.length<.0225||Math.hypot(c,s)<1e-8)return null;
 const yaw=Math.atan2(s,c),r=apply({yaw,t:[0,0,0]},a);return {yaw,t:b.map((v,i)=>v-r[i])};
}
export function register(reference,current,previous=identity()){
 const rows=[];for(const [id,p] of reference){const q=current.get(id);if(valid(p)&&valid(q))rows.push([p,q]);}
 if(rows.length<8)return null;
 // Bounded deterministic sampling, distributed over the matching landmarks.
 const sample=rows.length>96?Array.from({length:96},(_,i)=>rows[Math.floor(i*(rows.length-1)/95)]):rows;
 let best=null,seed=1729;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const consider=f=>{if(!f)return;const inliers=sample.filter(([a,b])=>dist(apply(f,a),b)<=.035);const err=median(inliers.map(([a,b])=>dist(apply(f,a),b)));if(!best||inliers.length>best.n||inliers.length===best.n&&err<best.err)best={f,n:inliers.length,err};};
 consider(previous);consider(fit(sample));
 for(let k=0;k<48;k++){const a=sample[Math.floor(rand()*sample.length)],b=sample[Math.floor(rand()*sample.length)];if(a!==b&&Math.hypot(a[0][0]-b[0][0],a[0][2]-b[0][2])>=.35)consider(fit([a,b]));}
 if(!best||best.n<8||best.n<sample.length*.70)return null;
 const inliers=rows.filter(([a,b])=>dist(apply(best.f,a),b)<=.035),f=fit(inliers);
 if(!f||inliers.length<8||inliers.length<rows.length*.70)return null;
 const residual=inliers.map(([a,b])=>dist(apply(f,a),b));
 if(median(residual)>.018||residual.filter(x=>x<=.04).length<inliers.length*.95)return null;
 // Reject a fit caused by a tiny cluster or nearly a single horizontal point.
 const base=inliers[0][0];if(!inliers.some(([p])=>Math.hypot(p[0]-base[0],p[2]-base[2])>.4))return null;
 return {transform:f,shared:rows.length,inliers:inliers.length,medianResidual:median(residual)};
}
export function canCapture(current) {
 if(current.size<12)return false;
 let base=null,spread=false,sx=0,sz=0,squared=0,count=0;
 for(const p of current.values()){
  base??=p;
  const x=p[0]-base[0],z=p[2]-base[2];
  spread ||= x*x+z*z>.16;
  sx+=x;sz+=z;squared+=x*x+z*z;
  if(++count===1800)break;
 }
 return spread && squared/count-(sx*sx+sz*sz)/(count*count)>=.0225;
}
export class DriftAnchor {
 constructor(){this.clear();}
 clear(){this.reference=new Map();this.original=new Map();this.transform=identity();this.interrupt();}
 interrupt(){this.pending=null;this.lastSupported=false;this.lastFit=null;}
 capture(current){
  if(!canCapture(current))return false;
  this.clear();
  for(const [id,p] of current){this.reference.set(id,[...p]);if(this.reference.size===1800)break;}
  this.original=new Map(this.reference);
  this.lastSupported=true;
  return true;
 }
 // Between registrations, require surviving, well-spread IDs to agree with the
 // accepted transform in this frame before joining points from two camera poses.
 referenceFor(current) {
  // On return, give the original fixed observations precedence over IDs learned
  // while moving. Chained observations can share a consistent accumulated error.
  let count=0;
  for(const id of current.keys())if(this.original.has(id)&&++count===8)return this.original;
  return this.reference;
 }
 matches(reference,current,transform){
  let shared=0,good=0,close=0,base=null,spread=false;
  for(const [id,q] of current){
   const p=reference.get(id);
   if(!p)continue;
   shared++;
   const error=dist(apply(transform,p),q);
   if(error>.035)continue;
   if(error<=.018)close++;
   good++;
   base??=p;
   if(Math.hypot(p[0]-base[0],p[2]-base[2])>.4)spread=true;
  }
  return good>=8 && good>=.7*shared && close>good/2 && spread;
 }
 supports(current){
  const ref=this.referenceFor(current);
  if(this.lastSupported&&this.matches(ref,current,this.transform))return true;
  this.lastSupported=false;
  if(this.pending&&!this.matches(ref,current,this.pending))this.interrupt();
  return false;
 }
 update(current){
  if(current.size<8||!this.reference.size){this.interrupt();return false;}
  const reference=this.referenceFor(current);
  const result=register(reference,current,this.transform);
  if(!result){this.interrupt();return false;}
  const f=result.transform;
  // Require two distinct camera frames to confirm a correction.
  const agree=(a,b)=>Math.abs(Math.atan2(Math.sin(a.yaw-b.yaw),Math.cos(a.yaw-b.yaw)))<.02&&dist(a.t,b.t)<.045;
  if(!this.pending||!agree(this.pending,f)){this.pending=f;this.lastSupported=this.lastSupported&&agree(this.transform,f);return false;}
  this.pending=f;this.lastSupported=true;this.lastFit={original:reference===this.original,shared:result.shared,inliers:result.inliers,medianResidual:result.medianResidual};
  const changed=dist(this.transform.t,f.t)>.006||Math.abs(Math.atan2(Math.sin(f.yaw-this.transform.yaw),Math.cos(f.yaw-this.transform.yaw)))>.003;
  if(changed)this.transform=f;
  // Keep old IDs as fixed references; new IDs enter only with an accepted fit.
  // Limit memory and never replace the first reference points with new values.
  for(const [id,p] of current)if(!this.reference.has(id)&&this.reference.size<1800)this.reference.set(id,inverse(f,p));
  return changed;
 }
 toWorld(p){return apply(this.transform,p);}
 toReference(p){return inverse(this.transform,p);}
}
