pos={}
pos[1]=(1,1);pos[2]=(1,18)
for z,c in [(3,2),(4,2),(5,13),(6,14),(7,15),(8,16),(9,17),(10,18)]:pos[z]=(2,c)
for z,c in [(11,3),(12,3),(13,13),(14,14),(15,15),(16,16),(17,17),(18,18)]:pos[z]=(3,c)
for i in range(1,19):pos[[19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36][i-1]]=(4,i)
for i in range(1,19):pos[[37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54][i-1]]=(5,i)
pos[57]=(6,1)
for c in range(4,11):pos[72+c-4]=(6,c)
for c in range(13,19):pos[81+c-13]=(6,c)
pos[79]=(6,11);pos[80]=(6,12)
pos[87]=(7,1);pos[88]=(7,2);pos[89]=(7,3)
for c in range(4,9):pos[114+c-4]=(7,c)
for c in range(1,15):pos[58+c-1]=(9,c)
for c in range(1,15):pos[90+c-1]=(10,c)
pos[55]=(6,2);pos[56]=(6,3)
pos[104]=(10,1);pos[105]=(10,2);pos[106]=(10,3);pos[107]=(10,4);pos[108]=(10,5);pos[109]=(10,6);pos[110]=(10,7);pos[111]=(10,8);pos[112]=(10,9);pos[113]=(10,10)
assert len(pos)==118
p=set()
for z,(r,c) in pos.items():
 assert 1<=r<=10 and 1<=c<=18
 assert (r,c) not in p;p.add((r,c))
assert sorted(pos)==list(range(1,119))
print('\n'.join('  { z: %d, r: %d, c: %d },'%(z,pos[z][0],pos[z][1]) for z in range(1,119)))
