// SKUB core: sequencer + five starved-CMOS voices. One source for every target
// (WebAssembly, VST3/AU/Standalone, tests). No libc, no allocation, no platform calls.
#pragma once
namespace skub {
constexpr int TR=8, ST=64, NF=9, VO=5, OS=4, MAXN=512, CH=8, SLOTS=9, WORK=8, NP=40, FIR=32;
constexpr int PSIZE=TR*ST*NF+TR*2+1;              // steps, lengths, slews, global length
enum Field{ON,POKE,PROB,TIME,TILT,MELT,GATE,CHOP,NOTE}; // all 0..1, TILT 0.5 = square gate, NOTE 0.5 = no shift, +-24 semitones
enum Param{ // v*5+{0 vol,1 knob1,2 knob2,3 out(0 A,1 off,2 B),4 mod(0 X,1 off,2 Y)}
  P_MASTER=25,P_BPM,P_EXTSYNC,P_PPQN,P_PATCH,/*..35: source for POKE1-5, MOD X, MOD Y*/ P_MONO=36 };
enum Cmd{C_PARAM,C_FIELD,C_LEN,C_SLEW,C_GLB,C_RUN,C_RESET,C_CTLON,C_CTLMASK,C_CTL,C_CTLRST,
  C_CHAINLEN,C_CHAIN,C_NOTE,C_TICK,C_MSTART,C_MSTOP,C_MCONT,C_MPOS,C_SYNC,C_MIDI,C_NOTEMODE};
enum NoteMode{N_TRACK=1,N_DRUMS,N_CHANNELS}; // chromatic on one track; notes 36-43 = tracks 1-8; MIDI channel 1-5 = voice 1-5
enum Sync{INTERNAL,MIDICLK,HOST};

// ---- math written out, so every compiler gives the same bits ----
inline float clamp(float x,float a,float b){return x<a?a:x>b?b:x;}
inline float absf(float x){return x<0?-x:x;}
inline double floord(double x){long long i=(long long)x;return (double)(i-(x<(double)i));}
inline float exp2f_(float x){ x=clamp(x,-60,60); int i=(int)x; if(x<i)i--; float f=x-i;
  float y=1+f*(0.693147f+f*(0.240227f+f*(0.0555041f+f*(0.00961813f+f*0.00133336f))));
  union{int n;float f;}u; u.n=(i+127)<<23; return y*u.f; }
inline float sat(float x){ x=clamp(x,-3,3); return x*(27+x*x)/(27+9*x*x); }
inline double sind(double x){ const double P=3.141592653589793; x-=2*P*floord((x+P)/(2*P));
  double t=x,s=x; for(int k=1;k<12;k++){t*=-x*x/((2*k)*(2*k+1));s+=t;} return s; }

// ---- circuit parts. Voltages are normalised: 1.0 = 12 V ----
struct Rail{ float r=0,prev=0;                    // chip supply, charged by the CV through a diode
  void tick(float cv,float up,float dn){ prev=r; r+= cv>r ? (cv-r)*up : (cv-r)*dn; if(r<1e-6f)r=0; } };
inline float gm(float v){ float x=v-0.17f; return x>0?1.35f*x*x/(x+0.1f):0; } // drive vs supply
struct Osc{ float c=0; int s=0;                   // Schmitt RC oscillator; stalls below ~2.5 V
  int tick(float v,float k){ k=clamp(k*gm(v)*1.11f,0,0.5f); c+=((s?v:0)-c)*k;
    if(s){ if(c>0.6f*v+0.05f)s=0; } else { float lo=0.4f*v-0.02f; if(c<(lo>0.01f?lo:0.01f)&&v>0.12f)s=1; }
    return s; } };
struct Svf{ float l=0,b=0;
  void tick(float in,float w,float d){ w=clamp(w,0,0.7f); l+=w*b; b+=w*(in-l-d*b); b=clamp(b,-4,4); l=clamp(l,-4,4);
    if(absf(b)<1e-12f)b=0;
    if(absf(l)<1e-12f)l=0; } };

struct Settings{ float param[NP]; float pat[SLOTS][PSIZE]; int chain[32]; int chainLen;
  int ctlOn,ctlMask; float ctl[NF]; int sync; int noteMode,noteTrk; };  // plain data: this is what a DAW project saves

class Engine{
public:
  Settings s; float out[CH][MAXN];
  struct Status{ float level[TR]; int step[TR]; float pos; int running; int chainPos; float bpm; int locked; } st{};

