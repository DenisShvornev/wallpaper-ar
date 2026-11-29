import {WallTracker} from './tracker.js';
import {convertVioPlanes,cameraFromVio,metricPose} from './vio-geometry.js';
import {TrackingWindow} from './vio-quality.js';
import {add,sub,mul,norm,resolveWall,rank} from './geometry.js';
const $=id=>document.getElementById(id);
const lerp=(a,b,t)=>add(a,mul(sub(b,a),t));
export class BrowserVio {
 constructor(sdk,{show,save,onEnd}){Object.assign(this,{sdk,show,save,onEnd});this.tracker=new WallTracker();this.dead=false;this.status=null;this.locked=null;this.last=null;this.parts=[];this.raf=0;this.lastRender=-Infinity;this.window=new TrackingWindow();this.mapEpoch=this.window.epoch;this.lastSerial=-1;this.imuCount=0;this.lastIMU=-Infinity;this.diagnosticAt=-Infinity;this.previewWall=null;}
 async start(permissionGranted=false){
  // Permission request must occur inside the original click on iOS.
  if(!permissionGranted&&!await this.sdk.requestDeviceMotionPermission())throw Error('Разрешите доступ к движению и ориентации устройства в Safari.');
  if(this.dead)return;
  this.canvas=document.createElement('canvas');this.canvas.id='vio-canvas';document.body.append(this.canvas);
  this.renderer=await this.sdk.ViroWebRenderer.create({canvas:this.canvas});
  if(this.dead){this.renderer.dispose();return;}
  this.scene=this.renderer.scene;
  this.imu=e=>{if(e.accelerationIncludingGravity&&e.rotationRate&&Number.isFinite(e.accelerationIncludingGravity.x)&&Number.isFinite(e.rotationRate.alpha)){this.imuCount++;this.lastIMU=performance.now();}};
  window.addEventListener('devicemotion',this.imu);
  this.session=new this.sdk.ViroArSession({sceneApi:this.scene,detectPlanes:true,maxPlanes:16,captureWidth:640,captureHeight:480,feedWidth:960,feedHeight:720,hideContentWhenLost:true,poseSmoothing:false,onStatus:(state,quality,detail)=>{const t=performance.now();this.window.observe(state,quality,detail,t);this.status={state,quality,detail,t};}});
  this.resize=()=>this.renderer?.resize();window.addEventListener('resize',this.resize);
  this.rotate=()=>this.stop('Ориентация экрана изменилась. Начните новое сканирование.');
  screen.orientation?.addEventListener('change',this.rotate);window.addEventListener('orientationchange',this.rotate);
  await this.session.start();
  if(this.dead){this.session.stop();return;}
  this.raf=requestAnimationFrame(this.tick);
 }
 reset(){this.locked=null;this.previewWall=null;this.tracker.reset();this.window.clear();this.mapEpoch=this.window.epoch;this.clearVisual();this.show(null);$('again').hidden=true;$('anchor-status').textContent='';}
 clearVisual(){if(!this.scene)return;for(const p of this.parts){this.scene.removeNodeFromParent(p.node);this.scene.destroyNode(p.node);this.scene.destroyGeometry(p.geo);this.scene.destroyMaterial(p.mat);}this.parts=[];this.last=null;this.visualVisible=undefined;}
 draw(w,locked){if(!w?.corners){this.clearVisual();return;}if(this.last&&this.last.locked===locked&&w.corners.every((p,i)=>norm(sub(p,this.last.corners[i]))<.05)){this.setVisualVisible(true);return;}
  this.clearVisual();const s=this.scene,c=w.corners;
  const attach=(geo,alpha)=>{const mat=s.createMaterial(),node=s.createNode();s.setMaterialLightingModel(mat,this.sdk.ViroLightingModel.Constant);s.setMaterialDiffuseColor(mat,.15,.95,.72,alpha);s.setMaterialCullMode(mat,this.sdk.ViroCullMode.None);s.setMaterialBlendMode(mat,this.sdk.ViroBlendMode.Alpha);s.setMaterialWritesToDepthBuffer(mat,false);s.setGeometryMaterial(geo,mat);s.setNodeGeometry(node,geo);s.addChildNode(s.getRootNode(),node);this.parts.push({node,geo,mat});};
  if(locked){attach(s.createGeometry(c.flat(),c.flatMap(()=>w.n),[0,0,1,0,1,1,0,1],[0,1,2,0,2,3]),.26);}
  attach(s.createPolyline([...c,c[0]].flat(),.012),.95);
  if(!locked)for(let i=1;i<3;i++){const t=i/3;attach(s.createPolyline([lerp(c[0],c[1],t),lerp(c[3],c[2],t)].flat(),.006),.4);attach(s.createPolyline([lerp(c[0],c[3],t),lerp(c[1],c[2],t)].flat(),.006),.4);}
  this.last={corners:c.map(p=>[...p]),locked};
 }
 setVisualVisible(visible){if(this.visualVisible===visible)return;this.visualVisible=visible;for(const p of this.parts)this.scene.setNodeVisible(p.node,visible);}
 diagnose(t,s,raw,planes,w){
  if(t-this.diagnosticAt<500)return;this.diagnosticAt=t;
  const confidence=s?.detail?.confidence??0,quality=Number.isFinite(s?.quality)?Math.round(s.quality*100)+'%':'—',reason=s?.detail?.reason??'—';
  const n=planes.filter(p=>p.kind==='vertical').length,h=planes.filter(p=>p.kind==='horizontal').length;
  const imu=t-this.lastIMU<1500?'OK':this.imuCount?'нет свежих данных':'нет данных';
  const edges=w?Object.values(w.confidence).filter(v=>v>=.85).length:0;
  $('anchor-status').textContent='0.3 · IMU '+imu+' · масштаб '+confidence+'/3 · качество '+quality+' · причина '+reason+' · плоскости '+raw.length+' (стены '+n+', горизонт. '+h+') · границы '+edges+'/4';
 }
 tick=(t)=>{if(this.dead)return;this.raf=requestAnimationFrame(this.tick);try{
  const q=this.window.read(t),s=q.status;
  if(q.epoch!==this.mapEpoch){
   this.mapEpoch=q.epoch;this.tracker.reset();this.previewWall=null;this.clearVisual();
   if(this.locked){this.locked=null;$('again').hidden=true;}
  }
  // No held camera pose is rendered as a world anchor. Short interruptions
  // pause the measurement clock; a long interruption invalidates the map.
  if(q.kind==='unscaled'||q.kind==='weak'){
   this.setVisualVisible(false);
   if(t-this.lastRender<200)return;this.lastRender=t;
   this.show(null);
   const hints={1:'Нет данных гравитации. Разрешите датчики движения и откройте сайт напрямую в Safari.',2:'Сделайте несколько медленных шагов вбок, не вращаясь на месте.',3:'Наведите камеру на контрастный угол, стык пола или дверную раму.',4:'Добавьте освещение.',5:'Замедлите движение телефона.',6:'Вернитесь к ранее видимой части комнаты.'};
   $('phase').textContent=q.kind==='weak'?'Восстановление трекинга':'Калибровка масштаба';
   $('hint').textContent=hints[s?.detail?.reason]||'Плавно перемещайтесь вбок, захватывая углы и фактурные поверхности.';
   this.diagnose(t,s,[],[],this.previewWall);return;
  }
  if(q.serial===this.lastSerial||t-this.lastRender<150)return;
  this.lastSerial=q.serial;this.lastRender=t;
  const camera=cameraFromVio(this.session.cameraPose);
  if(!camera){this.setVisualVisible(false);return;}
  const raw=this.session.getPlanes()??[];
  const preview=convertVioPlanes(raw,.25);
  if(this.locked){
   this.setVisualVisible(true);this.show(this.locked);
   $('phase').textContent='Стена измерена (экспериментально)';
   $('hint').textContent='Размеры получены из метрической 3D-карты. Проверьте рулеткой.';
   this.diagnose(t,s,raw,preview,this.locked);return;
  }
  const candidates=preview.filter(p=>p.kind==='vertical').map(p=>resolveWall(p,preview));
  candidates.sort((a,b)=>rank(b,camera,0,0,false)-rank(a,camera,0,0,false));
  const candidate=candidates[0]??null;
  this.previewWall=candidate;
  const reliable=convertVioPlanes(raw,.65);
  // Only reliable, fresh, distinct metric observations contribute to stability.
  const measured=q.kind==='good'?this.tracker.update(reliable,camera,q.logical):null;
  const visible=measured??candidate;
  const stable=Boolean(q.ready&&measured?.stable&&q.kind==='good');
  this.show(visible?{...visible,complete:stable,stable,progress:measured?.progress??this.tracker.result?.progress??0}:null);
  $('phase').textContent=q.kind==='preview'?'Поиск стены · уточняем трекинг':measured?.complete?'Проверка стабильности':visible?'Поиск границ':'Поиск стены';
  $('hint').textContent=visible?'Осмотрите стык стены с полом, потолком и соседними стенами':'Медленно двигайтесь вбок у контрастных углов помещения';
  this.draw(visible,false);this.setVisualVisible(true);this.diagnose(t,s,raw,preview,visible);
  if(stable){
   this.locked=measured;this.draw(measured,true);$('phase').textContent='Стена измерена (экспериментально)';$('hint').textContent='Проверьте размеры рулеткой.';this.show(measured);$('again').hidden=false;
   try{this.save({...measured,source:'browser-vio-plane-intersections',accuracy:'experimental'},false);}catch(e){$('anchor-status').textContent+=' Не удалось сохранить: '+e.message;}
  }
 }catch(e){this.stop('Ошибка браузерного AR: '+e.message);}};
 stop(message){if(this.dead)return;this.dead=true;cancelAnimationFrame(this.raf);window.removeEventListener('devicemotion',this.imu);window.removeEventListener('resize',this.resize);screen.orientation?.removeEventListener('change',this.rotate);window.removeEventListener('orientationchange',this.rotate);try{this.clearVisual();}catch{}try{this.session?.stop();}catch{}try{this.renderer?.dispose();}catch{}this.canvas?.remove();this.onEnd(message);}
}
