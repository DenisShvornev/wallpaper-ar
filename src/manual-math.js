export const add=(a,b)=>a.map((v,i)=>v+b[i]);
export const sub=(a,b)=>a.map((v,i)=>v-b[i]);
export const mul=(a,s)=>a.map(v=>v*s);
export const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
export const norm=a=>Math.hypot(...a);
export const unit=a=>mul(a,1/(norm(a)||1));
export const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const valid=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
export const distance=(a,b)=>norm(sub(a,b));
export function forward(q){if(!Array.isArray(q)||q.length!==4||!q.every(Number.isFinite)||Math.abs(Math.hypot(...q)-1)>.05)return null;const v=[0,0,-1],t=mul(cross(q.slice(0,3),v),2);return unit(add(v,add(mul(t,q[3]),cross(q.slice(0,3),t))));}
export function triangulate(a,b){
 if(!valid(a?.origin)||!valid(b?.origin)||!valid(a?.dir)||!valid(b?.dir))return {error:'Нет координат камеры'};
 const u=unit(a.dir),v=unit(b.dir),w=sub(a.origin,b.origin),c=dot(u,v),den=1-c*c;
 if(distance(a.origin,b.origin)<.25||den<Math.sin(8*Math.PI/180)**2)return {error:'Сместитесь вбок минимум на 25 см'};
 const d=dot(u,w),e=dot(v,w),s=(c*e-d)/den,t=(e-c*d)/den;
 if(s<.2||t<.2||s>8||t>8)return {error:'Нет достоверной глубины; наведитесь повторно'};
 const p=add(a.origin,mul(u,s)),q=add(b.origin,mul(v,t)),gap=distance(p,q);
 if(gap>.035)return {error:'Прицелы не совпали. Наведитесь на тот же угол'};
 const uncertainty=Math.max(s,t)*Math.sin(.3*Math.PI/180)/Math.sqrt(den)+gap/2;
 if(uncertainty>.08)return {error:'Сместитесь дальше вбок для точности'};
 return {point:mul(add(p,q),.5),gap,uncertainty};
}
export function wallFromPoints(p){
 if(p.length!==4||!p.every(valid))return {error:'Установите четыре угла'};
 const edges=p.map((v,i)=>sub(p[(i+1)%4],v)),lengths=edges.map(norm);
 if(lengths.some(x=>x<.08||x>25))return {error:'Некорректное расстояние между углами'};
 const n=unit(cross(edges[0],sub(p[2],p[0])));
 if(norm(n)<.9)return {error:'Точки лежат на одной линии'};
 if(Math.abs(n[1])>.35)return {error:'Точки не образуют вертикальную стену'};
 if(Math.abs(dot(n,sub(p[3],p[0])))>.075)return {error:'Углы не лежат в одной плоскости'};
 if(edges.some((e,i)=>dot(cross(e,edges[(i+1)%4]),n)<=.002))return {error:'Укажите углы по порядку, без пересечения'};
 const width=(lengths[0]+lengths[2])/2,height=(lengths[1]+lengths[3])/2;
 if(Math.abs(edges[0][1])/lengths[0]>.25||Math.abs(edges[2][1])/lengths[2]>.25||Math.abs(edges[1][1])/lengths[1]<.9||Math.abs(edges[3][1])/lengths[3]<.9)return {error:'Порядок: низ слева, низ справа, верх справа, верх слева'};
 const area=(norm(cross(sub(p[1],p[0]),sub(p[2],p[0])))+norm(cross(sub(p[2],p[0]),sub(p[3],p[0]))))/2;
 return {width,height,area,corners:p.map(v=>[...v]),center:mul(p.reduce(add,[0,0,0]),.25),n,edges:lengths};
}
export function compareMaps(a,b){const changes=[];for(const [id,p] of b)if(a.has(id))changes.push(distance(a.get(id),p));changes.sort((x,y)=>x-y);return {shared:changes.length,median:changes[Math.floor(changes.length/2)]??Infinity,p80:changes[Math.floor((changes.length-1)*.8)]??Infinity};}
export function mapFromCloud(c){const m=new Map();for(let i=0;i<(c?.points?.length??0);i++)if(valid(c.points[i])&&c.identifiers?.[i]!=null)m.set(c.identifiers[i],c.points[i]);return m;}