  void init(float rate){ sr=rate; fs=rate*OS; inv=1/fs;
    for(int i=0;i<NP;i++)s.param[i]=0;
    for(int v=0;v<VO;v++){float*p=s.param+v*5;p[0]=0.8f;p[1]=p[2]=0.5f;p[3]=0;p[4]=1;}
    s.param[P_MASTER]=0.7f;s.param[P_BPM]=120;s.param[P_PPQN]=4;s.param[P_MONO]=1;
    for(int k=0;k<SLOTS;k++)clearPattern(s.pat[k]);
    s.chainLen=0;s.ctlOn=0;s.ctlMask=31;s.sync=INTERNAL;s.noteMode=N_DRUMS;s.noteTrk=0;for(int f=0;f<NF;f++)s.ctl[f]=-1;for(int&c:s.chain)c=0;
    double sum=0; for(int i=0;i<FIR;i++){ double t=i-(FIR-1)*0.5, P=3.141592653589793, w=2*P*0.105;
      double h=sind(w*t)/(P*t)*(0.42+0.5*sind(2*P*t/(FIR-1)+P/2)+0.08*sind(4*P*t/(FIR-1)+P/2)); fir[i]=(float)h; sum+=h; }
    for(float&h:fir)h=(float)(h/sum);
    dcR=1-125.0f/sr; reset(); running=0; }
  static void clearPattern(float*p){ static const float d[NF]={0,0.8f,1,0,0.5f,0,0.5f,0,0.5f};
    for(int i=0;i<TR*ST;i++)for(int f=0;f<NF;f++)p[i*NF+f]=d[f];
    for(int t=0;t<TR;t++){p[TR*ST*NF+t]=16;p[TR*ST*NF+TR+t]=1;} p[PSIZE-1]=0; }

  // Every UI, on every platform, talks to the engine through this one call.
  void cmd(int op,float a,float b,float c,float d){ int i=(int)a,j=(int)b; float*w=s.pat[WORK];
    bool tr=i>=0&&i<TR;
    switch(op){
      case C_PARAM: if(i>=0&&i<NP)s.param[i]= i==P_BPM?clamp(b,10,500):b; break;
      case C_FIELD: if(tr&&j>=0&&j<ST&&c>=0&&c<NF)w[(i*ST+j)*NF+(int)c]=clamp(d,0,1); break;
      case C_LEN: if(tr)w[TR*ST*NF+i]=clamp(b,1,64); break;
      case C_SLEW: if(tr)w[TR*ST*NF+TR+i]=clamp(b,0,1); break;
      case C_GLB: w[PSIZE-1]=a<2?0:clamp(a,2,64); break;
      case C_RUN: running=i; break;
      case C_RESET: reset(); break;
      case C_CTLON: s.ctlOn=i; break;
      case C_CTLMASK: s.ctlMask=i; break;
      case C_CTL: if(i>0&&i<NF)s.ctl[i]=b; break;
      case C_CTLRST: for(float&x:s.ctl)x=-1; break;
      case C_CHAINLEN: s.chainLen=i<0?0:i>32?32:i; last=-1; break;
      case C_CHAIN: if(i>=0&&i<32&&j>=0&&j<8)s.chain[i]=j; break;
      case C_NOTE: if(tr){ Trk&t=trk[i]; t.poke=b;t.tilt=0.8f;t.melt=0;t.chop=0;t.dur=c;t.p=0;t.on=b>0;t.hold=false;t.pm=1; } break;
      case C_MIDI: midi(i,b,(int)c); break;       // a: note, b: velocity 0..1 (0 = released), c: channel 0..15
      case C_NOTEMODE: s.noteMode=i; if(j>=0&&j<TR)s.noteTrk=j; break;
      case C_TICK: tick(a,b,c); break;            // a: how many samples ago, b: steps per tick, c: samples since the previous tick (0: measure here)
      case C_MSTART: reset();ticks=0;armed=1;running=0; break;
      case C_MSTOP: running=0;armed=0; break;
      case C_MCONT: ticks=pos;armed=1; break;
      case C_MPOS: pos=ticks=a;last=-1; break;
      case C_SYNC: s.sync=i;tickGap=0;lastTick=-1;armed=0; break; } }

