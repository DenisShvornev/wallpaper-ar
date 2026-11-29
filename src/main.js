import {WallTracker} from './tracker.js';
import {PlaneProvider} from './planes.js';
import {WallAnchor} from './anchors.js';
import {Renderer} from './render.js';
import {loadResults,saveResult,clearResults} from './storage.js';
const $=id=>document.getElementById(id);const fmt=n=>n.toLocaleString('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2});
let session=null,space=null,layer=null,renderer=null,gl=null,provider=null,locked=null,anchoring=null,trackingLost=false,epoch=0;
const tracker=new WallTracker();
let mode=null,vio=null,vioSDK=null,startingVio=false;

function history(){const records=loadResults();$('records').replaceChildren();if(!records.length){const p=document.createElement('p');p.textContent='Сохранённых измерений пока нет.';$('records').append(p);}for(const r of records){const d=document.createElement('div');d.className='record';const s=document.createElement('strong');s.textContent=`${fmt(r.width)} × ${fmt(r.height)} м · ${fmt(r.area)} м²`;const time=document.createElement('small');time.textContent=new Date(r.date).toLocaleString('ru-RU')+(r.accuracy==='experimental'?' · VIO, экспериментально; проверьте рулеткой':' · размеры сохранены, якорь только в AR-сеансе');d.append(s,time);$('records').append(d);}$('export').disabled=!records.length;$('clear').disabled=!records.length;}
function show(w){for(const [k,suffix] of [['width',' м'],['height',' м'],['area',' м²']])$(k).textContent=w&&w.complete&&(k!=='area'||w.stable)?fmt(w[k])+suffix:'—';$('progress').value=w?.progress??0;$('boundaries').replaceChildren();for(const [k,label] of Object.entries({left:'Левая',right:'Правая',top:'Верх',bottom:'Низ'})){const e=document.createElement('span');const ok=(w?.confidence[k]??0)>=.85;e.className=ok?'ok':'';e.textContent=(ok?'✓ ':'○ ')+label;$('boundaries').append(e);}}
async function prepareVio(){
 mode=null;$('start').disabled=true;
 if(!navigator.mediaDevices?.getUserMedia||!globalThis.DeviceMotionEvent||!globalThis.WebAssembly){$('capability').textContent='Для пространственного сканирования нужны камера, датчики движения и WebAssembly.';return;}
 const c=document.createElement('canvas'),g=c.getContext('webgl2');if(!g){$('capability').textContent='Для браузерного AR требуется WebGL 2.';return;}g.getExtension('WEBGL_lose_context')?.loseContext();
 $('capability').textContent='Загружается браузерный AR (камера + датчики движения)…';
 try{vioSDK=await import('../vendor/viro-04/dist/index.js');mode='vio';$('start').disabled=false;$('capability').textContent='Браузерное сканирование (экспериментально). Разрешите камеру и движение. Измерение только при устойчивой метрической карте.';}
 catch(e){$('capability').textContent='Не удалось загрузить браузерный AR: '+e.message;}
}
async function probe(){
 if(!isSecureContext){$('capability').textContent='Для камеры AR нужен HTTPS.';return;}
 try{if(navigator.xr&&await navigator.xr.isSessionSupported('immersive-ar')){mode='xr';$('start').disabled=false;$('capability').textContent='AR доступна. Поддержка обнаружения плоскостей проверяется при запуске.';return;}}catch{}
 await prepareVio();
}
async function startVio(){
 if(vio||startingVio)return;startingVio=true;$('start').disabled=true;
 try{
 // Start motion permission on the tap, before any asynchronous imports.
 const allowed=await vioSDK.requestDeviceMotionPermission();if(!allowed)throw Error('Разрешите доступ к движению и ориентации устройства.');
 const {BrowserVio}=await import('./vio-fallback.js?v=0.6.0');
 $('overlay').hidden=false;$('home').hidden=true;$('again').hidden=true;$('phase').textContent='Запуск браузерного AR';$('hint').textContent='Разрешите камеру';$('anchor-status').textContent='';show(null);
 vio=new BrowserVio(vioSDK,{show,save:saveResult,onEnd:message=>{vio=null;startingVio=false;$('overlay').hidden=true;$('home').hidden=false;$('start').disabled=false;$('capability').textContent=message||'Браузерный AR готов к повторному сканированию.';history();}});
 await vio.start(true);
 }catch(e){if(vio)vio.stop(e.message);else{$('capability').textContent=e.message;$('start').disabled=false;} }finally{startingVio=false;}
}
async function start(){if(mode==='vio')return startVio();if(mode!=='xr'||session)return;$('start').disabled=true;try{
 session=await navigator.xr.requestSession('immersive-ar',{requiredFeatures:['local','plane-detection','dom-overlay'],optionalFeatures:['anchors'],domOverlay:{root:$('overlay')}});const current=session;session.addEventListener('end',()=>cleanup(current),{once:true});
 gl=$('xr-canvas').getContext('webgl',{alpha:true,xrCompatible:true,antialias:true});if(!gl)throw Error('WebGL недоступен');await gl.makeXRCompatible();layer=new XRWebGLLayer(session,gl);session.updateRenderState({baseLayer:layer});space=await session.requestReferenceSpace('local');space.addEventListener('reset',()=>{tracker.reset();if(locked?.state!=='native'){locked?.dispose();locked=null;$('again').hidden=true;$('anchor-status').textContent='Система координат изменилась. Требуется повторное сканирование.';}});renderer=new Renderer(gl);provider=new PlaneProvider();tracker.reset();$('overlay').hidden=false;$('home').hidden=true;$('again').hidden=true;$('again').textContent='Измерить другую стену';$('anchor-status').textContent='';show(null);session.requestAnimationFrame(frameLoop);
 }catch(e){if(session)try{await session.end();}catch{}cleanup(session);if(e.name==='NotAllowedError'||e.name==='SecurityError'){$('capability').textContent='Разрешите доступ к камере для AR.';$('start').disabled=false;}else{await prepareVio();if(mode==='vio'){$('capability').textContent='Обнаружение плоскостей WebXR недоступно. Браузерный AR готов; нажмите «Начать сканирование» ещё раз.';}}}}
function cleanup(current){if(current!==session)return;epoch++;locked?.dispose();locked=null;anchoring=null;renderer?.dispose();renderer=null;tracker.reset();session=null;space=null;$('overlay').hidden=true;$('home').hidden=false;$('start').disabled=false;history();}
async function freeze(w,frame){const ticket=epoch, anchor=new WallAnchor(w);anchoring=anchor;locked=anchor;$('phase').textContent='Закрепляем результат';$('hint').textContent='Размеры стабильны';show({...w,progress:1});const mode=await anchor.attach(frame,space);if(ticket!==epoch||locked!==anchor){anchor.dispose();return;}anchoring=null;$('phase').textContent='Стена измерена';$('hint').textContent='Можно перемещать камеру';$('anchor-status').textContent=mode==='native'?'AR-якорь создан в текущем сеансе.':'Нативный якорь недоступен: привязка к системе координат текущего сеанса.';try{saveResult(w,mode==='native');}catch(e){$('anchor-status').textContent+=' Ошибка сохранения: '+e.message;}$('again').hidden=false;}
function frameLoop(t,frame){if(frame.session!==session||!session)return;session.requestAnimationFrame(frameLoop);try{const pose=frame.getViewerPose(space);if(!pose||pose.emulatedPosition){tracker.reset();trackingLost=true;$('phase').textContent='Трекинг потерян';$('hint').textContent='Медленно переместите телефон';renderer.render(layer,null,null);return;}if(trackingLost){trackingLost=false;tracker.reset();if(locked){$('phase').textContent='Стена измерена';$('hint').textContent='Трекинг восстановлен';}}
 if(locked){const c=locked.corners(frame,space);renderer.render(layer,pose,c,true);if(!c)$('hint').textContent='Якорь временно не отслеживается';else if(!anchoring)$('hint').textContent='Можно перемещать камеру';return;}
 const m=pose.transform.matrix,camera={position:[m[12],m[13],m[14]],forward:[-m[8],-m[9],-m[10]],emulated:pose.emulatedPosition};const planes=provider.read(frame,space);const w=tracker.update(planes,camera,t);show(w);$('phase').textContent=w?(w.complete?'Проверка стабильности':'Поиск границ'):'Поиск стены';$('hint').textContent=w?(w.complete?'Удерживайте стену в поле зрения':'Осмотрите пол, потолок и обе соседние стены'):'Медленно осматривайте помещение';renderer.render(layer,pose,w?.corners,false);if(w?.stable&&!anchoring)void freeze(w,frame);
 }catch(e){tracker.reset();$('phase').textContent='Ошибка AR';$('hint').textContent=e.message;}}
$('start').addEventListener('click',start);$('exit').addEventListener('click',()=>{if(vio)vio.stop();else session?.end();});window.addEventListener('pagehide',()=>{if(vio)vio.stop();else session?.end();});$('again').addEventListener('click',()=>{if(vio){vio.reset();return;}epoch++;locked?.dispose();locked=null;anchoring=null;tracker.reset();$('again').hidden=true;$('anchor-status').textContent='';show(null);});$('clear').addEventListener('click',()=>{if(confirm('Удалить все сохранённые измерения?')){clearResults();history();}});$('export').addEventListener('click',()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(loadResults(),null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='wallpaper-ar-measurements.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);});$('overlay').addEventListener('beforexrselect',e=>{if(e.target.closest?.('button'))e.preventDefault();});history();probe();if('serviceWorker'in navigator&&isSecureContext)navigator.serviceWorker.register('./sw.js').catch(console.warn);
