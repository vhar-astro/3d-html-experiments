#!/usr/bin/env python3
# One-frame pulse scan of a recording made by tools/fly.mjs (any resolution).
#   python3 tools/pulsescan.py <recDir> [thr=5]
# Frames are reduced to 64x36 gray, then to 16x9 blocks. A pulse is a block whose mean jumps by >= thr levels for
# exactly one frame and then returns. Prints pulses per half-second of tour time and the strongest pulses.
import sys, os, re, subprocess
rec=sys.argv[1]; thr=float(sys.argv[2]) if len(sys.argv)>2 else 5.0
fr=sorted(f for f in os.listdir(os.path.join(rec,'frames')) if re.match(r'f\d{5}\.jpg$',f))
start=int(fr[0][1:6]); n=len(fr)
raw=subprocess.run(['ffmpeg','-loglevel','error','-framerate','60','-start_number',str(start),'-i',os.path.join(rec,'frames','f%05d.jpg'),
    '-vf','scale=64:36:flags=area,format=gray','-f','rawvideo','-'],stdout=subprocess.PIPE,check=True).stdout
W,H=64,36; N=W*H; BW,BH=16,9; nf=len(raw)//N
def blocks(t):
    f=raw[t*N:(t+1)*N]; out=[0.0]*(BW*BH)
    for by in range(BH):
        for bx in range(BW):
            s=0
            for y in range(4):
                o=(by*4+y)*W+bx*4
                s+=f[o]+f[o+1]+f[o+2]+f[o+3]
            out[by*BW+bx]=s/16.0
    return out
B=[blocks(t) for t in range(nf)]
per={}; ev=[]
for t in range(1,nf-1):
    a,b,c=B[t-1],B[t],B[t+1]
    for i in range(BW*BH):
        d1=b[i]-a[i]; d2=b[i]-c[i]
        if abs(d1)>=thr and abs(d2)>=thr and d1*d2>0 and abs(c[i]-a[i])<=0.5*min(abs(d1),abs(d2)):
            k=(t+start)//30; per[k]=per.get(k,0)+1
            ev.append((min(abs(d1),abs(d2)),t+start,i%BW,i//BW))
k0=start//30; k1=(start+nf-1)//30
print(f'{nf} frames from frame {start} (t={start/60:.2f}s). Pulses per half-second:')
print(' '.join(f"{k*0.5:.1f}s:{per.get(k,0)}" for k in range(k0,k1+1)))
print('total',sum(per.values()),' max per half-second',max(per.values()) if per else 0)
ev.sort(reverse=True)
print('strongest:')
for amp,t,bx,by in ev[:12]:
    print(f"  frame {t} t={t/60:.2f}s block({bx},{by}) of 16x9, amp {amp:.0f}")
