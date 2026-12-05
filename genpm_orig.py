pos={}
for i,z in enumerate([1,2],start=1):
    c=1 if z==1 else 18
    pos[z]=(1,c)
for i,z in enumerate([3,4,5,6,7,8,9,10],start=1):
    c=i if i<3 else (11+i)
    pos[z]=(2,c)
for i,z in enumerate([11,12,13,14,15,16,17,18],start=1):
    c=i if i<3 else (11+i)
    pos[z]=(3,c)
for i,z in enumerate([19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36],start=1):
    pos[z]=(4,i)
for i,z in enumerate([37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54],start=1):
    pos[z]=(5,i)
p6=[55,56,57,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86]
for i,z in enumerate(p6,start=1):pos[z]=(6,i)
p7=[87,88,89,114,115,116,117,118]
for i,z in enumerate(p7,start=1):pos[z]=(7,i)
for i,z in enumerate(range(58,72),start=1):pos[z]=(9,i)
for i,z in enumerate(range(90,114),start=1):pos[z]=(10,i)
out=[]
for z in range(1,119):
    r,c=pos[z]
    out.append("  { z: "+str(z)+", r: "+str(r)+", c: "+str(c)+" }")
print("\n".join(out))
