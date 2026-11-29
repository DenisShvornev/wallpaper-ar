// Full (3) is a metric pose. Quality/reason describe the current solve,
// not whether the scale exists. Limited (2) may still have a metric pose.
export function classify(s){
 if(!s||!Number.isFinite(s.quality)||s.detail?.confidence!==3||s.state===1)return 'unscaled';
 if((s.state===2||s.state===3)&&s.quality>=.4&&s.detail?.reason===0)return 'good';
 return 'preview';
}
export class TrackingWindow{
 constructor({grace=3500,fresh=900,continuous=700}={}){Object.assign(this,{grace,fresh,continuous});this.clear();}
 clear(){this.last=null;this.lastMetric=null;this.lastGood=null;this.streakStart=null;this.logical=0;this.serial=0;this.epoch=(this.epoch??0)+1;}
 invalidate(){this.lastMetric=null;this.lastGood=null;this.streakStart=null;this.logical=0;this.epoch++;}
 expire(t){if(this.lastMetric!==null&&t-this.lastMetric>this.grace)this.invalidate();}
 observe(state,quality,detail,t){
  this.expire(t);
  const next={state,quality,detail,t},kind=classify(next),prev=this.last;
  if(kind!=='unscaled')this.lastMetric=t;
  if(kind==='good'){
   if(prev&&classify(prev)==='good'&&t>=prev.t&&t-prev.t<=this.fresh){
    this.logical+=Math.min(250,t-prev.t);
   }else this.streakStart=t;
   this.streakStart??=t;
   this.lastGood=t;
  }else this.streakStart=null;
  this.last=next;this.serial++;
 }
 read(t){
  this.expire(t);
  const recent=this.last&&t-this.last.t<=this.fresh;
  const kind=recent?classify(this.last):'unscaled';
  return {kind,epoch:this.epoch,serial:this.serial,logical:this.logical,hasMetric:this.lastMetric!==null,ready:kind==='good'&&this.streakStart!==null&&this.last.t-this.streakStart>=this.continuous,status:recent?this.last:null};
 }
}
