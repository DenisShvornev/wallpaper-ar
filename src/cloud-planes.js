// Gravity-constrained RANSAC on metric SLAM landmarks; never on image pixels.
function quantile(a,p){const s=[...a].sort((x,y)=>x-y);return s[Math.round((s.length-1)*p)];}

function canonical(nx,nz){return nx< -1e-8||(Math.abs(nx)<1e-8&&nz<0)?[-nx,-nz]:[nx,nz];}

function planeStats(rows,nx,nz,d){
 const u=rows.map(p=>nz*p[0]-nx*p[2]), y=rows.map(p=>p[1]);
 const left=quantile(u,.025),right=quantile(u,.975),bottom=quantile(y,.025),top=quantile(y,.975),width=right-left,height=top-bottom;
 if(width<.35||height<.35)return null;
 const cells=new Set();for(let i=0;i<rows.length;i++){const a=Math.max(0,Math.min(3,Math.floor(4*(u[i]-left)/width))),b=Math.max(0,Math.min(3,Math.floor(4*(y[i]-bottom)/height)));cells.add(a+4*b);}
 if(cells.size<6)return null;
 const residual=Math.sqrt(rows.reduce((s,p)=>s+(nx*p[0]+nz*p[2]-d)**2,0)/rows.length);
 return {nx,nz,d,left,right,bottom,top,width,height,residual,coverage:cells.size,support:rows.length};
}

function fitVertical(rows,epsilon=.055){
 let best=null,seed=712367;
 const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 for(let k=0;k<180;k++){
  const a=rows[Math.floor(rng()*rows.length)],b=rows[Math.floor(rng()*rows.length)];
  const dx=b[0]-a[0],dz=b[2]-a[2],len=Math.hypot(dx,dz);if(len<.3)continue;
  const [nx,nz]=canonical(-dz/len,dx/len),d=nx*a[0]+nz*a[2];
  const inliers=rows.filter(p=>Math.abs(nx*p[0]+nz*p[2]-d)<=epsilon);
  if(inliers.length<12)continue;
  const s=planeStats(inliers,nx,nz,d);if(!s)continue;
  // Fit spread across the surface, rather than a single straight edge.
  const score=s.support*Math.sqrt(Math.min(2,s.width)*Math.min(2,s.height))*s.coverage/16;
  if(!best||score>best.score)best={...s,score,inliers};
 }
 if(!best)return null;
 // Orthogonal least squares in the horizontal XZ plane, vertical axis fixed by IMU.
 const m=best.inliers.reduce((a,p)=>[a[0]+p[0],a[1]+p[2]],[0,0]).map(v=>v/best.inliers.length);
 let xx=0,xz=0,zz=0;for(const p of best.inliers){const x=p[0]-m[0],z=p[2]-m[1];xx+=x*x;xz+=x*z;zz+=z*z;}
 const theta=.5*Math.atan2(2*xz,xx-zz),[nx,nz]=canonical(-Math.sin(theta),Math.cos(theta)),d=nx*m[0]+nz*m[1];
 const inliers=rows.filter(p=>Math.abs(nx*p[0]+nz*p[2]-d)<=epsilon);
 if(inliers.length<12)return null;
 const stats=planeStats(inliers,nx,nz,d);if(!stats)return null;
 const {left,right,bottom,top}=stats;
 const point=(u,y)=>[nx*d+nz*u,y,nz*d-nx*u];
 return {...stats,normal:[nx,0,nz],vertices:[point(left,bottom),point(right,bottom),point(right,top),point(left,top)],inliers};
}

function hullXZ(points,y){
 const p=[...new Map(points.map(v=>[v[0]+','+v[2],[v[0],v[2]]])).values()].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 if(p.length<3)return [];
 const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 const a=[],b=[];for(const v of p){while(a.length>=2&&cross(a.at(-2),a.at(-1),v)<=0)a.pop();a.push(v);}for(const v of [...p].reverse()){while(b.length>=2&&cross(b.at(-2),b.at(-1),v)<=0)b.pop();b.push(v);}
 return [...a.slice(0,-1),...b.slice(0,-1)].map(v=>[v[0],y,v[1]]);
}

