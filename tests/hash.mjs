import fs from 'fs';
const {instance:{exports:x}}=await WebAssembly.instantiate(fs.readFileSync(process.argv[2]));x.init(48000);const f=Math.fround;
for(let t=0;t<8;t++)for(let i=0;i<16;i++){x.cmd(1,t,i,0,(i*7+t*3)%5<2?1:0);for(let k=1;k<9;k++)x.cmd(1,t,i,k,((i*13+t*29+k*17)%32)/32);x.cmd(1,t,i,2,.8)}
for(let v=0;v<5;v++){x.cmd(0,v*5+1,v*.25,0,0);x.cmd(0,v*5+2,1-v*.25,0,0);x.cmd(0,v*5+4,v%2*2,0,0)}
x.cmd(5,1,0,0,0);let h=2166136261;
for(let b=0;b<3750;b++){x.process(128);const u=new Uint32Array(x.memory.buffer,x.out(),4096);for(let c=0;c<8;c++)for(let i=0;i<128;i++)h=Math.imul(h^u[c*512+i],16777619)}
console.log((h>>>0).toString(16).padStart(8,'0'));
