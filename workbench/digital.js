// Directed digital nets. Each input names its one driver. All state updates on
// the same rising edge, after combinational logic settles. Widths are 1..32.
const Digital=(()=>{
  const library={
    Ports:'Input Output Constant',
    Logic:'Not And Or Xor Nand Nor Xnor',
    Routing:'Mux Slice Join',
    Arithmetic:'Add Sub Mul Equal Less Shl Shr',
    Sequential:'Register Counter RAM'
  };
  const types=Object.values(library).join(' ').split(' ');
  const mask=w=>0xffffffff>>>(32-w);
  const cut=(x,w)=>(x&mask(w))>>>0;
  const item=(id,t,x,y,w=1,name=t+id,i={},v=0)=>({id,t,x,y,w,name,i,v});
  const inputs=s=>s.n.filter(n=>n.t==='Input');
  const outputs=s=>s.n.filter(n=>n.t==='Output');
  const child=(d,n)=>d.find(s=>n.t==='@'+s.id);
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
        item(5,'Join',574,128,2,'pair',{hi:4,lo:3},1),item(6,'Output',820,138,2,'result',{a:5})]}
    ];
  }
  function ports(d,n){
    const w=n.w,mod=child(d,n);
    let pins={a:w,b:w},width=w;
    if (mod) {
      pins=Object.fromEntries(inputs(mod).map(p=>[p.name,p.w]));
      width=outputs(mod)[0]?.w||1;
    } else switch(n.t){
      case 'Input': case 'Constant': pins={}; break;
      case 'Not': case 'Output': pins={a:w}; break;
      case 'Equal': case 'Less': width=1; break;
      case 'Mux': pins.sel=1; break;
      case 'Slice': pins={a:w}; width=n.q||1; break;
      case 'Join': pins={hi:w-n.v,lo:n.v}; break;
      case 'Register': pins={d:w,en:1}; break;
      case 'Counter': pins={en:1}; break;
      case 'RAM': pins={addr:4,d:w,we:1}; break;
    }
    return {pins,width};
  }
  const validName=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(x);
  function validate(d){
    const ids=a=>Array.isArray(a)&&a.length<=128&&a.every(o=>o&&validName(o.name)&&Number.isSafeInteger(o.id)&&o.id>0&&o.id<=999999)&&new Set(a.map(o=>o.id)).size===a.length;
    if (!ids(d)||d.length>24||!d.some(s=>s.id===1)) throw Error('Invalid sheet list');
    for(const s of d){
      if (!ids(s.n)) throw Error('Invalid parts on '+s.name);
      for(const n of s.n){
        if (typeof n.t!=='string'||!(types.includes(n.t)||/^@\d+$/.test(n.t)) || ![n.x,n.y,n.v,n.w].every(Number.isInteger) ||
          n.w<1||n.w>32||n.x<0||n.y<0||n.x>5000||n.y>5000||n.v<0||n.v>0xffffffff||
          n.q!=null&&(!Number.isInteger(n.q)||n.q<1||n.q>32)||!n.i||typeof n.i!=='object'||Array.isArray(n.i)||
          !Object.entries(n.i).every(([k,v])=>validName(k)&&Number.isSafeInteger(v))) throw Error('Invalid part '+n.name);
      }
    }
    return d;
  }
  const expressions={Not:'~A',And:'A&B',Or:'A|B',Xor:'A^B',Nand:'~(A&B)',Nor:'~(A|B)',Xnor:'~(A^B)',
    Add:'A+B',Sub:'A-B',Mul:'A*B',Equal:'A==B',Less:'A<B',Shl:'A<<B',Shr:'A>>B',Output:'A'};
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
      const find=(n,k)=>s.n.find(a=>a.id===n.i[k]);
      for(const n of s.n){
        if (names.has(n.name)) fail(n,'Duplicate signal name');
        names.add(n.name);
        const mod=child(d,n);
        if (n.t.startsWith('@')){
          if (!mod||outputs(mod).length!==1) fail(n,'A nested sheet needs exactly one output');
          const unit=build(mod);
          weight+=unit.weight;
          if (weight>2048) fail(n,'Expanded design exceeds 2048 parts');
          mods.set(n,unit);
        }
        const {pins,width}=ports(d,n);
        if(n.t==='Slice'&&n.v+width>n.w||n.t==='Join'&&(!n.v||n.v>=n.w)) fail(n,'Invalid bus range');
        for(const k of Object.keys(n.i)) if(!Object.hasOwn(pins,k)) fail(n,'Obsolete pin '+k+' · clear inputs');
        for(const [k,bits] of Object.entries(pins)){
          const a=find(n,k);
          if(!a||a.t==='Output') fail(n,'Floating input '+k);
          const actual=ports(d,a).width;
          if(actual!==bits) fail(n,k+' needs '+bits+' bits, got '+actual);
        }
      }
      function visit(n){
        if(seen.has(n)) return;
        if(visiting.has(n)) fail(n,'Combinational loop');
        visiting.add(n);
        for(const k of Object.keys(n.i)){
          if(['Register','Counter'].includes(n.t)||n.t==='RAM'&&k!=='addr') continue;
          visit(find(n,k));
        }
        visiting.delete(n);seen.add(n);order.push(n);
      }
      s.n.forEach(visit);
      if(!outputs(s).length) throw Error(s.name+' needs an output');
      const stateful=order.filter(n=>['Register','Counter','RAM'].includes(n.t));
      function evaluate(input={},state={}){
        const v={},out={},next={};
        for(const n of order){
          const {id,t,i,w}=n, a=v[i.a],b=v[i.b];
          let x;
          switch(t){
            case 'Input': x=Object.hasOwn(input,n.name)?input[n.name]:n.v; break;
            case 'Constant': x=n.v; break;
            case 'Output': x=out[n.name]=a; break;
            case 'Not': x=~a; break;
            case 'And': x=a&b; break;
            case 'Or': x=a|b; break;
            case 'Xor': x=a^b; break;
            case 'Nand': x=~(a&b); break;
            case 'Nor': x=~(a|b); break;
            case 'Xnor': x=~(a^b); break;
            case 'Mux': x=v[i.sel]?b:a; break;
            case 'Slice': x=a>>>n.v; break;
            case 'Join': x=v[i.hi]<<n.v|v[i.lo]; break;
            case 'Add': x=a+b; break;
            case 'Sub': x=a-b; break;
            case 'Mul': x=Math.imul(a,b); break;
            case 'Less': x=+(a<b); break;
            case 'Equal': x=+(a===b); break;
            case 'Shl': x=b>=32?0:a<<b; break;
            case 'Shr': x=b>=32?0:a>>>b; break;
            case 'Counter': case 'Register': x=state[id]||0; break;
            case 'RAM': x=state[id]?.[v[i.addr]]||0; break;
            default:{
              const r=mods.get(n).evaluate(Object.fromEntries(Object.entries(i).map(([k,p])=>[k,v[p]])),state[id]);
              x=Object.values(r.out)[0];next[id]=r.next;
            }
          }
          v[id]=cut(x,ports(d,n).width);
        }
        for(const {id,t,i,w} of stateful){
          if (t==='RAM'){
            next[id]={...state[id]};
            if (v[i.we]) next[id][v[i.addr]]=v[i.d];
          } else next[id]=!v[i.en]?v[id]:t==='Counter'?cut(v[id]+1,w):v[i.d];
        }
        return {out,v,next};
      }
      const unit={s,evaluate,weight,sequential:!!stateful.length||[...mods.values()].some(u=>u.sequential)};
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
        for(const n of s.n) lines.push((['Counter','Register'].includes(n.t)?'reg':'wire')+' ['+(ports(d,n).width-1)+':0] n'+n.id+'; // '+n.name);
        for(const n of s.n){
          const {t,id,i,w}=n,y='n'+id;
          const pin=k=>'n'+i[k],a=pin('a'),b=pin('b');
          let expr=expressions[t]?.replaceAll('A',a).replaceAll('B',b);
          if(t==='Input') expr='p_'+n.name;
          if(t==='Output') lines.push('assign p_'+n.name+'='+y+';');
          if(t==='Constant') expr=w+"'d"+cut(n.v,w);
          if(t==='Mux') expr=pin('sel')+' ? '+b+' : '+a;
          if(t==='Join') expr='{'+pin('hi')+', '+pin('lo')+'}';
          if(t==='Slice') expr=a+'['+n.v+' +: '+(n.q||1)+']';
          if(expr) lines.push('assign '+y+'='+expr+';');
          else if(t==='Register'||t==='Counter')
            lines.push('always @(posedge clk) if (!rst_n) '+y+'<=0; else if ('+pin('en')+') '+y+'<='+(t==='Counter'?y+"+1'b1":pin('d'))+';');
          else if(t==='RAM'){
            const r='ram'+id;
            lines.push('reg ['+(w-1)+':0] '+r+' [0:15];','assign '+y+'='+r+'['+pin('addr')+'];',
              'always @(posedge clk) if(!rst_n) begin for(integer j=0;j<16;j=j+1) '+r+'[j]<=0; end else if('+pin('we')+') '+r+'['+pin('addr')+']<='+pin('d')+';');
          } else {
            const m=child(d,n),args=inputs(m).map(p=>'.p_'+p.name+'('+pin(p.name)+')');
            if(built.get(m).sequential) args.push('.clk(clk)','.rst_n(rst_n)');
            args.push('.p_'+outputs(m)[0].name+'('+y+')');
            lines.push('sheet_'+m.id+' u'+id+'('+args.join(', ')+');');
          }
        }
        return lines.concat('endmodule','').join('\n');
      }).join('\n');
    }
    return {...root,rtl};
  }
  function arithmetic(d){
    const unit=compile(d,1),s=unit.s;
    if(unit.sequential||inputs(s).length!==3||outputs(s).length!==1||
      !['a','b','sub','sum'].every((name,i)=>s.n.some(n=>n.name===name&&n.t===(i===3?'Output':'Input')&&n.w===(i===2?1:32))))
      throw Error('CPU needs combinational a[32], b[32], sub[1] → sum[32]');
    return {...unit,exec:(a,b,sub)=>unit.evaluate({a,b,sub:+sub}).out.sum|0};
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
  return {bench,initial,library,item,ports,child,inputs,outputs,compile,arithmetic,validate,validName,cut};
})();
