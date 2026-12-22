#include "skub_core.h"
struct Here{};inline void*operator new(unsigned long,void*p,Here)noexcept{return p;}
extern "C" {
void*memset(void*d,int c,unsigned long n){char*p=(char*)d;while(n--)*p++=(char)c;return d;}
void*memcpy(void*d,const void*s,unsigned long n){char*p=(char*)d;const char*q=(const char*)s;while(n--)*p++=*q++;return d;}
alignas(16) static unsigned char mem[sizeof(skub::Engine)];
#define E (*(skub::Engine*)mem)
#define X(n) __attribute__((export_name(#n)))
X(init) void init(float sr){new(mem,Here{}) skub::Engine;E.init(sr);}
X(cmd) void cmd(int o,float a,float b,float c,float d){E.cmd(o,a,b,c,d);}
X(process) void process(int n){E.process(n);}
X(out) float*out(){return E.out[0];}
X(pat) float*pat(int s){return E.s.pat[s];}
X(status) void*status(){return &E.st;}
}
