// Interval check: strongest frequency of voice 1 and 5 against the played note.
#include "../core/skub_core.h"
#include <cstdio>
#include <cmath>
#include <vector>
using namespace skub; static Engine E;
static double f0(int v,int note){ E.init(48000);E.cmd(C_PARAM,v*5+1,.6f,0,0);E.cmd(C_PARAM,v*5+2,v==4?0.05f:0.f,0,0);E.cmd(C_NOTEMODE,N_TRACK,v,0,0);E.cmd(C_MIDI,note,1,0,0);
  std::vector<float>x;for(int b=0;b<400;b++){E.process(128);if(b>=(v?100:12)&&(int)x.size()<(v?32768:12288))x.insert(x.end(),E.out[2+v],E.out[2+v]+128);}
  double best=0,bf=0;for(double f=20;f<1200;f*=1.0015){double a=0,c=0;for(size_t i=0;i<x.size();i++){double w=.5-.5*cos(2*M_PI*i/x.size());a+=w*x[i]*cos(2*M_PI*f*i/48000);c+=w*x[i]*sin(2*M_PI*f*i/48000);}a=a*a+c*c;if(a>best){best=a;bf=f;}}return bf;}
int main(){for(int v:{0,4}){double r=f0(v,60);printf("voice %d: C3 = %.1f Hz;",v+1,r);for(int s:{-12,-5,3,7,12,19})printf("  %+d -> %+.2f",s,12*log2(f0(v,60+s)/r));puts("");}}