function fitHorizontal(rows,epsilon=.045){
 let best=null;
 for(const p of rows){
  const inliers=rows.filter(q=>Math.abs(q[1]-p[1])<=epsilon);if(inliers.length<18)continue;
  const x=inliers.map(v=>v[0]),z=inliers.map(v=>v[2]),w=quantile(x,.975)-quantile(x,.025),h=quantile(z,.975)-quantile(z,.025);
  if(w<.65||h<.65)continue;
  const loX=quantile(x,.025),loZ=quantile(z,.025),cells=new Set();
  for(const q of inliers){const a=Math.max(0,Math.min(3,Math.floor(4*(q[0]-loX)/w))),b=Math.max(0,Math.min(3,Math.floor(4*(q[2]-loZ)/h)));cells.add(a+4*b);}
  if(cells.size<8||![5,6,9,10].some(c=>cells.has(c)))continue;
  const y=quantile(inliers.map(v=>v[1]),.5),vertices=hullXZ(inliers,y);
  if(vertices.length<3)continue;
  const area=Math.abs(vertices.reduce((s,v,i)=>{const u=vertices[(i+1)%vertices.length];return s+v[0]*u[2]-u[0]*v[2];},0))/2;
  if(area<.5)continue;
  const residual=Math.sqrt(inliers.reduce((s,v)=>s+(v[1]-y)**2,0)/inliers.length),score=inliers.length*Math.min(3,area);
  if(!best||score>best.score)best={normal:[0,1,0],vertices,inliers,support:inliers.length,residual,width:w,height:h,coverage:area,score};
 }
 return best;
}

function fitCloudPlanes(points,cameraPosition=[0,0,0]){
 const vox=new Map();for(const p of points??[]){if(!Array.isArray(p)||p.length!==3||!p.every(Number.isFinite)||Math.hypot(...p.map((v,i)=>v-cameraPosition[i]))>12)continue;const key=p.map(v=>Math.round(v/.045)).join(',');if(!vox.has(key))vox.set(key,p);}
 const all=[...vox.values()].slice(0,500);if(all.length<12)return [];
 const result=[],verticalInliers=new Set();
 for(const horizontal of [false,true]){
  let rows=horizontal?all.filter(p=>!verticalInliers.has(p)):all;
  for(let i=0;i<(horizontal?2:4)&&rows.length>=12;i++){
   const found=horizontal?fitHorizontal(rows):fitVertical(rows);if(!found)break;
   const {inliers,...fit}=found;result.push({...fit,kind:horizontal?'horizontal':'vertical'});
   const used=new Set(inliers);if(!horizontal)for(const p of inliers)verticalInliers.add(p);rows=rows.filter(p=>!used.has(p));
  }
 }
 return result;
}

function sameCloudPlane(a,b){
 if(a.kind!==b.kind)return false;
 const dot=a.normal.reduce((s,x,i)=>s+x*b.normal[i],0);
 if(Math.abs(dot)<.985)return false;
 const d=Math.abs(a.normal.reduce((s,x,i)=>s+x*(a.vertices[0][i]-b.vertices[0][i]),0));
 if(d>.12)return false;
 // Coplanarity alone is not enough: disjoint surfaces remain separate.
 const axes=a.kind==='horizontal'?[[1,0,0],[0,0,1]]:[[a.normal[2],0,-a.normal[0]],[0,1,0]];
 for(const axis of axes){const project=v=>axis.reduce((s,x,i)=>s+x*v[i],0);const x=a.vertices.map(project),y=b.vertices.map(project);if(Math.min(Math.max(...x),Math.max(...y))-Math.max(Math.min(...x),Math.min(...y))<-.2)return false;}
 return true;
}

class CloudPlaneHistory {
 constructor(){this.clear();}
 clear(){this.previous=[];this.next=(this.next??0)+100;}
 update(fits){
  const prev=this.previous,used=new Set();
  const next=fits.map(f=>{
   const match=prev.find(p=>!used.has(p.id)&&sameCloudPlane(p,f));
   if(match)used.add(match.id);
   const id=match?.id??'cloud-'+this.next++,observations=(match?.observations??0)+1;
   const reliable=observations>=3&&f.support>=24&&f.residual<=.035&&f.width>=.65&&f.height>=.65&&(f.kind==='horizontal'||f.coverage>=8);
   return {...f,id,observations,reliable};
  });
  this.previous=next;return next;
 }
}
export {fitCloudPlanes,CloudPlaneHistory,sameCloudPlane};
