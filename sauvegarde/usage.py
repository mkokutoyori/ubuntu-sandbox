import json,glob,sys,os
from datetime import datetime,timezone
B='/root/.claude/projects/-home-user-ubuntu-sandbox/'
def cost(u):
    c=u.get('cache_creation') or {}
    w1=c.get('ephemeral_1h_input_tokens',0); w5=c.get('ephemeral_5m_input_tokens',u.get('cache_creation_input_tokens',0) if not c else 0)
    return u.get('input_tokens',0)+1.25*w5+2*w1+0.1*u.get('cache_read_input_tokens',0)+5*u.get('output_tokens',0)
def load():
    seen={}; hits=[]
    for f in glob.glob(B+'**/*.jsonl',recursive=True):
        for l in open(f,errors='replace'):
            if '"usage"' not in l and 'hit your' not in l: continue
            try: d=json.loads(l)
            except Exception: continue
            t=d.get('timestamp'); m=d.get('message') or {}
            if not t: continue
            ts=datetime.fromisoformat(t.replace('Z','+00:00')).timestamp()
            if d.get('isApiErrorMessage') or d.get('error')=='rate_limit':
                txt=json.dumps(m.get('content',''))[:200]
                if 'limit' in txt: hits.append((ts,txt))
                continue
            u=m.get('usage') if isinstance(m,dict) else None
            if u and m.get('id'): seen[m['id']]=(ts,cost(u))
    return sorted(seen.values()),sorted(hits)
if __name__=='__main__':
    ev,h=load(); f=lambda x:datetime.fromtimestamp(x,timezone.utc).strftime('%m-%d %H:%M')
    last=0
    for ts,t in h:
        if ts-last<3600: continue
        last=ts
        print(f(ts),t[:150], 'total 5h avant', round(sum(c for x,c in ev if ts-5*3600<=x<=ts)/1e6,2),'M')
    now=ev[-1][0]; print('maintenant',f(now),'depuis 5h',round(sum(c for x,c in ev if x>now-5*3600)/1e6,2))
