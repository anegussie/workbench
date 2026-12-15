// Interactive CMOS transistor-level drill-down (PMOS/NMOS, 6T SRAM, 8T 2R1W RF, 16T DFF, TG MUX, 28T Mirror FA + MOSFET inspector + SPICE).
const CmosTx=(()=>{
  const cyan='var(--cyan)',gold='#eeb351',red='#f27b78',dim='var(--muted)';
  const lMin={sky130:130,gf180:180,n65:65,n28:28};
  const txt=(x,y,s,c='var(--text)',sz=12,anc='start')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anc+'" font-size="'+sz+'" fill="'+c+'">'+esc(s)+'</text>';
  const ln=(x1,y1,x2,y2,c,w=1.8,da='')=>'<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" stroke="'+c+'" stroke-width="'+w+'"'+da+'/>';
  function spiceNetlist(kind,nd,vdd,L,Wn,Wp,a,b,sel){
    const m=(n,d,g,s,bk,tp,w)=>'M'+n+' '+d+' '+g+' '+s+' '+bk+' '+tp+' W='+w+'n L='+L+'n';
    const inv=(p,i,o)=>[m('p'+p,o,i,'vdd','vdd','p1',Wp),m('n'+p,o,i,'0','0','n1',Wn)];
    const h=['* CMOS '+kind+' ('+nd.name+')','VDD vdd 0 '+vdd,'VA a 0 '+(a?vdd:0),'VB b 0 '+(b?vdd:0),'VS sel 0 '+(sel?vdd:0),
      '.model n1 nmos(level=1 vto='+(vdd*0.24).toFixed(2)+' kp=180u)','.model p1 pmos(level=1 vto='+(-vdd*0.24).toFixed(2)+' kp=75u)'];
    const nand=o=>[m('p1',o,'a','vdd','vdd','p1',Wp),m('p2',o,'b','vdd','vdd','p1',Wp),m('n1',o,'a','nm','0','n1',Wn*2),m('n2','nm','b','0','0','n1',Wn*2)];
    const nor=o=>[m('p1','pm','a','vdd','vdd','p1',Wp*2),m('p2',o,'b','pm','vdd','p1',Wp*2),m('n1',o,'a','0','0','n1',Wn),m('n2',o,'b','0','0','n1',Wn)];
    const bd=kind==='Not'?inv(1,'a','y'):kind==='Nand'?nand('y'):kind==='And'?[...nand('yb'),...inv(3,'yb','y')]:
      kind==='Nor'?nor('y'):kind==='Or'?[...nor('yb'),...inv(3,'yb','y')]:
      kind==='Mux'?[...inv('s','sel','sb'),m('n0','y','sb','a','0','n1',Wn),m('p0','y','sel','a','vdd','p1',Wp),m('n1','y','sel','b','0','n1',Wn),m('p1','y','sb','b','vdd','p1',Wp)]:
      [...inv(1,'qb','q'),...inv(2,'q','qb'),m('a1','bl','sel','q','0','n1',Wn),m('a2','blb','sel','qb','0','n1',Wn)];
    return [...h,...bd,'.op','.control','op','print v(y) v(q)','.endc','.end'].join('\n')+'\n';
  }
  function stickSvg(t,a,b,sel,outVal,vdd){
    const g1=a?cyan:red,g2=b?cyan:red,go=outVal?cyan:dim;
    const cols=t==='Not'?[['A='+a,g1,240,a]]:[['A='+a,g1,190,a],['B='+b,g2,330,b],...(t==='And'||t==='Or'||/Mux|RAM|Reg/.test(t)?[['S='+sel,sel?cyan:red,470,sel]]:[])];
    const r=(x,y,w,h,f,ex='')=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+f+'"'+ex+'/>';
    return r(50,54,560,106,'rgba(238,179,81,.09)',' rx="8" stroke="#eeb351" stroke-dasharray="5 4"')+txt(58,70,'N-Well (PMOS)',gold,10)+
      r(50,24,560,14,'#4f83f1')+txt(58,35,'M1 VDD '+vdd+'V','#fff',10)+r(50,324,560,14,'#4f83f1')+txt(58,335,'M1 GND','#fff',10)+
      r(110,96,440,24,'#38a169',' rx="4"')+txt(116,112,'P-Diff','#000',10)+r(110,236,440,24,'#d69e2e',' rx="4"')+txt(116,252,'N-Diff','#000',10)+
      cols.map(([lb,cl,x,v])=>r(x,72,14,214,cl,' rx="2"')+txt(x+7,68,lb,cl,11,'middle')+r(x-34,103,10,10,'#fff')+r(x-34,243,10,10,'#fff')+r(x-2,v?234:94,18,28,'none',' rx="3" stroke="'+cyan+'" stroke-width="2.5"')).join('')+
      '<path d="M510 108V248M510 178H590" stroke="'+go+'" stroke-width="5" fill="none"/>'+txt(596,182,'OUT='+outVal,go,12);
  }
  function vtcSvg(vdd,vin,vout){
    const pts=[];for(let i=0;i<=16;i++){const x=i/16,y=0.5*(1-Math.tanh((x-0.5)*9));pts.push((22+x*136).toFixed(0)+','+(78-y*64).toFixed(0));}
    return '<svg viewBox="0 0 170 96" style="width:100%;max-height:92px"><rect x="22" y="14" width="136" height="64" fill="var(--bg)" stroke="var(--muted)"/>'+
      '<polyline points="'+pts.join(' ')+'" fill="none" stroke="'+cyan+'" stroke-width="2"/><line x1="90" y1="14" x2="90" y2="78" stroke="'+gold+'" stroke-dasharray="3 3"/>'+
      '<circle cx="'+(vin?158:22)+'" cy="'+(vout?14:78)+'" r="4.5" fill="'+gold+'"/>'+txt(90,11,'VM='+(vdd/2).toFixed(2)+'V',gold,9,'middle')+txt(90,91,'Vin (0→'+vdd+'V)',dim,9,'middle')+txt(4,48,'Vo',dim,9)+'</svg>';
  }
  function mini(t,a,b,sel,vdd){
    const y=t==='Not'?a^1:t==='Nand'?(a&b)^1:t==='And'?a&b:t==='Nor'?(a|b)^1:t==='Or'?a|b:t==='Mux'?(sel?b:a):a^b,pOn=!a,nOn=!!a;
    const bx=(yy,lb,on)=>'<rect x="64" y="'+yy+'" width="52" height="22" rx="4" fill="'+(on?'rgba(137,224,233,.2)':'var(--bg)')+'" stroke="'+(on?cyan:dim)+'"/>'+txt(90,yy+15,lb+(on?' ON':' OFF'),on?cyan:dim,9,'middle');
    return '<svg viewBox="0 0 210 110" style="width:100%;max-height:110px">'+ln(10,14,195,14,red,2)+ln(10,96,195,96,dim,2)+
      ln(90,14,90,96,y?cyan:dim,1.6)+ln(90,55,165,55,y?cyan:dim,2)+bx(24,'PMOS',pOn)+bx(64,'NMOS',nOn)+
      txt(168,59,'Y='+y,y?cyan:gold,11)+txt(12,11,'VDD '+vdd+'V',red,9)+txt(12,107,'GND',dim,9)+'</svg>';
  }
  function open(root,ctx,onBack,onStep){
    const t=ctx.type,nd=(typeof cpuNodes!=='undefined'&&cpuNodes[ctx.node])||{name:'SKY130 (130 nm)',vdd:1.8,fo4Ps:65};
    const L=lMin[ctx.node]||130,Wn=L*3,Wp=L*6,vdd=nd.vdd,w=ctx.width||1;
    let bit=Math.min(w-1,Math.max(0,ctx.bit||0)),a=((ctx.a>>>bit)&1),b=((ctx.b>>>bit)&1),sel=ctx.sel?1:0,qLat=a,mLat=a,selMos=null,layoutMode=!!ctx.layout;
    const isRf=t==='RegFile',isSram=t==='RAM'||t==='ROM',isDff=t==='Register'||t==='Counter',isMux=/Mux/.test(t),isArith=/Add|Sub|Equal|Less|Mul|Sh/.test(t);
    const cellName=isRf?'8T 2R1W RF Bitcell':isSram?'6T SRAM Bitcell':isDff?'16T Master-Slave DFF':isMux?'6T TG MUX':isArith?'28T Mirror FA':t;
    const tPerBit=isRf?8:isSram?6:isDff?16:isMux?6:isArith?28:{Not:2,Nand:4,Nor:4,And:6,Or:6,Xor:10,Xnor:10}[t]||4;
    const spKind=isSram||isRf?'SRAM':isMux?'Mux':['Not','Nand','Nor','And','Or'].includes(t)?t:'Nand';
    function render(){
      const devs={};
      function mos(x,y,pmos,gLabel,on,name){
        const isS=selMos===name,c=isS?gold:on?cyan:dim,da=on?'':' stroke-dasharray="3 3"';
        const W=pmos?Wp:Wn,ron=on?Math.round((pmos?1800:750)*(L/W)*10):Infinity;
        devs[name]={name,type:pmos?'PMOS':'NMOS',on,gLabel,vgs:pmos?(on?-vdd:0):(on?vdd:0),W,L,ron};
        const bub=pmos?'<circle cx="'+(x-14)+'" cy="'+y+'" r="4.5" fill="var(--bg)" stroke="'+c+'" stroke-width="1.8"/>':'';
        return '<g data-mos="'+name+'" style="cursor:pointer"><rect x="'+(x-38)+'" y="'+(y-24)+'" width="88" height="48" fill="transparent"/><path d="M'+(x-36)+' '+y+'H'+(pmos?x-19:x-10)+'M'+(x-10)+' '+(y-14)+'V'+(y+14)+'M'+(x-4)+' '+(y-12)+'H'+(x+16)+'V'+(y-24)+'M'+(x-4)+' '+(y+12)+'H'+(x+16)+'V'+(y+24)+'" stroke="'+c+'" stroke-width="1.8" fill="none"/>'+
          bub+ln(x-4,y-16,x-4,y+16,c,2.4,da)+'<circle cx="'+(x+16)+'" cy="'+y+'" r="3.5" fill="'+(on?cyan:'none')+'" stroke="'+c+'" stroke-width="1.4"/>'+
          txt(x-40,y+4,gLabel,on?gold:dim,12,'end')+txt(x+24,y-2,name,c,11)+txt(x+24,y+12,on?'ON':'OFF',on?cyan:dim,10)+'</g>';
      }
      let svg=ln(40,34,600,34,red,2.6)+txt(606,38,'VDD '+vdd+'V',red)+ln(40,330,600,330,dim,2.6)+txt(606,334,'GND',dim),outVal=0,note='';
      const wire=(d,on)=>'<path d="'+d+'" stroke="'+(on?cyan:dim)+'" stroke-width="'+(on?2.6:1.6)+'" fill="none"/>';
      const col=(x,g,v,p,n)=>wire('M'+(x+16)+' 34V86M'+(x+16)+' 134V226M'+(x+16)+' 274V330',true)+mos(x,110,true,g,!v,p)+mos(x,250,false,g,!!v,n);
      const invOut=(yb,y)=>col(440,'~Y='+yb,yb,'Mp3','Mn3')+wire('M456 180H565',y)+txt(570,185,'Y='+y,y?cyan:gold,14);
      if(t==='Not'){
        outVal=a^1;
        svg+=col(250,'A='+a,a,'Mp1','Mn1')+wire('M266 180H470',outVal)+txt(480,185,'Y='+outVal+' ('+(outVal?vdd:0)+'V)',outVal?cyan:gold,14);
        note='2T Inverter: PMOS pulls Y→VDD (A=0); NMOS pulls Y→GND (A=1).';
      }else if(t==='Nand'||t==='And'){
        const yb=(a&b)^1;outVal=t==='And'?yb^1:yb;
        svg+=wire('M196 34V86M316 34V86M196 134V166H316V134M256 166V196M256 244V260M256 308V330',true)+
          mos(180,110,true,'A='+a,!a,'Mp1')+mos(300,110,true,'B='+b,!b,'Mp2')+mos(240,220,false,'A='+a,!!a,'Mn1')+mos(240,284,false,'B='+b,!!b,'Mn2')+
          (t==='And'?wire('M256 166H404',true)+invOut(yb,outVal):wire('M256 166H480',yb)+txt(490,170,'Y='+yb,yb?cyan:gold,14));
        note=t==='And'?'6T CMOS AND2 = 4T NAND2 + 2T inverter.':'4T Static CMOS NAND2: parallel PMOS pull-up, series NMOS pull-down.';
      }else if(t==='Nor'||t==='Or'){
        const yb=(a|b)^1;outVal=t==='Or'?yb^1:yb;
        svg+=wire('M256 34V60M256 108V122M256 170V196H196V226M256 196H316V226M196 274V330M316 274V330',true)+
          mos(240,84,true,'A='+a,!a,'Mp1')+mos(240,146,true,'B='+b,!b,'Mp2')+mos(180,250,false,'A='+a,!!a,'Mn1')+mos(300,250,false,'B='+b,!!b,'Mn2')+
          (t==='Or'?wire('M256 196H404',true)+invOut(yb,outVal):wire('M256 196H480',yb)+txt(490,200,'Y='+yb,yb?cyan:gold,14));
        note=t==='Or'?'6T CMOS OR2 = 4T NOR2 + 2T inverter.':'4T Static CMOS NOR2: series PMOS pull-up, parallel NMOS pull-down.';
      }else if(isSram||isRf){
        const q=a,qb=a^1,wl=sel;outVal=q;
        svg+=col(180,'QB='+qb,qb,'M1(P)','M2(N)')+col(360,'Q='+q,q,'M3(P)','M4(N)')+
          wire('M196 180H300M376 180H260',true)+wire('M60 180H196',wl&&q)+wire('M376 180H520',wl&&qb)+
          mos(110,180,false,(isRf?'WWL=':'WL=')+wl,!!wl,'M5(W1)')+mos(460,180,false,(isRf?'WWL=':'WL=')+wl,!!wl,'M6(W2)')+
          (isRf?mos(540,115,false,'RWL1=1',true,'M7(R1)')+mos(540,245,false,'RWL2=1',true,'M8(R2)')+txt(595,119,'RBL1='+q,q?cyan:dim,11)+txt(595,249,'RBL2='+q,q?cyan:dim,11):txt(48,162,'BL',wl?cyan:dim)+txt(526,162,'BLB',wl?cyan:dim))+
          txt(280,174,'Q='+q+' QB='+qb,gold,12,'middle');
        note=isRf?'8T 2R1W RF Bitcell: 4T latch + 2T write (WWL) + 2T decoupled reads (RBL1/2).':'6T SRAM Bitcell: 4T latch (M1–M4) + 2T access NMOS (M5–M6) on WL.';
      }else if(isMux){
        outVal=sel?b:a;const sb=sel^1;
        svg+=wire('M110 110H240',!sel&&a)+wire('M110 250H240',sel&&b)+wire('M280 110H430V180H525',!sel&&a)+wire('M280 250H430V180H525',sel&&b)+
          mos(260,110,false,'~S='+sb,!!sb,'TG0(N)')+mos(360,110,true,'S='+sel,!sel,'TG0(P)')+
          mos(260,250,false,'S='+sel,!!sel,'TG1(N)')+mos(360,250,true,'~S='+sb,!!sel,'TG1(P)')+
          txt(55,114,'A='+a,a?cyan:dim,13)+txt(55,254,'B='+b,b?cyan:dim,13)+txt(532,185,'Y='+outVal,outVal?cyan:gold,14);
        note='6T TG 2:1 MUX: Complementary NMOS/PMOS pass full rail-to-rail logic.';
      }else if(isDff){
        if(!sel) mLat=a; else qLat=mLat;
        outVal=qLat;
        svg+=wire('M95 180H180',!sel&&a)+wire('M220 180H350',true)+wire('M390 180H550',qLat)+
          mos(140,180,false,'~CLK='+(sel^1),!sel,'TG_M')+col(240,'M='+mLat,mLat,'MpM','MnM')+
          mos(350,180,false,'CLK='+sel,!!sel,'TG_S')+col(450,'Q='+qLat,qLat,'MpS','MnS')+
          txt(44,184,'D='+a,a?cyan:dim,13)+txt(256,168,'M='+mLat,gold,11)+txt(555,185,'Q='+qLat,qLat?cyan:gold,14);
        note='16T Master-Slave DFF: CLK=0 samples D→M; CLK=1 transfers M→Q.';
      }else{
        outVal=t==='Xor'?(a^b):t==='Xnor'?(a^b)^1:(a^b^sel);
        const cout=(a&b)|(sel&(a^b));
        svg+=col(180,'A='+a,a,'MpA','MnA')+col(310,'B='+b,b,'MpB','MnB')+col(440,(isArith?'Cin=':'~B=')+(isArith?sel:b^1),isArith?sel:b^1,'MpC','MnC')+
          wire('M456 180H555',outVal)+txt(560,185,(isArith?'S='+outVal+' Co='+cout:'Y='+outVal),outVal?cyan:gold,13);
        note=isArith?'28T Mirror Full-Adder bit-slice (Cout + Sum).':'10T CMOS '+t+' pull-up/pull-down tree.';
      }
      const deck=spiceNetlist(spKind,nd,vdd,L,Wn,Wp,a,b,sel),dm=selMos&&devs[selMos];
      const flow='<style>@keyframes txF{to{stroke-dashoffset:-24}}.tx-flow{stroke-dasharray:6 6;animation:txF .9s linear infinite}</style>'+
        '<path class="tx-flow" d="'+(outVal?'M60 34H256V180H470':'M470 180H256V330H60')+'" stroke="'+(outVal?cyan:gold)+'" stroke-width="2.6" fill="none" opacity=".75"/>'+
        txt(110,outVal?24:352,outVal?'▼ Pull-UP (VDD → OUT = '+vdd+'V)':'▼ Pull-DOWN (OUT → GND = 0V)',outVal?cyan:gold,11);
      svg+=flow;
      const areaUm2=(tPerBit*(L/1000)*(L/1000)*48).toFixed(2),cFf=(tPerBit*(L/130)*1.8).toFixed(1),eFj=(+cFf*vdd*vdd).toFixed(1);
      const bitSel=w>1?'<button id="txPrev" aria-label="Prev bit">◀</button><select id="txBit" aria-label="Bit">'+Array.from({length:w},(_,i)=>'<option value="'+i+'"'+(i===bit?' selected':'')+'>B'+i+'</option>').join('')+'</select><button id="txNext" aria-label="Next bit">▶</button>':'';
      const bitStrip=w>1?'<div class="ic-actions" style="gap:2px"><small>Bits:</small>'+
        Array.from({length:w},(_,j)=>{const i=w-1-j,v=(ctx.a>>>i)&1;return '<button data-bit="'+i+'" aria-pressed="'+(i===bit)+'" class="dg-bit'+(i===bit?' dg-on':'')+'" title="B'+i+':'+v+'">'+v+'</button>';}).join('')+'</div>':'';
      root.innerHTML='<div class="ic-actions"><small>Level:</small>'+
        '<button id="txCpu">1. Arch</button> › <button id="txBack">2. '+esc(ctx.sheetName)+'</button> › '+
        '<button id="txSch" aria-pressed="'+!layoutMode+'" class="'+(!layoutMode?'dg-on':'')+'">3. CMOS ('+esc(ctx.partName)+')</button> › '+
        '<button id="txLayout" aria-pressed="'+layoutMode+'" class="'+(layoutMode?'dg-on':'')+'">4. Stick Layout</button>'+
        (onStep?'<button id="txStep">Step CPU ⏭</button><small class="u-mut">'+(ctx.instr?'C'+ctx.cycle+' · '+esc(ctx.instr):'')+'</small>':'')+'</div>'+
        '<div class="ic-actions">'+bitSel+'<button id="txSpice">SPICE</button><button id="txRun">ngspice</button><button id="txStudio">Studio</button>'+
        '<small id="txMsg" class="u-mut"></small></div>'+bitStrip+
        '<div class="ic-bar"><strong>'+esc(ctx.partName)+' · '+esc(cellName)+(w>1?' ['+bit+']':'')+'</strong>'+
        '<button id="txA">'+(isSram||isRf?'Q':isDff?'D':'A')+'='+a+'</button>'+
        (t!=='Not'&&!isSram&&!isRf&&!isDff?'<button id="txB">B='+b+'</button>':'')+
        (isSram||isRf||isMux||isDff||isArith?'<button id="txS">'+(isRf?'WWL':isSram?'WL':isDff?'CLK':isMux?'Sel':'Cin')+'='+sel+'</button>':'')+
        '<span>OUT = <strong style="color:var(--cyan)">'+outVal+'</strong> ('+(outVal?vdd:0)+'V)</span></div>'+
        '<div class="dg-layout"><section class="dg-grid"><svg id="txSvg" viewBox="0 0 660 364" aria-label="CMOS transistors" style="width:100%;max-height:430px">'+(layoutMode?stickSvg(t,a,b,sel,outVal,vdd):svg)+'</svg><p>'+esc(note)+'</p></section>'+
        '<aside class="dg-info">'+(dm?'<h4>MOSFET '+esc(dm.name)+' ('+dm.type+')</h4>'+icTable(['Param','Val'],[['State',dm.on?'ON':'OFF'],['Gate',dm.gLabel],['V_GS',dm.vgs+' V'],['W/L',dm.W+'/'+dm.L+' nm'],['R_on',dm.on?dm.ron+' Ω':'∞']]):'')+
        '<h4>VTC Curve</h4>'+vtcSvg(vdd,a,outVal)+
        '<h4>Silicon & Sizing</h4>'+
        icTable(['Param','Val'],[['Node',nd.name],['L_min',L+' nm'],['Wn/Wp',Wn+'/'+Wp+' nm'],['V_DD',vdd+' V'],['Cell',tPerBit+'T×'+w+' = '+(tPerBit*w)+'T'],['Area',areaUm2+' µm²'],['C_load / E_sw',cFf+' fF · '+eFj+' fJ'],['t_pd',Math.round(nd.fo4Ps*(tPerBit/4))+' ps']])+
        '<p><small>Click any MOSFET for V_GS/R_on.</small></p></aside></div>';
      const q=id=>root.querySelector('#'+id);
      q('txBack').onclick=()=>onBack(false);
      q('txCpu').onclick=()=>onBack(true);
      q('txSch').onclick=()=>{layoutMode=false;render();};
      q('txA').onclick=()=>{a^=1;render();};
      if(q('txB')) q('txB').onclick=()=>{b^=1;render();};
      if(q('txS')) q('txS').onclick=()=>{sel^=1;render();};
      const setBit=i=>{bit=(i+w)%w;a=(ctx.a>>>bit)&1;b=(ctx.b>>>bit)&1;ctx.onBit?.(bit);render();};
      if(q('txBit')) q('txBit').onchange=e=>setBit(+e.target.value);
      if(q('txPrev')) q('txPrev').onclick=()=>setBit(bit-1);
      if(q('txNext')) q('txNext').onclick=()=>setBit(bit+1);
      root.querySelectorAll('[data-bit]').forEach(el=>el.onclick=()=>setBit(+el.dataset.bit));
      if(q('txLayout')) q('txLayout').onclick=()=>{layoutMode=!layoutMode;render();};
      if(q('txStep')&&onStep) q('txStep').onclick=()=>{const nx=onStep();if(nx){Object.assign(ctx,nx);a=(ctx.a>>>bit)&1;b=(ctx.b>>>bit)&1;sel=ctx.sel?1:0;}render();};
      q('txSpice').onclick=()=>downloadText(ctx.partName+'_'+t.toLowerCase()+'.cir',deck,'text/plain');
      q('txRun').onclick=()=>typeof WorkbenchHub!=='undefined'&&WorkbenchHub.runLocalSpice(deck,q('txMsg'));
      q('txStudio').onclick=()=>{
        const p=typeof StudioExport!=='undefined'&&StudioExport.importSpice?.(deck);
        if(p&&typeof SchematicStudio!=='undefined'){p.name=ctx.partName;SchematicStudio.openProject(p);document.querySelector('[data-tab="studio"]')?.click();}
      };
      root.querySelectorAll('[data-mos]').forEach(g=>g.onclick=()=>{selMos=g.dataset.mos;render();});
    }
    render();
  }
  return {open,mini};
})();
