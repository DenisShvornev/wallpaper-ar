import {measure,distance} from './measure-math.js';
import {MeasurementTracking} from './tracking.js?v=2.2.1';
import {loadResults,saveResult,clearResults} from './storage.js';
const $=id=>document.getElementById(id),fmt=n=>n.toFixed(2).replace('.',',');
const steps=['Нижний левый','Нижний правый','Верхний правый','Верхний левый'];
const depthHints={
 sparse:'Мало деталей вокруг прицела. Включите в кадр край стены или узор.',
 geometry:'Ориентиры не подтверждают поверхность под прицелом.',
 conflict:'Под прицелом объекты на разной глубине. Сместите прицел.',
 projection:'Ожидаем данные камеры.',
 range:'Точка за пределами рабочего диапазона.'
};
let tracking=null,points=[],kinds=[],evidence=[], kind='wall',hit=null,active=false,ready=false,metric=false,started=false,objects=null,preview=null,markerGeometry=null,markerMaterial=null,lineMaterial=null,lastUpdate=0,saved=false,runToken=0;
function text(id,v){if($(id).textContent!==v)$(id).textContent=v;}
function resultText(w){return w.kind==='line'?fmt(w.width)+' м':fmt(w.width)+' × '+fmt(w.height)+' м · '+fmt(w.area)+' м²';}
function history(){const records=loadResults();$('records').replaceChildren();for(const r of records){const p=document.createElement('p');p.textContent=resultText(r)+' · '+new Date(r.date).toLocaleDateString('ru-RU');$('records').append(p);}if(!records.length)text('records','Нет измерений');$('export').disabled=!records.length;$('clear').disabled=!records.length;}
function updateUI(message=''){
 const max=kind==='line'?2:4,done=points.length===max,w=done?measure(points,kind):null,can=ready&&!!hit&&!done;
 text('step',done?'Готово':kind==='line'?(points.length?'Конечная точка':'Начальная точка'):steps[points.length]);
 text('count',points.length+'/'+max);
 text('hint',message||(tracking?.mapRestarted&&!done?'Карта камеры изменилась. Начните новый замер':!metric?'Плавно переместите телефон вперёд и назад':!ready?'Уточняем положение':done?(w?.warning||'Измерение готово'):hit?'':depthHints[tracking.depthStatus.reason]));
 text('dist',w?resultText(w):points.length&&hit?fmt(distance(points.at(-1),tracking.anchor.toReference(hit.point)))+' м':hit?fmt(hit.distance)+' м':'—');
 $('place').disabled=!can;$('undo').disabled=!points.length;$('reset').disabled=!points.length;$('save').hidden=!w||saved;$('save').disabled=!w;
 $('reticle').classList.toggle('ready',can);
}
function removeLines(){if(!objects)return;for(const child of [...objects.children]){objects.remove(child);if(child.isLine)child.geometry.dispose();}}
function positionAnchors(){
 if(!objects)return;
 const {yaw,t}=tracking.anchor.transform;
 objects.position.set(...t);
 objects.rotation.y=-yaw;
}
function redraw(){
 if(!objects)return;removeLines();positionAnchors();
 const T=window.THREE;
 for(const p of points){const m=new T.Mesh(markerGeometry,markerMaterial);m.position.set(...p);objects.add(m);}
 if(points.length>1){const vs=points.map(p=>new T.Vector3(...p));if(kind==='wall'&&points.length===4)vs.push(vs[0].clone());objects.add(new T.Line(new T.BufferGeometry().setFromPoints(vs),lineMaterial));}
}
function updatePreview(){if(!preview)return;const show=ready&&hit&&points.length>0&&points.length<(kind==='line'?2:4);preview.visible=!!show;if(show){const a=preview.geometry.attributes.position;a.setXYZ(0,...tracking.anchor.toWorld(points.at(-1)));a.setXYZ(1,...hit.point);a.needsUpdate=true;preview.frustumCulled=false;}}
function reset(){points=[];kinds=[];evidence=[];saved=false;tracking?.clear();ready=false;hit=null;redraw();updatePreview();updateUI();}
function cleanup(){if(objects){objects.parent?.remove(objects);removeLines();objects=null;}if(preview){preview.parent?.remove(preview);preview.geometry.dispose();preview=null;}markerGeometry?.dispose();markerMaterial?.dispose();lineMaterial?.dispose();markerGeometry=markerMaterial=lineMaterial=null;}
function finish(message){const wasActive=active;runToken++;active=false;ready=false;metric=false;hit=null;if(wasActive){try{window.XR8.stop();}catch{}try{window.XR8.removeCameraPipelineModules(modules.map(m=>m.name));}catch{}}cleanup();modules=[];$('overlay').hidden=true;$('home').hidden=false;$('camera').hidden=true;$('start').disabled=!started;reset();history();if(message)text('capability',message);}
let modules=[];
function pipeline(token){
 const live=()=>active&&token===runToken;
 return {name:'wallpaper-measure',
 onStart:()=>{if(!live())return;const T=window.THREE,{scene,camera}=XR8.Threejs.xrScene();
  camera.position.set(0,1.5,0);
  XR8.XrController.updateCameraProjectionMatrix({origin:camera.position,facing:camera.quaternion});
  // Static geometries, single dynamic line. No per-frame object rebuilding.
  objects=new T.Group();scene.add(objects);markerGeometry=new T.SphereGeometry(.012,10,8);
  markerMaterial=new T.MeshBasicMaterial({color:0xffffff,depthTest:false});
  lineMaterial=new T.LineBasicMaterial({color:0x75edc6,depthTest:false});
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.BufferAttribute(new Float32Array(6),3));
  preview=new T.Line(geo,lineMaterial);preview.visible=false;preview.frustumCulled=false;scene.add(preview);redraw();
 },
 onUpdate:({processCpuResult,frameStartResult})=>{if(!live())return;
  const r=processCpuResult?.reality;
  const t=performance.now(),wasReady=ready,hadHit=!!hit;
  if(r?.trackingStatus==='NORMAL'&&r.trackingReason!=='INITIALIZING')metric=true;
  try{if(tracking.update(r,frameStartResult,t))positionAnchors();}
  catch(e){finish('Ошибка определения глубины: '+e.message);return;}
  ready=tracking.ready;hit=tracking.hit;
  if(objects)objects.visible=ready;updatePreview();
  if(t-lastUpdate>75||wasReady!==ready||hadHit!==!!hit){lastUpdate=t;updateUI();}
 },
 onCameraStatusChange:({status})=>{if(live()&&status==='failed')finish('Камера недоступна. Проверьте разрешения браузера.');},
 onException:error=>{if(live())finish('Ошибка AR: '+(error?.message||String(error)));},
 onPaused:()=>{if(!live())return;tracking.pause();ready=false;hit=null;updatePreview();if(objects)objects.visible=false;updateUI();}
 };
}
async function initialize(){
 if(!isSecureContext||!navigator.mediaDevices?.getUserMedia){text('capability','Нужны HTTPS и доступ к камере');return;}
 try{
  if(!window.THREE||!window.XRExtras)throw Error('Не загружены библиотеки рендера');
  if(!window.XR8)await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('AR-движок не загрузился')),25000);window.addEventListener('xrloaded',()=>{clearTimeout(timeout);resolve();},{once:true});});
  await XR8.loadChunk('slam');
  if(typeof XR8.XrController.hitTest!=='function')throw Error('Движок не предоставляет hit-test');
  started=true;$('start').disabled=false;text('capability','Готово к измерению');
 }catch(e){text('capability',e.message);}
}
function start(){if(active||!started)return;kind=$('mode').value;active=true;metric=false;ready=false;hit=null;saved=false;points=[];kinds=[];evidence=[];tracking=new MeasurementTracking(window.THREE,()=>XR8.XrController.hitTest(.5,.5,['DETECTED_SURFACE']));const token=++runToken;
 $('home').hidden=true;$('overlay').hidden=false;$('camera').hidden=false;updateUI('Запуск камеры…');
 try{
  XR8.XrController.configure({scale:'absolute',disableWorldTracking:false,enableLighting:false,enableWorldPoints:true});
  modules=[XR8.GlTextureRenderer.pipelineModule(),XR8.Threejs.pipelineModule(),XR8.XrController.pipelineModule(),XRExtras.FullWindowCanvas.pipelineModule(),pipeline(token)];
  XR8.addCameraPipelineModules(modules);
  const startedRun=XR8.run({canvas:$('camera'),allowedDevices:XR8.XrConfig.device().MOBILE});
  if(startedRun?.catch)startedRun.catch(e=>{if(active&&token===runToken)finish(e.message);});
 }catch(e){finish(e.message);}
}
$('place').onclick=()=>{if(!active||!ready||!hit||points.length>=(kind==='line'?2:4))return;const placement=tracking.place(performance.now());if(!placement)return;points.push(placement.point);kinds.push(placement.source);evidence.push(placement.evidence);saved=false;redraw();updatePreview();updateUI();};
$('undo').onclick=()=>{points.pop();kinds.pop();evidence.pop();if(!points.length){reset();return;}saved=false;redraw();updatePreview();updateUI();};
$('reset').onclick=reset;
$('save').onclick=()=>{const w=measure(points,kind);if(!w||saved)return;try{saveResult({...w,pointMethods:[...kinds],pointEvidence:[...evidence]});saved=true;updateUI('Сохранено');}catch(e){updateUI(e.message);}};
$('start').onclick=start;$('exit').onclick=()=>finish();window.addEventListener('pagehide',()=>{if(active)finish();});
$('clear').onclick=()=>{if(confirm('Удалить историю?')){clearResults();history();}};
$('export').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(loadResults(),null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='wallpaper-ar-measurements.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);};
history();initialize();if('serviceWorker'in navigator&&isSecureContext)navigator.serviceWorker.register('./sw.js').catch(console.warn);