  void midi(int note,float vel,int ch){ int t=s.noteTrk, semi=note-60;
    if(s.noteMode==N_DRUMS){ t=note-36; semi=0; } else if(s.noteMode==N_CHANNELS)t=ch<VO?ch:-1;
    if(t<0||t>=TR)return;
    Trk&k=trk[t];
    if(vel<=0){ if(k.hold&&k.key==note){k.hold=false;k.on=false;} return; }
    k.poke=0.35f+0.65f*clamp(vel,0,1);k.melt=k.chop=0;k.p=0;k.n=0;k.on=true;k.key=note;k.pm=pitch(semi);
    if(s.noteMode==N_DRUMS){ k.tilt=0.8f;k.dur=1.5f;k.hold=false; } else { k.tilt=0.5f;k.dur=1;k.hold=true; if(k.cv>0.1f)rail[t<VO?t:0].r*=0.4f; } }
  static float pitch(float semi){ return exp2f_(clamp(semi,-24,24)/12); }

  // Plugin: called once per block with the DAW position in 16th notes.
  void host(double p,float bpm,bool play){ s.sync=HOST; hostBpm=bpm;
    double e=p-pos; if(e<0)e=-e; if(e>0.003||(play&&!running)){ long long k=(long long)floord(p); // start, loop or jump: play the step we land on, unless it is mostly over
      if(play&&p>=0&&p-(double)k>0.35){ step(k); for(Trk&t:trk)t.wait=-1; last=k; } else last=k-1; pos=p; }
    running=play; }

  void process(int n){
    if(n>MAXN)n=MAXN;
    float bpm= s.sync==HOST?hostBpm : s.sync==MIDICLK&&tickGap>0 ? (float)(tickSteps/tickGap*sr*15) : s.param[P_BPM];
    double rate=bpm/(15.0*sr);                    // sixteenth notes per sample
    if(s.sync==MIDICLK&&lastTick>=0&&clock-lastTick>sr) { running=0; } // clock went away
    for(int i=0;i<n;i++){
      if(running){ double r=rate; if(s.sync==MIDICLK){ double e=ticks+(tickGap>0?(clock-lastTick)/tickGap*tickSteps:0)-pos;
            r+= e*0.0006; if(r<0)r=0; }
        if(pos>=0){ long long k=(long long)floord(pos); if(k!=last){ last=k; step(k); }
          for(int t=0;t<TR;t++)if(trk[t].wait>=0&&pos-(double)k>=trk[t].wait)fire(t); }
        pos+=r; }
      sample(i,(float)rate); clock+=1; }
    for(int t=0;t<TR;t++)st.level[t]=peak[t],peak[t]*=0.6f;
    st.pos=(float)pos;st.running=running;st.bpm=bpm;st.locked=s.sync==HOST||(s.sync==MIDICLK&&tickGap>0&&clock-lastTick<sr); }

private:
  struct Trk{ bool hold=false; int key=-1; float pm=1; float wait=-1; int src=0; bool on=false; float p=0,dur=1,poke=0,tilt=0.5f,melt=0,chop=0,cv=0,was=0; unsigned n=0; } trk[TR];
  float sr=48000,fs=192000,inv=1/192000.f,fir[FIR],hist[VO][FIR*2]={},dcx[VO]={},dcy[VO]={},dcR=0.997f,vout[VO]={},cvPrev[TR]={},peak[TR]={};
  int hp=0,running=0,armed=0; double pos=0,ticks=0,tickGap=0,tickSteps=0,lastTick=-1,clock=0; long long last=-1; float hostBpm=120;
  unsigned rng=0x5CB0B; float ext=0;
  Rail rail[VO]; Osc o1,o2[6],o3,o4[3],o5; Svf f1,f3,f5; float pe1=0,pe3=0,pe5=0,h2=0,h3=0; unsigned lfsr=0xACE1; int c3=0,c5=0,sub=0;
  float rnd(){ rng^=rng<<13;rng^=rng>>17;rng^=rng<<5; return (rng>>8)*(1/16777216.f); }
  void reset(){ pos=0;last=-1;ticks=0; for(Trk&t:trk)t.wait=-1; }

