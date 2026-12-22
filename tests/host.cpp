// Plays the core the way a DAW does: blocks of odd sizes, tempo changes, a loop and a jump. Step index must match the DAW position.
#include "../core/skub_core.h"
#include <cstdio>
using namespace skub; static Engine E;
int main(){ E.init(44100); int bad=0,trig=0; float was=0; for(int i=0;i<16;i++)if(i%4==0){E.cmd(C_FIELD,0,i,ON,1);E.cmd(C_FIELD,0,i,GATE,.2f);} E.cmd(C_LEN,1,5,0,0);
  double q=0; int hits=0; const int sz[]={64,441,512,37,256};
  for(int b=0;b<6000;b++){ int n=sz[b%5]; double bpm=120+(b/1000)*13.7; if(q>=64)q=48+(q-64); if(b==3000)q=100.25/1; if(b==3000)q=20.25;
    E.host(q,(float)bpm,true); E.process(n); for(int i=0;i<n;i++){float c=E.out[2][i]; (void)c;} q+=n*bpm/(15*44100.);
    long long k=(long long)(q-1e-6); if(E.st.step[0]!=k%16||E.st.step[1]!=k%5)bad++; hits++; }
  // trigger count over exactly 8 bars at a fixed tempo
  E.init(48000); for(int i=0;i<16;i+=4){E.cmd(C_FIELD,5,i,ON,1);E.cmd(C_FIELD,5,i,GATE,.2f);} q=0; int first=-1,t0=0,maxerr=0;
  while(q<128-1e-9){ int n=480; E.host(q,125,true); E.process(n); for(int i=0;i<n;i++){float c=E.out[7][i]; if(c>0&&was<=0){ int want=(int)(trig*4*15*48000/125.+.5); int d=t0+i-want; if(d<0)d=-d; if(d>maxerr)maxerr=d; if(first<0)first=t0+i; trig++;} was=c;} t0+=n; q+=n*125/(15*48000.); }
  printf("wrong steps %d of %d blocks; triggers %d (want 32), worst timing error %d samples\n",bad,hits,trig,maxerr); return bad||trig!=32; }
