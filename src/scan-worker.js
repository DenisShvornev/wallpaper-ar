import {fitCloudPlanes} from './cloud-planes.js';
self.onmessage=({data})=>{try{self.postMessage({epoch:data.epoch,seq:data.seq,fits:fitCloudPlanes(data.points,data.camera)});}catch(error){self.postMessage({epoch:data.epoch,seq:data.seq,error:String(error)});}};
