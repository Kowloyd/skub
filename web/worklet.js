// Thin shell around the WebAssembly core: messages in, audio out.
class Skub extends AudioWorkletProcessor{
  constructor(o){super();this.x=new WebAssembly.Instance(new WebAssembly.Module(o.processorOptions.wasm)).exports;this.x.init(sampleRate);this.n=0;
    this.port.onmessage=({data:m})=>{const x=this.x;
      if(m.pat)new Float32Array(x.memory.buffer,x.pat(m.slot),m.pat.length).set(m.pat);
      else if(m.tick!=null)x.cmd(14,(currentTime-m.tick)*sampleRate,m.steps,m.gap*sampleRate,0);
      else for(let i=0;i<m.length;i+=5)x.cmd(m[i],m[i+1],m[i+2],m[i+3],m[i+4])}}
  process(_,[o]){const x=this.x,n=o[0].length;x.process(n);const p=x.out(),b=x.memory.buffer;
    o[0].set(new Float32Array(b,p,n));if(o[1])o[1].set(new Float32Array(b,p+2048,n));
    if((this.n+=n)>=1024){this.n=0;this.port.postMessage(b.slice(x.status(),x.status()+84))}
    return true}}
registerProcessor('skub',Skub);
