import numpy as np, sys, json
from geo import *
import hatch as H
from hatch import base,comp,split,build,remap,engine,CREDIT
def zmap(kn): 
    a=np.array(sorted(kn)); 
    def f(z): return np.where(z<a[0,0],a[0,1]+(z-a[0,0]),np.where(z>a[-1,0],a[-1,1]+(z-a[-1,0]),np.interp(z,a[:,0],a[:,1])))
    return f
def warp(o,piv,f,sx,sy):
    def g(p): return np.stack([p[...,0]*sx,p[...,1]*sy,f(p[...,2])],-1)
    for m in o.values(): m.P=g(m.P)
    return {k:g(np.array(v,float)) for k,v in piv.items()}
def pivots(): 
    piv=dict(hood=(0,.925,.82),hatch=(0,1.40,-1.42))
    for s,S in ((1,'L'),(-1,'R')): piv.update({'doorF'+S:(s*.845,.6,.79),'winF'+S:(s*.845,.6,.79),'doorR'+S:(s*.87,.6,-.245),'winR'+S:(s*.87,.6,-.245)})
    return piv
def report(o,n):
    p=np.concatenate([m.P[m.is_('Paint_Red','paint')].reshape(-1,3) for m in o.values()]); a=np.concatenate([m.P.reshape(-1,3) for m in o.values()]); print(n,'Länge %.3f Breite %.3f Höhe Blech %.3f Gesamt %s'%(np.ptp(a[:,2]),2*np.abs(p[:,0]).max(),p[:,1].max(),np.ptp(a,0).round(2)))
def compact():
    b,w=base(); b=b[~b.is_('Belt')]; o=build(b); e=engine(); e.P=e.P*[1,1,.8]+[0,.075,.12]; o['body']=cat(o['body'],e); piv=pivots()
    f=zmap([(-2.06,-2.183),(-1.68,-1.7405),(-.88,-.9405),(.92,.9405),(1.72,1.7405),(2.11,2.215)]); piv=warp(o,piv,f,1.799/1.86,.988); report(o,'Kompakt')
    P={n:(remap(m),piv.get(n,np.zeros(3))) for n,m in o.items()}; P['wheel']=(w,np.zeros(3)); save('hatch0.glb',P,None,CREDIT)
BY=.957
def grid(X,mat,flip=False,cid=-1):
    """Fläche aus Punktgitter (r,c,3), mat: Text oder Feld (r-1,c-1)."""
    du=np.gradient(X,axis=0); dv=np.gradient(X,axis=1); N=np.cross(du,dv); N/=np.maximum(np.linalg.norm(N,axis=2,keepdims=True),1e-9); N=N*(-1 if flip else 1); r,c=X.shape[:2]; P=[];Q=[];K=[]
    for i in range(r-1):
        for j in range(c-1):
            k=mat if isinstance(mat,str) else mat[i,j]
            if not k: continue
            for t in (((i,j),(i+1,j),(i+1,j+1)),((i,j),(i+1,j+1),(i,j+1))): P.append([X[a] for a in t]); Q.append([N[a] for a in t]); K.append(k)
    return M(np.array(P),np.array(Q),K,np.full(len(P),cid))
