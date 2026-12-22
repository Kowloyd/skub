#include "../core/skub_core.h"
#include <cstdio>
#include <cmath>
#include <vector>
#include <chrono>
using namespace skub; static Engine E;
static std::vector<float> run(int ch,int n){std::vector<float>o;while(n>0){int k=n<128?n:128;E.process(k);o.insert(o.end(),E.out[ch],E.out[ch]+k);n-=k;}return o;}
int main(){
  printf("voice k1 k2 poke | rms peak centroid-ish(zero crossings/s)\n");
  for(int v=0;v<5;v++)for(float a:{0.f,.5f,1.f})for(float b:{0.f,.5f,1.f})for(float pk:{.3f,1.f}){
    E.init(48000);E.s.param[v*5+1]=a;E.s.param[v*5+2]=b;E.s.param[v*5]=1;
    for(int i=0;i<16;i+=4){E.cmd(C_FIELD,v,i,ON,1);E.cmd(C_FIELD,v,i,POKE,pk);E.cmd(C_FIELD,v,i,GATE,.75);}
    E.cmd(C_RUN,1,0,0,0);auto o=run(2+v,96000);double s=0,p=0;int z=0;for(size_t i=1;i<o.size();i++){s+=o[i]*o[i];p=fmax(p,fabs(o[i]));z+=(o[i]>0)!=(o[i-1]>0);if(!std::isfinite(o[i])){puts("NAN");return 1;}}
    printf("%d %.1f %.1f %.1f | %.3f %.3f %d\n",v+1,a,b,pk,sqrt(s/o.size()),p,z/2/2);}
  E.init(48000);for(int t=0;t<8;t++)for(int i=0;i<16;i++){E.cmd(C_FIELD,t,i,ON,1);E.cmd(C_FIELD,t,i,MELT,.7);}
  E.cmd(C_RUN,1,0,0,0);auto t0=std::chrono::steady_clock::now();run(0,480000);printf("10 s rendered in %.2f s\n",std::chrono::duration<double>(std::chrono::steady_clock::now()-t0).count());
}
