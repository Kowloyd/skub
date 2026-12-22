// Renders a fixed busy pattern and prints a hash of the raw float bits. tests/hash.mjs does the same through WebAssembly.
#include "../core/skub_core.h"
#include <cstdio>
#include <cstring>
using namespace skub; static Engine E;
int main(){ E.init(48000);
  for(int t=0;t<8;t++)for(int i=0;i<16;i++){ E.cmd(C_FIELD,t,i,ON,(i*7+t*3)%5<2);for(int f=1;f<9;f++)E.cmd(C_FIELD,t,i,f,((i*13+t*29+f*17)%32)/32.f);E.cmd(C_FIELD,t,i,PROB,.8f);}
  for(int v=0;v<5;v++){E.cmd(C_PARAM,v*5+1,v*.25f,0,0);E.cmd(C_PARAM,v*5+2,1-v*.25f,0,0);E.cmd(C_PARAM,v*5+4,v%2*2,0,0);}
  E.cmd(C_RUN,1,0,0,0); unsigned h=2166136261u;
  for(int b=0;b<3750;b++){E.process(128);for(int c=0;c<8;c++)for(int i=0;i<128;i++){unsigned u;memcpy(&u,&E.out[c][i],4);h=(h^u)*16777619u;}}
  printf("%08x\n",h);}
