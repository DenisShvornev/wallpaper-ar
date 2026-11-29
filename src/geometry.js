export const add=(a,b)=>a.map((v,i)=>v+b[i]);
export const sub=(a,b)=>a.map((v,i)=>v-b[i]);
export const mul=(a,s)=>a.map(v=>v*s);
export const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
export const norm=a=>Math.hypot(...a);
export const unit=a=>norm(a)>1e-8?mul(a,1/norm(a)):[0,0,0];
export const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const clamp=(v,l=0,h=1)=>Math.max(l,Math.min(h,v));
export const transform=(m,p)=>[m[0]*p[0]+m[4]*p[1]+m[8]*p[2]+m[12],m[1]*p[0]+m[5]*p[1]+m[9]*p[2]+m[13],m[2]*p[0]+m[6]*p[1]+m[10]*p[2]+m[14]];
export const extent=a=>[Math.min(...a),Math.max(...a)];
const overlap=(a,b)=>Math.max(0,Math.min(a[1],b[1])-Math.max(a[0],b[0]));
export const point=(p,s,y)=>add(add(mul(p.n,p.d),mul(p.u,s)),[0,y,0]);
export const corners=(p,b=p.bounds)=>[point(p,b.left,b.bottom),point(p,b.right,b.bottom),point(p,b.right,b.top),point(p,b.left,b.top)];
export const dimensions=b=>({width:b.right-b.left,height:b.top-b.bottom,area:(b.right-b.left)*(b.top-b.bottom)});
const forbidden=/table|desk|chair|couch|sofa|cabinet|shelf|screen|television|picture|furniture|door|window|bed/i;
export function planeFromWorld(id,vertices,normal,label='',{minWidth=.45,minHeight=.5}={}){
 if(vertices.length<3||vertices.some(p=>p.some(v=>!Number.isFinite(v))))return null;
 const n0=unit(normal), y=extent(vertices.map(p=>p[1]));
 if(Math.abs(n0[1])>.94)return {id,kind:'horizontal',vertices,y:y.reduce((a,b)=>a+b)/2,label};
 if(Math.abs(n0[1])>.25||forbidden.test(label))return null;
 let n=unit([n0[0],0,n0[2]]); if(n[0]<-1e-6||(Math.abs(n[0])<1e-6&&n[2]<0))n=mul(n,-1);
 const u=cross([0,1,0],n), d=vertices.reduce((s,p)=>s+dot(n,p),0)/vertices.length;
 const [left,right]=extent(vertices.map(p=>dot(p,u))); const [bottom,top]=y;
 if(right-left<minWidth||top-bottom<minHeight)return null;
 return {id,kind:'vertical',vertices,n,u,d,label,bounds:{left,right,bottom,top}};
}
// Convex spatial polygon support: distance from point to polygon in XZ.
function horizontalDistance(p,vertices){
 let pos=false,neg=false,best=Infinity;
 for(let i=0;i<vertices.length;i++){
  const a=vertices[i],b=vertices[(i+1)%vertices.length], dx=b[0]-a[0],dz=b[2]-a[2];
  const x=p[0]-a[0],z=p[2]-a[2],c=dx*z-dz*x;
  pos ||= c>1e-7; neg ||= c< -1e-7;
  const t=clamp((x*dx+z*dz)/(dx*dx+dz*dz||1));best=Math.min(best,Math.hypot(x-dx*t,z-dz*t));
 }
 return pos&&neg?best:0;
}
const near=(a,b,t)=>Math.abs(a-b)<=t;
export function resolveWall(w,planes){
 const b={...w.bounds}, observed=w.bounds, confidence={left:0,right:0,bottom:0,top:0}, sources={};
 const width=observed.right-observed.left,height=observed.top-observed.bottom;
 // Only physical intersections qualify, not the raw extent of an XR polygon.
 for(const h of planes.filter(p=>p.kind==='horizontal')){
  if(forbidden.test(h.label))continue;
  for(const side of ['bottom','top']){
   if(side==='bottom'&&/ceiling/i.test(h.label)||side==='top'&&/floor/i.test(h.label))continue;
   const delta=Math.abs(h.y-observed[side]); if(delta>.30)continue;
   const sample=[.15,.5,.85].map(t=>point(w,observed.left+width*t,h.y));
   const hits=sample.filter(p=>horizontalDistance(p,h.vertices)<.23).length;
   const [lo,hi]=extent(h.vertices.map(p=>dot(w.u,p)));
   if(hits<2||overlap([lo,hi],[observed.left,observed.right])<width*.55)continue;
   // Unlabelled supports are geometric hypotheses; prefer large floor/ceiling surfaces.
   const spread=extent(h.vertices.map(p=>dot(w.n,p)));if(spread[1]-spread[0]<.8)continue;
   const score=.94-delta*.35+(hits===3?.03:0);
   if(score>confidence[side]){confidence[side]=score;b[side]=h.y;sources[side]=h.id;}
  }
 }
 for(const q of planes.filter(p=>p.kind==='vertical'&&p.id!==w.id)){
  const denom=dot(q.n,w.u); if(Math.abs(denom)<.35)continue;
  if(overlap([observed.bottom,observed.top],[q.bounds.bottom,q.bounds.top])<height*.6)continue;
  const s=(q.d-dot(q.n,mul(w.n,w.d)))/denom;
  const x=point(w,s,(observed.top+observed.bottom)/2), qs=dot(q.u,x);
  const edgeDistance=Math.min(Math.abs(qs-q.bounds.left),Math.abs(qs-q.bounds.right));
  if(edgeDistance>.32)continue;
  for(const side of ['left','right']){
   const delta=Math.abs(s-observed[side]);if(delta>.32)continue;
   const score=.97-.22*(delta+edgeDistance);
   if(score>confidence[side]){confidence[side]=score;b[side]=s;sources[side]=q.id;}
  }
 }
 const d=dimensions(b), complete=Object.values(confidence).every(c=>c>=.85)&&sources.left!==sources.right&&sources.bottom!==sources.top&&d.width>=.65&&d.height>=1.8&&d.height<=6&&d.width<=20;
 return {...w,bounds:b,confidence,sources,complete,...d,center:point(w,(b.left+b.right)/2,(b.bottom+b.top)/2),corners:corners(w,b)};
}
export function rank(w,camera,seconds,frames,stable){
 const to=unit(sub(w.center,camera.position)), gaze=clamp(dot(to,camera.forward)), distance=norm(sub(w.center,camera.position));
 return 3*gaze+Math.min(w.area/12,1.3)+Object.values(w.confidence).reduce((a,b)=>a+b,0)/2+clamp(seconds/3)+clamp(frames/20)*.4+(stable?.8:0)-Math.min(distance/20,.6);
}
