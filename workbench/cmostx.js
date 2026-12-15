// Interactive CMOS transistor-level drill-down (PMOS/NMOS, 6T SRAM, TG MUX, DFF, Mirror FA + SPICE export).
const CmosTx=(()=>{
  const cyan='var(--cyan)',gold='#eeb351',red='#f27b78',dim='var(--muted)';
  const lMin={sky130:130,gf180:180,n65:65,n28:28};
  const txt=(x,y,s,c='var(--text)',sz=12,anc='start')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anc+'" font-size="'+sz+'" fill="'+c+'">'+esc(s)+'</text>';
  const ln=(x1,y1,x2,y2,c,w=1.8,da='')=>'<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" stroke="'+c+'" stroke-width="'+w+'"'+da+'/>';
  function mos(x,y,pmos,gLabel,on,name){
    const c=on?cyan:dim,da=on?'':' stroke-dasharray="3 3"';
    const bub=pmos?'<circle cx="'+(x-14)+'" cy="'+y+'" r="4.5" fill="var(--bg)" stroke="'+c+'" stroke-width="1.8"/>':'';
    return '<g>'+ln(x-36,y,pmos?x-19:x-10,y,c)+bub+ln(x-10,y-14,x-10,y+14,c,2.2)+ln(x-4,y-16,x-4,y+16,c,2.4,da)+
      ln(x-4,y-12,x+16,y-12,c)+ln(x-4,y+12,x+16,y+12,c)+ln(x+16,y-24,x+16,y-12,c)+ln(x+16,y+12,x+16,y+24,c)+
      '<circle cx="'+(x+16)+'" cy="'+y+'" r="3.5" fill="'+(on?cyan:'none')+'" stroke="'+c+'" stroke-width="1.4"/>'+
      txt(x-40,y+4,gLabel,on?gold:dim,12,'end')+txt(x+24,y-2,name,c,11)+txt(x+24,y+12,on?'ON':'OFF',on?cyan:dim,10)+'</g>';
  }
  function spiceNetlist(kind,nd,vdd,L,Wn,Wp,a,b,sel){
    const m=(n,d,g,s,bk,tp,w)=>'M'+n+' '+d+' '+g+' '+s+' '+bk+' '+tp+' W='+w+'n L='+L+'n';
    const inv=(p,i,o)=>[m('p'+p,o,i,'vdd','vdd','p1',Wp),m('n'+p,o,i,'0','0','n1',Wn)];
    const h=['* CMOS '+kind+' ('+nd.name+')','VDD vdd 0 '+vdd,'VA a 0 '+(a?vdd:0),'VB b 0 '+(b?vdd:0),'VS sel 0 '+(sel?vdd:0),
      '.model n1 nmos(level=1 vto='+(vdd*0.24).toFixed(2)+' kp=180u)','.model p1 pmos(level=1 vto='+(-vdd*0.24).toFixed(2)+' kp=75u)'];
    const nand=(o)=>[m('p1',o,'a','vdd','vdd','p1',Wp),m('p2',o,'b','vdd','vdd','p1',Wp),m('n1',o,'a','nm','0','n1',Wn*2),m('n2','nm','b','0','0','n1',Wn*2)];
    const nor=(o)=>[m('p1','pm','a','vdd','vdd','p1',Wp*2),m('p2',o,'b','pm','vdd','p1',Wp*2),m('n1',o,'a','0','0','n1',Wn),m('n2',o,'b','0','0','n1',Wn)];
    const bd=kind==='Not'?inv(1,'a','y'):kind==='Nand'?nand('y'):kind==='And'?[...nand('yb'),...inv(3,'yb','y')]:
      kind==='Nor'?nor('y'):kind==='Or'?[...nor('yb'),...inv(3,'yb','y')]:
      kind==='Mux'?[...inv('s','sel','sb'),m('n0','y','sb','a','0','n1',Wn),m('p0','y','sel','a','vdd','p1',Wp),m('n1','y','sel','b','0','n1',Wn),m('p1','y','sb','b','vdd','p1',Wp)]:
      [...inv(1,'qb','q'),...inv(2,'q','qb'),m('a1','bl','sel','q','0','n1',Wn),m('a2','blb','sel','qb','0','n1',Wn)];
    return [...h,...bd,'.op','.control','op','print v(y) v(q)','.endc','.end'].join('\n')+'\n';
  }
  function open(root,ctx,onBack){
    const t=ctx.type,nd=(typeof cpuNodes!=='undefined'&&cpuNodes[ctx.node])||{name:'SKY130 (130 nm)',vdd:1.8,fo4Ps:65};
    const L=lMin[ctx.node]||130,Wn=L*3,Wp=L*6,vdd=nd.vdd,w=ctx.width||1;
    let a=ctx.a?1:0,b=ctx.b?1:0,sel=ctx.sel?1:0;
    const isSram=/RAM|RegFile|ROM/.test(t),isDff=/Register|Counter/.test(t),isMux=/Mux/.test(t),isArith=/Add|Sub|Equal|Less|Mul|Sh/.test(t);
    const cellName=isSram?'6T SRAM Bitcell':isDff?'16T Master-Slave DFF (1-bit)':isMux?'6T Transmission-Gate MUX':isArith?'28T Mirror Full-Adder (bit 0)':t;
    const tPerBit=isSram?6:isDff?16:isMux?6:isArith?28:{Not:2,Nand:4,Nor:4,And:6,Or:6,Xor:8,Xnor:8}[t]||4;
    const spKind=isSram?'SRAM':isMux?'Mux':['Not','Nand','Nor','And','Or'].includes(t)?t:'Nand';
    function render(){
      let svg=ln(40,34,580,34,red,2.6)+txt(588,38,'VDD ('+vdd+' V)',red)+ln(40,330,580,330,dim,2.6)+txt(588,334,'GND (0 V)',dim),outVal=0,note='';
      const wire=(d,on)=>'<path d="'+d+'" stroke="'+(on?cyan:dim)+'" stroke-width="'+(on?2.6:1.6)+'" fill="none"/>';
      const col=(x,g,v,p,n)=>wire('M'+(x+16)+' 34V86M'+(x+16)+' 134V226M'+(x+16)+' 274V330',true)+mos(x,110,true,g,!v,p)+mos(x,250,false,g,!!v,n);
      const invOut=(yb,y)=>col(440,'~Y='+yb,yb,'Mp3','Mn3')+wire('M456 180H560',y)+txt(565,185,'Y='+y,y?cyan:gold,14);
      if(t==='Not'){
        outVal=a^1;
        svg+=col(250,'A='+a,a,'Mp1','Mn1')+wire('M266 180H470',outVal)+txt(480,185,'Y = '+outVal+' ('+(outVal?vdd:0)+' V)',outVal?cyan:gold,14);
        note='2T CMOS Inverter: PMOS pulls Y to VDD when A=0; NMOS pulls Y to GND when A=1.';
      }else if(t==='Nand'||t==='And'){
        const yb=(a&b)^1;outVal=t==='And'?yb^1:yb;
        svg+=wire('M196 34V86M316 34V86M196 134V166H316V134M256 166V196M256 244V260M256 308V330',true)+
          mos(180,110,true,'A='+a,!a,'Mp1')+mos(300,110,true,'B='+b,!b,'Mp2')+mos(240,220,false,'A='+a,!!a,'Mn1')+mos(240,284,false,'B='+b,!!b,'Mn2')+
          (t==='And'?wire('M256 166H404',true)+invOut(yb,outVal):wire('M256 166H480',yb)+txt(490,170,'Y = '+yb,yb?cyan:gold,14));
        note=t==='And'?'6T CMOS AND2 = 4T NAND2 (parallel PMOS, series NMOS) + 2T output inverter.':'4T Static CMOS NAND2: parallel PMOS pull-up, series NMOS pull-down.';
      }else if(t==='Nor'||t==='Or'){
        const yb=(a|b)^1;outVal=t==='Or'?yb^1:yb;
        svg+=wire('M256 34V60M256 108V122M256 170V196H196V226M256 196H316V226M196 274V330M316 274V330',true)+
          mos(240,84,true,'A='+a,!a,'Mp1')+mos(240,146,true,'B='+b,!b,'Mp2')+mos(180,250,false,'A='+a,!!a,'Mn1')+mos(300,250,false,'B='+b,!!b,'Mn2')+
          (t==='Or'?wire('M256 196H404',true)+invOut(yb,outVal):wire('M256 196H480',yb)+txt(490,200,'Y = '+yb,yb?cyan:gold,14));
        note=t==='Or'?'6T CMOS OR2 = 4T NOR2 (series PMOS, parallel NMOS) + 2T output inverter.':'4T Static CMOS NOR2: series PMOS pull-up, parallel NMOS pull-down.';
      }else if(isSram){
        const q=a,qb=a^1,wl=sel;outVal=q;
        svg+=col(180,'QB='+qb,qb,'M1(P)','M2(N)')+col(380,'Q='+q,q,'M3(P)','M4(N)')+
          wire('M196 180H320M396 180H270',true)+wire('M60 180H196',wl&&q)+wire('M396 180H530',wl&&qb)+
          mos(110,180,false,'WL='+wl,!!wl,'M5(Ax)')+mos(480,180,false,'WL='+wl,!!wl,'M6(Ax)')+
          txt(48,162,'BL',wl?cyan:dim)+txt(536,162,'BLB',wl?cyan:dim)+txt(296,174,'Q='+q+'  QB='+qb,gold,13,'middle');
        note='6T CMOS SRAM Bitcell: Cross-coupled inverters (M1–M4) hold Q/QB; access NMOS (M5, M6) gate BL/BLB via WL.';
      }else if(isMux){
        outVal=sel?b:a;const sb=sel^1;
        svg+=wire('M120 110H240',!sel&&a)+wire('M120 250H240',sel&&b)+wire('M280 110H430V180H520',!sel&&a)+wire('M280 250H430V180H520',sel&&b)+
          mos(260,110,false,'~S='+sb,!!sb,'TG0(N)')+mos(360,110,true,'S='+sel,!sel,'TG0(P)')+
          mos(260,250,false,'S='+sel,!!sel,'TG1(N)')+mos(360,250,true,'~S='+sb,!!sel,'TG1(P)')+
          txt(60,114,'A='+a,a?cyan:dim,13)+txt(60,254,'B='+b,b?cyan:dim,13)+txt(528,185,'Y='+outVal,outVal?cyan:gold,14);
        note='6T Transmission-Gate 2:1 MUX: Complementary NMOS/PMOS pairs pass rail-to-rail logic without Vth drop.';
      }else{
        outVal=t==='Xor'?(a^b):t==='Xnor'?(a^b)^1:isDff?a:(a^b^sel);
        const cout=(a&b)|(sel&(a^b));
        svg+=col(180,'A='+a,a,'MpA','MnA')+col(300,'B='+b,b,'MpB','MnB')+col(420,(isDff?'CLK=':'C=')+sel,sel,'MpC','MnC')+
          wire('M436 180H555',outVal)+txt(560,185,(isArith?'S='+outVal+' Co='+cout:'Y='+outVal),outVal?cyan:gold,13);
        note=isDff?'16T Master-Slave DFF: Clock-gated master & slave latches sample D on rising CLK edge.':
          isArith?'28T Static CMOS Mirror Full-Adder bit-slice: complementary pull-up/pull-down networks compute Cout and Sum.':
          '8T Static CMOS '+t+': complementary pull-up/pull-down tree driven by A, B and their complements.';
      }
      const deck=spiceNetlist(spKind,nd,vdd,L,Wn,Wp,a,b,sel);
      root.innerHTML='<div class="ic-actions"><button id="txBack">← Back to '+esc(ctx.sheetName)+'</button>'+
        '<button id="txCpu">CPU Top</button><button id="txSpice">Download SPICE (.cir)</button><button id="txRun">Local ngspice</button>'+
        '<small id="txMsg" class="u-mut"></small></div>'+
        '<div class="ic-bar"><strong>'+esc(ctx.partName)+' · '+esc(cellName)+'</strong>'+
        '<button id="txA">'+(isSram?'Stored Q':isDff?'D':'A')+' = '+a+'</button>'+
        (t!=='Not'&&!isSram&&!isDff?'<button id="txB">B = '+b+'</button>':'')+
        (isSram||isMux||isDff||isArith?'<button id="txS">'+(isSram?'WL':isDff?'CLK':isMux?'Sel':'Cin')+' = '+sel+'</button>':'')+
        '<span>OUT = <strong style="color:var(--cyan)">'+outVal+'</strong> ('+(outVal?vdd+' V':'0 V')+')</span></div>'+
        '<div class="dg-layout"><section class="dg-grid"><svg viewBox="0 0 650 364" aria-label="CMOS transistor schematic" style="width:100%;max-height:430px">'+svg+'</svg><p>'+esc(note)+'</p></section>'+
        '<aside class="dg-info"><h4>Transistor Sizing</h4>'+
        icTable(['Parameter','Value'],[['Process',nd.name],['L_min',L+' nm'],['W_n / W_p',Wn+' / '+Wp+' nm'],['V_DD',vdd+' V'],['Transistors / bit',tPerBit+'T'],['Bus width',w+' bit'],['Total MOSFETs',(tPerBit*w)+'T'],['Est. t_pd',Math.round(nd.fo4Ps*(tPerBit/4))+' ps']])+
        '<p><small>Toggle A / B / Sel above to watch PMOS/NMOS channels switch ON (cyan) and OFF (dashed).</small></p></aside></div>';
      const q=id=>root.querySelector('#'+id);
      q('txBack').onclick=()=>onBack(false);
      q('txCpu').onclick=()=>onBack(true);
      q('txA').onclick=()=>{a^=1;render();};
      if(q('txB')) q('txB').onclick=()=>{b^=1;render();};
      if(q('txS')) q('txS').onclick=()=>{sel^=1;render();};
      q('txSpice').onclick=()=>downloadText(ctx.partName+'_'+t.toLowerCase()+'.cir',deck,'text/plain');
      q('txRun').onclick=()=>typeof WorkbenchHub!=='undefined'&&WorkbenchHub.runLocalSpice(deck,q('txMsg'));
    }
    render();
  }
  return {open};
})();
