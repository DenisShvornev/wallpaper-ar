// A plane in camera space has affine inverse optical depth in image-ray coordinates.
const radius = 0.16; // tangent of the angle to the reticle (approximately 9 degrees)
const tolerance = 0.025; // metres along camera Z; a rejection threshold
const minDepth = 0.08, maxDepth = 12;

function fit(samples) {
  let u = 0, v = 0, w = 0;
  for (const p of samples) { u += p.u; v += p.v; w += 1 / p.z; }
  const n = samples.length;
  u /= n; v /= n; w /= n;
  let uu = 0, uv = 0, vv = 0, uw = 0, vw = 0;
  for (const p of samples) {
    const x = p.u - u, y = p.v - v, z = 1 / p.z - w;
    uu += x*x; uv += x*y; vv += y*y; uw += x*z; vw += y*z;
  }
  const det = uu*vv - uv*uv;
  if (det <= 1e-5 * (uu+vv)**2 || det <= 1e-12) return null;
  const a = (vv*uw - uv*vw)/det, b = (uu*vw - uv*uw)/det;
  return {a, b, c: w - a*u - b*v};
}

function residual(p, plane) {
  return Math.abs(p.z - 1 / (plane.a*p.u + plane.b*p.v + plane.c));
}

function localPlane(samples) {
  // Spread hypotheses across the image so a dense patch cannot dominate voting.
  const sectors = Array(8).fill(null);
  for (const p of samples) {
    const i = Math.min(7, Math.floor((Math.atan2(p.v,p.u) + Math.PI)*4/Math.PI));
    if (!sectors[i] || sectors[i].r2 < p.r2) sectors[i] = p;
  }
  const ring = sectors.filter(Boolean);
  if (ring.length < 5) return null;
  const initial = fit(samples);
  let best = initial && samples.every(p=>residual(p,initial)<=tolerance) ? samples : [];
  let bestError = Infinity;
  for (let i=0; i<ring.length && best!==samples; i++) for (let j=0; j<i; j++) for (let k=0; k<j; k++) {
    const plane = fit([ring[i],ring[j],ring[k]]);
    if (!plane) continue;
    const inliers = [];
    let error = 0;
    for (const p of samples) {
      const e = residual(p, plane);
      if (e <= tolerance) { inliers.push(p); error += e; }
    }
    if (inliers.length > best.length || (inliers.length === best.length && error < bestError)) {
      best = inliers; bestError = error;
    }
  }
  if (best.length < 8 || best.length < 0.8*samples.length) return null;
  const plane = fit(best);
  if (!plane || !(plane.c > 0) || Math.hypot(plane.a,plane.b) > 4*plane.c) return null;
  // Require support around the ray with a margin; opposite points on a seam are insufficient.
  const angles = best.filter(p=>p.r2 >= 0.015**2).map(p=>Math.atan2(p.v,p.u)).sort((a,b)=>a-b);
  if (!angles.length || angles.some((a,i)=> (angles[i+1] ?? angles[0]+2*Math.PI)-a > 2.55)) return null;
  return plane;
}

export function createDepthEstimator(T) {
  const rotation = new T.Quaternion(), inverse = new T.Quaternion(), origin = new T.Vector3();
  const cameraPoint = new T.Vector3(), ray = new T.Vector3(), projection = new T.Matrix4();
  return function estimate(frame, landmarks, sdkHits) {
    const {position, rotation:q, intrinsics} = frame;
    if (!position || !q || intrinsics?.length !== 16 || !intrinsics.every(Number.isFinite)) return null;
    origin.copy(position);
    rotation.copy(q);
    if (!origin.toArray().every(Number.isFinite) || !(Math.abs(rotation.lengthSq()-1)<0.01)) return null;
    rotation.normalize();
    inverse.copy(rotation).invert();
    projection.fromArray(intrinsics);
    if (Math.abs(projection.determinant()) < 1e-10) return null;
    ray.set(0,0,0).applyMatrix4(projection.invert());
    if (!(ray.z < 0)) return null;
    ray.divideScalar(-ray.z); // optical depth 1, including an off-centre principal point
    const all = [], cells = new Map();
    for (const p of landmarks.values()) {
      cameraPoint.fromArray(p).sub(origin).applyQuaternion(inverse);
      const z = -cameraPoint.z;
      if (z <= 0) continue;
      const u = cameraPoint.x/z-ray.x, v = cameraPoint.y/z-ray.y, r2 = u*u+v*v;
      if (r2 > radius*radius) continue;
      const sample = {u,v,z,r2};
      all.push(sample);
      const cell = Math.floor((u+radius)*30) + 12*Math.floor((v+radius)*30);
      if (!cells.has(cell) || r2 < cells.get(cell).r2) cells.set(cell,sample);
    }
    const samples = [...cells.values()];
    const plane = samples.length >= 8 ? localPlane(samples) : null;
    let detected = Infinity;
    for (const hit of sdkHits ?? []) {
      if (hit?.type !== 'DETECTED_SURFACE' || !hit.position) continue;
      cameraPoint.copy(hit.position).sub(origin).applyQuaternion(inverse);
      const z = -cameraPoint.z;
      if (!(z > 0 && Math.hypot(cameraPoint.x/z-ray.x,cameraPoint.y/z-ray.y) < 0.008)) continue;
      detected = Math.min(detected,z);
    }
    // Veto contradictory depths, including points omitted during spatial subsampling.
    // A detected triangle may support sparse scenes, but cannot override ambiguous local geometry.
    if (plane && all.some(p=>residual(p,plane)>tolerance && p.r2<0.05**2)) return null;
    if (plane && all.filter(p=>residual(p,plane)>tolerance).length >= 2) return null;
    if (!plane && samples.length >= 8) return null;
    const z = Number.isFinite(detected) ? detected : plane ? 1/plane.c : NaN;
    if (plane && Math.abs(z-1/plane.c) > tolerance) return null;
    if (!plane) {
      // The SDK can return a floor behind a featureless target. Require nearby
      // observations bracketing its intersection before using sparse SDK depth.
      const near = samples.filter(p=>p.r2 < 0.055**2);
      if (near.length < 3 || all.some(p=>p.r2 < 0.055**2 && Math.abs(p.z-z)>tolerance)) return null;
      const angles = near.map(p=>Math.atan2(p.v,p.u)).sort((a,b)=>a-b);
      if (angles.some((a,i)=>(angles[i+1] ?? angles[0]+2*Math.PI)-a > 2.55)) return null;
    }
    const distance = z*ray.length();
    if (!(distance >= minDepth && distance <= maxDepth)) return null;
    return {point:ray.multiplyScalar(z).applyQuaternion(rotation).add(origin).toArray(), distance,
      source:Number.isFinite(detected) ? 'DETECTED_SURFACE' : 'LOCAL_PLANE', support:cells.size};
  };
}
