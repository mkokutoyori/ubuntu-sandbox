#!/usr/bin/env python3
# Watches the session's consumption (weighted tokens read from the local transcripts) against past limit hits.
# >= 90 % of the lowest consumption that ever hit the limit : backup now, then every 3 minutes, and exit code 0 on first alert if --once.
import sys,time,subprocess,re
from datetime import datetime,timezone,timedelta
sys.path.insert(0,'/tmp/ip')
from usage import load
U=timezone.utc
def reset_at(ts,txt):
    m=re.search(r'resets (?:([A-Z][a-z]{2}) (\d+), )?(\d+)(?::(\d+))?(am|pm)',txt)
    if not m: return None
    h=int(m[3])%12+(12 if m[5]=='pm' else 0); d=datetime.fromtimestamp(ts,U)
    r=d.replace(hour=h,minute=int(m[4] or 0),second=0,microsecond=0)
    if m[2]: r=r.replace(day=int(m[2]))
    while r.timestamp()<=ts: r+=timedelta(days=1)
    return r.timestamp()
def state():
    ev,hits=load(); out={}
    for name,key,span in(('5 heures','5-hour',5*3600),('semaine','weekly',7*86400)):
        caps=[];last=None
        for ts,t in hits:
            if key not in t: continue
            r=reset_at(ts,t)
            if r is None: continue
            used=sum(c for x,c in ev if r-span<=x<=ts)
            if used>5e6 and (last is None or r!=last): caps.append(used); last=r
        now=time.time(); prev=max([reset_at(ts,t) or 0 for ts,t in hits if key in t and (reset_at(ts,t) or 0)<=now] or [0])
        start=max(prev,now-span) if key=='5-hour' else max(prev+span*((now-prev)//span),now-span) if prev else now-span
        used=sum(c for x,c in ev if x>=start)
        recent=caps[-6:]
        if recent: out[name]=(used,sorted(recent)[len(recent)//3],start)
    return out
def line(s): return ' | '.join(f"{n}: {u/1e6:.1f}M sur ~{c/1e6:.1f}M = {100*u/c:.0f} % (depuis {datetime.fromtimestamp(b,U):%d/%m %H:%M})" for n,(u,c,b) in s.items())
def backup(): print(subprocess.run(['/tmp/ip/backup.sh'],capture_output=True,text=True).stdout.strip(),flush=True)
if '--etat' in sys.argv: print(line(state())); sys.exit()
last=0
while True:
    s=state(); hot=[n for n,(u,c,_) in s.items() if u>=0.9*c]
    if '--once' in sys.argv:
        if '5 heures' in hot: print('ALERTE '+line(s)); backup(); sys.exit(0)
    else:
        every=600 if hot else 1200
        print(f"{datetime.now(U):%H:%M} {'ALERTE '+','.join(hot)+' ' if hot else ''}{line(s)}",flush=True)
        if time.time()-last>=every: backup(); last=time.time()
    time.sleep(120)