  void tick(float ago,float steps,float gap){ double t=clock-ago; 
    if(armed){ armed=0; running=1; pos=ticks; lastTick=t; tickSteps=steps; return; }
    if(lastTick>=0){ double g=gap>0?gap:t-lastTick; if(g<1)g=1;
      if(g>sr*2)tickGap=0; else tickGap= tickGap<=0||g>tickGap*1.6||g<tickGap*0.6 ? g : tickGap+(g-tickGap)*0.06; }
    lastTick=t;tickSteps=steps; if(running)ticks+=steps; }

  static int plen(const float*p){ if(p[PSIZE-1]>=2)return (int)p[PSIZE-1]; float m=1; for(int t=0;t<TR;t++)if(p[TR*ST*NF+t]>m)m=p[TR*ST*NF+t]; return (int)m; }
  // Position alone decides the step, so a DAW may loop or jump anywhere and the pattern follows.
  void step(long long k){ const float*p=s.pat[WORK]; long long q=k; st.chainPos=-1;
    if(s.chainLen>0){ long long tot=0; for(int i=0;i<s.chainLen;i++)tot+=plen(s.pat[s.chain[i]]); q%=tot;
      for(int i=0;i<s.chainLen;i++){ int L=plen(s.pat[s.chain[i]]); if(q<L){p=s.pat[s.chain[i]];st.chainPos=i;break;} q-=L; } }
    else if(p[PSIZE-1]>=2)q%=(int)p[PSIZE-1];
    cur=p;
    for(int t=0;t<TR;t++){ int i=(int)(q%(int)p[TR*ST*NF+t]); st.step[t]=i; const float*x=p+(t*ST+i)*NF; trk[t].wait=-1;
      if(x[ON]>0.5f&&rnd()<val(t,x,PROB)){ trk[t].src=(t*ST+i)*NF; trk[t].wait=val(t,x,TIME)*0.97f; } } }
  const float*cur=nullptr;
  float val(int t,const float*x,int f){ return s.ctlOn&&(s.ctlMask>>t&1)&&s.ctl[f]>=0?s.ctl[f]:x[f]; }
  void fire(int t){ Trk&k=trk[t]; const float*x=cur+k.src; k.wait=-1; k.on=true;k.p=0;k.n=0; k.poke=val(t,x,POKE);k.tilt=val(t,x,TILT);
    k.melt=val(t,x,MELT);k.chop=val(t,x,CHOP);k.dur=0.05f*exp2f_(val(t,x,GATE)*7.3219f); k.hold=false; k.pm=pitch((float)(int)(val(t,x,NOTE)*48+0.5f)-24); }

