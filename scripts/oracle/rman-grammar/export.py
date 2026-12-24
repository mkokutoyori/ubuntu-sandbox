import collections,os,pickle,sys
HERE=os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0,HERE)
import learn as L
acc,delta,lab=pickle.load(open(L.WORK+'model.pkl','rb'))
find=lambda *t:next(i for i in range(len(acc)) if acc[i]==t or ' '.join(acc[i])==' '.join(t))
C=[i for i in range(len(acc)) if lab[i]=='identifier']; F=[i for i in range(len(acc)) if lab[i]=='for, ;']
assert len(C)==1 and len(F)==1
acc.append(('identifier-word',)); lab.append('double-quoted-string, single-quoted-string'); n=len(acc)-1
delta[(C[0],'the word identifier')]=n
for w in ('double-quoted-string','single-quoted-string'): delta[(n,w)]=F[0]
D='0123456789abcdefghijklmnopqrstuvwxyz'
def b(n):
    r=''
    while True:
        r=D[n%36]+r; n//=36
        if n==0: return r
rows={}
for (i,w),t in delta.items():
    if w!='until time': rows.setdefault(i,[]).append((w,t))
live=[0,1];seen={0,1}
for i in live:
    for w,t in sorted(rows.get(i,[])):
        if t not in seen: seen.add(t);live.append(t)
new={o:n for n,o in enumerate(live)}
cnt=collections.Counter()
for i in live:
    for w,_ in rows.get(i,[]): cnt[w]+=1
lists=[]; lix={}
for i in live:
    if lab[i] not in lix: lix[lab[i]]=len(lists); lists.append(lab[i])
for l in lists:
    for w in l.split(', '): cnt[w]+=1
T=[w for w,_ in sorted(cnt.items(),key=lambda x:(-x[1],x[0]))]; tix={w:n for n,w in enumerate(T)}
rix={};R=[];ST=[]
for i in live:
    r=' '.join(b(tix[w])+' '+b(new[t]) for w,t in sorted(rows.get(i,[]),key=lambda x:tix[x[0]]))
    if r not in rix: rix[r]=len(R);R.append(r)
    ST.append(b(lix[lab[i]])+' '+b(rix[r]))
kw=sorted(w for w in L.KW|{'channel'} if w.isidentifier())
ph={}
for p in L.PH: ph[' '.join(p)]=' '.join(p)
for n,sp in L.SPELL.items(): ph[sp]=n
ph.update({x:x for x in ['associate statistics','disassociate statistics','explain plan','flashback table','set constraint','set role','set transaction']})
q=lambda s:"'"+s.replace("\\","\\\\").replace("'","\\'")+"'"
def chunk(name,s):
    parts=[s[i:i+180] for i in range(0,len(s),180)]
    return 'export const '+name+' = [\n'+''.join('  '+q(x)+',\n' for x in parts)+"].join('');\n"
o=chunk('RMAN_KEYWORDS',' '.join(kw))+'\nexport const RMAN_PHRASES: Readonly<Record<string, string>> = {\n'+''.join('  %s: %s,\n'%(q(k),q(v)) for k,v in sorted(ph.items()))+'};\n\nexport const RMAN_GRAMMAR_ROOTS = { prompt: %d, block: %d } as const;\n\n'%(new[0],new[1])
o+=chunk('RMAN_GRAMMAR_TERMINALS','|'.join(T))+'\n'+chunk('RMAN_GRAMMAR_LISTS','|'.join(' '.join(b(tix[w]) for w in l.split(', ')) for l in lists))+'\n'+chunk('RMAN_GRAMMAR_ROWS','|'.join(R))+'\n'+chunk('RMAN_GRAMMAR_STATES','|'.join(ST))
open(os.path.join(HERE,'../../..','src/terminal/subshells/rman/grammar/rmanGrammarTable.ts'),'w').write(o)
print(len(live),len(lists),len(R),len(o),[w for w in T if '|' in w])
