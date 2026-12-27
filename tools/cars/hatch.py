import numpy as np
from geo import *
MAP=dict(Paint_Red='paint',Gap='black',Arch='black',Under='black',Seal='black',Plastic='black',Piano='trim',Wiper='black',Handle_Cup='black',Glass='glass',Frit='black',Chrome='rim',Exhaust='rim',Dark='black',Lens='lens',Lens_Smoke='smoke',Lamp_Black='black',Lamp_Wall='rim2',Lamp_RedDark='tail2',Lamp_Red='tail',LED_Red='tail',LED='head',Lamp_Amber='signal',Projector='head',Grille_Frame='trim',Mesh_Hex='black',Mirror='mirror',Mirror_Case='black',Trim='in1',Skin='in1',Carpet='in2',Headliner_Dark='in2',Seat='seat',Seat_Cloth='seat',Screens='dash',Screen_Edge='black',Caliper_Red='brake',Belt='black')
DROP=('Bolt','Cast','Chassis','Spring','Damper','Steel','Pad','Plate','Plate_Back','Speaker','Reflector','Belt_Red','Pedal')
def base():
    R=load('src/hatch.glb'); b=R['Body'][0]; b=b[~b.is_(*DROP)]; b=b[~(b.is_('Plastic')&((b.c[:,2]<-1.95)|(b.c[:,2]>2.09)))]; b=b[~(b.is_('Exhaust')&(b.c[:,2]>-1.75))]
    sw=R['Steering_Wheel'][0]; # Lenkrad ist gekippt
    a=2*np.arcsin(.1908089953765448); c,s=np.cos(a),np.sin(a); Q=np.array([[1,0,0],[0,c,-s],[0,s,c]]); t=R['Steering_Wheel'][1]; sw=M((sw.P-t)@Q.T+t,sw.N@Q.T,sw.mat,sw.comp)
    return cat(b,sw),wheel(*R['Wheel_FL'])
def comp(b,mat,lo,hi,tol=0.03):
    """Zusammenhängendes Stück mit diesen Grenzen."""
    k=b.is_(mat); 
    for c in np.unique(b.comp[k]):
        q=b.comp==c; p=b.P[q].reshape(-1,3)
        if np.abs(p.min(0)-lo).max()<tol and np.abs(p.max(0)-hi).max()<tol: return q
    raise SystemExit(f'fehlt {mat} {lo} {hi}')
def split(b):
    G={}; left=np.ones(len(b),bool)
    for s,S in ((1,'L'),(-1,'R')):
        X=lambda lo,hi:((lo[0],*lo[1:]),(hi[0],*hi[1:])) if s>0 else ((-hi[0],*lo[1:]),(-lo[0],*hi[1:]))
        F=comp(b,'Paint_Red',*X((.59,.25,-.24),(.88,1.38,.87))); K=comp(b,'Paint_Red',*X((.76,.25,-1.12),(.92,1.,-.23))); wf=comp(b,'Glass',*X((.61,.96,-.2),(.78,1.33,.61))); wr=comp(b,'Glass',*X((.6,.97,-1.08),(.78,1.35,-.27)))
        for nm,pa,gl in (('doorF',F,wf),('doorR',K,wr)): G[nm+S]=[pa,Mask(b[pa|gl],(2,1,0),s)]
        G['winF'+S]=[wf,None]; G['winR'+S]=[wr,None]
    hd=comp(b,'Paint_Red',(-.73,.73,.81),(.73,.93,1.89)); hg=comp(b,'Paint_Red',(-.65,.65,-2.06),(.65,1.41,-1.39)); gl=comp(b,'Glass',(-.53,1.03,-1.93),(.53,1.33,-1.63))
    G['hood']=[hd,Mask(b[hd],(0,2,1),1)]; G['hatch']=[hg|gl|comp(b,'Paint_Red',(-.54,1.28,-1.74),(.54,1.41,-1.35)),Mask(b[hg|gl],(0,1,2),-1)]
    return G
def build(b):
    # Verkleidungen fein teilen, damit sie dem Umriss folgen
    sh=b.is_('Gap','Skin','Seal','Piano','Trim','Frit','Lens_Smoke','Lamp_RedDark','LED_Red','Headliner_Dark','Carpet','Lamp_Black','Lamp_Wall','Arch'); b=cat(b[~sh],fine(b[sh],0.03)); G=split(b); used=np.zeros(len(b),bool); out={}; ce=b.c
    for n,(q,_) in G.items(): used|=q
    own=lambda q:~used&q; paint=b.is_('Paint_Red','Glass')
    for n,(q,mk) in G.items():
        if mk is None: out[n]=q; continue
        x=np.abs(ce[:,0])
        if n.startswith('door'): a=~paint&~b.is_('Seat_Cloth','Belt','Carpet','Headliner_Dark','Arch','Under')&mk.inside(ce,.17,-0.002,.03)&(~b.is_('Seat','Trim')|(x>.69))
        elif n=='hood': a=b.is_('Gap','Skin','Seal')&mk.inside(ce,.07,0.0,.03)
        else: a=~paint&~b.is_('Headliner_Dark','Carpet')&mk.inside(ce,.16,0.0,.08)&(ce[:,1]>.66); a|=~paint&(np.abs(x)<.2)&(ce[:,1]>1.3)&(ce[:,2]<-1.6)
        a=own(a); 
        if n.startswith('doorF'):
            s=1 if n[-1]=='L' else -1; hx=ce[:,0]*s; a|=own(b.is_('Piano','Mirror','Lamp_Amber')&(hx>.765)&(ce[:,1]>.9)&(ce[:,1]<1.07)&(ce[:,2]>.47)&(ce[:,2]<.65))
        if n.startswith('door'): # Griff
            s=1 if n[-1]=='L' else -1; z0,z1=(-.24,0) if n[4]=='F' else (-1.1,-.85); a|=own(b.is_('Paint_Red','Handle_Cup')&(ce[:,0]*s>.855)&(ce[:,1]>.79)&(ce[:,1]<.865)&(ce[:,2]>z0)&(ce[:,2]<z1))
        used|=a; out[n]=q|a
    out={n:b[q] for n,q in out.items()}; out['body']=b[~used]
    return out
def remap(m,MAP=MAP): return M(m.P,m.N,[MAP.get(x,x) for x in m.mat],m.comp)
def engine():
    """Motorabdeckung aus dem zweiten Modell."""
    c=load('src/cabrio.glb')['Body'][0]; e=c[c.is_('Engine_Cover','Engine_Alu','Hose','Reservoir','Fluid_Cap')]; return M(e.P,e.N,[dict(Engine_Cover='trim',Engine_Alu='rim2',Hose='black',Reservoir='black',Fluid_Cap='rim2')[x] for x in e.mat],e.comp)
CREDIT='"Hot Hatchback" and "Modern Luxury Convertible" by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0, modified'
if __name__=='__main__':
    b,w=base(); o=build(b); e=engine(); e.P=e.P*[1,1,.8]+[0,.075,.12]; o['body']=cat(o['body'],e)
    piv=dict(hood=(0,.925,.82),hatch=(0,1.40,-1.42),wheel=(0,0,0))
    for s,S in ((1,'L'),(-1,'R')): piv.update({'doorF'+S:(s*.845,.6,.79),'winF'+S:(s*.845,.6,.79),'doorR'+S:(s*.87,.6,-.245),'winR'+S:(s*.87,.6,-.245)})
    P={n:(remap(m),np.array(piv.get(n,(0,0,0)),float)) for n,m in o.items()}; P['wheel']=(w,np.zeros(3)); save('hatch0.glb',P,None,CREDIT)
