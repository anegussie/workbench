// Component definitions, project graph and electrical connectivity.
const StudioParts=(()=>{
  const types={
    V:['Voltage source','V',3.3],I:['Current sink','A',.001],G:['Ground','',0],
    R:['Resistor','Ω',1000],C:['Capacitor','F',1e-7],L:['Inductor','H',.001],
    D:['Diode','Is (A)',1e-12],Z:['Zener diode','Vz (V)',5.1],
    Q:['NPN','β',100],P:['PNP','β',100],M:['NMOS','K (A/V²)',.05],F:['PMOS','K (A/V²)',.05],
    U:['Linear regulator','V',3.3],E:['Voltage gain','V/V',1],H:['VCCS (gm)','S',.01],
    O:['Op amp','Gain',10000],J:['Junction','',0]
  };
  const colors=['#48dfcc','#ffbb65','#ad9cff','#70beff'];
  const clone=o=>JSON.parse(JSON.stringify(o));
  const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
  function pins(p){
    const layout={
      J:{a:[0,0]},G:{a:[0,0]},
      M:{a:[0,-48],b:[0,48],ctrl:[-48,0]},F:{a:[0,-48],b:[0,48],ctrl:[-48,0]},
      Q:{a:[0,-48],b:[0,48],ctrl:[-48,0]},P:{a:[0,-48],b:[0,48],ctrl:[-48,0]},
      O:{a:[48,0],ctrl:[-48,-24],neg:[-48,24]},
      U:{a:[48,0],ctrl:[-48,0]},E:{a:[48,0],ctrl:[-48,0]},H:{a:[48,0],ctrl:[-48,0]}
    }[p.t]||{a:[-48,0],b:[48,0]};
    return Object.fromEntries(Object.entries(layout).map(([k,[x,y]])=>{
      if(p.flip)x=-x;
      for(let i=0;i<p.rot;i++)[x,y]=[-y,x];
      return [k,[p.x+x,p.y+y]];
    }));
  }
  function create(t,id,x,y,v=types[t][2],rot=0){
    return {t,id,x,y,v,rot,limit:0,maxA:0,vt:1.2,sat:5,shape:'DC',amp:1,hz:1000,duty:50,offset:0,label:''};
  }
  function project(name){
    return {name,parts:[],wires:[],mode:'time',duration:.004,start:10,end:1e6,points:121,
      drive:'V1',sweep:'R1',lo:100,hi:3000,probes:['','','',''],trigger:'Free',threshold:0,tol:.001};
  }
  // A tap is explicit. Intersections without a junction are independent.
  function connect(s){
    const parent=new Map(),labels=new Map(),groups=new Map(),faults=[];
    const fault=(id,text)=>faults.push({id,text});
    function root(k){
      if(!parent.has(k))throw Error('Unknown pin '+k);
      let r=k;while(parent.get(r)!==r)r=parent.get(r);
      parent.set(k,r);return r;
    }
    function union(a,b){parent.set(root(a),root(b));}
    const coords={},ground=[];
    for(const p of s.parts){
      for(const [k,pos] of Object.entries(pins(p))){
        const key=p.id+'.'+k;parent.set(key,key);coords[key]=pos;
      }
      if(p.t==='G')ground.push(p.id+'.a');
      if(p.t==='J'&&p.label){
        if(labels.has(p.label))union(p.id+'.a',labels.get(p.label));
        labels.set(p.label,p.id+'.a');
      }
    }
    if(!ground.length)fault(null,'Add ground to define a voltage reference.');
    for(const g of ground)union(g,ground[0]);
    for(const [a,b] of s.wires)union(a,b);
    const name=new Map(),names={},nets={'0':[]};
    if(ground.length)name.set(root(ground[0]),'0');
    for(const [label,k] of labels){
      const prev=name.get(root(k));
      if(prev&&prev!==label&&prev!=='0')fault(k.split('.')[0],label+' is shorted to '+prev+'.');
      if(!prev)name.set(root(k),label);
    }
    let num=1;
    for(const k of parent.keys()){
      const r=root(k);
      if(!name.has(r)){
        while(labels.has('N'+num))num++;
        name.set(r,'N'+num++);
      }
      const n=name.get(r);
      names[k]=n;nets[n]??=[];
      if(!groups.has(n))groups.set(n,[]);
      groups.get(n).push(k);
    }
    const parts=[],drivers=new Map();
    for(const p of s.parts){
      if(['G','J'].includes(p.t))continue;
      const obj={...p,b:'0'};
      for(const k of Object.keys(pins(p)))obj[k]=names[p.id+'.'+k];
      if(obj.a===obj.b)fault(p.id,p.id+' is shorted. Check its two terminals.');
      if(['V','O','E','U'].includes(p.t)){
        const key=[obj.a,obj.b].sort().join(':');
        if(drivers.has(key))fault(p.id,p.id+' and '+drivers.get(key)+' drive the same nodes.');
        drivers.set(key,p.id);
      }
      parts.push(obj);
    }
    if(!parts.length)fault(null,'Place components and connect the terminal circles.');
    const seen=new Set(['0']);
    for(let i=0;i<=parts.length;i++)for(const p of parts){
      if(['I','C'].includes(p.t))continue;
      if(seen.has(p.a))seen.add(p.b);
      if(seen.has(p.b))seen.add(p.a);
      if((p.t==='Q'||p.t==='P')&&seen.has(p.b))seen.add(p.ctrl);
    }
    for(const [n,keys] of groups){
      const active=keys.filter(k=>!k.startsWith('J'));
      const id=keys[0].split('.')[0];
      if(n!=='0'&&active.length<2)fault(id,'Open pin '+(active[0]||keys[0])+'. Connect or remove it.');
      else if(!seen.has(n))fault(id,n+' floats at DC. Add a bias or return path.');
    }
    return {parts,nets,names,coords,groups,drive:s.drive,faults};
  }
  function example(kind){
    const s=project(({blank:'New circuit',rc:'RC low-pass',clip:'Diode limiter',npn:'NPN inverter',mos:'NMOS switch',op:'Voltage follower',reg:'3.3 V linear regulator'})[kind]);
    if(kind==='blank')return s;
    function add(...args){const p=create(...args);s.parts.push(p);return p;}
    const wire=(a,b)=>s.wires.push([a,b]);
    function g(id,x,y,from){add('G',id,x,y);wire(from,id+'.a');}
    function j(id,x,y,label){add('J',id,x,y).label=label;}
    const v=add('V','V1',120,252,1,1);
    Object.assign(v,{shape:'Sine',amp:2,offset:0,hz:1000});
    j('J1',120,120,'IN');wire('V1.a','J1.a');g('G1',120,384,'V1.b');
    s.probes=['v:J1.a','v:J2.a','',''];
    if(['npn','mos'].includes(kind)){
      const id=kind==='npn'?'Q1':'M1';
      Object.assign(v,{shape:'Pulse',offset:1.65,amp:1.65,v:3.3});
      add('R','R1',288,252,10000);
      add(id[0],id,468,252);
      add('R','R2',636,180,1000,1);
      add('V','V2',780,252,5,1);
      j('J2',468,132,'OUT');
      wire('J1.a','R1.a');wire('R1.b',id+'.ctrl');wire(id+'.a','J2.a');
      wire('J2.a','R2.b');wire('R2.a','V2.a');
      g('G2',468,384,id+'.b');g('G3',780,384,'V2.b');
    }else if(kind==='reg'){
      Object.assign(v,{v:5,shape:'DC'});
      const reg=add('U','U1',324,120,3.3);
      Object.assign(reg,{drop:.3,iq:.001,minC:10e-6,maxA:.25,limit:.5,theta:70,tmax:110});
      j('J2',516,120,'OUT');
      Object.assign(add('C','C1',516,252,10e-6,1),{biasLoss:25,esr:.08,maxV:10});
      Object.assign(add('R','R1',756,252,33,1),{limit:.5,variation:1,theta:85,tmax:125});
      wire('J1.a','U1.ctrl');wire('U1.a','J2.a');wire('J2.a','C1.a');wire('J2.a','R1.a');
      g('G2',516,384,'C1.b');g('G3',756,384,'R1.b');
      s.mode='dc';s.layer='thermal';s.targets=[{type:'voltage',id:'J2',lo:3.2,hi:3.4}];
    }else if(kind==='op'){
      add('O','O1',420,144);add('R','R1',708,252,1000,1);
      j('J2',564,144,'OUT');j('J3',324,264,'');j('J4',564,264,'');
      wire('J1.a','O1.ctrl');wire('O1.a','J2.a');wire('J2.a','R1.a');
      wire('J2.a','J4.a');wire('J4.a','J3.a');wire('J3.a','O1.neg');
      g('G2',708,384,'R1.b');
    }else{
      add('R','R1',324,120,1000);j('J2',516,120,'OUT');
      add('C','C1',516,252,kind==='clip'?1e-8:1e-7,1);
      wire('J1.a','R1.a');wire('R1.b','J2.a');wire('J2.a','C1.a');g('G2',516,384,'C1.b');
      if(kind==='clip'){
        add('D','D1',744,252,1e-12,1);wire('J2.a','D1.a');g('G3',744,384,'D1.b');
      }
    }
    return s;
  }
  // Transfer actual lab branch values and topology, including edited components.
  function fromLab(m){
    if(m.parts.some(p=>p.open))throw Error('Reconnect lifted pins before copying.');
    const s=project(schModels[m.key]);
    const ids={};let j=0,g=0;
    for(const [k,[x,y]] of Object.entries(m.nets)){
      if(k==='0')continue;
      const p=create('J','J'+(++j),x+60,y+48);
      p.label=k;s.parts.push(p);ids[k]=p.id+'.a';
    }
    for(const p of m.parts){
      const [ax,ay]=m.nets[p.a],[bx,by]=m.nets[p.b];
      const vert=!p.ctrl&&(p.b==='0'||p.x!=null||ax===bx);
      let x=vert?p.x??ax:p.ctrl?(ax+m.nets[p.ctrl][0])/2:p.center??(ax+bx)/2;
      let y=vert?(p.b==='0'?ay+92:(ay+by)/2):p.y??ay;
      if(p.id==='V2'){x=828;y=194;}
      const item=create(p.t,p.id,x+60,y+48,p.v,vert?1:0);
      item.limit=p.limit||0;item.maxA=p.maxA||0;
      if(p.id===m.drive)Object.assign(item,{shape:'Step',amp:m.step||p.v,offset:m.step?p.v:0,hz:1/m.duration});
      s.parts.push(item);
      for(const pin of Object.keys(pins(item))){
        let dest=ids[p[pin]];
        if(p[pin]==='0'){
          const ground=create('G','G'+(++g),item.x,item.y+78);s.parts.push(ground);dest=ground.id+'.a';
        }
        s.wires.push([p.id+'.'+pin,dest]);
      }
    }
    return {...s,drive:m.drive,start:m.start,end:m.end,duration:m.duration,probes:['v:'+ids.IN,'v:'+ids[m.out],'','']};
  }
  return {types,colors,clone,clamp,pins,create,project,connect,example,fromLab};
})();
