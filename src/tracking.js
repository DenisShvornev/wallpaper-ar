import {DriftAnchor,canCapture,readWorldPoints} from './drift-anchor.js';
import {createDepthEstimator} from './local-depth.js?v=2.2.1';

const MAX_AGE_MS = 150;

export class MeasurementTracking {
  constructor(three, hitTest) {
    this.depth = createDepthEstimator(three);
    this.depthStatus = {reason:null};
    this.hitTest = hitTest;
    this.anchor = new DriftAnchor();
    this.clear();
  }
  clear() {
    this.anchor.clear();
    this.mapRestarted = false;
    this.lastVideo = null;
    this.lastCorrection = -Infinity;
    this.observedAt = -Infinity;
    this.firstFrame = null;
    this.startedAt = null;
    this.firstHitMs = null;
    this.freshFrames = 0;
    this.framesWithDepth = 0;
    this.intervals = new Float32Array(120);
    this.pause();
  }
  pause() {
    this.anchor.interrupt();
    this.hit = null;
    this.landmarks = new Map();
    this.ready = false;
    this.frameCount = 0;
    this.firstFrame = null;
  }
  update(frame, timing, now) {
    this.startedAt ??= now;
    const video = timing?.videoTime;
    const anchored = this.anchor.reference.size > 0;
    if (anchored && (frame?.trackingReason === 'INITIALIZING' ||
        (Number.isFinite(video) && this.lastVideo !== null && video < this.lastVideo))) this.mapRestarted = true;
    if (frame?.trackingStatus !== 'NORMAL' || frame.trackingReason === 'INITIALIZING' || !Number.isFinite(video) || this.mapRestarted) {
      this.pause();
      return false;
    }
    if (now-this.observedAt > MAX_AGE_MS) this.pause();
    if (timing.repeatFrame || this.lastVideo === video) return false;
    this.lastVideo = video;
    if (this.frameCount) this.intervals[(this.frameCount-1)%this.intervals.length] = now-this.observedAt;
    this.freshFrames++;
    this.observedAt = now;
    this.firstFrame ??= now;
    this.frameCount++;
    this.landmarks = readWorldPoints(frame.worldPoints);
    let changed = false;
    if (anchored && now-this.lastCorrection >= 180) {
      this.lastCorrection = now;
      changed = this.anchor.update(this.landmarks);
    }
    this.pose = frame.position && frame.rotation ? {
      position:[frame.position.x,frame.position.y,frame.position.z],
      rotation:[frame.rotation.x,frame.rotation.y,frame.rotation.z,frame.rotation.w]
    } : null;
    this.ready = anchored ? this.anchor.supports(this.landmarks) : canCapture(this.landmarks);
    this.hit = this.ready ? this.depth(frame,this.landmarks,this.hitTest(),this.depthStatus) : null;
    if (this.hit) {
      this.firstHitMs ??= now-this.startedAt;
      this.framesWithDepth++;
    }
    return changed;
  }
  place(now) {
    if (!this.ready || !this.hit || now-this.observedAt > MAX_AGE_MS) return null;
    if (!this.anchor.reference.size && !this.anchor.capture(this.landmarks)) return null;
    const elapsed = this.observedAt-this.firstFrame;
    const intervals = this.intervals.slice(0,Math.min(this.frameCount-1,this.intervals.length)).sort();
    return {point:this.anchor.toReference(this.hit.point), source:this.hit.source,
      evidence:{videoTime:this.lastVideo, ageMs:now-this.observedAt, localCells:this.hit.support,
        pose:this.pose, landmarks:this.landmarks.size, fit:this.anchor.lastFit && {...this.anchor.lastFit},
        firstHitMs:this.firstHitMs, freshTrackedFrames:this.freshFrames, framesWithDepth:this.framesWithDepth,
        cameraIntervalP95Ms:intervals.length ? intervals[Math.ceil(.95*intervals.length)-1] : null,
        cameraFrames:this.frameCount, meanCameraHz:elapsed>0 ? (this.frameCount-1)*1000/elapsed : null}};
  }
}
