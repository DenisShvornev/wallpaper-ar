import {convertVioPlanes,cameraFromVio} from './vio-geometry.js';
import {SDK_VERSION} from '../vendor/viro-04/version.js';
import {PlaneMemory,PoseGuard,WallScan,sameSurface} from './scan-state.js?v=0.6.0';
import {add,sub,mul,norm,planeFromWorld} from './geometry.js';
const $=id=>document.getElementById(id);
const mix=(a,b,t)=>add(a,mul(sub(b,a),t));
export class BrowserVio {
 constructor(sdk,{show,save,onEnd}){
  Object.assign(this,{sdk,show,save,onEnd});this.dead=false;this.guard=new PoseGuard();this.memory=new PlaneMemory();this.scan=new WallScan();
  this.parts=[];this.raf=0;this.epoch=this.guard.epoch;this.lastTick=-Infinity;this.lastWorker=-Infinity;this.status=null;this.seq=0;this.lastSeq=-1;this.metricFrames=0;this.imuCount=0;this.lastIMU=-Infinity;this.cloudFits=[];this.workerBusy=false;this.locked=null;this.lastDraw=null;this.lastDiag=-Infinity;this.lastFitSeq=-1;this.generation=0;this.logs=[];
 }
 async start(permissionGranted=false){
  if(!permissionGranted&&!await this.sdk.requestDeviceMotionPermission())throw Error('Разрешите датчики движения.');
  if(this.dead)return;
  this.canvas=document.createElement('canvas');this.canvas.id='vio-canvas';document.body.append(this.canvas);
  this.renderSize=()=>({width:Math.max(1,Math.round(this.canvas.clientWidth)),height:Math.max(1,Math.round(this.canvas.clientHeight))});
  this.renderer=await this.sdk.ViroWebRenderer.create({canvas:this.canvas,...this.renderSize()});
  if(this.dead){this.renderer.dispose();return;}
  this.scene=this.renderer.scene;
  if(typeof Worker==='function'&&SDK_VERSION==='1.4.0')try{
   this.worker=new Worker(new URL('./scan-worker.js?v=0.6.0',import.meta.url),{type:'module'});
   this.worker.onmessage=({data})=>{this.workerBusy=false;if(!this.dead&&data.epoch===this.generation&&!data.error&&this.status?.detail?.confidence===3&&this.status.detail.reason===0&&this.poseReady){this.cloudFits=data.fits;this.fitAt=performance.now();this.fitSeq=data.seq;}};
   this.worker.onerror=()=>{this.worker?.terminate();this.worker=null;this.workerBusy=false;};
  }catch{this.worker=null;}
  this.imu=e=>{if(Number.isFinite(e.accelerationIncludingGravity?.x)&&Number.isFinite(e.rotationRate?.alpha)){this.imuCount++;this.lastIMU=performance.now();}};
  window.addEventListener('devicemotion',this.imu);
  this.session=new this.sdk.ViroArSession({sceneApi:this.scene,detectPlanes:true,maxPlanes:16,captureWidth:640,captureHeight:480,feedWidth:960,feedHeight:720,hideContentWhenLost:true,...(SDK_VERSION==='1.4.0'?{pointCloud:true,maxPoints:320,onPointCloudUpdated:cloud=>{this.cloud=cloud;this.cloudSeq=this.seq;}}:{}),onStatus:(state,quality,detail)=>{this.status={state,quality,detail,t:performance.now()};this.seq++;if(detail?.confidence===3&&state!==1)this.metricFrames++;}});
  this.resize=()=>{const {width,height}=this.renderSize();this.renderer?.resize(width,height);};
  window.addEventListener('resize',this.resize);
  this.rotate=()=>this.stop('Ориентация экрана изменилась. Начните новый сеанс.');
  window.addEventListener('orientationchange',this.rotate);
  this.exportLog=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify({version:'0.6',sdk:SDK_VERSION,samples:this.logs},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='wallpaper-ar-diagnostics.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);};
  $('diagnostics').hidden=false;$('diagnostics').addEventListener('click',this.exportLog);
  await this.session.start();if(this.dead){this.session.stop();return;}
  this.startedAt=performance.now();this.raf=requestAnimationFrame(this.tick);
 }
 phase(title,hint){if($('phase').textContent!==title)$('phase').textContent=title;if($('hint').textContent!==hint)$('hint').textContent=hint;}
 reset(){this.scan.reset();this.locked=null;this.clearVisual();this.show(null);$('again').hidden=false;$('again').textContent='Другая стена';}
 clearVisual(){if(!this.scene)return;for(const p of this.parts){this.scene.removeNodeFromParent(p.node);this.scene.destroyNode(p.node);this.scene.destroyGeometry(p.geo);this.scene.destroyMaterial(p.mat);}this.parts=[];this.lastDraw=null;this.visualVisible=false;}
 setVisible(visible){if(this.visualVisible===visible)return;this.visualVisible=visible;for(const p of this.parts)this.scene.setNodeVisible(p.node,visible);}
 draw(w,locked){
  if(!w?.corners||(!w.visible&&!locked)){this.setVisible(false);return;}
  if(this.lastDraw?.id===w.id&&this.lastDraw.locked===locked&&w.corners.every((p,i)=>norm(sub(p,this.lastDraw.corners[i]))<.075)){this.setVisible(true);return;}
  this.clearVisual();const s=this.scene,c=w.corners;
  const attach=(geo,alpha)=>{const mat=s.createMaterial(),node=s.createNode();s.setMaterialLightingModel(mat,this.sdk.ViroLightingModel.Constant);s.setMaterialDiffuseColor(mat,.15,.95,.72,alpha);s.setMaterialCullMode(mat,this.sdk.ViroCullMode.None);s.setMaterialBlendMode(mat,this.sdk.ViroBlendMode.Alpha);s.setMaterialWritesToDepthBuffer(mat,false);s.setGeometryMaterial(geo,mat);s.setNodeGeometry(node,geo);s.addChildNode(s.getRootNode(),node);this.parts.push({node,geo,mat});};
  // Two draw objects: one fill and one outline with connected grid lines.
  attach(s.createGeometry(c.flat(),c.flatMap(()=>w.n),[0,0,1,0,1,1,0,1],[0,1,2,0,2,3]),locked ? .25 : .07);
  const path=[...c,c[0]];if(!locked)path.push(mix(c[0],c[3],.33),mix(c[1],c[2],.33),mix(c[1],c[2],.66),mix(c[0],c[3],.66),c[3]);
  attach(s.createPolyline(path.flat(),.009),.9);
  this.lastDraw={id:w.id,locked,corners:c.map(p=>[...p])};this.visualVisible=true;
 }
 diagnose(t,g,raw,planes){
  if(t-this.lastDiag<700)return;this.lastDiag=t;
  const s=this.status,imu=t-this.lastIMU<1500?'OK':'нет',n=planes.filter(p=>p.kind==='vertical'&&!p.stale).length;
  const sample={ms:Math.round(t-this.startedAt),imu,confidence:s?.detail?.confidence??0,quality:s?.quality??0,reason:s?.detail?.reason??null,points:this.cloud?.points?.length??0,shared:g.shared??0,guard:g.reason,ready:this.poseReady,rawPlanes:raw.length,walls:n,worker:!!this.worker,epoch:this.epoch,target:this.scan.active};
  this.logs.push(sample);if(this.logs.length>900)this.logs.shift();
  $('anchor-status').textContent='0.6 · SDK '+SDK_VERSION+' · IMU '+imu+' · масштаб '+sample.confidence+'/3 · качество '+Math.round(sample.quality*100)+'% · причина '+(sample.reason??'—')+' · 3D '+sample.points+' · совпадения '+sample.shared+' · SDK плоскости '+sample.rawPlanes+' · подтвержд. стены '+n+' · worker '+(this.worker?'OK':'нет')+' · карта '+this.epoch;
 }
 tick=()=>{if(this.dead)return;this.raf=requestAnimationFrame(this.tick);try{
  const t=performance.now(),s=this.status;
  // Hide unsafe poses immediately. Wall fitting and UI update only at 4 Hz.
  if(!s||t-s.t>750||s.detail?.confidence!==3||s.state===1||s.detail?.reason!==0||s.quality<.1){if(this.poseReady)this.generation++;this.poseReady=false;this.setVisible(false);}
  if(t-this.lastTick<250)return;this.lastTick=t;
  const camera=cameraFromVio(this.session.cameraPose),cloud=this.cloudSeq===this.seq?this.cloud:null;
  const fresh=this.lastSeq!==this.seq;this.lastSeq=this.seq;
  if(!fresh){if(this.poseReady)this.generation++;this.poseReady=false;this.setVisible(false);this.scan.pause();return;}
  const g=this.guard.check(s,camera,cloud,t),wasReady=this.poseReady;this.poseReady=g.ok&&g.ready;
  if(wasReady&&!this.poseReady)this.generation++;
  if(g.epoch!==this.epoch){this.epoch=g.epoch;this.generation++;this.memory.clear();this.scan.reset();this.locked=null;this.clearVisual();this.cloudFits=[];this.fitAt=-Infinity;}
  const raw=this.session.getPlanes()??[];
  if(!this.poseReady){
   this.setVisible(false);this.scan.pause();this.show(this.locked??null);this.cloudFits=[];this.fitAt=-Infinity;
   const hints={1:'Нет данных гравитации. Разрешите датчики движения.',2:'Сделайте плавное боковое перемещение на 20–40 см.',3:'Направьте камеру на контрастный стык стены, пола или дверной рамы.',4:'Добавьте освещение.',5:'Замедлите движение.',6:'Остановитесь на секунду, затем продолжите плавное сканирование.'};
   const hint=hints[s?.detail?.reason]||'Плавно перемещайте телефон вдоль стены; удерживайте в кадре часть соседней поверхности.';
   const elapsed=t-this.startedAt;
   if(elapsed>5000&&t-this.lastIMU>1500)this.phase('Датчики движения недоступны','Откройте в Safari и разрешите движение и ориентацию.');
   else if(elapsed>20000&&!this.metricFrames)this.phase('Пространственная карта не готова',hint);
   else this.phase(this.scan.active?'Сканирование приостановлено':'Собираем пространственные данные',hint);
   this.diagnose(t,g,raw,this.memory.planes(t));return;
  }
  $('again').hidden=false;$('again').textContent=this.locked?'Измерить другую стену':'Другая стена';
  if(this.worker&&cloud?.points?.length>=24&&!this.workerBusy&&t-this.lastWorker>=1100){
   this.workerBusy=true;this.lastWorker=t;this.worker.postMessage({epoch:this.generation,seq:this.seq,points:cloud.points.slice(0,320),camera:camera.position});
  }
  const sdk=convertVioPlanes(raw,.45);
  // A worker result is a single observation, never repeated as new evidence.
  const fitted=this.fitSeq!==this.lastFitSeq&&t-(this.fitAt??-Infinity)<1800?this.cloudFits:[];
  if(fitted.length)this.lastFitSeq=this.fitSeq;
  const cloudPlanes=fitted.filter(p=>p.support>=24&&p.residual<=.035&&p.width>=.65&&p.height>=.65&&(p.kind==='horizontal'||p.coverage>=8)).map((p,i)=>planeFromWorld('fit-'+i,p.vertices,p.normal,'')).filter(Boolean);
  const observed=[...sdk,...cloudPlanes.filter(p=>!sdk.some(s=>sameSurface(s,p)))];
  const planes=this.memory.update(observed,t);
  if(this.locked){this.show(this.locked);this.draw(this.locked,true);this.phase('Стена измерена','Экспериментальный браузерный результат. Проверьте рулеткой.');this.diagnose(t,g,raw,planes);return;}
  const w=this.scan.update(planes,camera,t);
  this.show(w?{...w,complete:w.stable}:null);
  if(!w){this.setVisible(false);this.phase('Поиск устойчивой стены','Плавно осмотрите стену и её стыки. Сетка появится после подтверждения плоскости.');}
  else{
   this.draw(w,false);
   const missing=Object.entries(w.confidence).filter(([,v])=>v<.85).map(([k])=>({left:'левая',right:'правая',top:'верх',bottom:'низ'}[k])).join(', ');
   this.phase(w.complete?'Проверка размеров':'Стена выбрана · поиск границ',missing?'Продолжайте осмотр. Не найдены: '+missing+'.':'Сохраняйте стену в кадре и немного переместите телефон.');
   if(w.stable){this.locked=w;this.draw(w,true);this.show(w);this.phase('Стена измерена','Экспериментальный браузерный результат. Проверьте рулеткой.');try{this.save({...w,source:'browser-vio-stable-map',accuracy:'experimental'},false);}catch(e){this.phase('Размеры не сохранены',e.message);}}
  }
  this.diagnose(t,g,raw,planes);
 }catch(e){this.stop('Ошибка AR: '+e.message);}};
 stop(message){if(this.dead)return;this.dead=true;cancelAnimationFrame(this.raf);this.worker?.terminate();$('diagnostics').hidden=true;$('diagnostics').removeEventListener('click',this.exportLog);window.removeEventListener('devicemotion',this.imu);window.removeEventListener('resize',this.resize);window.removeEventListener('orientationchange',this.rotate);try{this.clearVisual();}catch{}try{this.session?.stop();}catch{}try{this.renderer?.dispose();}catch{}this.canvas?.remove();this.onEnd(message);}
}
