import {resolveWall,rank,norm,sub,dot,unit} from './geometry.js';
export class WallTracker{
 constructor({duration=3000,interval=120,tolerance=.035,minFrames=12,maxGap=500}={}){Object.assign(this,{duration,interval,tolerance,minFrames,maxGap});this.tracks=new Map();this.active=null;this.last=-Infinity;this.result=null;}
 reset(){this.tracks.clear();this.active=null;this.last=-Infinity;this.result=null;}
 update(planes,camera,t){
  if(t-this.last<this.interval)return this.result;this.last=t;
  if(!camera||camera.emulated){this.reset();return null;}
  const candidates=[];
  for(const p of planes.filter(p=>p.kind==='vertical')){
   const w=resolveWall(p,planes);let tr=this.tracks.get(w.id);
   if(!tr||t-tr.last>this.maxGap)tr={first:t,last:t,frames:0,history:[]};
   tr.last=t;tr.frames++;if(!w.complete)tr.history=[];
   else{tr.history.push({t,w});while(tr.history.length>1&&tr.history[1].t<=t-this.duration)tr.history.shift();}
   this.tracks.set(w.id,tr);
   const h=tr.history, stable=w.complete&&h.length>=this.minFrames&&t-h[0].t>=this.duration&&h.every(({w:q})=>Math.abs(q.width-w.width)<=this.tolerance&&Math.abs(q.height-w.height)<=this.tolerance&&norm(sub(q.center,w.center))<=.05&&dot(q.n,w.n)>.999&&Object.keys(w.sources).every(k=>w.sources[k]===q.sources[k]));
   candidates.push({...w,stable,progress:w.complete?Math.min(1,(t-(h[0]?.t??t))/this.duration):0,score:rank(w,camera,(t-tr.first)/1000,tr.frames,stable)});
  }
  for(const [id,tr] of this.tracks)if(t-tr.last>this.maxGap)this.tracks.delete(id);
  candidates.sort((a,b)=>b.score-a.score);let selected=candidates[0]??null;
  const prior=candidates.find(c=>c.id===this.active);if(prior&&selected&&prior.score+.35>=selected.score)selected=prior;
  this.active=selected?.id??null;if(selected&&dot(unit(sub(selected.center,camera.position)),camera.forward)<.65)selected={...selected,stable:false};this.result=selected;return selected;
 }
}
