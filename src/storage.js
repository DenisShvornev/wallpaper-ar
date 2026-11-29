const KEY='wallpaper-ar.measurements.v1';
export function loadResults(storage=localStorage){try{const data=JSON.parse(storage.getItem(KEY)||'[]');return Array.isArray(data)?data.filter(v=>Number.isFinite(v.width)&&Number.isFinite(v.height)&&v.width>0&&v.height>0):[];}catch{return [];}}
export function saveResult(w,anchored,storage=localStorage){
 const record={id:crypto.randomUUID(),date:new Date().toISOString(),width:w.width,height:w.height,area:w.area,center:w.center,normal:w.n,corners:w.corners,confidence:w.confidence,anchorInSession:anchored,coordinateScope:'session-only',source:w.source??'webxr-plane-intersections',accuracy:w.accuracy??'unverified'};
 storage.setItem(KEY,JSON.stringify([record,...loadResults(storage)].slice(0,100)));return record;
}
export function clearResults(storage=localStorage){storage.removeItem(KEY);}
