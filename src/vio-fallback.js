import {WallTracker} from './tracker.js';
import {convertVioPlanes,cameraFromVio} from './vio-geometry.js';
import {SDK_VERSION} from '../vendor/viro-04/version.js';
import {TrackingWindow} from './vio-quality.js';
import {add,sub,mul,norm,resolveWall,rank,planeFromWorld} from './geometry.js';
import {fitCloudPlanes,CloudPlaneHistory,sameCloudPlane} from './cloud-planes.js?v=0.5.1';
const $=id=>document.getElementById(id);
const lerp=(a,b,t)=>add(a,mul(sub(b,a),t));
export class BrowserVio {
 constructor(sdk,{show,save,onEnd}){Object.assign(this,{sdk,show,save,onEnd});this.tracker=new WallTracker({minFrames:5,maxGap:1200});this.dead=false;this.status=null;this.locked=null;this.last=null;this.parts=[];this.raf=0;this.lastRender=-Infinity;this.window=new TrackingWindow();this.mapEpoch=this.window.epoch;this.lastSerial=-1;this.imuCount=0;this.lastIMU=-Infinity;this.diagnosticAt=-Infinity;this.previewWall=null;this.startedAt=performance.now();this.lastPhaseAt=-Infinity;this.lastMetrics=null;this.lastRaw=[];this.lastConverted=[];this.metricEver=false;this.metricFrames=0;this.maxPlanes=0;this.cloudHistory=new CloudPlaneHistory();this.cloudFits=[];this.lastFit=-Infinity;this.cloudFresh=false;this.cloudCount=0;this.lastCloudSerial=-1;this.hadMetric=false;this.foundEver=false;}
 async start(permissionGranted=false){
  // Permission request must occur inside the original click on iOS.
  if(!permissionGranted&&!await this.sdk.requestDeviceMotionPermission())throw Error('Разрешите доступ к движению и ориентации устройства в Safari.');
  if(this.dead)return;
  this.canvas=document.createElement('canvas');this.canvas.id='vio-canvas';document.body.append(this.canvas);
  this.renderSize=()=>({width:Math.max(1,Math.round(this.canvas.clientWidth*1.25)),height:Math.max(1,Math.round(this.canvas.clientHeight*1.25))});
  this.renderer=await this.sdk.ViroWebRenderer.create({canvas:this.canvas,...this.renderSize()});
  if(this.dead){this.renderer.dispose();return;}
  this.scene=this.renderer.scene;
  this.imu=e=>{if(e.accelerationIncludingGravity&&e.rotationRate&&Number.isFinite(e.accelerationIncludingGravity.x)&&Number.isFinite(e.rotationRate.alpha)){this.imuCount++;this.lastIMU=performance.now();}};
  window.addEventListener('devicemotion',this.imu);
  this.session=new this.sdk.ViroArSession({sceneApi:this.scene,detectPlanes:true,maxPlanes:20,captureWidth:640,captureHeight:480,feedWidth:960,feedHeight:720,hideContentWhenLost:true,poseSmoothing:false,tuning:{fastThreshold:15,lostGrace:12},...(SDK_VERSION==='1.4.0'?{pointCloud:true,maxPoints:500,onPointCloudUpdated:cloud=>{this.pointCount=cloud.points.length;this.cloud=cloud;this.cloudSerial=(this.cloudSerial??0)+1;this.cloudAt=performance.now();this.cloudStatusSerial=this.window.serial;}}:{}),onStatus:(state,quality,detail)=>{const t=performance.now();this.window.observe(state,quality,detail,t);this.status={state,quality,detail,t};if(detail?.confidence===3&&state!==1){this.metricEver=true;this.metricFrames++;}}});
  this.resize=()=>{const {width,height}=this.renderSize();this.renderer?.resize(width,height);};window.addEventListener('resize',this.resize);
  this.rotate=()=>this.stop('Ориентация экрана изменилась. Начните новое сканирование.');
  screen.orientation?.addEventListener('change',this.rotate);window.addEventListener('orientationchange',this.rotate);
  await this.session.start();
  this.startedAt=performance.now();
  if(this.dead){this.session.stop();return;}
  this.raf=requestAnimationFrame(this.tick);
 }
 reset(){this.locked=null;this.previewWall=null;this.cloudHistory.clear();this.cloudFits=[];this.lastFit=-Infinity;this.foundEver=false;this.tracker.reset();this.window.clear();this.mapEpoch=this.window.epoch;this.clearVisual();this.show(null);$('again').hidden=true;$('anchor-status').textContent='';}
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
  this.maxPlanes=Math.max(this.maxPlanes,raw.length);
  $('anchor-status').textContent='0.5.1 · SDK '+SDK_VERSION+' · IMU '+imu+' ('+this.imuCount+') · масштаб '+confidence+'/3 · качество '+quality+' · причина '+reason+' · плоскости '+raw.length+' (стены '+n+', горизонт. '+h+') · границы '+edges+'/4'+(this.pointCount===undefined?'':' · 3D-точки '+this.pointCount)+' · метр. кадры '+this.metricFrames+' · RANSAC стены '+this.cloudCount+' · макс. плоскостей '+this.maxPlanes;
 }
 phase(title,hint){if($('phase').textContent!==title)$('phase').textContent=title;if($('hint').textContent!==hint)$('hint').textContent=hint;}
 tick=()=>{if(this.dead)return;this.raf=requestAnimationFrame(this.tick);try{
  // Use the same monotonic clock as onStatus, not an earlier RAF timestamp.
  const t=performance.now(),q=this.window.read(t),s=q.status;
  if(q.epoch!==this.mapEpoch){
   this.mapEpoch=q.epoch;this.tracker.reset();this.previewWall=null;this.cloudHistory.clear();this.cloudFits=[];this.lastFit=-Infinity;this.clearVisual();
   if(this.locked){this.locked=null;$('again').hidden=true;}
  }
  if(t-this.lastRender<180)return;
  this.lastRender=t;
  // Always inspect the engine's actual plane set, even during recovery.
  // Never draw unscaled/held poses or label their extents as metres.
  const raw=this.session.getPlanes()??[];
  this.maxPlanes=Math.max(this.maxPlanes,raw.length);
  if(q.kind==='unscaled'){
   if(this.hadMetric){this.cloudHistory.clear();this.cloudFits=[];this.cloudCount=0;this.lastFit=-Infinity;this.hadMetric=false;this.tracker.reset();}
   this.setVisualVisible(false);
   this.show(null);
   const elapsed=t-this.startedAt,reason=s?.detail?.reason;
   const hints={1:'Нет данных гравитации. Разрешите движение и ориентацию в Safari.',2:'Перемещайте телефон вбок, сохраняя один угол комнаты в кадре.',3:'Наведите камеру на контрастный угол, стык пола или дверную раму.',4:'Добавьте освещение.',5:'Замедлите движение телефона.',6:'Вернитесь к ранее видимой части комнаты.'};
   const hint=hints[reason]||'Медленно перемещайте телефон вбок, захватывая стену и соседнюю поверхность.';
   const noIMU=elapsed>5000&&t-this.lastIMU>1500;
   if(noIMU)this.phase('Датчики движения недоступны','Откройте сайт напрямую в Safari и разрешите движение и ориентацию. Измерение без датчиков невозможно.');
   else if(elapsed>20000&&!this.metricEver)this.phase('Масштаб пока не определён',hint+' Движок ещё не получил метрическую карту; размеры не вычисляются.');
   else this.phase(this.foundEver?'Стена найдена · трекинг приостановлен':this.metricEver?'Восстановление карты помещения':'Построение карты помещения',hint);
   this.diagnose(t,s,raw,[],this.previewWall);return;
  }
  if(q.serial===this.lastSerial)return;
  this.lastSerial=q.serial;
  const camera=cameraFromVio(this.session.cameraPose);
  if(!camera){this.setVisualVisible(false);this.diagnose(t,s,raw,[],null);return;}
  // Every full-scale pose is eligible for preliminary plane discovery,
  // even when the SDK reports Limited or low quality.
  this.hadMetric=true;
  const sdkPreview=convertVioPlanes(raw,0,{preview:true});
  // SDK 1.4 delivers Y-up metric landmarks. Fit them only from a new, fresh
  // full-scale frame. Never recycle unscaled points or previous-map evidence.
  const freshCloud=this.cloud&&this.cloudStatusSerial===q.serial&&t-this.cloudAt<900;
  let newFit=false;
  if(freshCloud&&this.cloudSerial!==this.lastCloudSerial&&t-this.lastFit>=500){
   this.lastCloudSerial=this.cloudSerial;this.lastFit=t;newFit=true;
   this.cloudFits=this.cloudHistory.update(fitCloudPlanes(this.cloud.points,camera.position));
  }
  const fitted=freshCloud&&t-this.lastFit<1300?this.cloudFits:[];
  this.cloudCount=fitted.filter(p=>p.kind==='vertical').length;
  const cloudPlanes=fitted.map(p=>{const plane=planeFromWorld(p.id,p.vertices,p.normal,'',{minWidth:.30,minHeight:.30});return plane?{...plane,cloudFit:p}:null;}).filter(Boolean);
  const merge=(sdk,cloud)=>[...sdk,...cloud.filter(p=>!sdk.some(s=>sameCloudPlane(p.cloudFit,{kind:s.kind,normal:s.kind==='horizontal'?[0,1,0]:s.n,vertices:s.vertices})))];
  const preview=merge(sdkPreview,cloudPlanes);
  if(this.locked){
   this.setVisualVisible(true);this.show(this.locked);
   this.phase('Стена измерена (экспериментально)','Проверьте размеры рулеткой.');
   this.diagnose(t,s,raw,preview,this.locked);return;
  }
  const candidates=preview.filter(p=>p.kind==='vertical').map(p=>resolveWall(p,preview));
  candidates.sort((a,b)=>rank(b,camera,0,0,false)-rank(a,camera,0,0,false));
  const candidate=candidates[0]??null;
  this.previewWall=candidate;if(candidate)this.foundEver=true;
  const reliable=merge(convertVioPlanes(raw,.65),cloudPlanes.filter(p=>p.cloudFit.reliable));
  const usesCloud=reliable.some(p=>p.cloudFit);
  // One new independent cloud fit counts as one stability observation.
  const measured=q.kind==='good'&&(!usesCloud||newFit)?this.tracker.update(reliable,camera,q.logical):null;
  const visible=measured??candidate;
  const stable=Boolean(q.ready&&measured?.stable&&q.kind==='good');
  this.show(visible?{...visible,complete:stable,stable,progress:measured?.progress??this.tracker.result?.progress??0}:null);
  const missing=visible?Object.entries(visible.confidence).filter(([,v])=>v<.85).map(([k])=>({left:'левая',right:'правая',top:'верх',bottom:'низ'}[k])).join(', '):'';
  this.phase(measured?.complete?'Проверка стабильности':visible?'Стена обнаружена · поиск границ':'Поиск стены',visible?(missing?'Не найдены границы: '+missing+'. Осмотрите стыки соседних поверхностей.':'Удерживайте стену в поле зрения для уточнения.'):'Осмотрите контрастные углы и пересечения стен, пола и потолка.');
  this.draw(visible,false);this.setVisualVisible(true);this.diagnose(t,s,raw,preview,visible);
  if(stable){
   this.locked=measured;this.draw(measured,true);this.phase('Стена измерена (экспериментально)','Проверьте размеры рулеткой.');this.show(measured);$('again').hidden=false;
   try{this.save({...measured,source:'browser-vio-plane-intersections',accuracy:'experimental'},false);}catch(e){$('anchor-status').textContent+=' Не удалось сохранить: '+e.message;}
  }
 }catch(e){this.stop('Ошибка браузерного AR: '+e.message);}};
 stop(message){if(this.dead)return;this.dead=true;cancelAnimationFrame(this.raf);window.removeEventListener('devicemotion',this.imu);window.removeEventListener('resize',this.resize);screen.orientation?.removeEventListener('change',this.rotate);window.removeEventListener('orientationchange',this.rotate);try{this.clearVisual();}catch{}try{this.session?.stop();}catch{}try{this.renderer?.dispose();}catch{}this.canvas?.remove();this.onEnd(message);}
}
