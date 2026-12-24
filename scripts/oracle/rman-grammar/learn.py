import collections,json,os,pickle,random,re,subprocess,sys,time
from concurrent.futures import ThreadPoolExecutor
CONTAINER=os.environ.get('RMAN_CONTAINER','ora19')
WORK=os.environ.get('RMAN_GRAMMAR_WORK','./')+'/'
SEED=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'vocabulary.json')))
def same(a,b):
    m=re.search(r'identified +by',a,re.I)
    return a.startswith(b) or (m is not None and b.startswith(a[:m.end()]))
def ask(stmts):
    res=[]
    for at in range(0,len(stmts),4000):
        part=stmts[at:at+4000]
        r=subprocess.run(['docker','exec','-i',CONTAINER,'bash','-lc','rman'],input='set echo on;\n'+'\n'.join(part)+'\n',capture_output=True,text=True,errors='replace').stdout
        blocks=re.split(r'(?m)^RMAN> ',r)[2:]
        if len(blocks)!=len(part)+1 or any(not same(a,b.split('\n')[0].rstrip()) for a,b in zip(part,blocks)):
            if len(part)==1:
                print('SKIP',part[0]); res.append({'found':None,'list':None,'col':None,'bad':None,'other':['skip']}); continue
            h=len(part)//2; res+=ask(part[:h])+ask(part[h:]); continue
        for s,b in zip(part,blocks):
            head=b.split('\n')[0]
            m=re.search(r'^RMAN-01009: syntax error: found "(.*?)": expecting one of: "(.*)"$',b,re.M)
            p=re.search(r'^RMAN-01007: at line (\d+) column (\d+) ',b,re.M); w=re.search(r'^RMAN-01008: the bad identifier was: (.*)$',b,re.M)
            res.append({'found':m and m.group(1),'list':m and m.group(2),'col':p and int(p.group(2)),'bad':w and w.group(1),'other':None if m else re.findall(r'^RMAN-0(?!05).*$',b,re.M)[:3]})
    return res
VAL={'identifier':'zzv','integer':'7','double-quoted-string':'"x"','single-quoted-string':"'x'",'comma':',','(':'(',')':')','dot':'.','colon':':','equal':'=','{':'{'}
SPELL={'skipoffline':'skip offline','skipinaccessible':'skip inaccessible'}
SKIPV={'exit','quit','connect','@','newline','begin','declare','select','alter','create','update','insert','merge','truncate','rename','grant','revoke','commit','rollback','savepoint','drop','comment','analyze','audit','noaudit','lock','call','purge','explain plan','flashback table','associate statistics','disassociate statistics','delete from','set role','set transaction','set constraint'}
words=lambda l:[x for x in l.split(', ') if x.strip()]
FAKE={'channel_id','service','plugin','xml','verify','version','types','tables','threads'}
SPELL.update({'allforeign':'all foreign','asdecrypted':'as decrypted','asencrypted':'as encrypted','frompreplugin':'from preplugin','skipunnecessary':'skip unnecessary','standbydatabase':'standby database'})
KW={b for b in SEED['keywords'].values()}-{'underscore','}','baschemaver'}
PH=[tuple(p.split()) for p in ['database root','delete from','drop database','for device','from service','skip preplugin','skip readonly','skip offline','skip inaccessible','to restore point','until restore point','all foreign','as decrypted','as encrypted','from preplugin','skip unnecessary','standby database','location from file','describe catalog','grant catalog','grant register','create script','create catalog','drop catalog','create global','create or replace script','create or replace global']]
NEVER=SKIPV|FAKE|{'}',';','underscore','newline'}
PHT={' '.join(p) for p in PH}-{v for v in SPELL.values()}
ALLV=sorted((KW|PHT|set(SPELL)|set(VAL))-NEVER)
EXTRA=pickle.load(open(WORK+'extra.pkl','rb')) if os.path.exists(WORK+'extra.pkl') else {}
verb=lambda p:(p[2] if p[:2]==('run','{') and len(p)>2 else p[0] if p else '')
def spell(toks):
    out=''
    for t in toks:
        x=VAL.get(t) or SPELL.get(t,t)
        out+=x if (not out or out.endswith(('.',':')) or x in('.',':',',')) else ' '+x
    return out
def lexable(toks):
    flat=[]
    for t in toks[-3:]:
        flat+= [(w,len(t.split())>1 or t in SPELL) for w in (SPELL.get(t,t)).split()]
    for ph in PH:
        for i in range(len(flat)-len(ph)+1):
            if tuple(f[0] for f in flat[i:i+len(ph)])==ph and not all(f[1] for f in flat[i:i+len(ph)]): return False
    return True
cache=pickle.load(open(WORK+'cache.pkl','rb')) if os.path.exists(WORK+'cache.pkl') else {}
nq=0
def out(batch):
    global nq
    todo=sorted({b for b in batch if b not in cache})
    nq+=len(todo)
    parts=[todo[i:i+3000] for i in range(0,len(todo),3000)]
    def one(part): return ask([spell(p)+' };' for p in part])
    with ThreadPoolExecutor(2) as ex:
        for part,r in zip(parts,ex.map(one,parts)):
            for p,x in zip(part,r): cache[p]=x['list'] if x['found']=='}' else None
    return [cache[b] for b in batch]
class Node:
    __slots__=('suffix','kids','state')
    def __init__(s): s.suffix=None;s.kids={};s.state=None
acc=[(),('run','{')]; edges=[]; into=collections.defaultdict(set)
root=Node(); root.suffix=()
leaf={}
def newstate(p,node):
    acc.append(p) if p not in acc[:2] else None
    i=acc.index(p) if p in acc[:2] else len(acc)-1
    node.state=i; leaf[i]=node; return i
