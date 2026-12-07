import sys
lang=sys.argv[1]
if lang=='pt':
    eyebrow='MÃO NA MASSA · LAB'; title='Do formulário ao rollback'
    steps=[('Formulário','Backstage'),('Repositórios','GitHub'),('Build e scan','Jenkins'),('Deploy','Minikube'),('Rollback','pelo portal')]
else:
    eyebrow='HANDS-ON LAB'; title='From form to rollback'
    steps=[('Form','Backstage'),('Repositories','GitHub'),('Build & scan','Jenkins'),('Deploy','Minikube'),('Rollback','via portal')]
cards=''
pos=[(60,250),(440,250),(820,250),(250,540),(630,540)]
for i,((a,b),(x,y)) in enumerate(zip(steps,pos)):
    last = i==4
    cards+=f'<div class="c{" last" if last else ""}" style="left:{x}px;top:{y}px"><span class="n">{i+1}</span><div class="a">{a}</div><div class="b">{b}</div></div>'
arrows=''.join(f'<div class="ar" style="left:{x}px;top:{y}px">→</div>' for x,y in [(385,315),(765,315),(575,605)])
arrows+='<svg class="bend" width="1200" height="800"><path d="M970,450 V495 H400 V530" stroke="#2ec4b6" stroke-width="5" fill="none"/><path d="M388,522 L400,542 L412,522 z" fill="#2ec4b6"/></svg>'
html=f'''<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{{margin:0;padding:0;box-sizing:border-box}}
body{{width:1200px;height:800px;background:#0f1a2c;font-family:Inter,sans-serif;position:relative;overflow:hidden}}
.e{{position:absolute;left:60px;top:58px;font-size:26px;letter-spacing:5px;color:#2ec4b6;font-weight:600}}
.t{{position:absolute;left:58px;top:100px;font-family:'Inter Display',Inter;font-size:74px;font-weight:500;color:#fff;letter-spacing:-1px}}
.c{{position:absolute;width:320px;height:190px;background:#1a2537;border:2px solid #3e4a5e;border-radius:18px;padding:26px 28px}}
.c.last{{border-color:#f29e4c}}
.n{{display:inline-block;width:44px;height:44px;border-radius:22px;background:#2ec4b6;color:#0f1a2c;font-weight:700;font-size:26px;text-align:center;line-height:44px}}
.last .n{{background:#f29e4c}}
.a{{font-size:44px;color:#fff;font-weight:600;margin-top:14px;white-space:nowrap}}
.b{{font-size:30px;color:#b6bec9;margin-top:4px;font-family:'JetBrains Mono',monospace}}
.ar{{position:absolute;font-size:52px;color:#2ec4b6;font-weight:700}}
.bend{{position:absolute;left:0;top:0}}
</style></head><body><div class="e">{eyebrow}</div><div class="t">{title}</div>{arrows}{cards}</body></html>'''
open(f'{lang}.html','w').write(html)
