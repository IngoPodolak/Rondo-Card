import json,struct,numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components as cc
from scipy import ndimage as nd
class M:
    """Dreiecke als Suppe: P (n,3,3), N (n,3,3), mat (n,), comp (n,)"""
    def __init__(s,P,N,mat,comp=None): s.P,s.N,s.mat=P,N,np.asarray(mat,object); s.comp=np.zeros(len(P),int) if comp is None else comp
    def __getitem__(s,k): return M(s.P[k],s.N[k],s.mat[k],s.comp[k])
    def __len__(s): return len(s.P)
    @property
    def c(s): return s.P.mean(1)
    def is_(s,*n): return np.isin(s.mat.astype(str),n)
def cat(*l): l=[x for x in l if len(x)]; return M(np.concatenate([x.P for x in l]),np.concatenate([x.N for x in l]),np.concatenate([x.mat for x in l]),np.concatenate([x.comp for x in l]))
def load(f):
    d=open(f,'rb').read(); n=struct.unpack('<I',d[12:16])[0]; g=json.loads(d[20:20+n]); B=d[28+n:]
    def acc(i):
        a=g['accessors'][i]; v=g['bufferViews'][a['bufferView']]; t={5126:'f4',5123:'u2',5125:'u4',5121:'u1',5120:'i1',5122:'i2'}[a['componentType']]; c={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}[a['type']]; w=c*int(t[1])
        o=v.get('byteOffset',0)+a.get('byteOffset',0); st=v.get('byteStride') or w
        r=np.ascontiguousarray(np.lib.stride_tricks.as_strided(np.frombuffer(B,np.uint8,offset=o),(a['count'],w),(st,1))).view('<'+t).reshape(a['count'],c)
        return r/np.iinfo(t).max if a.get('normalized') else r
    out={}; cn=[1]
    def walk(i,p):
        x=g['nodes'][i]; t=p+np.array(x.get('translation',[0,0,0])); q=[]
        if 'mesh' in x:
            for pr in g['meshes'][x['mesh']]['primitives']:
                P=acc(pr['attributes']['POSITION']).astype(float); N=acc(pr['attributes']['NORMAL']).astype(float); I=acc(pr['indices']).ravel().reshape(-1,3).astype(int)
                u,inv=np.unique(np.round(P,4),axis=0,return_inverse=True); J=inv.ravel()[I]; e=np.r_[J[:,[0,1]],J[:,[1,2]]]; k,l=cc(coo_matrix((np.ones(len(e)),(e[:,0],e[:,1])),(len(u),len(u))),False)
                q.append(M(P[I]+t,N[I],[g['materials'][pr['material']]['name']]*len(I),l[J[:,0]]+cn[0])); cn[0]+=k
            out[x['name']]=(cat(*q),t)
        for c in x.get('children',[]): walk(c,t)
    for i in g['scenes'][0]['nodes']: walk(i,np.zeros(3))
    return out
def clip(m,n,d):
    """Schneidet an der Ebene n·p=d. Gibt (vorn, hinten)."""
    n=np.array(n,float); s=m.P@n-d; f=(s>=-1e-9).all(1); b=(s<=1e-9).all(1)&~f; x=~f&~b; res=[[m[f]],[m[b]]]
    if x.any():
        k=m[x]; S=s[x]
        for side,sg in ((0,1),(1,-1)):
            T=S*sg; A=[];NN=[];src=[]
            for i in range(len(k)):
                p=[];q=[]
                for a in range(3):
                    b2=(a+1)%3
                    if T[i,a]>=0: p.append(k.P[i,a]); q.append(k.N[i,a])
                    if (T[i,a]>=0)!=(T[i,b2]>=0): t=T[i,a]/(T[i,a]-T[i,b2]); p.append(k.P[i,a]+t*(k.P[i,b2]-k.P[i,a])); q.append(k.N[i,a]+t*(k.N[i,b2]-k.N[i,a]))
                for j in range(1,len(p)-1): A.append([p[0],p[j],p[j+1]]); NN.append([q[0],q[j],q[j+1]]); src.append(i)
            if A: res[side].append(M(np.array(A),np.array(NN),k.mat[src],k.comp[src]))
    e=m[np.zeros(len(m),bool)]; return tuple(cat(*r) if any(len(z) for z in r) else e for r in res)
def fine(m,L):
    """Teilt lange Kanten, bis alle kürzer als L sind."""
    for _ in range(12):
        E=np.linalg.norm(m.P-np.roll(m.P,-1,1),axis=2); a=E.argmax(1); big=E.max(1)>L
        if not big.any(): break
        k=m[big]; a=a[big]; r=np.arange(len(k)); b=(a+1)%3; c=(a+2)%3; mp=(k.P[r,a]+k.P[r,b])/2; mn=(k.N[r,a]+k.N[r,b])/2
        m=cat(m[~big],M(np.stack([k.P[r,a],mp,k.P[r,c]],1),np.stack([k.N[r,a],mn,k.N[r,c]],1),k.mat,k.comp),M(np.stack([mp,k.P[r,b],k.P[r,c]],1),np.stack([mn,k.N[r,b],k.N[r,c]],1),k.mat,k.comp))
    return m
