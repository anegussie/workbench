// Directed digital nets. Each input names its one driver. All state updates on
// the same rising edge, after combinational logic settles. Widths are 1..32.
const Digital=(()=>{
  const library={
    Ports:'Input Output Constant Assert',
    Logic:'Not And Or Xor Nand Nor Xnor',
    Routing:'Mux Mux4 Slice Join SignExt',
    Arithmetic:'Add Sub Mul Equal Less SLess Shl Shr Sra',
    Sequential:'Register Counter RAM ROM RegFile'
  };
  const types=Object.values(library).join(' ').split(' ');
  const mask=w=>0xffffffff>>>(32-w);
  const cut=(x,w)=>(x&mask(w))>>>0;
  const sext=(x,w)=>{const s=32-w;return(x<<s)>>s;};
  const item=(id,t,x,y,w=1,name=t+id,i={},v=0,q=null,m=null)=>{
    const o={id,t,x,y,w,name,i,v};
    if(q!=null)o.q=q;
    if(m!=null)o.m=m;
    return o;
  };
  const inputs=s=>s.n.filter(n=>n.t==='Input');
  const outputs=s=>s.n.filter(n=>n.t==='Output');
  const child=(d,n)=>d.find(s=>n.t==='@'+s.id);
  const parseRef=r=>{
    if(typeof r==='number') return {id:r,out:null};
    if(typeof r==='string'){const [a,b]=r.split('.');return {id:+a,out:b||null};}
    return {id:0,out:null};
  };
  function initial(){
    return [
      {id:1,name:'AddSub',n:[
        item(1,'Input',36,56,32,'a',{},12),item(2,'Input',36,200,32,'b',{},5),
        item(3,'Input',260,364,1,'sub'),
        item(4,'Add',300,52,32,'plus',{a:1,b:2}),item(5,'Sub',300,192,32,'minus',{a:1,b:2}),
        item(6,'Mux',556,126,32,'select',{a:4,b:5,sel:3}),item(7,'Output',810,145,32,'sum',{a:6})]},
      {id:2,name:'Accumulator',n:[
        item(1,'Input',24,52,32,'increment',{},1),item(2,'Constant',24,202,1,'low'),
        item(3,'@1',310,70,32,'arithmetic',{a:5,b:1,sub:2}),
        item(4,'Input',310,260,1,'enable',{},1),item(5,'Register',580,100,32,'total',{d:3,en:4}),
        item(6,'Output',830,108,32,'value',{a:5})]},
      {id:3,name:'HalfAdder',n:[
        item(1,'Input',24,60,1,'a'),item(2,'Input',24,230,1,'b'),
        item(3,'Xor',330,50,1,'xor_bit',{a:1,b:2}),item(4,'And',330,222,1,'and_bit',{a:1,b:2}),
        item(5,'Join',574,128,2,'pair',{hi:4,lo:3},1),item(6,'Output',820,138,2,'result',{a:5})]},
      {id:4,name:'BranchCmp',n:[
        item(1,'Input',24,40,32,'a',{},5),item(2,'Input',24,180,32,'b',{},5),
        item(3,'Input',24,330,3,'f3',{},0),item(4,'Constant',260,390,1,'zero',{},0),
        item(5,'Equal',260,32,32,'eq',{a:1,b:2}),item(6,'SLess',260,152,32,'slt',{a:1,b:2}),
        item(7,'Less',260,272,32,'sltu',{a:1,b:2}),
        item(8,'Slice',260,480,3,'grp',{a:3},1,2),item(9,'Slice',520,420,3,'inv',{a:3},0,1),
        item(10,'Mux4',520,140,1,'pick',{a:5,b:4,c:6,d:7,sel:8}),
        item(11,'Xor',760,210,1,'cond',{a:10,b:9}),item(12,'Output',980,218,1,'taken',{a:11})]},
      {id:5,name:'HazardUnit',n:[
        item(1,'Input',24,32,5,'rs1',{},1),item(2,'Input',24,132,5,'rs2',{},2),
        item(3,'Input',24,232,5,'ex_rd',{},1),item(4,'Input',24,332,1,'ex_load',{},1),
        item(5,'Input',24,432,5,'mem_rd',{},0),item(6,'Input',24,532,1,'fwd',{},1),
        item(7,'Constant',24,632,5,'x0',{},0),
        item(8,'Equal',240,32,5,'eq_e1',{a:1,b:3}),item(9,'Equal',240,132,5,'eq_e2',{a:2,b:3}),
        item(10,'Equal',240,232,5,'ex_z',{a:3,b:7}),item(11,'Equal',240,382,5,'eq_m1',{a:1,b:5}),
        item(12,'Equal',240,482,5,'eq_m2',{a:2,b:5}),item(13,'Equal',240,582,5,'mem_z',{a:5,b:7}),
        item(14,'Or',450,72,1,'ex_or',{a:8,b:9}),item(15,'Not',450,212,1,'ex_nz',{a:10}),
        item(16,'Not',450,312,1,'no_fwd',{a:6}),item(17,'Or',450,422,1,'mem_or',{a:11,b:12}),
        item(18,'Not',450,562,1,'mem_nz',{a:13}),
        item(19,'And',660,122,1,'ex_hit',{a:14,b:15}),item(20,'Or',660,262,1,'ex_need',{a:16,b:4}),
        item(21,'And',660,472,1,'mem_hit',{a:17,b:18}),
        item(22,'And',870,182,1,'ex_st',{a:19,b:20}),item(23,'And',870,382,1,'mem_st',{a:16,b:21}),
        item(24,'Or',1080,272,1,'stall_or',{a:22,b:23}),item(25,'Output',1290,280,1,'stall',{a:24})]},
      {id:6,name:'FullAdder',n:[
        item(1,'Input',24,40,1,'a'),item(2,'Input',24,170,1,'b'),item(3,'Input',24,300,1,'cin'),
        item(4,'Xor',260,40,1,'axb',{a:1,b:2}),item(5,'And',260,180,1,'ab',{a:1,b:2}),
        item(6,'Xor',500,40,1,'s_bit',{a:4,b:3}),item(7,'And',500,180,1,'c_ab',{a:4,b:3}),
        item(8,'Or',730,180,1,'c_out',{a:5,b:7}),
        item(9,'Output',960,48,1,'sum',{a:6}),item(10,'Output',960,188,1,'cout',{a:8})]}
    ];
  }
  function ports(d,n){
    const w=n.w,mod=child(d,n);
    let pins={a:w,b:w},width=w,outs=null;
    if (mod) {
      pins=Object.fromEntries(inputs(mod).map(p=>[p.name,p.w]));
      const os=outputs(mod);
      outs=Object.fromEntries(os.map(p=>[p.name,p.w]));
      width=os[0]?.w||1;
    } else switch(n.t){
      case 'Input': case 'Constant': pins={}; break;
      case 'Not': case 'Output': case 'Assert': pins={a:w}; break;
      case 'Equal': case 'Less': case 'SLess': width=1; break;
      case 'Mux': pins.sel=1; break;
      case 'Mux4': pins={a:w,b:w,c:w,d:w,sel:2}; break;
      case 'Slice': pins={a:w}; width=n.q||1; break;
      case 'SignExt': pins={a:w}; width=n.q||32; break;
      case 'Join': pins={hi:w-n.v,lo:n.v}; break;
      case 'Register': pins={d:w,en:1}; break;
      case 'Counter': pins={en:1}; break;
      case 'RAM': pins={addr:n.q||4,d:w,we:1}; break;
      case 'ROM': pins={addr:4}; break;
      case 'RegFile': pins={r1:5,r2:5,wd:5,d:w,we:1}; outs={a:w,b:w}; break;
    }
    if(!outs) outs=(n.t==='Output'||n.t==='Assert')?{}:{out:width};
    return {pins,width,outs};
  }
  function driverWidth(d,a,out){
    const p=ports(d,a);
    return out?p.outs[out]:p.width;
  }
  const validName=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(x);
  const validRef=v=>Number.isSafeInteger(v)||(typeof v==='string'&&/^\d+\.[A-Za-z][A-Za-z0-9_]{0,23}$/.test(v));
  function validate(d){
    const ids=a=>Array.isArray(a)&&a.length<=128&&a.every(o=>o&&validName(o.name)&&Number.isSafeInteger(o.id)&&o.id>0&&o.id<=999999)&&new Set(a.map(o=>o.id)).size===a.length;
    if (!ids(d)||d.length>24||!d.some(s=>s.id===1)) throw Error('Invalid sheet list');
    for(const s of d){
      if (!ids(s.n)) throw Error('Invalid parts on '+s.name);
      for(const n of s.n){
        if (typeof n.t!=='string'||!(types.includes(n.t)||/^@\d+$/.test(n.t)) || ![n.x,n.y,n.v,n.w].every(Number.isInteger) ||
          n.w<1||n.w>32||n.x<0||n.y<0||n.x>5000||n.y>5000||n.v<0||n.v>0xffffffff||
          n.q!=null&&(!Number.isInteger(n.q)||n.q<1||n.q>32)||
          n.m!=null&&(!Array.isArray(n.m)||n.m.length>16||!n.m.every(x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff))||
          !n.i||typeof n.i!=='object'||Array.isArray(n.i)||
          !Object.entries(n.i).every(([k,v])=>validName(k)&&validRef(v))) throw Error('Invalid part '+n.name);
      }
    }
    return d;
  }
  const expressions={Not:'~A',And:'A&B',Or:'A|B',Xor:'A^B',Nand:'~(A&B)',Nor:'~(A|B)',Xnor:'~(A^B)',
    Add:'A+B',Sub:'A-B',Mul:'A*B',Equal:'A==B',Less:'A<B',SLess:'$signed(A)<$signed(B)',
    Shl:'A<<B',Shr:'A>>B',Sra:'$signed(A)>>>B',Output:'A'};
  function nodeCost(n,modUnit){
    if(modUnit) return {fo4:modUnit.fo4,ge:modUnit.ge};
    const w=n.w,lg=Math.ceil(Math.log2(Math.max(2,w)));
    switch(n.t){
      case 'Input': case 'Output': case 'Constant': case 'Assert': case 'Slice': case 'Join': case 'SignExt': return {fo4:0,ge:0};
      case 'Not': return {fo4:1,ge:Math.ceil(.5*w)};
      case 'And': case 'Or': case 'Nand': case 'Nor': return {fo4:1.5,ge:Math.ceil(1.5*w)};
      case 'Xor': case 'Xnor': return {fo4:2,ge:Math.ceil(2.5*w)};
      case 'Mux': return {fo4:2,ge:3*w};
      case 'Mux4': return {fo4:3.5,ge:7*w};
      case 'Equal': return {fo4:2+lg,ge:Math.ceil(3.5*w)};
      case 'Less': case 'SLess': return {fo4:2+lg,ge:6*w};
      case 'Add': case 'Sub': return {fo4:3+2*lg,ge:10*w};
      case 'Mul': return {fo4:6+3*lg,ge:9*w*w};
      case 'Shl': case 'Shr': case 'Sra': return {fo4:2+lg,ge:5*w};
      case 'Register': case 'Counter': return {fo4:0,ge:6*w};
      case 'RAM': return {fo4:6,ge:4*w*(1<<(n.q||4))};
      case 'ROM': return {fo4:4,ge:4*w};
      case 'RegFile': return {fo4:5,ge:180*w};
      default: return {fo4:1,ge:w};
    }
  }
  function compile(d,id){
    validate(d);
    const built=new Map(),building=new Set();
    function build(s){
      if (building.has(s)) throw Error('Recursive sheet · '+s.name);
      if (built.has(s)) return built.get(s);
      building.add(s);
      const order=[],visiting=new Set(),seen=new Set(),mods=new Map(),names=new Set();
      let weight=s.n.length;
      const fail=(n,msg)=>{const e=Error(s.name+' / '+n.name+' · '+msg);e.part=n.id;e.sheet=s.id;throw e;};
      const find=(n,k)=>{const r=parseRef(n.i[k]);return {a:s.n.find(x=>x.id===r.id),out:r.out};};
      for(const n of s.n){
        if (names.has(n.name)) fail(n,'Duplicate signal name');
        names.add(n.name);
        const mod=child(d,n);
        if (n.t.startsWith('@')){
          if (!mod||!outputs(mod).length) fail(n,'A nested sheet needs at least one output');
          const unit=build(mod);
          weight+=unit.weight;
          if (weight>2048) fail(n,'Expanded design exceeds 2048 parts');
          mods.set(n,unit);
        }
        const {pins,width}=ports(d,n);
        if(n.t==='Slice'&&n.v+width>n.w||n.t==='Join'&&(!n.v||n.v>=n.w)||
          n.t==='SignExt'&&(width<n.w||width>32)||n.t==='RAM'&&((n.q||4)<4||(n.q||4)>6))
          fail(n,'Invalid bus range');
        for(const k of Object.keys(n.i)) if(!Object.hasOwn(pins,k)) fail(n,'Obsolete pin '+k+' · clear inputs');
        for(const [k,bits] of Object.entries(pins)){
          const {a,out}=find(n,k);
          if(!a||a.t==='Output'||a.t==='Assert') fail(n,'Floating input '+k);
          const actual=driverWidth(d,a,out);
          if(!actual) fail(n,'Unknown output '+out);
          if(actual!==bits) fail(n,k+' needs '+bits+' bits, got '+actual);
        }
      }
      function visit(n){
        if(seen.has(n)) return;
        if(visiting.has(n)) fail(n,'Combinational loop');
        visiting.add(n);
        for(const k of Object.keys(n.i)){
          if(['Register','Counter'].includes(n.t)||n.t==='RAM'&&k!=='addr'||n.t==='RegFile'&&k!=='r1'&&k!=='r2') continue;
          visit(find(n,k).a);
        }
        visiting.delete(n);seen.add(n);order.push(n);
      }
      s.n.forEach(visit);
      if(!outputs(s).length) throw Error(s.name+' needs an output');
      const stateful=order.filter(n=>['Register','Counter','RAM','RegFile'].includes(n.t));
      const depth={},prevCrit={};
      let ge=0,maxFo4=0,maxNode=null;
      for(const n of order){
        const c=nodeCost(n,mods.get(n));
        ge+=c.ge;
        let best=0,bestId=0;
        if(!['Register','Counter'].includes(n.t)){
          for(const k of Object.keys(n.i)){
            if(n.t==='RAM'&&k!=='addr'||n.t==='RegFile'&&k!=='r1'&&k!=='r2') continue;
            const a=find(n,k).a;
            if((depth[a.id]||0)>=best){best=depth[a.id]||0;bestId=a.id;}
          }
        }
        depth[n.id]=c.fo4+best;
        prevCrit[n.id]=bestId;
        if(depth[n.id]>=maxFo4){maxFo4=depth[n.id];maxNode=n.id;}
      }
      for(const n of stateful){
        for(const k of Object.keys(n.i)){
          if(n.t==='RAM'&&k==='addr'||n.t==='RegFile'&&(k==='r1'||k==='r2')) continue;
          const a=find(n,k).a;
          if((depth[a.id]||0)>maxFo4){maxFo4=depth[a.id]||0;maxNode=a.id;}
        }
      }
      const critical=new Set();
      for(let cur=maxNode;cur&&!critical.has(cur);cur=prevCrit[cur]) critical.add(cur);
      function evaluate(input={},state={}){
        const v={},vo={},out={},next={},failed=[];
        const rd=(n,k)=>{const r=parseRef(n.i[k]);return r.out&&vo[r.id]?vo[r.id][r.out]:v[r.id];};
        for(const n of order){
          const {id,t,w}=n, a=rd(n,'a'),b=rd(n,'b');
          let x;
          switch(t){
            case 'Input': x=Object.hasOwn(input,n.name)?input[n.name]:n.v; break;
            case 'Constant': x=n.v; break;
            case 'Output': x=out[n.name]=a; break;
            case 'Assert': x=a; if(!a) failed.push(n.name); break;
            case 'Not': x=~a; break;
            case 'And': x=a&b; break;
            case 'Or': x=a|b; break;
            case 'Xor': x=a^b; break;
            case 'Nand': x=~(a&b); break;
            case 'Nor': x=~(a|b); break;
            case 'Xnor': x=~(a^b); break;
            case 'Mux': x=rd(n,'sel')?b:a; break;
            case 'Mux4': x=[a,b,rd(n,'c'),rd(n,'d')][rd(n,'sel')&3]; break;
            case 'Slice': x=a>>>n.v; break;
            case 'SignExt': x=sext(a,w); break;
            case 'Join': x=rd(n,'hi')<<n.v|rd(n,'lo'); break;
            case 'Add': x=a+b; break;
            case 'Sub': x=a-b; break;
            case 'Mul': x=Math.imul(a,b); break;
            case 'Less': x=+(a<b); break;
            case 'SLess': x=+(sext(a,w)<sext(b,w)); break;
            case 'Equal': x=+(a===b); break;
            case 'Shl': x=b>=32?0:a<<b; break;
            case 'Shr': x=b>=32?0:a>>>b; break;
            case 'Sra': {const sa=sext(a,w);x=b>=32?(sa<0?-1:0):sa>>b;break;}
            case 'Counter': x=state[id]??cut(n.v,w); break;
            case 'Register': x=state[id]??cut(n.v,w); break;
            case 'RAM': x=state[id]?.[rd(n,'addr')]||0; break;
            case 'ROM': {const idx=rd(n,'addr')&15;x=n.m?n.m[idx]||0:n.v;break;}
            case 'RegFile': {
              const r1=rd(n,'r1')&31,r2=rd(n,'r2')&31,st=state[id]||{};
              const va=r1?cut(st[r1]||0,w):0,vb=r2?cut(st[r2]||0,w):0;
              vo[id]={a:va,b:vb};x=va;break;
            }
            default:{
              const r=mods.get(n).evaluate(Object.fromEntries(Object.keys(n.i).map(k=>[k,rd(n,k)])),state[id]);
              vo[id]=r.out;x=Object.values(r.out)[0];next[id]=r.next;
              if(r.failed?.length) failed.push(...r.failed.map(f=>n.name+'.'+f));
            }
          }
          v[id]=cut(x,ports(d,n).width);
        }
        for(const n of stateful){
          const {id,t,w}=n;
          if (t==='RAM'){
            next[id]={...state[id]};
            if (rd(n,'we')) next[id][rd(n,'addr')]=rd(n,'d');
          } else if (t==='RegFile'){
            next[id]={...state[id]};
            const wd=rd(n,'wd')&31;
            if (rd(n,'we')&&wd) next[id][wd]=rd(n,'d');
          } else next[id]=!rd(n,'en')?v[id]:t==='Counter'?cut(v[id]+1,w):rd(n,'d');
        }
        return {out,v,vo,next,failed};
      }
      const unit={s,evaluate,weight,fo4:Math.round(maxFo4*10)/10,ge:Math.round(ge),depth,critical,
        sequential:!!stateful.length||[...mods.values()].some(u=>u.sequential)};
      building.delete(s);built.set(s,unit);
      return unit;
    }
    const root=build(d.find(s=>s.id===id));
    function rtl(){
      return [...built.values()].map(({s,sequential})=>{
        const io=[...inputs(s),...outputs(s)];
        const header=io.map(n=>(n.t==='Input'?'input':'output')+' wire ['+(n.w-1)+':0] p_'+n.name);
        if(sequential) header.unshift('input wire clk, rst_n');
        const lines=['module sheet_'+s.id+'('+header.join(', ')+');'];
        if(s.n.some(n=>n.t==='RAM'||n.t==='RegFile')) lines.push('integer j;');
        for(const n of s.n){
          const oMap=ports(d,n).outs,oKeys=Object.keys(oMap);
          if(oKeys.length>1){
            for(const ok of oKeys) lines.push('wire ['+(oMap[ok]-1)+':0] n'+n.id+'_'+ok+'; // '+n.name+'.'+ok);
          } else lines.push((['Counter','Register'].includes(n.t)?'reg':'wire')+' ['+(ports(d,n).width-1)+':0] n'+n.id+'; // '+n.name);
        }
        for(const n of s.n){
          const {t,id,i,w}=n,y='n'+id;
          const pin=k=>{const r=parseRef(i[k]),a=s.n.find(x=>x.id===r.id),ok=a?Object.keys(ports(d,a).outs):[];
            return ok.length>1?'n'+r.id+'_'+(r.out||ok[0]):'n'+r.id;};
          const a=i.a!=null?pin('a'):'',b=i.b!=null?pin('b'):'';
          let expr=expressions[t]?.replaceAll('A',a).replaceAll('B',b);
          if(t==='Input') expr='p_'+n.name;
          if(t==='Output') lines.push('assign p_'+n.name+'='+y+';');
          if(t==='Assert'){
            lines.push('assign '+y+'='+a+';','`ifdef FORMAL','always @* '+(sequential?'if(rst_n) ':'')+'assert('+y+');','`endif');
            continue;
          }
          if(t==='Constant') expr=w+"'d"+cut(n.v,w);
          if(t==='Mux') expr=pin('sel')+' ? '+b+' : '+a;
          if(t==='Mux4') expr=pin('sel')+"==2'd3 ? "+pin('d')+' : '+pin('sel')+"==2'd2 ? "+pin('c')+' : '+pin('sel')+"==2'd1 ? "+b+' : '+a;
          if(t==='Join') expr='{'+pin('hi')+', '+pin('lo')+'}';
          if(t==='Slice') expr=a+'['+n.v+' +: '+(n.q||1)+']';
          if(t==='SignExt'){const ow=n.q||32;expr=ow===w?a:'{{'+(ow-w)+'{'+a+'['+(w-1)+']}}, '+a+'}';}
          if(expr) lines.push('assign '+y+'='+expr+';');
          else if(t==='Register'||t==='Counter'){
            const rv=w+"'d"+cut(n.v,w);
            lines.push('always @(posedge clk) if (!rst_n) '+y+'<='+rv+'; else if ('+pin('en')+') '+y+'<='+(t==='Counter'?y+"+1'b1":pin('d'))+';');
          } else if(t==='RAM'){
            const r='ram'+id,sz=1<<(n.q||4);
            lines.push('reg ['+(w-1)+':0] '+r+' [0:'+(sz-1)+'];','assign '+y+'='+r+'['+pin('addr')+'];',
              'always @(posedge clk) if(!rst_n) begin for(j=0;j<'+sz+';j=j+1) '+r+'[j]<=0; end else if('+pin('we')+') '+r+'['+pin('addr')+']<='+pin('d')+';');
          } else if(t==='ROM'){
            const rows=Array.from({length:16},(_,k)=>"4'd"+k+': rom'+id+'='+w+"'d"+cut(n.m?n.m[k]||0:n.v,w)+';').join(' ');
            lines.push('reg ['+(w-1)+':0] rom'+id+';','always @* case('+pin('addr')+') '+rows+' endcase','assign '+y+'=rom'+id+';');
          } else if(t==='RegFile'){
            const r='rf'+id;
            lines.push('reg ['+(w-1)+':0] '+r+' [0:31];',
              'assign '+y+'_a='+pin('r1')+'?'+r+'['+pin('r1')+']:0;','assign '+y+'_b='+pin('r2')+'?'+r+'['+pin('r2')+']:0;',
              'always @(posedge clk) if(!rst_n) begin for(j=0;j<32;j=j+1) '+r+'[j]<=0; end else if('+pin('we')+' && '+pin('wd')+'!=0) '+r+'['+pin('wd')+']<='+pin('d')+';');
          } else {
            const m=child(d,n),os=outputs(m),args=inputs(m).map(p=>'.p_'+p.name+'('+pin(p.name)+')');
            if(built.get(m).sequential) args.push('.clk(clk)','.rst_n(rst_n)');
            if(os.length>1) for(const o of os) args.push('.p_'+o.name+'(n'+id+'_'+o.name+')');
            else args.push('.p_'+os[0].name+'('+y+')');
            lines.push('sheet_'+m.id+' u'+id+'('+args.join(', ')+');');
          }
        }
        return lines.concat('endmodule','').join('\n');
      }).join('\n');
    }
    return {...root,d,rtl};
  }
  function bindSheet(d,id,spec,label){
    if(!d.some(s=>s.id===id)) return null;
    const unit=compile(d,id),s=unit.s;
    const ins=spec.filter(x=>x[2]),outs=spec.filter(x=>!x[2]);
    if(unit.sequential||inputs(s).length!==ins.length||outputs(s).length!==outs.length||
      !spec.every(([name,w,isIn])=>s.n.some(n=>n.name===name&&n.t===(isIn?'Input':'Output')&&n.w===w)))
      throw Error(label);
    return unit;
  }
  function arithmetic(d){
    const unit=bindSheet(d,1,[['a',32,1],['b',32,1],['sub',1,1],['sum',32,0]],'CPU needs combinational a[32], b[32], sub[1] → sum[32]');
    return {...unit,exec:(a,b,sub)=>unit.evaluate({a,b,sub:+sub}).out.sum|0};
  }
  function branch(d){
    const unit=bindSheet(d,4,[['a',32,1],['b',32,1],['f3',3,1],['taken',1,0]],'BranchCmp needs combinational a[32], b[32], f3[3] → taken[1]');
    return unit&&{...unit,exec:(a,b,f3)=>!!unit.evaluate({a:a>>>0,b:b>>>0,f3:f3&7}).out.taken};
  }
  function hazard(d){
    const unit=bindSheet(d,5,[['rs1',5,1],['rs2',5,1],['ex_rd',5,1],['ex_load',1,1],['mem_rd',5,1],['fwd',1,1],['stall',1,0]],
      'HazardUnit needs combinational rs1[5], rs2[5], ex_rd[5], ex_load[1], mem_rd[5], fwd[1] → stall[1]');
    return unit&&{...unit,exec:(rs1,rs2,ex_rd,ex_load,mem_rd,fwd)=>!!unit.evaluate({rs1,rs2,ex_rd,ex_load:+!!ex_load,mem_rd,fwd:+!!fwd}).out.stall};
  }
  function truthTable(unit){
    if(unit.sequential) return null;
    const ins=inputs(unit.s),outs=outputs(unit.s);
    const total=ins.reduce((a,n)=>a+n.w,0);
    if(!total||total>6) return null;
    const rows=[];
    for(let maskVal=0;maskVal<(1<<total);maskVal++){
      const vec={};
      let shift=total;
      for(const n of ins){shift-=n.w;vec[n.name]=(maskVal>>>shift)&mask(n.w);}
      const r=unit.evaluate(vec);
      rows.push([...ins.map(n=>vec[n.name]),...outs.map(n=>r.out[n.name])]);
    }
    return {head:[...ins.map(n=>n.name),...outs.map(n=>n.name)],rows};
  }
  function bench(unit,history){
    const s=unit.s,ins=inputs(s),outs=outputs(s);
    const lines=['module tb_sheet;','reg clk=0, rst_n=0;'];
    for(const n of [...ins,...outs]) lines.push((n.t==='Input'?'reg':'wire')+' ['+(n.w-1)+':0] p_'+n.name+';');
    lines.push('sheet_'+s.id+' dut(.*);','initial begin','#1; clk=1; #1; clk=0; rst_n=1;');
    let state={};
    for(const vector of [...history,{}]){
      const r=unit.evaluate(vector,state);
      for(const n of ins)lines.push('p_'+n.name+'='+n.w+"'d"+r.v[n.id]+';');
      lines.push('#1;');
      for(const n of outs)lines.push('if (p_'+n.name+' !== '+n.w+"'d"+r.out[n.name]+') $fatal(1,"'+n.name+'");');
      lines.push('clk=1; #1; clk=0;');
      state=r.next;
    }
    lines.push('$display("PASS sheet"); $finish;','end','endmodule');
    return lines.join('\n')+'\n';
  }
  function template(kind,id){
    if(kind==='Ripple4') return {id,name:'Ripple4',n:[
      item(1,'Input',24,40,4,'a',{},5),item(2,'Input',24,220,4,'b',{},3),item(3,'Constant',24,380,1,'c0',{},0),
      item(4,'Slice',220,24,4,'a0',{a:1},0,1),item(5,'Slice',220,114,4,'b0',{a:2},0,1),
      item(6,'Slice',220,204,4,'a1',{a:1},1,1),item(7,'Slice',220,294,4,'b1',{a:2},1,1),
      item(8,'Slice',220,384,4,'a2',{a:1},2,1),item(9,'Slice',220,474,4,'b2',{a:2},2,1),
      item(10,'Slice',220,564,4,'a3',{a:1},3,1),item(11,'Slice',220,654,4,'b3',{a:2},3,1),
      item(12,'@6',450,40,1,'fa0',{a:4,b:5,cin:3}),item(13,'@6',450,210,1,'fa1',{a:6,b:7,cin:'12.cout'}),
      item(14,'@6',450,380,1,'fa2',{a:8,b:9,cin:'13.cout'}),item(15,'@6',450,550,1,'fa3',{a:10,b:11,cin:'14.cout'}),
      item(16,'Join',700,120,2,'lo2',{hi:'13.sum',lo:'12.sum'},1),item(17,'Join',700,420,2,'hi2',{hi:'15.sum',lo:'14.sum'},1),
      item(18,'Join',920,260,4,'sum4',{hi:17,lo:16},2),
      item(19,'Output',1140,268,4,'sum',{a:18}),item(20,'Output',1140,560,1,'cout',{a:'15.cout'})]};
    if(kind==='Bht2') return {id,name:'Bht2',n:[
      item(1,'Input',24,60,1,'taken',{},1),item(2,'Input',24,200,1,'en',{},1),
      item(3,'Constant',24,330,2,'c0',{},0),item(4,'Constant',24,440,2,'c1',{},1),item(5,'Constant',24,550,2,'c3',{},3),
      item(6,'Register',260,180,2,'state',{d:12,en:2},1),
      item(7,'Add',490,40,2,'inc',{a:6,b:4}),item(8,'Sub',490,170,2,'dec',{a:6,b:4}),
      item(9,'Equal',490,310,2,'is_max',{a:6,b:5}),item(10,'Equal',490,430,2,'is_min',{a:6,b:3}),
      item(11,'Mux',730,60,2,'sat_up',{a:7,b:5,sel:9}),item(12,'Mux',960,140,2,'next_st',{a:13,b:11,sel:1}),
      item(13,'Mux',730,230,2,'sat_dn',{a:8,b:3,sel:10}),
      item(14,'Slice',730,410,2,'msb',{a:6},1,1),item(15,'Output',960,418,1,'pred',{a:14})]};
    return {id,name:'RegBench',n:[
      item(1,'Input',24,32,5,'rs1',{},1),item(2,'Input',24,132,5,'rs2',{},2),
      item(3,'Input',24,232,5,'rd',{},1),item(4,'Input',24,332,32,'imm',{},7),
      item(5,'Input',24,432,1,'we',{},1),item(6,'Constant',24,532,1,'sub',{},0),
      item(7,'RegFile',270,120,32,'rf',{r1:1,r2:2,wd:3,d:8,we:5}),
      item(8,'@1',540,150,32,'alu',{a:'7.a',b:4,sub:6}),
      item(9,'Output',790,120,32,'res',{a:8}),item(10,'Output',790,260,32,'rb',{a:'7.b'})]};
  }
  function vcd(unit,trace){
    const sigs=unit.s.n.filter(n=>n.t!=='Constant');
    const hdr=['$timescale 1ns $end','$scope module '+unit.s.name+' $end','$var wire 1 ! clk $end'];
    const ids=sigs.map((n,i)=>{const sym=String.fromCharCode(34+i%90)+(i>=90?Math.floor(i/90):'');
      hdr.push('$var wire '+ports(unit.d||[unit.s],n).width+' '+sym+' '+n.name+' $end');return {n,sym,w:ports(unit.d||[unit.s],n).width};});
    hdr.push('$upscope $end','$enddefinitions $end');
    for(const row of trace){
      hdr.push('#'+(row.cycle*10),'1!');
      for(const {n,sym,w} of ids){
        const val=cut(row.v[n.id]||0,w);
        hdr.push(w===1?(val+'')+sym:'b'+val.toString(2).padStart(w,'0')+' '+sym);
      }
      hdr.push('#'+(row.cycle*10+5),'0!');
    }
    return hdr.join('\n')+'\n';
  }
  return {bench,initial,template,vcd,library,item,ports,driverWidth,parseRef,child,inputs,outputs,compile,arithmetic,branch,hazard,truthTable,validate,validName,cut,sext};
})();
