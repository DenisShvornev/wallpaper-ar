import {forward,valid,distance,compareMaps,mapFromCloud,dot,sub,norm} from './manual-math.js';
export class ManualVio{
 constructor(sdk,ui){this.sdk=sdk;this.ui=ui;this.dead=false;this.seq=0;this.lastSeq=-1;this.parts=[];this.reference=new Map();this.lastGood=0;this.hits=[];}
 async start(){
  this.canvas=document.createElement('canvas');this.canvas.id='vio-canvas';document.body.append(this.canvas);
  this.renderer=await this.sdk.ViroWebRenderer.create({canvas:this.canvas,width:Math.max(1,this.canvas.clientWidth),height:Math.max(1,this.canvas.clientHeight)});
  if(this.dead){this.renderer.dispose();return;}this.scene=this.renderer.scene;
  this.session=new this.sdk.ViroArSession({sceneApi:this.scene,detectPlanes:false,pointCloud:true,maxPoints:350,captureWidth:640,captureHeight:480,feedWidth:960,feedHeight:720,hideContentWhenLost:true,poseSmoothing:false,onStatus:(state,quality,detail)=>{this.status={state,quality,detail,t:performance.now()};this.seq++;},onPointCloudUpdated:cloud=>{this.cloud=cloud;this.cloudSeq=this.seq;}});
  this.rotate=()=>this.ui.invalidate('Ориентация изменилась. Начните заново.');window.addEventListener('orientationchange',this.rotate);
  await this.session.start();if(this.dead){this.session.stop();return;}this.raf=requestAnimationFrame(this.tick);
 }
 tick=()=>{if(this.dead)return;this.raf=requestAnimationFrame(this.tick);try{
  const t=performance.now(),s=this.status;if(this.ui.isInvalid()){this.setVisible(false);this.ui.offer(null);return;}
  const metric=s&&t-s.t<650&&s.detail?.confidence===3&&s.state!==1&&Number.isFinite(s.quality)&&s.quality>=.10&&s.detail.reason===0;
  if(!metric){this.hits=[];this.setVisible(false);this.ui.offer(null,s?.detail?.confidence===3?'Уточняем положение телефона':'Получаем масштаб · двигайтесь плавно вбок');return;}
  if(this.seq===this.lastSeq)return;this.lastSeq=this.seq;
  const pose=this.session.cameraPose,dir=forward(pose.quaternion);if(!dir||!valid(pose.position)){this.ui.offer(null);return;}
  const m=this.cloudSeq===this.seq?mapFromCloud(this.cloud):new Map(),agreement=compareMaps(this.reference,m),gap=t-this.lastGood;
  if(this.reference.size&&agreement.shared>=8&&(agreement.median>.065||agreement.p80>.15)){this.reference=m;this.hits=[];this.lastGood=t;this.setVisible(false);this.ui.invalidate('Карта сместилась. Начните измерение заново.');return;}
  if(this.ui.hasPoints()&&this.reference.size&&gap>1100&&(agreement.shared<8||agreement.median>.045)){this.setVisible(false);this.ui.offer(null,'Карта потеряна · восстановление координат');return;}
  if(m.size){for(const [id,p] of m)this.reference.set(id,p);while(this.reference.size>1000)this.reference.delete(this.reference.keys().next().value);}
  this.lastGood=t;
  const rect=this.canvas.getBoundingClientRect();
  const hit=this.session.hitTest(rect.width/2,rect.height/2,rect.width,rect.height).find(h=>h.kind==='featurePoint'&&valid(h.position)&&h.distance>=.2&&h.distance<=8);
  let candidate=null;
  if(hit){const delta=sub(hit.position,pose.position),along=dot(delta,dir),off=norm(sub(delta,dir.map(v=>v*along)));if(off<=.022&&along>.2){this.hits.push(hit.position);if(this.hits.length>4)this.hits.shift();if(this.hits.length>=3&&this.hits.every(p=>distance(p,hit.position)<=.025))candidate=[...hit.position];}else this.hits=[];}else this.hits=[];
  this.setVisible(true);this.ui.offer({t,origin:[...pose.position],dir,point:candidate,source:'vio-feature',distance:candidate?distance(pose.position,candidate):null},candidate?'Глубина найдена':'Наведите на угол');
 }catch(e){this.ui.fail(e.message);}};
 setVisible(v){if(v===this.visible)return;this.visible=v;for(const p of this.parts)this.scene.setNodeVisible(p.node,v);}
 clear(){if(!this.scene)return;for(const p of this.parts){this.scene.removeNodeFromParent(p.node);this.scene.destroyNode(p.node);this.scene.destroyGeometry(p.geo);this.scene.destroyMaterial(p.mat);}this.parts=[];}
 draw(points){this.clear();if(!this.scene)return;const s=this.scene;const attach=(geo,p)=>{const node=s.createNode(),mat=s.createMaterial();s.setMaterialLightingModel(mat,this.sdk.ViroLightingModel.Constant);s.setMaterialDiffuseColor(mat,.2,1,.75,1);s.setGeometryMaterial(geo,mat);s.setNodeGeometry(node,geo);if(p)s.setNodePosition(node,...p);s.addChildNode(s.getRootNode(),node);this.parts.push({node,mat,geo});};for(const p of points)attach(s.createSphere(.018),p);if(points.length>=2)attach(s.createPolyline((points.length===4?[...points,points[0]]:points).flat(),.008));this.visible=true;}
 reset(){this.reference.clear();this.hits=[];this.lastGood=0;this.clear();}
 stop(){if(this.dead)return;this.dead=true;cancelAnimationFrame(this.raf);window.removeEventListener('orientationchange',this.rotate);try{this.clear();}catch{}try{this.session?.stop();}catch{}try{this.renderer?.dispose();}catch{}this.canvas?.remove();}
}