def sift(ps,starts=None):
    cur=[(k,p,(starts[k] if starts else root)) for k,p in enumerate(ps)]; res=[None]*len(ps); fresh=[]
    while cur:
        o=out([p+n.suffix for _,p,n in cur if n.suffix is not None]); it=iter(o); nxt=[]
        for k,p,n in cur:
            if n.state is not None: res[k]=n.state; continue
            v=next(it)
            if v is None and n is root: res[k]=-1; continue
            c=n.kids.get(v)
            if c is None: c=n.kids[v]=Node(); fresh.append(newstate(p,c)); res[k]=c.state
            elif c.state is not None: res[k]=c.state
            else: nxt.append((k,p,c))
        cur=nxt
    return res,fresh
def cands(i,l):
    p=acc[i]
    c=set(words(l))
    if l.endswith(', ') or i<2: c|=set(ALLV)
    c|=EXTRA.get((verb(p),l),set())
    c-=(NEVER-(set(words(l))&(SKIPV-{'newline'}))) if i>=2 and p not in(('sql',),('run','{','sql')) else NEVER
    if p in(('sql',),('run','{','sql')): c&=set(VAL)
    return [w for w in sorted(c) if lexable(p+(w,))]
delta={}
def expand(todo):
    while todo:
        ls=out([acc[i] for i in todo]); q=[(i,w) for i,l in zip(todo,ls) for w in cands(i,l) if (i,w) not in delta]
        res,fresh=sift([acc[i]+(w,) for i,w in q])
        for (i,w),t in zip(q,res):
            if t>=0: delta[(i,w)]=t; into[t].add((i,w))
        todo=fresh
def run(toks):
    s=0;path=[0]
    k=0
    if toks[:2]==('run','{'): s=1;path=[0,None,1];k=2
    for t in toks[k:]:
        s=delta.get((s,t),-1)
        path.append(s)
        if s<0: break
    return path
succ=None
def walks(n,rnd):
    by=collections.defaultdict(list)
    for (i,w),t in delta.items(): by[i].append((w,t))
    res=[]
    keys=[i for i in range(len(acc))]
    for _ in range(n):
        s=rnd.choice(keys) if rnd.random()<.7 else rnd.choice([0,1]); toks=acc[s]
        for _ in range(rnd.randint(1,7)):
            e=[x for x in by[s] if lexable(toks+(x[0],))]
            if not e: break
            w,s=rnd.choice(sorted(e)); toks+=(w,)
        res.append((toks,s))
    return res
def split(toks):
    path=run(toks); n=len(toks); base=2 if toks[:2]==('run','{') else 0
    while path and path[-1] is not None and path[-1]<0: path.pop()
    if len(path)<=base: return False
    idx=list(range(base,len(path)))
    qs=[acc[path[i]]+toks[i:] for i in idx]
    o=out(qs)
    for a in range(len(idx)-1):
        if o[a]!=o[a+1]:
            i=idx[a]; old=path[i+1]; p=acc[path[i]]+(toks[i],); suf=toks[i+1:]
            if p==acc[old] or not suf: continue
            nd=leaf[old]; vo,vn=out([acc[old]+suf,p+suf])
            if vo==vn: continue
            a1=Node();a2=Node(); nd.suffix=suf; nd.state=None; nd.kids={vo:a1,vn:a2}
            a1.state=old; leaf[old]=a1; ns=newstate(p,a2)
            moved=sorted(into[old]); into[old]=set()
            res,fresh=sift([acc[x]+(w,) for x,w in moved],[nd]*len(moved))
            for e,t in zip(moved,res): delta[e]=t; into[t].add(e)
            expand([ns]+fresh); return True
    return False
def save(): pickle.dump((acc,delta,[cache[p] for p in acc]),open(WORK+'model.pkl','wb'))
if __name__=='__main__':
    t0=time.time()
    r,f=sift([acc[0],acc[1]]); expand([0,1]); clean=0
    def tidy(W):
        o=out(W); c=0; n=0
        for w in W:
            if cache[w] is None: continue
            first=True
            while True:
                p=run(w)
                if p[-1]>=0 and cache[w]==cache[acc[p[-1]]]: break
                if first: n+=1; first=False
                if not split(w): break
                c+=1
        return n,c
    pre=[]
    dq=[k for k,v in VAL.items() if v.startswith('"')][0]; num=[k for k,v in VAL.items() if v.isdigit()][0]
    for head in (('restore','archivelog','logseq',num,'thread',num),('restore','archivelog','logseq',num),('restore','archivelog','all'),('restore','archivelog','sequence',num,'thread',num)):
        for tail in ((),('controlfile','to',dq),('controlfile',),('spfile','to',dq),('controlfile','to',dq,'foreign'),('spfile','to',dq,'foreign'),('foreign',),('controlfile','foreign'),('spfile','foreign'),('controlfile','from',dq,'foreign')): pre.append(head+tail)
    print('seed',tidy(pre),flush=True)
    print(len(acc),flush=True)
    known=[w for w in cache if cache[w] is not None]
    print('replay',tidy(sorted(known,key=len)),len(acc),flush=True)
    rnd=random.Random(80)
    for rd in range(60):
        n,c=tidy([w for w,_ in walks(20000,rnd)]); print(rd,n,c,len(acc),nq,round(time.time()-t0),flush=True); save(); pickle.dump(cache,open(WORK+'cache.pkl','wb'))
        clean=clean+1 if not n else 0
        if clean>=5: break
    known=[w for w in cache if cache[w] is not None]; print('replay',tidy(sorted(known,key=len)),len(acc)); save(); print('END')