class Mask:
    """Umriss eines Blechs mit Tiefe. ax=(u,v,Tiefe), sg: außen ist +/-."""
    G=0.004
    def __init__(s,m,ax,sg,close=6):
        s.ax,s.sg=ax,sg; f=fine(m,0.012); p=np.concatenate([f.P.reshape(-1,3),f.c]); s.o=p.min(0)-0.05; uv=((p[:,ax[:2]]-s.o[list(ax[:2])])/s.G).astype(int); sh=uv.max(0)+14; D=np.full(sh,-9.); np.maximum.at(D,(uv[:,0],uv[:,1]),p[:,ax[2]]*sg)
        k=D>-9; q=nd.binary_fill_holes(nd.binary_closing(k,iterations=close)); ix=nd.distance_transform_edt(~k,return_distances=False,return_indices=True); s.D=D[tuple(ix)]; s.k=q; s.dt=nd.distance_transform_edt(q)*s.G-nd.distance_transform_edt(~q)*s.G
    def look(s,p):
        uv=np.floor((p[:,s.ax[:2]]-s.o[list(s.ax[:2])])/s.G).astype(int); ok=((uv>=0)&(uv<np.array(s.k.shape))).all(1); uv=np.clip(uv,0,np.array(s.k.shape)-1); return np.where(ok,s.dt[uv[:,0],uv[:,1]],-9),s.D[uv[:,0],uv[:,1]]-p[:,s.ax[2]]*s.sg
    def inside(s,p,depth,shrink=0.0,front=0.05): e,d=s.look(p); return (e>shrink)&(d<depth)&(d>-front)
def save(f,parts,order,credit):
    """parts: Name -> (M, Drehpunkt)"""
    B=bytearray(); g=dict(asset=dict(version='2.0',copyright=credit),scene=0,scenes=[dict(nodes=[])],nodes=[],meshes=[],materials=[],accessors=[],bufferViews=[]); mi={}
    def acc(a,t,ty,tgt):
        while len(B)%4: B.append(0)
        o=len(B); B.extend(a.tobytes()); g['bufferViews'].append(dict(buffer=0,byteOffset=o,byteLength=a.nbytes,target=tgt)); x=dict(bufferView=len(g['bufferViews'])-1,componentType=t,count=len(a),type=ty)
        if ty=='VEC3': x.update(min=a.min(0).tolist(),max=a.max(0).tolist())
        g['accessors'].append(x); return len(g['accessors'])-1
    for name,(m,pv) in parts.items():
        pr=[]
        for k in sorted(set(m.mat.astype(str))):
            q=m[m.is_(k)]; V=np.c_[(q.P-pv).reshape(-1,3),q.N.reshape(-1,3)]; u,ix,inv=np.unique(np.round(V,4),axis=0,return_index=True,return_inverse=True); P=V[ix,:3].astype('<f4'); N=V[ix,3:]; N=(N/np.maximum(np.linalg.norm(N,axis=1,keepdims=True),1e-9)).astype('<f4'); I=inv.ravel().reshape(-1,3); I=I[(I[:,0]!=I[:,1])&(I[:,1]!=I[:,2])&(I[:,0]!=I[:,2])]
            if not len(I): continue
            if k not in mi: mi[k]=len(g['materials']); g['materials'].append(dict(name='m_'+k,doubleSided=True,pbrMetallicRoughness=dict(baseColorFactor=[len(mi)/40,.5,.5,1])))
            pr.append(dict(attributes=dict(POSITION=acc(P,5126,'VEC3',34962),NORMAL=acc(N,5126,'VEC3',34962)),indices=acc(I.astype('<u4').ravel(),5125,'SCALAR',34963),material=mi[k]))
        g['meshes'].append(dict(primitives=pr)); g['nodes'].append(dict(name=name,mesh=len(g['meshes'])-1,translation=[float(x) for x in pv])); g['scenes'][0]['nodes'].append(len(g['nodes'])-1); print('%-6s %6d'%(name,len(m)),np.round(m.P.reshape(-1,3).min(0),2),np.round(m.P.reshape(-1,3).max(0),2),'Punkt',np.round(pv,2))
    while len(B)%4: B.append(0)
    g['buffers']=[dict(byteLength=len(B))]; j=json.dumps(g).encode(); j+=b' '*(-len(j)%4); open(f,'wb').write(struct.pack('<4sII',b'glTF',2,28+len(j)+len(B))+struct.pack('<I4s',len(j),b'JSON')+j+struct.pack('<I4s',len(B),b'BIN\0')+B)
def wheel(m,c):
    MAP=dict(Alloy='rim',Alloy_Polished='rim',Alloy_Dark='rim2',Cap='trim',Disc='disc',Disc_Hat='disc',Dark='black',Tyre='tire',Tread_Sport='tire',Sidewall='tire',Bolt='rim2'); m=M(m.P-c,m.N,[MAP[x] for x in m.mat],m.comp); return m
