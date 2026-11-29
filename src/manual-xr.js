import {distance} from './manual-math.js';
export class ManualXR{
 constructor(session,ui){this.session=session;this.ui=ui;this.points=[];this.dead=false;this.hits=[];}
 async start(){
  const gl=this.gl=document.getElementById('xr-canvas').getContext('webgl',{alpha:true,xrCompatible:true,antialias:true});if(!gl)throw Error('WebGL недоступен');
  await gl.makeXRCompatible();this.layer=new XRWebGLLayer(this.session,gl);this.session.updateRenderState({baseLayer:this.layer});
  this.space=await this.session.requestReferenceSpace('local');this.viewer=await this.session.requestReferenceSpace('viewer');
  this.space.addEventListener('reset',()=>{this.hits=[];this.ui.invalidate('Система координат изменилась. Начните заново.');});
  this.source=await this.session.requestHitTestSource({space:this.viewer});
  const shader=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};
  this.program=gl.createProgram();gl.attachShader(this.program,shader(gl.VERTEX_SHADER,'attribute vec3 p;uniform mat4 view,projection;void main(){gl_Position=projection*view*vec4(p,1.);gl_PointSize=11.;}'));gl.attachShader(this.program,shader(gl.FRAGMENT_SHADER,'precision mediump float;void main(){gl_FragColor=vec4(.2,1.,.75,1.);}'));gl.linkProgram(this.program);if(!gl.getProgramParameter(this.program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(this.program));this.buffer=gl.createBuffer();
  this.session.requestAnimationFrame(this.frame);
 }
 frame=(t,frame)=>{if(this.dead)return;this.session.requestAnimationFrame(this.frame);try{
  const pose=frame.getViewerPose(this.space),g=this.gl;
  g.bindFramebuffer(g.FRAMEBUFFER,this.layer.framebuffer);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);
  if(this.ui.isInvalid()||!pose||pose.emulatedPosition){this.hits=[];this.ui.offer(null,'Уточняем положение телефона');return;}
  const pos=pose.transform.position,origin=[pos.x,pos.y,pos.z],m=pose.transform.matrix,dir=[-m[8],-m[9],-m[10]];
  const p=frame.getHitTestResults(this.source)[0]?.getPose(this.space);let candidate=null;
  if(p&&!p.emulatedPosition){const v=p.transform.position,point=[v.x,v.y,v.z],d=distance(origin,point);if(d>=.2&&d<=8){this.hits.push(point);if(this.hits.length>4)this.hits.shift();if(this.hits.length>=3&&this.hits.every(x=>distance(x,point)<.025))candidate=point;}else this.hits=[];}else this.hits=[];
  this.ui.offer({t:performance.now(),origin,dir,point:candidate,source:'webxr-hit-test',distance:candidate?distance(origin,candidate):null},candidate?'Глубина найдена':'Наведите на угол');
  if(!this.points.length)return;g.useProgram(this.program);g.bindBuffer(g.ARRAY_BUFFER,this.buffer);const attr=g.getAttribLocation(this.program,'p');g.enableVertexAttribArray(attr);g.vertexAttribPointer(attr,3,g.FLOAT,false,0,0);g.disable(g.DEPTH_TEST);
  for(const view of pose.views){const vp=this.layer.getViewport(view);g.viewport(vp.x,vp.y,vp.width,vp.height);g.uniformMatrix4fv(g.getUniformLocation(this.program,'view'),false,view.transform.inverse.matrix);g.uniformMatrix4fv(g.getUniformLocation(this.program,'projection'),false,view.projectionMatrix);g.bufferData(g.ARRAY_BUFFER,new Float32Array(this.points.flat()),g.DYNAMIC_DRAW);g.drawArrays(g.POINTS,0,this.points.length);if(this.points.length>=2)g.drawArrays(this.points.length===4?g.LINE_LOOP:g.LINE_STRIP,0,this.points.length);}
 }catch(e){this.ui.fail(e.message);}};
 draw(points){this.points=points.map(p=>[...p]);}
 reset(){this.hits=[];this.points=[];}
 stop(){if(this.dead)return;this.dead=true;this.source?.cancel();if(this.gl){if(this.buffer)this.gl.deleteBuffer(this.buffer);if(this.program)this.gl.deleteProgram(this.program);}this.session.end().catch(()=>{});}
}