def cabrio():
    b,w=base(); b=b[~b.is_('Belt','Headliner_Dark','Mirror_Case')]; G=split(b); P0=b.P.copy()
    fl=comp(b,'Paint_Red',(.52,.25,-1.97),(.92,1.42,.8)); fr=comp(b,'Paint_Red',(-.92,.25,-1.97),(-.52,1.42,.8)); roof=comp(b,'Paint_Red',(-.55,1.33,-1.43),(.55,1.48,.05)); gate=G['hatch'][0]; ce=b.c
    allp=b.is_('Paint_Red'); keepglass=G['winFL'][0]|G['winFR'][0]; quart=G['winRL'][0]|G['winRR'][0]; scr=b.is_('Glass','Frit')&(ce[:,2]>-.12)&~keepglass; hi=ce[:,1]>BY
    # was oben bleibt: Frontscheibe, A-Säule, Querholm, Seitenscheiben, Spiegel, Sitze, Lenkrad
    up=scr|keepglass|b.is_('Seat','Seat_Cloth','Wiper','Mirror','Lamp_Amber','Screens','Screen_Edge')|((b.is_('Chrome','Trim','Plastic'))&(np.abs(ce[:,0])<.6)&(ce[:,2]>-1.5))|(b.is_('Piano')&(np.abs(ce[:,0])>.77)&(ce[:,2]>.47)&(ce[:,1]<1.06))
    pil=(fl|fr|roof); sky=b.is_('Skin')&(ce[:,2]>-.2)&(np.abs(ce[:,0])<.72)&(ce[:,1]>.93)
    up&=~(b.is_('Seat')&(np.abs(ce[:,0])>.58)&hi); a=clip(b[up&scr],(0,0,1),-.078)[0]; a=cat(a,b[up&~scr]); rest=b[~up&~quart&~roof&~(b.is_('Glass','Frit')&(ce[:,2]<-1))]; low=clip(rest,(0,1,0),BY)[1]
    pp=clip(b[pil],(0,1,0),BY)[0]; pp=clip(pp,(0,0,1),-.075)[0]; sk=clip(clip(b[sky],(0,1,0),BY)[0],(0,0,1),-.075)[0]
    # Türen: vordere verlängern, hintere wird zum festen Seitenteil
    U=Mask(b[G['doorFL'][0]|G['doorRL'][0]|fl],(2,1,0),1); E=.225
    def xs(p): return U.look(np.c_[np.abs(p[:,0]),p[:,1:]])[1]+np.abs(p[:,0])
    def stretch(m):
        p=m.P.reshape(-1,3).copy(); t=np.clip((.35-p[:,2])/(.35+.235),0,None); q=p.copy(); q[:,2]=p[:,2]-E*np.where(p[:,2]>-.24,t,1)
        lo=p[:,1]<BY+.002; d=np.where(lo,xs(q)-xs(p),0); d=np.clip(d,-.05,.05); q[:,0]+=np.sign(p[:,0])*d; m.P=q.reshape(-1,3,3); return m
    dc=[np.unique(b.comp[G['doorF'+S][0]])[0] for S in 'LR']; rc=[np.unique(b.comp[G['doorR'+S][0]])[0] for S in 'LR']; gc=np.unique(b.comp[keepglass])
    cl=low.c; hF=low.is_('Paint_Red','Handle_Cup')&(np.abs(cl[:,0])>.855)&(cl[:,1]>.79)&(cl[:,1]<.865)&(cl[:,2]<0)&(cl[:,2]>-.24)&~np.isin(low.comp,dc+rc); hR=low.is_('Paint_Red','Handle_Cup')&(np.abs(cl[:,0])>.855)&(cl[:,1]>.79)&(cl[:,1]<.875)&(cl[:,2]<-.85)&(cl[:,2]>-1.1)&~np.isin(low.comp,dc+rc+list(np.unique(b.comp[fl|fr])))
    dF=np.isin(low.comp,dc); dR=np.isin(low.comp,rc); door=stretch(low[dF|hF]); quarter=clip(low[dR],(0,0,1),-.235-E-.005)[1]; low=low[~(dF|dR|hF|hR)]
    ag=np.isin(a.comp,gc); gl=stretch(a[ag]); a=a[~ag]
    # Fuge zwischen Seitenteil und Kotflügel schließen
    fe=np.isin(low.comp,np.unique(b.comp[fl|fr])); from scipy.spatial import cKDTree
    A=quarter.P.reshape(-1,3); B=low.P[fe].reshape(-1,3); d,i=cKDTree(B).query(A,distance_upper_bound=.013); ok=np.isfinite(d)&(A[:,2]<-.62); A2=A.copy(); A2[ok]=B[i[ok]]; quarter.P=A2.reshape(-1,3,3)
    # Kontur auf Höhe der Schulter
    sh=cat(low[low.is_('Paint_Red')],quarter,door); e=sh.P.reshape(-1,3); e=e[(np.abs(e[:,1]-BY)<.002)&(e[:,0]>0)]; zs=np.arange(-2.1,.7,.02); xe=np.array([e[np.abs(e[:,2]-z)<.03,0].max() if (np.abs(e[:,2]-z)<.03).any() else np.nan for z in zs]); g=~np.isnan(xe); xe=np.interp(zs,zs[g],xe[g]); from scipy.ndimage import gaussian_filter1d as gf; xe=gf(xe,2); XE=lambda z:np.interp(z,zs,xe)
    r=e[e[:,2]<-1.5]; print('Schulter',[(round(z,2),round(float(XE(z)),3)) for z in (-1.9,-1.7,-1.5,-1.2,-.9,-.5,0,.4,.6)],'Heckkante',r[:,2].min().round(3)); xb=np.linspace(0,.74,20); bk=[]
    al=sh.P.reshape(-1,3); al=al[(np.abs(al[:,1]-BY)<.002)]
    for x in xb: k=np.abs(np.abs(al[:,0])-x)<.04; bk.append(al[k,2].min() if k.any() else np.nan)
    bk=np.array(bk); print('Heck',bk.round(3)); gd=~np.isnan(bk); ZB=lambda x:np.interp(np.abs(x),xb[gd],bk[gd])
    def deck(z0,z1,n,mat,cid):
        v=np.sin(np.linspace(-1,1,41)*np.pi/2); t=np.linspace(0,1,n); X=np.zeros((n,41,3))
        for i,ti in enumerate(t):
            for j,vj in enumerate(v):
                x=vj*XE(z0); 
                for _ in range(4): zz=ZB(x)+.0 if z1 is None else z1; z=z0+ti*(zz-z0); x=vj*XE(z)
                ed=XE(z)-abs(x); rr=max(z-ZB(x),0) if z1 is None else 9; y=BY+(.034+.03*(1-(x/XE(z))**2))*(1-np.exp(-ed/.09))*(1-np.exp(-rr/.10)); X[i,j]=(x,y,z)
        return grid(X,mat,True,cid)
    Z0,Z1=-1.02,-1.44; cover=deck(Z0,Z1+.004,14,'Paint_Red',-5); lid=deck(Z1-.004,None,26,'Paint_Red',-6)
    # Abschluss der Schulter innen
    def cap(s,za,zb,n,mat='Seal'):
        X=np.zeros((n,4,3))
        for i,z in enumerate(np.linspace(za,zb,n)):
            o=XE(z); 
            for j,(dx,dy) in enumerate(((0,0),(-.018,.010),(-.075,.008),(-.10,-.05))): X[i,j]=(s*(o+dx),BY+dy,z)
        return grid(X,mat,s<0,-7)
    ZD=-.235-E
    caps=[cap(s,ZD-.004,Z0,16) for s in (1,-1)]; dcap={s:cap(s,.60,ZD,26) for s in (1,-1)}
    back=[]; X=np.array([[(x,y,Z0+.0) for x in np.linspace(-.68,.68,3)] for y in (.5,BY+.045)]); back=grid(X,'Skin',False,-8)
    # Verdeck
    zk=[-.06,-.3,-.62,-.95,-1.15,-1.32,-1.46]; yk=[1.405,1.425,1.415,1.36,1.27,1.13,1.0]; xk=[.545,.575,.585,.585,.60,.63,.66]; ck=[1.36,1.35,1.335,1.29,1.21,1.085,.985]
    from scipy.interpolate import PchipInterpolator as PC
    fy,fx,fc=[PC(zk[::-1],q[::-1]) for q in (yk,xk,ck)]; C=30
    def section(z):
        yt,xc,yc=float(fy(z)),float(fx(z)),float(fc(z)); xb=XE(z)-.035; yb=BY+.012; t=np.linspace(0,1,22)[:,None]; p0,p1,p2,p3=map(np.array,((0,yt),(xc*.62,yt),(xc*.93,yt-(yt-yc)*.25),(xc,yc))); top=(1-t)**3*p0+3*(1-t)**2*t*p1+3*(1-t)*t*t*p2+t**3*p3
        u=np.linspace(0,1,C-21)[1:,None]; e=np.array((xb,yb)); bul=np.array((.022,.012))*4*u*(1-u); side=p3*(1-u)+e*u+bul; h=np.r_[top,side]; return np.r_[np.c_[-h[::-1][:-1,0],h[::-1][:-1,1]],h]
    def cloth(za,zb,n,cid,win=False,skirt=None):
        Z=np.linspace(za,zb,n); X=np.array([[(x,y,z) for x,y in section(z)] for z in Z]); c=X.shape[1]; k=np.full((n-1,c-1),'fabric',object); mid=(c-1)/2; J=np.abs(np.arange(c-1)+.5-mid); zc=(Z[1:]+Z[:-1])/2
        low=J>21; k[np.ix_((zc>skirt) if skirt is not None else np.ones(n-1,bool),low)]=None
        if win:
            R=(zc<-1.075)&(zc>-1.345); k[np.ix_(R,J<16)]='Frit'; R=(zc<-1.095)&(zc>-1.325); k[np.ix_(R,J<14.6)]='Glass'
        return grid(X,k,True,cid)
    ZS=-.62; ZC=-.93; top1=cloth(-.055,ZS,20,-10,skirt=-9); top2=cloth(ZS,-1.46,44,-11,True,ZC)
    # hintere Seitenscheibe folgt der Türscheibe
    q=b[quart]; q=stretch(cat(q)); 
    def side(s):
        zz=np.linspace(ZD-.012+.0,ZC+.004,14); X=np.zeros((14,8,3))
        for i,z in enumerate(zz):
            xc,yc=float(fx(z)),float(fc(z)); xb=XE(z)-.035
            for j,u in enumerate(np.linspace(0,1,8)): X[i,j]=(s*(xc*(1-u)+xb*u+.022*4*u*(1-u)-.004),yc*(1-u)+(BY)*u+.012*4*u*(1-u),z)
        return grid(X,'Glass',s<0,-12)
    def front(s):
        zz=np.linspace(.56,ZD-.004,30); X=np.zeros((30,10,3)); g0=gl[(gl.P[:,0,0]*s>0)]; gp=g0.P.reshape(-1,3)
        for i,z in enumerate(zz):
            k=np.abs(gp[:,2]-z)<.03; yt=gp[k,1].max() if k.any() else 1.34
            if z<-.02: yt=float(fc(z))-.004; xt=float(fx(z))
            else: w=gp[k]; xt=np.abs(w[w[:,1].argmax(),0])
            xb=XE(z)-.035
            for j,u in enumerate(np.linspace(0,1,10)): X[i,j]=(s*(xt*(1-u)+xb*u+.022*4*u*(1-u)-.003),yt*(1-u)+(BY-.0)*u+.012*4*u*(1-u),z)
        for j in range(10): X[:,j,0]=s*gf(np.abs(X[:,j,0]),1.6,mode='nearest'); X[:,j,1]=gf(X[:,j,1],1.6,mode='nearest')
        return grid(X,'Glass',s<0,-13)
    # Einzelteile zuordnen
    n=cat(low,a,pp,door,quarter,cover*1 if False else cover,*caps,back); shm=n.is_('Gap','Skin','Seal','Piano','Trim','Lens_Smoke','Lamp_RedDark','LED_Red','Carpet','Lamp_Black','Lamp_Wall','Arch'); n=cat(n[~shm],fine(n[shm],.03)); c=n.c; used=np.zeros(len(n),bool); out={}
    for s,S,k in ((1,'L',0),(-1,'R',1)):
        q=(n.comp==dc[k])&n.is_('Paint_Red'); mk=Mask(n[q],(2,1,0),s); a2=~n.is_('Paint_Red','Glass','Seat_Cloth','Carpet','Arch','Under')&mk.inside(c,.17,-.002,.03)&(~n.is_('Seat','Trim')|(np.abs(c[:,0])>.69)); a2|=n.is_('Piano','Mirror','Lamp_Amber')&(c[:,0]*s>.765)&(c[:,1]>.9)&(c[:,1]<1.07)&(c[:,2]>.47)&(c[:,2]<.65); a2|=n.is_('Paint_Red','Handle_Cup')&(c[:,0]*s>.855)&(c[:,1]>.79)&(c[:,1]<.865)&(c[:,2]>-.24-E)&(c[:,2]<0-.05)&~np.isin(n.comp,rc)&~np.isin(n.comp,np.unique(b.comp[fl|fr])); q=(q|a2)&~used; used|=q; out['doorF'+S]=cat(n[q],dcap[s]); out['winF'+S]=front(s); out['winR'+S]=side(s)
    hc=np.unique(b.comp[G['hood'][0]])[0]; q=n.comp==hc; mk=Mask(n[q],(0,2,1),1); q|=n.is_('Gap','Skin','Seal')&mk.inside(c,.07,0,.03)&~used; used|=q; out['hood']=n[q]
    gcomp=np.unique(b.comp[gate]); q=np.isin(n.comp,gcomp)&n.is_('Paint_Red')&~used; mk=Mask(n[q],(0,1,2),-1); q|=~n.is_('Paint_Red','Glass','Carpet')&mk.inside(c,.16,0,.08)&(c[:,1]>.66)&~used; used|=q; out['hatch']=cat(n[q],lid,M(lid.P-[0,.012,0],-lid.N,['Skin']*len(lid),lid.comp))
    q=(n.comp==-5)&~used; used|=q; out['cover']=n[q]; out['top1']=top1; out['top2']=top2; bd=n[~used]; gap=bd.is_('Gap','Skin')&(bd.c[:,1]>.80)&(bd.c[:,2]<Z0)&(np.abs(bd.c[:,0])<.70); bd=bd[~gap]
    # Rücksitze etwas niedriger
    for m in (bd,): 
        p=m.P.reshape(-1,3); k=(m.is_('Seat','Seat_Cloth','Chrome').repeat(3))&(p[:,2]<-.5)&(np.abs(p[:,0])<.7)&(p[:,1]>.9); p[k,1]=.9+(p[k,1]-.9)*.7; p[k,2]+=.03; m.P=p.reshape(-1,3,3)
    e=engine(); e.P=e.P*[1,1,.8]+[0,.075,.12]; out['body']=cat(bd,e)
    piv=pivots(); piv.update(hatch=(0,.985,Z1-.006),cover=(0,.985,Z1),top1=(0,1.40,ZS),top2=(0,.97,-1.12)); piv['winRL']=piv['winRR']=(0,0,0)
    f=zmap([(-2.06,-2.250),(-1.68,-1.745),(-.88,-.945),(-.3,-.40),(.80,.775),(.92,.945),(1.72,1.745),(2.11,2.204)]); piv=warp(out,piv,f,1.774/1.84,.99); report(out,'Cabrio')
    MP={**H.MAP}; out['body'].mat[out['body'].is_('Caliper_Red')&(out['body'].c[:,2]>1.75)]='Grille_Frame'; P={k:(remap(m),piv.get(k,np.zeros(3))) for k,m in out.items()}
    cw=wheel(*load('src/cabrio.glb')['Wheel_FL']); cw.P=cw.P*[.93,.325/.367,.325/.367]; P['wheel']=(cw,np.zeros(3)); save('cabrio0.glb',P,None,CREDIT)
if __name__=='__main__':
    for k in sys.argv[1:]: {'hatch':compact,'cabrio':cabrio}[k]()
