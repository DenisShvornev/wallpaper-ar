import {triangulate,wallFromPoints,distance} from './manual-math.js';
import {loadResults,saveResult,clearResults} from './storage.js';
import {ManualXR} from './manual-xr.js';
import {ManualVio} from './manual-vio.js';
const $=id=>document.getElementById(id),fmt=n=>n.toFixed(2).replace('.',',');
const labels=['Нижний левый','Нижний правый','Верхний правый','Верхний левый'];
let mode,sdk,engine,points=[],sources=[],ray=null,latest=null,invalid=false,saved=false,starting=false,notice='',noticeUntil=0,lastPaint=0,status='';
function history(){const rows=loadResults();$('records').replaceChildren();for(const r of rows){const d=document.createElement('p');d.textContent=fmt(r.width)+' × '+fmt(r.height)+' м · '+fmt(r.area)+' м² · '+new Date(r.date).toLocaleDateString('ru-RU');$('records').append(d);}if(!rows.length)$('records').textContent='Нет измерений';$('export').disabled=!rows.length;$('clear').disabled=!rows.length;}
function flash(s){notice=s;noticeUntil=performance.now()+2400;paint(true);}
function paint(force=false){const t=performance.now();if(!force&&t-lastPaint<100)return;lastPaint=t;
 const ready=latest&&t-latest.t<650&&!invalid,complete=points.length===4,w=complete&&!invalid?wallFromPoints(points):null,estimate=ready&&ray?triangulate(ray,latest):null;
 $('count').textContent=points.length+'/4';$('step').textContent=complete?'Готово':labels[points.length];$('dist').textContent=ready&&estimate?.point?fmt(distance(latest.origin,estimate.point))+' м':ready&&latest.distance!=null&&!ray?fmt(latest.distance)+' м':'—';
 $('hint').textContent=invalid?'Координаты потеряны. Сбросьте измерение.':t<noticeUntil?notice:complete?(w.error??'Проверьте углы и сохраните'):!ready?(status||'Уточняем положение телефона'):ray?'Сместитесь вбок и наведите на тот же угол':latest.point?'Точка готова':'Нет глубины · два ракурса';
 $('place').disabled=!ready||complete;$('place').textContent=ray?'Подтвердить угол':latest?.point?'Поставить точку':'Зафиксировать направление';
 $('undo').disabled=invalid||(!ray&&!points.length);$('reset').disabled=!ray&&!points.length&&!invalid;$('save').hidden=!complete||!!w?.error||saved||invalid;$('save').disabled=invalid;
 $('metrics').hidden=!w||!!w.error;if(w&&!w.error)$('metrics').textContent=fmt(w.width)+' × '+fmt(w.height)+' м · '+fmt(w.area)+' м²';
 $('reticle').classList.toggle('ready',Boolean(ready&&(ray?estimate?.point:latest.point)));$('reticle').classList.toggle('dim',!ready);
}
const ui={isInvalid:()=>invalid,hasPoints:()=>points.length>0||!!ray,offer:(v,message)=>{latest=v;status=message||'';paint();},invalidate:message=>{if(points.length||ray){invalid=true;latest=null;flash(message);}else{latest=null;engine?.reset();paint(true);}},fail:message=>finish('Ошибка AR: '+message)};
function reset(){points=[];sources=[];ray=null;latest=null;invalid=false;saved=false;notice='';noticeUntil=0;status='';engine?.reset();paint(true);}
function finish(message){const e=engine;engine=null;e?.stop();$('overlay').hidden=true;$('home').hidden=false;$('start').disabled=!mode;starting=false;reset();history();if(message)$('capability').textContent=message;}
async function prepareVio(){
 if(!navigator.mediaDevices?.getUserMedia||!globalThis.DeviceMotionEvent||!globalThis.WebAssembly){$('capability').textContent='Нужны камера, датчики движения и WebAssembly.';return;}
 try{sdk=await import('../vendor/viro-04/dist/index.js');const {SDK_VERSION}=await import('../vendor/viro-04/version.js');if(SDK_VERSION!=='1.4.0')throw Error('Нужен SDK 1.4.0 для точек карты');mode='vio';$('start').disabled=false;$('capability').textContent='Ручные точки · браузерный AR (экспериментально).';}catch(e){$('capability').textContent=e.message;}
}
async function probe(){if(!isSecureContext){$('capability').textContent='Нужен HTTPS';return;}try{if(navigator.xr&&await navigator.xr.isSessionSupported('immersive-ar')){mode='xr';$('start').disabled=false;$('capability').textContent='Ручные точки · WebXR';return;}}catch{}await prepareVio();}
async function start(){if(starting||engine||!mode)return;starting=true;$('start').disabled=true;try{
 if(mode==='xr'){const session=await navigator.xr.requestSession('immersive-ar',{requiredFeatures:['local','hit-test','dom-overlay'],domOverlay:{root:$('overlay')}});engine=new ManualXR(session,ui);session.addEventListener('end',()=>{if(engine?.session===session)finish();},{once:true});}
 else{if(!await sdk.requestDeviceMotionPermission())throw Error('Разрешите датчики движения');engine=new ManualVio(sdk,ui);}
 $('home').hidden=true;$('overlay').hidden=false;reset();await engine.start();
 }catch(e){finish(e.message);if(mode==='xr'&&e.name!=='NotAllowedError'){mode=null;$('start').disabled=true;await prepareVio();}}finally{starting=false;}}
$('place').onclick=()=>{const v=latest;if(invalid||!v||performance.now()-v.t>=650||points.length===4)return;if(ray){const r=triangulate(ray,v);if(r.error){flash(r.error);return;}points.push(r.point);sources.push('two-view');ray=null;}else if(v.point){points.push([...v.point]);sources.push(v.source);}else{ray={origin:[...v.origin],dir:[...v.dir]};flash('Сместитесь вбок и наведите на тот же угол');return;}engine.draw(points);saved=false;noticeUntil=0;paint(true);};
$('undo').onclick=()=>{if(invalid)return;if(ray)ray=null;else{points.pop();sources.pop();}saved=false;engine?.draw(points);noticeUntil=0;paint(true);};
$('reset').onclick=reset;
$('save').onclick=()=>{if(invalid||saved)return;const w=wallFromPoints(points);if(w.error){flash(w.error);return;}try{saveResult({...w,source:mode==='xr'?'manual-webxr':'manual-vio',accuracy:'experimental',pointMethods:[...sources]},false);saved=true;flash('Сохранено');}catch(e){flash(e.message);}};
$('start').onclick=start;$('exit').onclick=()=>finish();window.addEventListener('pagehide',()=>finish());
$('overlay').addEventListener('beforexrselect',e=>{if(e.target.closest?.('button'))e.preventDefault();});
$('clear').onclick=()=>{if(confirm('Удалить историю?')){clearResults();history();}};
$('export').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(loadResults(),null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='wallpaper-ar-measurements.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);};
history();probe();if('serviceWorker'in navigator&&isSecureContext)navigator.serviceWorker.register('./sw.js').catch(console.warn);