  float curve(int t,float rate){ Trk&k=trk[t]; float v=0;
    if(k.on){ float a=k.tilt*2-1, p=k.p; v= a<0?1+a-a*p:1-a*p;
      if(k.chop>0.01f){ float n=2*exp2f_((k.chop-0.01f)*8.5f); if(n<16)n=(float)(int)(n+0.5f); float y=p*n; y-=(int)y; if(y>0.55f)v=0; }
      v*=k.poke;
      if(k.melt>0.01f&&v>0){ int x=(int)(v*4095); unsigned c=k.n*48000/(unsigned)sr>>1; int bits=3+(int)(k.melt*9);
        x^=(int)((c*(1+(unsigned)(k.melt*29)))^(c>>3))&((1<<bits)-1); if(k.melt>0.6f)x&=~(int)((c>>2)*(unsigned)(k.melt*40)); v=(x&4095)*(1/4095.f); }
      k.n++; if(!k.hold){ k.p+=rate/k.dur; if(k.p>=1)k.on=false; } }
    float sl=(cur&&s.chainLen>0?cur:s.pat[WORK])[TR*ST*NF+TR+t];
    if(sl<0.999f){ float m=1/(sr*0.6f*exp2f_(-9*sl)); k.cv+=clamp(v-k.cv,-m,m); } else k.cv=v;
    return k.cv; }

  void sample(int i,float rate){
    float cv[TR]; for(int t=0;t<TR;t++)cv[t]=curve(t,rate);
    if(s.param[P_EXTSYNC]>0.5f){ double d=s.param[P_PPQN]<2?4:1, q=pos/d; q-=floord(q); cv[5]= running&&q*d<0.4?1:0; }
    ext=cv[5];
    for(int d=0;d<7;d++){ int src=(int)s.param[P_PATCH+d]; if(src<=0)continue;  // virtual cables, they replace the sequencer
      float x= src==1?ext : clamp(vout[src-2]*1.6f,0,1); cv[d<5?d:d+1]=x; }
    float mod[2]={cv[6],cv[7]};
    for(int v=0;v<VO;v++){ int m=(int)s.param[v*5+4]; if(m!=1)mod[m>>1]+=vout[v]*0.07f; } // voices leak into a shared MOD line
    for(int t=0;t<TR;t++)if(cv[t]>peak[t])peak[t]=cv[t];
    float acc[VO][OS];
    for(int o=0;o<OS;o++){ float a=(o+1)*(1.f/OS);
      for(int v=0;v<VO;v++){ int m=(int)s.param[v*5+4]; float x=cvPrev[v]+(cv[v]-cvPrev[v])*a;
        acc[v][o]=voice(v,x,m==1?0:clamp(mod[m>>1],0,1),s.param[v*5+1],s.param[v*5+2]); } }
    for(int t=0;t<TR;t++)cvPrev[t]=cv[t];
    float A=0,B=0;
    for(int o=0;o<OS;o++){ for(int v=0;v<VO;v++)hist[v][hp]=hist[v][hp+FIR]=acc[v][o]; hp=(hp+1)%FIR; }
    for(int v=0;v<VO;v++){ float y=0; const float*h=hist[v]+hp; for(int j=0;j<FIR;j++)y+=h[j]*fir[j];
      float z=y-dcx[v]+dcR*dcy[v]; dcx[v]=y; if(absf(z)<1e-9f)z=0; dcy[v]=z; vout[v]=z;
      float g=s.param[v*5]; z*=g*g*1.3f; out[2+v][i]=z; int r=(int)s.param[v*5+3]; if(r==0)A+=z; else if(r==2)B+=z; }
    float m=s.param[P_MASTER]; m*=m*1.5f; A=sat(A*1.4f)*m; B=sat(B*1.4f)*m;
    if(s.param[P_MONO]>0.5f)A=B=clamp(0.8f*(A+B),-1,1);
    out[0][i]=clamp(A,-1,1);out[1][i]=clamp(B,-1,1);out[7][i]=ext; }

