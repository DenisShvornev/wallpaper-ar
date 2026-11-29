const KEY='wallpaper-ar.measurements.v1';
export function loadResults(storage=localStorage){try{const a=JSON.parse(storage.getItem(KEY)||'[]');return Array.isArray(a)?a.filter(r=>Number.isFinite(r.width)&&r.width>0&&(r.kind==='line'||Number.isFinite(r.height)&&r.height>0)):[];}catch{return [];}}
export function saveResult(w,storage=localStorage){const r={...w,id:crypto.randomUUID(),date:new Date().toISOString(),source:'8thwall-absolute',accuracy:'estimated',coordinateScope:'session-only'};storage.setItem(KEY,JSON.stringify([r,...loadResults(storage)].slice(0,100)));return r;}
export function clearResults(storage=localStorage){storage.removeItem(KEY);}
