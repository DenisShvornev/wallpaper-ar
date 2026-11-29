// The SDK's Full confidence is the only acceptable metric scale. A lower
// quality frame can be used to preview geometry, but never to confirm a size.
export function classify(s){
 if(!s||!Number.isFinite(s.quality)||s.detail?.confidence!==3||s.state===1)return 'unscaled';
 if(s.state===3&&s.quality>=.5&&s.detail?.reason===0)return 'good';
 if(s.quality>=.25)return 'preview';
 return 'weak';
}
export class TrackingWindow{
 constructor({grace=1200,fresh=750,continuous=700}={}){Object.assign(this,{grace,fresh,continuous});this.clear();}
 clear(){this.last=null;this.lastGood=null;this.streakStart=null;this.logical=0;this.serial=0;this.epoch=(this.epoch??0)+1;}
 observe(state,quality,detail,t){
  const next={state,quality,detail,t},kind=classify(next);
  if(this.lastGood!==null&&t-this.lastGood>this.grace){this.clear();}
  const prev=this.last;
  if(kind==='good'){
   if(prev&&classify(prev)==='good'&&t-prev.t<=this.fresh){this.logical+=Math.min(250,Math.max(0,t-prev.t));}
   else this.streakStart=t;
   this.streakStart??=t;
   this.lastGood=t;
  }else this.streakStart=null;
  this.last=next;this.serial++;
 }
 read(t){
  if(this.lastGood!==null&&t-this.lastGood>this.grace)this.clear();
  const recent=this.last&&t-this.last.t<=this.fresh;
  const kind=recent?classify(this.last):'unscaled';
  return {kind,epoch:this.epoch,serial:this.serial,logical:this.logical,ready:kind==='good'&&this.streakStart!==null&&t-this.streakStart>=this.continuous,status:recent?this.last:null};
 }
}
