import {WallTracker} from './tracker.js';
import {convertVioPlanes,cameraFromVio,metricPose} from './vio-geometry.js';
import {add,sub,mul,norm} from './geometry.js';
const $=id=>document.getElementById(id);
const lerp=(a,b,t)=>add(a,mul(sub(b,a),t));
export class BrowserVio {
 constructor(sdk,{show,save,onEnd}){Object.assign(this,{sdk,show,save,onEnd});this.tracker=new WallTracker();this.dead=false;this.status=null;this.locked=null;this.last=null;this.parts=[];this.raf=0;this.lastRender=-Infinity;}
 async start(permissionGranted=false){
  // Permission request must occur inside the original click on iOS.
  if(!permissionGranted&&!await this.sdk.requestDeviceMotionPermission())throw Error('Разрешите доступ к движению и ориентации устройства в Safari.');
  if(this.dead)return;
  this.canvas=document.createElement('canvas');this.canvas.id='vio-canvas';document.body.append(this.canvas);
  this.renderer=await this.sdk.ViroWebRenderer.create({canvas:this.canvas});
  if(this.dead){this.renderer.dispose();return;}
  this.scene=this.renderer.scene;
  this.session=new this.sdk.ViroArSession({sceneApi:this.scene,detectPlanes:true,maxPlanes:24,hideContentWhenLost:true,poseSmoothing:false,onStatus:(state,quality,detail)=>{this.status={state,quality,detail,t:performance.now()};}});
  this.resize=()=>this.renderer?.resize();window.addEventListener('resize',this.resize);
  this.rotate=()=>this.stop('Ориентация экрана изменилась. Начните новое сканирование.');
  screen.orientation?.addEventListener('change',this.rotate);window.addEventListener('orientationchange',this.rotate);
  await this.session.start();
  if(this.dead){this.session.stop();return;}
  this.raf=requestAnimationFrame(this.tick);
 }
 reset(){this.locked=null;this.tracker.reset();this.clearVisual();this.show(null);$('again').hidden=true;$('anchor-status').textContent='';}
 clearVisual(){if(!this.scene)return;for(const p of this.parts){this.scene.removeNodeFromParent(p.node);this.scene.destroyNode(p.node);this.scene.destroyGeometry(p.geo);this.scene.destroyMaterial(p.mat);}this.parts=[];this.last=null;}
 draw(w,locked){if(!w?.corners){this.clearVisual();return;}if(this.last&&this.last.locked===locked&&w.corners.every((p,i)=>norm(sub(p,this.last.corners[i]))<.025))return;
  this.clearVisual();const s=this.scene,c=w.corners;
  const attach=(geo,alpha)=>{const mat=s.createMaterial(),node=s.createNode();s.setMaterialLightingModel(mat,this.sdk.ViroLightingModel.Constant);s.setMaterialDiffuseColor(mat,.15,.95,.72,alpha);s.setMaterialCullMode(mat,this.sdk.ViroCullMode.None);s.setMaterialBlendMode(mat,this.sdk.ViroBlendMode.Alpha);s.setMaterialWritesToDepthBuffer(mat,false);s.setGeometryMaterial(geo,mat);s.setNodeGeometry(node,geo);s.addChildNode(s.getRootNode(),node);this.parts.push({node,geo,mat});};
  if(locked){attach(s.createGeometry(c.flat(),c.flatMap(()=>w.n),[0,0,1,0,1,1,0,1],[0,1,2,0,2,3]),.26);}
  attach(s.createPolyline([...c,c[0]].flat(),.012),.95);
  if(!locked)for(let i=1;i<6;i++){const t=i/6;attach(s.createPolyline([lerp(c[0],c[1],t),lerp(c[3],c[2],t)].flat(),.006),.4);attach(s.createPolyline([lerp(c[0],c[3],t),lerp(c[1],c[2],t)].flat(),.006),.4);}
  this.last={corners:c.map(p=>[...p]),locked};
 }
 tick=(t)=>{if(this.dead)return;this.raf=requestAnimationFrame(this.tick);try{
  const s=this.status;
  if(!s||t-s.t>500||!metricPose(s.state,s.quality,s.detail)){
   this.tracker.reset();this.clearVisual();this.show(null);
   if(this.locked){this.locked=null;$('again').hidden=true;$('anchor-status').textContent='Трекинг потерян: сохранённые размеры доступны в истории, пространственную привязку нужно восстановить новым сканированием.';}
   $('phase').textContent='Калибровка пространственного масштаба';
   $('hint').textContent='Двигайтесь медленно вбок, осмотрите фактурные поверхности и углы помещения. Не вращайте телефон на месте.';
   return;
  }
  if(this.locked){this.draw(this.locked,true);return;}
  const camera=cameraFromVio(this.session.cameraPose);if(!camera){this.tracker.reset();this.clearVisual();this.show(null);return;}
  if(t-this.lastRender<150)return;this.lastRender=t;
  const planes=convertVioPlanes(this.session.getPlanes());
  const w=this.tracker.update(planes,camera,t);
  this.show(w?.stable?w:w?{...w,complete:false}:null);
  $('phase').textContent=w?(w.complete?'Проверка стабильности':'Поиск границ'):'Поиск стены';
  $('hint').textContent=w?.complete?'Удерживайте стену в поле зрения':'Осмотрите стену, пол, потолок и соседние стены';
  this.draw(w,false);
  if(w?.stable){this.locked=w;this.draw(w,true);$('phase').textContent='Стена измерена (экспериментально)';$('hint').textContent='Размеры получены из метрической 3D-карты. Проверьте рулеткой.';$('anchor-status').textContent='VIO: привязка к карте текущего сеанса. Точность не подтверждена.';this.show(w);$('again').hidden=false;try{this.save({...w,source:'browser-vio-plane-intersections',accuracy:'experimental'},false);}catch(e){$('anchor-status').textContent+=' Не удалось сохранить: '+e.message;}}
 }catch(e){this.stop('Ошибка браузерного AR: '+e.message);}};
 stop(message){if(this.dead)return;this.dead=true;cancelAnimationFrame(this.raf);window.removeEventListener('resize',this.resize);screen.orientation?.removeEventListener('change',this.rotate);window.removeEventListener('orientationchange',this.rotate);try{this.clearVisual();}catch{}try{this.session?.stop();}catch{}try{this.renderer?.dispose();}catch{}this.canvas?.remove();this.onEnd(message);}
}
