"""Numbers of the transcription against the second reader's list."""
import re,difflib,sys
from pathlib import Path
S=Path('/private/tmp/claude-501/s/115084668286/scratchpad'); D=str.maketrans('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹٫','01234567890123456789.')
N=re.compile(r'\d+(?:[.,]\d+)?')
tot=[0,0]
for f in sorted((S/'nums').glob('*.txt')):
    if len(sys.argv)>1 and f.stem not in sys.argv[1:]: continue
    if not (S/'read'/f.name).exists(): print('NOT READ',f.stem); continue
    body=(S/'read'/f.name).read_text().translate(D).split('\n',1)[1]
    body=re.sub(r'\bسم\s*[3³](?!\d)','سم',body)
    body=re.sub(r'(\d+)/(\d+)/(\d{4}|\d+)',lambda m:(' '.join(m.groups()[::-1]) if len(m[1])==4 else m[0].replace('/',' ')),body)
    a=[];ctx=[]
    for m in N.finditer(body):
        a.append(m[0].replace(',','.')); ctx.append(' '.join(body[max(0,m.start()-30):m.end()+22].split()))
    b=[];bc=[]
    for l in f.read_text().translate(D).split('\n'):
        l=l.strip()
        if not l: continue
        m=re.match(r'(\?|\d+(?:[.,]\d+)?)\s*(.*)',l); b.append(m[1].replace(',','.') if m else '!'); bc.append(l)
    sm=difflib.SequenceMatcher(None,a,b,autojunk=False); out=[]
    for op,i,j,k,l in sm.get_opcodes():
        if op=='equal' or sorted(a[i:j])==sorted(b[k:l]): continue
        out.append((ctx[i:j],bc[k:l]))
    tot[0]+=len(a); tot[1]+=len(out)
    print('##',f.stem,len(a),len(b),'differences',len(out))
    for x in out: print('   READ',x[0],'\n   SECOND',x[1])
print(tot)
