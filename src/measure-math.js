export const vec=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite);
export const sub=(a,b)=>a.map((v,i)=>v-b[i]);
export const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
export const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const length=a=>Math.hypot(...a);
export const distance=(a,b)=>length(sub(a,b));
export function measure(points,kind){
 if(points.length!==(kind==='line'?2:4)||!points.every(vec))return null;
 const corners=points.map(p=>[...p]);
 if(kind==='line'){const width=distance(...points);return width>.005?{kind,width,corners}:null;}
 const edges=points.map((p,i)=>distance(p,points[(i+1)%4]));
 if(edges.some(x=>x<.01))return null;
 const a=cross(sub(points[1],points[0]),sub(points[2],points[0])),b=cross(sub(points[2],points[0]),sub(points[3],points[0]));
 const area=(length(a)+length(b))/2;if(area<.0001)return null;
 const deviation=Math.abs(dot(a,sub(points[3],points[0])))/Math.max(length(a),1e-10);
 return {kind:'wall',width:(edges[0]+edges[2])/2,height:(edges[1]+edges[3])/2,area,corners,edges,deviation,warning:deviation>.06||dot(a,b)<0?'Проверьте порядок и положение углов':null};
}
export function selectHit(hits,origin){
 if(!vec(origin)||!Array.isArray(hits))return null;
 const valid=hits.filter(h=>['FEATURE_POINT','ESTIMATED_SURFACE','DETECTED_SURFACE'].includes(h?.type)).map(h=>({point:[h.position?.x,h.position?.y,h.position?.z],source:h.type})).filter(h=>vec(h.point)).map(h=>({...h,distance:distance(h.point,origin)})).filter(h=>h.distance>=.08&&h.distance<=12);
 // Prefer an SDK-detected surface when available; otherwise use an actual
 // SDK feature point. No invented depth, ground-plane fallback, or rechecks.
 return valid.sort((a,b)=>a.distance-b.distance)[0]??null;
}
