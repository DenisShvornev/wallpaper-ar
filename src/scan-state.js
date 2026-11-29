import {dot,norm,sub,unit,add,resolveWall,rank} from './geometry.js';
const valid=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const center=p=>p.vertices.reduce((a,v)=>add(a,v),[0,0,0]).map(x=>x/p.vertices.length);
const overlap=(a,b)=>Math.min(a[1],b[1])-Math.max(a[0],b[0]);
const extent=(p,axis)=>{const a=p.vertices.map(v=>dot(v,axis));return [Math.min(...a),Math.max(...a)];};
const median=a=>{const b=[...a].sort((x,y)=>x-y);return b[Math.floor(b.length/2)]??Infinity;};
export function sameSurface(a,b){
 if(a.kind!==b.kind)return false;
 if(a.kind==='horizontal')return Math.abs(a.y-b.y)<.085&&overlap(extent(a,[1,0,0]),extent(b,[1,0,0]))>=-.12&&overlap(extent(a,[0,0,1]),extent(b,[0,0,1]))>=-.12;
 if(dot(a.n,b.n)<.99||Math.abs(dot(a.n,center(b))-a.d)>.085)return false;
 return overlap(extent(a,a.u),extent(b,a.u))>=-.12&&overlap(extent(a,[0,1,0]),extent(b,[0,1,0]))>=-.12;
}
export class PlaneMemory{
 constructor(){this.clear();}
 clear(){this.entries=[];this.next=1;}
 update(planes,t){
  const used=new Set();
  for(const p of planes){
   if(!p.vertices?.length||!p.vertices.every(valid))continue;
   let e=this.entries.filter(x=>!used.has(x.id)&&sameSurface(x.plane,p)).sort((a,b)=>norm(sub(center(a.plane),center(p)))-norm(sub(center(b.plane),center(p))))[0];
   if(!e){e={id:'surface-'+this.next++,first:t,last:t,seen:0,plane:p,samples:[]};this.entries.push(e);}
   used.add(e.id);e.last=t;e.seen++;
   e.samples.push(p);if(e.samples.length>5)e.samples.shift();
   if(p.kind==='vertical'){
    const ds=e.samples.map(x=>dot(e.samples[0].n,center(x))),m=median(ds),idx=ds.reduce((best,d,i)=>Math.abs(d-m)<Math.abs(ds[best]-m)?i:best,0);
    e.plane=e.samples[idx];
   }else{const m=median(e.samples.map(x=>x.y));e.plane=e.samples.reduce((a,b)=>Math.abs(a.y-m)<=Math.abs(b.y-m)?a:b);}
  }
  this.entries=this.entries.filter(e=>t-e.last<=12000);
  return this.planes(t);
 }
 planes(t){return this.entries.filter(e=>e.seen>=3&&e.last-e.first>=450).map(e=>({...e.plane,id:e.id,seen:e.seen,lastSeen:e.last,stale:t-e.last>3500}));}
}
function cloudMap(cloud){
 const map=new Map();if(!cloud||!Array.isArray(cloud.points)||!Array.isArray(cloud.identifiers))return map;
 for(let i=0;i<Math.min(cloud.points.length,cloud.identifiers.length);i++)if(valid(cloud.points[i]))map.set(cloud.identifiers[i],cloud.points[i]);
 return map;
}
export function mapAgreement(before,after){
 const delta=[];for(const [id,p] of after){const old=before.get(id);if(old)delta.push(norm(sub(p,old)));}
 delta.sort((a,b)=>a-b);
 return {shared:delta.length,median:median(delta),p80:delta[Math.floor(.8*(delta.length-1))]??Infinity};
}
export class PoseGuard{
 constructor(){this.reset();}
 reset(){this.last=null;this.landmarks=new Map();this.since=null;this.pausedAt=null;this.epoch=(this.epoch??0)+1;}
 check(status,camera,cloud,t){
  const current=cloudMap(cloud);
  const metric=status&&t-status.t<=750&&status.detail?.confidence===3&&status.state!==1&&valid(camera?.position)&&valid(camera?.forward);
  const q=Number(status?.quality);
  if(!metric||!Number.isFinite(q)||q<.1||status.detail?.reason!==0){
   this.since=null;this.pausedAt??=t;
   return {ok:false,ready:false,epoch:this.epoch,reason:metric?'quality':'scale',shared:0};
  }
  const agreement=mapAgreement(this.landmarks,current),gap=this.last?t-this.last.t:0;
  const discontinuity=this.last&&((agreement.shared>=8&&(agreement.median>.065||agreement.p80>.15))||(gap>1100&&agreement.shared<12)||(gap>0&&gap<1100&&norm(sub(camera.position,this.last.camera.position))>Math.max(.22,gap*.0025)));
  if(discontinuity){this.reset();this.landmarks=current;this.last={camera,t};this.since=t;return {ok:false,ready:false,epoch:this.epoch,reason:'map-change',shared:agreement.shared};}
  const good=q>=.32||(q>=.12&&agreement.shared>=12&&agreement.median<.035&&agreement.p80<.085);
  // Bootstrap from consistent landmarks even if the first frame's score is low.
  if(!good){if(!this.last&&current.size>=12){this.last={camera,t};this.landmarks=current;}this.since=null;this.pausedAt??=t;return {ok:false,ready:false,epoch:this.epoch,reason:'quality',shared:agreement.shared};}
  if(!this.last||gap>750||this.pausedAt!==null)this.since=t;
  this.pausedAt=null;this.since??=t;
  this.last={camera,t};if(current.size)this.landmarks=current;
  return {ok:true,ready:t-this.since>=650,epoch:this.epoch,reason:'ok',shared:agreement.shared};
 }
}
export class WallScan{
 constructor(){this.reset();}
 reset(){this.active=null;this.pending=null;this.history=[];this.last=null;}
 pause(){this.history=[];}
 update(planes,camera,t){
  const validPlanes=planes.filter(x=>!x.stale);
  const candidates=validPlanes.filter(p=>p.kind==='vertical'&&p.seen>=3).map(p=>resolveWall(p,validPlanes));
  candidates.sort((a,b)=>rank(b,camera,0,0,false)-rank(a,camera,0,0,false));
  if(!this.active){
   const best=candidates.find(p=>dot(unit(sub(p.center,camera.position)),camera.forward)>.65);
   if(!best){this.pending=null;return null;}
   if(this.pending?.id!==best.id)this.pending={id:best.id,t};
   if(t-this.pending.t<500)return null;
   this.active=best.id;this.history=[];
  }
  const w=candidates.find(p=>p.id===this.active);
  if(!w){this.pause();return this.last?{...this.last,complete:false,stable:false,progress:0,visible:false}:null;}
  const visible=dot(unit(sub(w.center,camera.position)),camera.forward)>.25;
  if(!w.complete)this.history=[];
  else{
   const prev=this.history.at(-1),near=(a,b,d)=>norm(sub(a,b))<=d;
   const compatible=prev&&Math.abs(prev.w.width-w.width)<=.045&&Math.abs(prev.w.height-w.height)<=.045&&near(prev.w.center,w.center,.065)&&dot(prev.w.n,w.n)>.997&&Object.keys(w.sources).every(k=>prev.w.sources[k]===w.sources[k]);
   if(!compatible||t-prev.t>1100)this.history=[];
   if(!this.history.length||t-this.history.at(-1).t>=200)this.history.push({w,t,camera:camera.position});
   const first=this.history[0];
   if(first&&this.history.some(x=>Math.abs(x.w.width-first.w.width)>.05||Math.abs(x.w.height-first.w.height)>.05||!near(x.w.center,first.w.center,.07)))this.history=[{w,t,camera:camera.position}];
   if(this.history.length>40)this.history.shift();
  }
  const first=this.history[0],span=first?t-first.t:0,baseline=first?Math.max(...this.history.map(x=>norm(sub(x.camera,first.camera)))):0;
  const stable=Boolean(w.complete&&visible&&this.history.length>=8&&span>=3000&&baseline>=.06);
  this.last={...w,stable,progress:w.complete?Math.min(stable?1:.95,span/3000):0,visible};
  return this.last;
 }
}