  float hz(float f){return f*inv;}
  float voice(int v,float cv,float m,float a,float b){
    static const float dn[VO]={0.012f,0.004f,0.006f,0.022f,0.012f}; Rail&R=rail[v]; const float pm=trk[v].pm;
    if(v==1||v==3){ if(m*0.6f>cv)cv=m*0.6f; }     // these can be powered from the MOD input alone
    R.tick(cv,inv/0.00025f,inv/dn[v]); float r=R.r, e=R.r-R.prev; if(e<0)e=0;
    switch(v){
    case 0:{ pe1+=e; pe1-=pe1*inv/0.028f; if(pe1>1.5f)pe1=1.5f;
      float f=pm*34*exp2f_(a*2.6f+m*1.5f)*(0.55f+0.75f*r);
      int q=o1.tick(r,hz(f*(1.02f+b*b*7)));
      float w=6.2832f*hz(f*(1+2.6f*pe1*pe1))*(1+(q?1.f:-0.35f)*b*1.6f);
      f1.b+=e*0.95f; f1.tick((q?0.05f:-0.05f)*r*b*3,w,(r>0.1f?0.045f+0.05f*(1-a):0.5f)+m*0.05f);
      return sat(f1.l*(1.2f+2.5f*b)+pe1*0.12f+(q?1:-1)*r*b*b*0.35f)*0.85f; }
    case 1:{ static const float k[6]={1,1.342f,1.2312f,1.6532f,1.9523f,2.4823f};
      float f=pm*42*exp2f_(a*6.7f), x=(b+m*0.7f)*1.7f; int q[6]; for(int i=0;i<6;i++)q[i]=o2[i].tick(r,hz(f*k[i])*(1+x*o2[(i+5)%6].s*(0.4f+0.3f*i)));
      float y=((q[0]^q[1])+(q[2]^q[3])+(q[4]^q[5]))*r*0.333f; float c=clamp(6.2832f*hz(15+5200*a*a),0,1);
      h2+=(y-h2)*c; return (y-h2)*(1.2f+2.0f*a); }
    case 2:{ pe3+=e; pe3-=pe3*inv/0.07f; if(pe3>1.3f)pe3=1.3f;
      int q=o3.tick(r,hz(pm*260*exp2f_(a*6.3f+m*1.5f)*(0.6f+0.8f*pe3))); if(q&&!c3)lfsr=(lfsr>>1)^((0u-(lfsr&1))&0xB400u); c3=q;
      f3.b+=e*0.9f; f3.tick(0,6.2832f*hz(pm*(150+110*a)*(0.6f+0.5f*r+0.9f*pe3*pe3)),r>0.1f?0.11f:0.6f);
      float n=((lfsr&1)?1.f:-1.f)*r*(0.25f+0.75f*pe3); h3+=(n-h3)*clamp(6.2832f*hz(120+700*a),0,1);
      return sat(f3.l*(1.25f-b)*1.5f+(n-h3)*(0.15f+b*1.1f)); }
    case 3:{ int g=o4[0].tick(r,hz(0.8f*exp2f_(a*8.2f+m*2))); float c=o4[0].c;
      int q=o4[1].tick(r*(g?1:0.62f),hz(pm*85*exp2f_(b*5.8f)*(0.35f+2.2f*c))); int u=o4[2].tick(r,hz(pm*43*exp2f_(b*5.8f)*(1.4f-c)));
      R.r-=(q?0.35f:0.05f)*r*inv/0.02f; return ((q&&u)?-1.f:1.f)*r*(g?0.62f:0.4f); }
    default:{ pe5+=e; pe5-=pe5*inv/0.12f; if(pe5>1.3f)pe5=1.3f;
      int q=o5.tick(r,hz(pm*27*exp2f_(a*3.4f)*(1+m*0.5f))); if(q&&!c5)sub^=1; c5=q;
      float in=((q?0.5f:-0.5f)+(sub?0.35f:-0.35f)+(o5.c-0.5f*r))*r;
      f5.tick(sat(in),6.2832f*hz(70*exp2f_(b*5.6f+m*2)*(0.3f+0.7f*r+1.6f*pe5*pe5)),0.16f+0.25f*absf(f5.b));
      return sat(f5.l*1.5f)*0.85f*(r>0.05f?1:r*20); } } }
};
}
