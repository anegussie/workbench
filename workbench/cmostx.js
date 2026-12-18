// Interactive CMOS transistor-level drill-down (PMOS/NMOS, 6T SRAM, 8T 2R1W RF, 16T DFF, TG MUX, 28T Mirror FA + MOSFET inspector + SPICE).
const CmosTx=(()=>{
  const cyan='var(--cyan)',gold='#eeb351',red='#f27b78',dim='var(--muted)';
  const lMin={sky130:130,gf180:180,n65:65,n28:28};
  const txt=(x,y,s,c='var(--text)',sz=12,anc='start')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anc+'" font-size="'+sz+'" fill="'+c+'">'+esc(s)+'</text>';
  const ln=(x1,y1,x2,y2,c,w=1.8,da='')=>'<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" stroke="'+c+'" stroke-width="'+w+'"'+da+'/>';
  // Each stage joins two switch networks at a named output. A space denotes
  // series devices, "+" parallel devices and "|" independent parallel paths.
  // The SVG and SPICE writer consume the same devices, including internal nets.
  function circuit(t,a,b,sel,q=a,m=a){
    const v={vdd:1,0:0,a,b,sel},inputs={a,b,sel},stages=[],devices=[];
    let out='y',note='',np=0,nn=0;
    function stage(y,value,up,down,top='vdd',bottom='0'){
      v[y]=value;
      const side=(spec,rail,pm)=>spec?spec.split('|').map(branch=>{
        let src=rail;
        const rows=branch.split(' ').map((row,i,all)=>{
          const dst=i===all.length-1?y:'z'+devices.length;
          const rowDevs=row.split('+').map(token=>{
            const p=token.includes(':')?token.startsWith('p:'):pm;
            const g=token.split(':').pop();
            const d={name:p?'Mp'+(++np):'Mn'+(++nn),g,p,s:src,d:dst};
            devices.push(d);return d;
          });
          src=dst;return rowDevs;
        });
        return {rows,cols:Math.max(...rows.map(r=>r.length))};
      }):[];
      stages.push({y,top,bottom,sides:[side(up,top,true),side(down,bottom,false)]});
    }
    const inv=(i,o)=>stage(o,1-v[i],i,i);
    const mux=(i,j,s,sb,o)=>stage(o,v[s]?v[j]:v[i],'n:'+sb+'+p:'+s,'n:'+s+'+p:'+sb,i,j);
    if(t==='Not'||t==='Buffer'){
      if(t==='Not')inv('a','y');else{inv('a','ab');inv('ab','y');}
    }else if(['And','Or','Nand','Nor'].includes(t)){
      const and=t==='And'||t==='Nand',neg=t[0]==='N';
      stage(neg?'y':'yb',1-(and?a&b:a|b),and?'a+b':'a b',and?'a b':'a+b');
      if(!neg)inv('yb','y');
    }else if(t==='Xor'||t==='Xnor'){
      inv('a','ab');inv('b','bb');
      mux('b','bb','a','ab',t==='Xor'?'y':'xy');
      if(t==='Xnor')inv('xy','y');
      note='A selects B or its complement through two transmission gates.';
    }else if(t==='Mux'){
      inv('sel','sb');mux('a','b','sel','sb','y');
    }else if(t==='Add'){
      // Cout = AB + Cin(A+B). Sum = ABCin + !Cout(A+B+Cin).
      // Both functions are self-dual in their stage inputs.
      delete inputs.sel;v.cin=inputs.cin=sel;
      const carry='a b|cin a+b',sum='a b cin|cb a+b+cin';
      stage('cb',1-((a&b)|(sel&(a|b))),carry,carry);
      inv('cb','cout');
      stage('sb',1-(a^b^sel),sum,sum);
      inv('sb','y');
      note='Carry mirror → CB → COUT. CB also gates the sum network. Y is the sum.';
    }else if(t==='RAM'||t==='RegFile'){
      out='q';v.q=a;inv('q','qb');inv('qb','q');
      stage('q',a,'','sel','', 'a');stage('qb',1-a,'','sel','', 'b');inputs.b=v.b=1-a;
      if(t==='RegFile'){
        stage('r1',a,'','vdd','','q');stage('r2',a,'','vdd','','q');
      }
      note='Cross-coupled latch with complementary write lines.'+(t==='RegFile'?' Two single-ended read ports are enabled.':'');
    }else if(t==='Sense'){
      // Differential NMOS input pair with a PMOS current mirror.
      inputs.b=v.b=1-a;
      stage('bias',1-a,'bias','a','vdd','tail');
      stage('y',a,'bias','b','vdd','tail');
      stage('tail',0,'','vdd');
      note='Differential sense amplifier with a PMOS mirror load. Logic states idealize the analog bias.';
    }else if(t==='Register'){
      inputs.cb=v.cb=1-sel;
      v.m=m;v.q=q;out='q';
      mux('a','m','sel','cb','mi');inv('mi','mb');inv('mb','m');
      mux('q','m','sel','cb','si');inv('si','qb');inv('qb','q');
      note='Master and slave latches with complementary external clocks. CLK low samples D, high transfers the master.';
    }else throw Error('Unknown CMOS cell '+t);
    for(const dev of devices)dev.on=dev.p?!v[dev.g]:!!v[dev.g];
    return {stages,devices,v,out,inputs,note};
  }
  function spiceNetlist(cell,nd,L){
    const {devices,v,out,inputs}=cell,V=nd.vdd;
    const lines=['* CMOS '+devices.length+'T ('+nd.name+')','VDD vdd 0 '+V];
    for(const [k,val] of Object.entries(inputs))lines.push('V'+k+' '+k+' 0 '+(val?V:0));
    lines.push('.model n1 nmos(level=1 vto='+(V*.24).toFixed(2)+' kp=180u)',
      '.model p1 pmos(level=1 vto='+(-V*.24).toFixed(2)+' kp=75u)');
    for(const {name,d,g,s,p} of devices)lines.push([name,d,g,s,p?'vdd p1':'0 n1','W='+L*(p?6:3)+'n','L='+L+'n'].join(' '));
    if(out==='q')lines.push('.nodeset '+['q','qb','m','mb'].filter(k=>k in v).map(k=>'v('+k+')='+V*v[k]).join(' '));
    return [...lines,'.op','.control','op','print v('+out+')'+('cout' in v?' v(cout)':''),'.endc','.end'].join('\n')+'\n';
  }
  function schematic(cell,selected,small=false){
    const {stages,v}=cell,step=small?36:64,pitch=small?52:114;
    const depth=Math.max(...stages.flatMap(st=>st.sides.flat().map(b=>b.rows.length)));
    const mid=depth*step+44,ht=mid*2;
    let left=4,svg='';
    const span=branches=>branches.reduce((n,b)=>n+b.cols,0);
    for(const {sides,y,top,bottom} of stages){
      const width=Math.max(...sides.map(span))*pitch,cx=left+width/2;
      const rail=(net,h,dy)=>{
        const c=net==='vdd'?red:net==='0'?dim:v[net]?cyan:gold;
        svg+=ln(left+6,h,left+width-6,h,c,2.5)+txt(cx,h+dy,net==='0'?'GND':net.toUpperCase()+(net==='vdd'?'':'='+v[net]),c,small?12:14,'middle');
      };
      svg+=ln(left+6,mid,left+width-6,mid,v[y]?cyan:gold,2.5);
      sides.forEach((branches,k)=>{
        if(!branches.length)return;
        const sign=k?1:-1,outer=mid+sign*(depth*step+22);
        rail(k?bottom:top,outer,k?16:-7);
        let x0=cx-span(branches)*pitch/2;
        for(const {rows,cols} of branches){
          const x=x0+cols*pitch/2;
          x0+=cols*pitch;
          const spacing=depth*step/rows.length;
          rows.forEach((row,i)=>{
            const yy=outer-sign*(7+(i+.5)*spacing),half=small?12:22;
            const from=yy+sign*(spacing/2-3),to=yy-sign*(spacing/2-3);
            const delta=(row.length-1)*pitch/2;
            svg+=ln(x,from,x,from+sign*(i?6:10),dim)+ln(x,to,x,to-sign*(i===rows.length-1?18:6),dim);
            if(delta)svg+=ln(x-delta,from,x+delta,from,dim)+ln(x-delta,to,x+delta,to,dim);
            row.forEach(({name,g,p,on},j)=>{
              const xx=x-delta+j*pitch,c=selected===name?gold:on?cyan:dim,r=small?2:3;
              const path='M'+xx+' '+from+'V'+(yy+sign*half)+'H'+(xx-7)+'V'+(yy-sign*half)+'H'+xx+'V'+to;
              svg+='<g'+(small?'':' data-mos="'+name+'" style="cursor:pointer"')+'><rect x="'+(xx-pitch/2+2)+'" y="'+(yy-half-3)+'" width="'+(pitch-4)+'" height="'+(2*half+6)+'" rx="5" fill="'+(selected===name?'rgba(238,179,81,.17)':on?'rgba(102,218,222,.08)':'transparent')+'"/>'+
                '<path d="'+path+'" stroke="'+c+'" stroke-width="'+(on?3:1.5)+'" fill="none"'+(on?'':' stroke-dasharray="3 2"')+'/>'+
                ln(xx-12,yy-half+2,xx-12,yy+half-2,c,2)+ln(xx-22,yy,xx-12,yy,c)+
                (p?'<circle cx="'+(xx-12-r)+'" cy="'+yy+'" r="'+r+'" stroke="'+c+'" fill="var(--bg)"/>':'')+
                txt(xx-23,yy+4,g.toUpperCase(),c,small?8:11,'end')+
                txt(xx+4,yy+(small?3:-2),small?(p?'P':'N'):name,c,small?10:12)+
                (small?'':txt(xx+4,yy+13,on?'ON':'OFF',c,10))+'</g>';
            });
          });
        }
      });
      const labelWidth=Math.min(width-8,(y.length+3)*(small?8:10));
      svg+='<rect x="'+(cx-labelWidth/2)+'" y="'+(mid-19)+'" width="'+labelWidth+'" height="18" rx="3" fill="var(--bg2)"/>'+
        txt(cx,mid-5,y.toUpperCase()+'='+v[y],v[y]?cyan:gold,small?12:14,'middle');
      left+=width+8;
    }
    return {svg,box:'0 0 '+left+' '+ht,width:left};
  }
  // Align complementary gates. Each FET gets an isolated diffusion island.
  // P and N terminal columns have distinct offsets so vertical M1 runs
  // can cross any horizontal M2 track without connecting except at a via.
  function stickSvg(cell,selected,net,vdd){
    const cols=[],tracks=new Map(),contacts=[];
    let labels='';
    const colors={poly:'#f07178',p:'#4fb783',n:'#dfaa4a',m1:'#669aff',m2:'#ac92ee'};
    const rect=(x,y,w,h,fill,extra='')=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+fill+'" '+extra+'/>';
    for(const dev of cell.devices){
      const row=dev.p?'p':'n';
      let col=cols.find(c=>c.g===dev.g&&!c[row]);
      if(!col){col={g:dev.g};cols.push(col);}
      col[row]=dev;
      for(const k of ['g','s','d']){
        const key=dev[k];
        if(key!=='0'&&key!=='vdd'&&!tracks.has(key))tracks.set(key,144+tracks.size*22);
      }
    }
    const w=194+cols.length*96,h=266+tracks.size*22;
    tracks.set('vdd',23);tracks.set('0',h-23);
    let svg=rect(8,42,w-16,85,'rgba(79,183,131,.07)','rx="5" stroke="'+colors.p+'" stroke-dasharray="5 4"')+
      txt(16,59,'N-Well (PMOS)',colors.p,11)+txt(16,h-54,'P-Substrate (NMOS)',colors.n,11);
    const matches=dev=>[dev.g,dev.s,dev.d].includes(net);
    cols.forEach((col,i)=>{
      const x=155+i*96;
      for(const dev of [col.p,col.n]){
        if(!dev)continue;
        const {name,p,g,s,d,on}=dev,y=p?87:h-87,off=p?32:18,dir=p?1:-1;
        const highlight=selected===name||matches(dev);
        labels+=txt(x,y-dir*22+(p?0:8),name+' · '+g.toUpperCase(),on?cyan:dim,12,'middle');
        svg+='<g data-mos="'+name+'" data-gate="'+g+'" data-source="'+s+'" data-drain="'+d+'" style="cursor:pointer"><title>'+
          name+' · G '+g+' · S '+s+' · D '+d+' · '+(on?'ON':'OFF')+'</title>'+
          rect(x-44,y-34,88,68,highlight?'rgba(238,179,81,.14)':'transparent','rx="5" stroke="'+(highlight?gold:'none')+'" stroke-width="2"')+
          rect(x-off-8,y-12,off*2+16,24,p?colors.p:colors.n,'rx="2"')+
          rect(x-5,p?y-17:y-34,10,51,colors.poly)+
          (on?rect(x-7,y-14,14,28,'none','stroke="'+cyan+'" stroke-width="2"'):'')+'</g>';
        for(const [pin,key,cx,cy] of [['s',s,x-off,y],['d',d,x+off,y],['g',g,x,y+dir*29]])
          contacts.push({name,pin,key,x:cx,y:cy});
      }
    });
    const tap=(key,y,c)=>{
      svg+=rect(w-68,y-10,50,20,c,'rx="3"')+txt(w-43,y+(key==='0'?-17:25),'Tap',dim,10,'middle');
      contacts.push({key,x:w-43,y,name:'body',pin:key});
    };
    tap('vdd',77,colors.n);tap('0',h-87,colors.p);
    let metal='',vias='';
    for(const [key,y] of tracks){
      const high=key===net,rail=key==='vdd'||key==='0',color=high?gold:colors.m2;
      const label=rail?(key==='vdd'?'VDD '+vdd+' V':'GND'):key.toUpperCase()+(key in cell.v?' = '+cell.v[key]:'');
      const taps=contacts.filter(c=>c.key===key);
      metal+='<g data-net="'+key+'" style="cursor:pointer"><title>'+label+' · '+taps.length+' contacts</title>'+
        rect(10,y-9,w-20,18,'transparent')+txt(17,y+4,label,high?gold:'var(--text)',12)+
        ln(105,y,w-15,y,color,rail?9:high?5:3)+'</g>';
      for(const c of taps){
        svg+=ln(c.x,c.y,c.x,y,high?gold:colors.m1,high?5:3,' pointer-events="none"');
        vias+='<g data-terminal="'+c.name+'.'+c.pin+'" data-track="'+key+'">'+
          rect(c.x-4,c.y-4,8,8,'#fff','stroke="#172239"')+
          rect(c.x-4,y-4,8,8,high?gold:colors.m1,'stroke="#fff" stroke-width="1.3"')+'</g>';
      }
    }
    svg='<g class="tx-devices">'+svg+'</g>'+metal+'<g pointer-events="none">'+vias+'<g stroke="var(--bg2)" stroke-width="3" paint-order="stroke">'+labels+'</g></g>';
    const legend=[['p','P diffusion'],['n','N diffusion'],['poly','Poly'],['m1','M1'],['m2','M2']].map(([k,label])=>
      '<span><i style="background:'+colors[k]+'"></i>'+label+'</span>').join('');
    return {svg,width:w,box:'0 0 '+w+' '+h,legend:'<div class="tx-key">'+legend+'<span>□ Contact / via</span></div>'};
  }
  function vtcSvg(vdd,vin,vout){
    const pts=[];for(let i=0;i<=16;i++){const x=i/16,y=0.5*(1-Math.tanh((x-0.5)*9));pts.push((22+x*136).toFixed(0)+','+(78-y*64).toFixed(0));}
    return '<svg viewBox="0 0 170 96" style="width:100%;max-height:92px"><rect x="22" y="14" width="136" height="64" fill="var(--bg)" stroke="var(--muted)"/>'+
      '<polyline points="'+pts.join(' ')+'" fill="none" stroke="'+cyan+'" stroke-width="2"/><line x1="90" y1="14" x2="90" y2="78" stroke="'+gold+'" stroke-dasharray="3 3"/>'+
      '<circle cx="'+(vin?158:22)+'" cy="'+(vout?14:78)+'" r="4.5" fill="'+gold+'"/>'+txt(90,11,'VM='+(vdd/2).toFixed(2)+'V',gold,9,'middle')+txt(90,91,'Vin (0→'+vdd+'V)',dim,9,'middle')+txt(4,48,'Vo',dim,9)+'</svg>';
  }
  function cells(ctx){
    const t=ctx.type;
    if(ctx.block===4)return [['And','Opcode AND'],['Nor','Branch NOR'],['Xnor','Compare']];
    if(t==='RegFile'||t==='RAM'||t==='ROM')return [[t==='RegFile'?t:'RAM',t==='RegFile'?'8T Bitcell':'6T SRAM'],['And','Wordline Decoder'],['Sense','Sense Amp']];
    if(t==='Add'||t==='Sub')return [['Add','28T Mirror FA'],['Xor','XOR Sum'],['Carry','Cout Carry'],
      ...(ctx.block===11?[['Mux','Sub MUX'],['Nor','Zero NOR']]:[])];
    if(t==='Mul')return [['And','Partial product'],['Add','Row adder'],['Xor','XOR Sum']];
    if(t==='Equal')return [['Xnor','Bit match'],['And','Reduce AND']];
    if(/Less/.test(t))return [['Add','Subtract'],['Carry','Cout Carry'],['Xor','Sign XOR']];
    if(/^(Shl|Shr|Sra)$/.test(t))return [0,1,2,3,4].map(i=>['Shift'+i,'Shift '+(1<<i)]);
    if(t==='Mux4')return [['Mux','Output MUX'],['Low','A / B'],['High','C / D']];
    if(t==='Register'||t==='Counter')return [['Register','16T DFF'],['Mux','Enable MUX']];
    return [[t,t]];
  }
  function kind(id){return id==='Carry'?'Add':/^(Shift|Low|High)/.test(id)?'Mux':id;}
  function slice(ctx,bit,id){
    const {a=0,b=0,type:t,sel=0,value=0}=ctx;
    const at=(word,i=bit)=>word>>>i&1;
    const sub=t==='Sub'||/Less/.test(t)||ctx.block===11&&sel;
    if(ctx.block===4){
      const diff=(a^99)&127;
      if(id==='And')return [1-at(diff),1-at(diff,(bit+1)%7),0];
      if(id==='Nor')return [+!!(diff&15),+!!(diff&112),0];
      return [at(a),at(99),0];
    }
    if(/RegFile|RAM|ROM/.test(t)){
      if(id==='And')return [at(ctx.addr,0),at(ctx.addr,1),0];
      return [at(value),1-at(value),sel];
    }
    if(t==='Register'||t==='Counter'){
      const data=t==='Counter'?value+1:a;
      return id==='Mux'?[at(value),at(data),sel]:[at(sel?data:value),0,sel];
    }
    if(id.startsWith('Shift')){
      const i=+id.slice(-1),n=1<<i,shift=k=>t==='Shl'?a<<k:t==='Shr'?a>>>k:(a<<(32-ctx.width)>>(32-ctx.width))>>k;
      return [at(shift(b&(n-1))),at(shift((b&(n-1))+n)),at(b,i)];
    }
    if(t==='Mux4'){
      if(id==='Low'||id==='High')return id==='Low'?[at(a),at(b),sel&1]:[at(ctx.c),at(ctx.d),sel&1];
      return [at(sel&1?b:a),at(sel&1?ctx.d:ctx.c),sel>>1];
    }
    if(t==='Equal'&&id==='And')return [+(at(a)===at(b)),+(((a^b)&(2**bit-1))===0),0];
    if(t==='Mul'){
      if(id==='And')return [at(a),b&1,0];
      // First two partial products in a shift-and-add multiplier.
      return slice({type:'Add',a:b&1?a:0,b:b&2?a<<1:0},bit,id);
    }
    if(t==='Add'||t==='Sub'||/Less/.test(t)){
      const mask=2**bit-1,rhs=sub?~b:b;
      if(id==='Mux')return [at(a+b),at(a-b),+!!sub];
      if(id==='Nor'){
        const y=(sub?a-b:a+b)&(2**(ctx.width||32)-1);
        return [+!!(y&65535),+!!(y>>>16),0];
      }
      if(id==='Xor'&&/Less/.test(t))return [at(a),at(b),0];
      const cin=+((a&mask)+(rhs&mask)+(+!!sub)>mask);
      return id==='Xor'?[at(a)^at(rhs),cin,0]:[at(a),at(rhs),cin];
    }
    return [at(a),at(b),sel&1];
  }
  function mini(ctx,bit,vdd){
    const id=cells(ctx)[0][0],cell=circuit(kind(id),...slice(ctx,bit,id));
    const view=schematic(cell,null,true);
    return '<svg viewBox="'+view.box+'" style="width:100%;max-height:136px" aria-label="Live CMOS network">'+view.svg+'</svg>'+
      '<small>'+cell.devices.length+'T · '+cell.out.toUpperCase()+'='+cell.v[cell.out]+' · '+(cell.v[cell.out]?vdd:0)+' V · cyan = on</small>';
  }
  function open(root,ctx,onBack,onStep){
    const nd=cpuNodes[ctx.node]||cpuNodes.sky130;
    const L=lMin[ctx.node]||130,Wn=L*3,Wp=L*6,vdd=nd.vdd,w=ctx.width||1;
    const grpMap=cells(ctx);
    let bit=Math.min(w-1,Math.max(0,ctx.bit||0)),id=grpMap[0][0],selMos=null,selNet=null,layoutMode=!!ctx.layout;
    let a,b,sel,qLat,mLat;
    function read(){
      [a,b,sel]=slice(ctx,bit,id);
      qLat=ctx.value>>>bit&1;mLat=a;
    }
    read();
    function render(){
      const t=kind(id),isRf=t==='RegFile',isSram=t==='RAM',isDff=t==='Register',isMux=t==='Mux',isArith=t==='Add';
      if(isDff){if(!sel)mLat=a;else qLat=mLat;}
      const cell=circuit(t,a,b,sel,qLat,mLat),tPerBit=cell.devices.length;
      const cellName=tPerBit+'T '+({RegFile:'2R1W RF Bitcell',RAM:'SRAM Bitcell',Register:'Master-Slave DFF',Mux:'TG MUX',Add:'Mirror FA',Xor:'TG-XOR',Xnor:'TG-XNOR',Sense:'Sense Amp'}[t]||t);
      const view=layoutMode?stickSvg(cell,selMos,selNet,vdd):schematic(cell,selMos),deck=spiceNetlist(cell,nd,L);
      const outVal=cell.v[id==='Carry'?'cout':cell.out],note=layoutMode?'Select a device or metal track to trace connections. Cyan marks enabled gates. Conceptual layout. Dimensions are illustrative.':cell.note+' Matching net labels connect stages. Cyan = enabled.';
      const dm=cell.devices.find(d=>d.name===selMos);
      if(dm){
        dm.type=dm.p?'PMOS':'NMOS';dm.W=dm.p?Wp:Wn;
        dm.gLabel=dm.g.toUpperCase()+'='+cell.v[dm.g];
        dm.vgs=dm.s in cell.v?((cell.v[dm.g]-cell.v[dm.s])*vdd).toFixed(2)+' V':'internal node';
        dm.ron=Math.round((dm.p?1800:750)*(L/dm.W)*10);
      }
      const areaUm2=(tPerBit*(L/1000)*(L/1000)*48).toFixed(2),cFf=(tPerBit*(L/130)*1.8).toFixed(1),eFj=(+cFf*vdd*vdd).toFixed(1);
      const qa=(s,f)=>root.querySelectorAll(s).forEach(f),q=id=>root.querySelector('#'+id);
      const act=(on,ex='')=>'aria-pressed="'+on+'" class="'+(ex?ex+' ':'')+(on?'dg-on':'')+'"';
      const bitSel=w>1?'<button id="txPrev" aria-label="Prev">◀</button><select id="txBit" aria-label="Bit">'+Array.from({length:w},(_,i)=>'<option value="'+i+'"'+(i===bit?' selected':'')+'>B'+i+'</option>').join('')+'</select><button id="txNext" aria-label="Next">▶</button>':'';
      const picker=ctx.gates?.length?'<label>Gate <select id="txGate">'+
        (ctx.blockCells?'<option value="0">Block cells</option>':'')+
        (ctx.selected===-1?'<option selected disabled>Wire probe</option>':'')+
        ctx.gates.map(([key,name])=>icOption(key,name,ctx.selected)).join('')+'</select></label>':'';
      const bitWord=/RegFile|RAM|ROM/.test(ctx.type)?ctx.value:ctx.a;
      const bitStrip=w>1?'<div class="dg-word"><small>'+(/RegFile|RAM|ROM/.test(ctx.type)?'Q':'A')+'</small>'+
        Array.from({length:w},(_,j)=>{const i=w-1-j,v=(bitWord>>>i)&1;return '<button data-bit="'+i+'" '+act(i===bit,'dg-bit')+'>'+v+'</button>';}).join('')+'</div>':'';
      const pathHtml=(ctx.path||[]).map((p,idx)=>'<button data-path="'+idx+'">'+esc(p)+'</button> › ').join('');
      const cellStrip=grpMap.length>1?'<div class="ic-actions"><small>Sub-cell:</small>'+grpMap.map(([ct,lb])=>'<button data-cell="'+ct+'" '+act(id===ct)+'>'+lb+'</button>').join('')+'</div>':'';
      const sx=root.querySelector('.tx-scroll')?.scrollLeft||0;
      root.innerHTML='<div class="ic-actions"><small>Level:</small><button id="txCpu">1. Arch</button> › '+pathHtml+'<button id="txBack">2. '+esc(ctx.sheetName)+'</button> › '+
        '<button id="txSch" '+act(!layoutMode)+'>3. CMOS ('+esc(ctx.partName)+')</button> › <button id="txLayout" '+act(layoutMode)+'>4. Stick Layout</button>'+
        (onStep?'<button id="txStep">Step CPU ⏭</button><small class="u-mut">'+(ctx.instr?'C'+ctx.cycle+' · '+esc(ctx.instr):'')+'</small>':'')+'</div>'+
        cellStrip+'<div class="ic-actions">'+picker+bitSel+'<button id="txSpice">SPICE</button><button id="txRun" data-needs="ngspice">ngspice</button><button id="txStudio">Studio</button>'+
        '<small id="txMsg" class="u-mut"></small></div>'+bitStrip+
        '<div class="ic-bar"><strong>'+esc(ctx.partName)+' · '+esc(cellName)+(w>1?' ['+bit+']':'')+'</strong>'+
        '<button id="txA">'+(isSram||isRf?'Q':isDff?'D':'A')+'='+a+'</button>'+(!['Not','Buffer','Sense'].includes(t)&&!isSram&&!isRf&&!isDff?'<button id="txB">B='+b+'</button>':'')+
        (isSram||isRf||isMux||isDff||isArith?'<button id="txS">'+(isRf?'WWL':isSram?'WL':isDff?'CLK':isMux?'Sel':'Cin')+'='+sel+'</button>':'')+
        '<span>'+(id==='Carry'?'COUT':'OUT')+' = <strong style="color:var(--cyan)">'+outVal+'</strong> ('+(outVal?vdd:0)+'V)'+(isArith?' · '+(id==='Carry'?'Sum = '+cell.v.y:'Cout = '+cell.v.cout):'')+'</span></div>'+
        '<div class="dg-layout"><section class="dg-grid"><div class="tx-scroll" style="overflow:auto"><svg id="txSvg" viewBox="'+view.box+'" aria-label="CMOS transistors" style="display:block;width:100%;min-width:'+(view.width*.84)+'px;max-height:490px">'+view.svg+'</svg></div>'+(view.legend||'')+'<p>'+esc(note)+'</p></section>'+
        '<aside class="dg-info">'+(layoutMode&&selNet?'<h4>Net '+selNet.toUpperCase()+'</h4>'+icTable(['Device','Terminal'],cell.devices.flatMap(d=>['g','s','d'].filter(k=>d[k]===selNet).map(k=>[d.name,k.toUpperCase()]))):'')+(dm?'<h4>MOSFET '+esc(dm.name)+' ('+dm.type+')</h4>'+icTable(['Param','Val'],[['State',dm.on?'ON':'OFF'],['Gate',dm.gLabel],['Drain / source',dm.d+' / '+dm.s],['V_GS',dm.vgs],['W/L',dm.W+'/'+dm.L+' nm'],['R_on',dm.on?dm.ron+' Ω':'∞']]):'')+
        '<h4>Inverter VTC reference</h4>'+vtcSvg(vdd,a,outVal)+'<h4>Silicon & Sizing</h4>'+
        icTable(['Param','Val'],[['Node',nd.name],['L_min',L+' nm'],['Wn/Wp',Wn+'/'+Wp+' nm'],['V_DD',vdd+' V'],['Selected cell',tPerBit+'T'],['Area',areaUm2+' µm²'],['C/E',cFf+' fF · '+eFj+' fJ'],['t_pd',Math.round(nd.fo4Ps*(tPerBit/4))+' ps']])+
        '<p><small>Click any MOSFET for V_GS/R_on.</small></p></aside></div>';
      root.querySelector('.tx-scroll').scrollLeft=sx;
      const bar=root.querySelector('.dg-word'),active=bar?.querySelector('.dg-on');
      if(active)bar.scrollLeft=active.offsetLeft-bar.offsetLeft-bar.clientWidth/2;
      if(q('txGate'))q('txGate').onchange=e=>ctx.pickGate(+e.target.value,layoutMode);
      const setBit=i=>{bit=(i+w)%w;read();ctx.onBit?.(bit);render();};
      q('txBack').onclick=()=>onBack(false);q('txCpu').onclick=()=>onBack(true);q('txSch').onclick=()=>{layoutMode=false;render();};q('txA').onclick=()=>{a^=1;render();};
      if(q('txB')) q('txB').onclick=()=>{b^=1;render();};if(q('txS')) q('txS').onclick=()=>{sel^=1;render();};
      if(q('txBit')) q('txBit').onchange=e=>setBit(+e.target.value);if(q('txPrev')) q('txPrev').onclick=()=>setBit(bit-1);if(q('txNext')) q('txNext').onclick=()=>setBit(bit+1);
      if(q('txLayout')) q('txLayout').onclick=()=>{layoutMode=true;render();};
      if(onStep){
        const move=at=>{
          const nx=onStep(at);
          if(nx){Object.assign(ctx,nx);read();}
          render();
        };
        q('txStep').onclick=()=>move();
        ctx.timeline?.(move);
      }
      qa('[data-path]',el=>el.onclick=()=>onBack(+el.dataset.path));qa('[data-cell]',el=>el.onclick=()=>{id=el.dataset.cell;selMos=selNet=null;read();render();});
      qa('[data-bit]',el=>el.onclick=()=>setBit(+el.dataset.bit));qa('[data-mos]',g=>{g.onclick=()=>{selNet=null;selMos=g.dataset.mos;render();};});
      qa('[data-net]',el=>el.onclick=()=>{selMos=null;selNet=selNet===el.dataset.net?null:el.dataset.net;render();});
      q('txSpice').onclick=()=>downloadText(ctx.partName+'_'+t.toLowerCase()+'.cir',deck,'text/plain');
      q('txRun').onclick=()=>typeof WorkbenchHub!=='undefined'&&WorkbenchHub.runLocalSpice(deck,q('txMsg'));
      q('txStudio').onclick=()=>{const p=typeof StudioExport!=='undefined'&&StudioExport.importSpice?.(deck);if(p&&typeof SchematicStudio!=='undefined'){p.name=ctx.partName;SchematicStudio.openProject(p);document.querySelector('[data-tab="studio"]')?.click();}};
    }
    render();
  }
  return {open,mini,slice};
})();
