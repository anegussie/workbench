// Reusable circuit building blocks, PCB Design handoff, and wired KiCad/SPICE/BOM/Report exports.
const StudioExport=(()=>{
  const {types,create,connect,clone}=StudioParts;
  const BLOCK_KEY='pt.studio.blocks.v1';

  const blocks={
    ldo_reg:{cat:'Power',name:'3.3 V LDO + Decoupling',desc:'Linear regulator with 10 µF input and 10 µF output bypass caps',
      parts:[['U','U1',120,0,3.3,0],['C','C1',0,72,1e-5,1],['C','C2',240,72,1e-5,1],['G','G1',0,144,0,0],['G','G2',240,144,0,0],['J','J1',-24,0,0,0,'VIN'],['J','J2',264,0,0,0,'VOUT']],
      wires:[['J1.a','U1.ctrl'],['U1.ctrl','C1.a'],['C1.b','G1.a'],['U1.a','C2.a'],['C2.b','G2.a'],['U1.a','J2.a']]},
    load_sw:{cat:'Power',name:'NMOS Load Switch',desc:'Low-side NMOS switch with 100 kΩ gate pull-down and load resistor',
      parts:[['M','M1',120,72,0.05,0],['R','R1',24,120,1e5,1],['R','R2',120,-24,100,1],['G','G1',120,156,0,0],['G','G2',24,180,0,0],['J','J1',-24,72,0,0,'EN'],['J','J2',120,-96,0,0,'VIN']],
      wires:[['J1.a','M1.ctrl'],['M1.ctrl','R1.a'],['R1.b','G2.a'],['J2.a','R2.a'],['R2.b','M1.a'],['M1.b','G1.a']]},
    buck_lc:{cat:'Power',name:'Buck LC Output Filter',desc:'22 µH power inductor + 47 µF output cap + load resistor',
      parts:[['L','L1',96,0,2.2e-5,0],['C','C1',192,72,4.7e-5,1],['R','R1',288,72,10,1],['G','G1',192,144,0,0],['G','G2',288,144,0,0],['J','J1',0,0,0,0,'SW'],['J','J2',336,0,0,0,'VOUT']],
      wires:[['J1.a','L1.a'],['L1.b','C1.a'],['L1.b','R1.a'],['L1.b','J2.a'],['C1.b','G1.a'],['R1.b','G2.a']]},
    inv_amp:{cat:'Analog',name:'Inverting Op-Amp (G = -10)',desc:'1 kΩ input + 10 kΩ feedback op-amp stage',
      parts:[['R','R1',48,24,1000,0],['R','R2',168,-48,1e4,0],['O','O1',168,24,1e5,0],['G','G1',96,72,0,0],['J','J1',-24,24,0,0,'IN'],['J','J2',252,24,0,0,'OUT']],
      wires:[['J1.a','R1.a'],['R1.b','O1.neg'],['O1.neg','R2.a'],['R2.b','O1.a'],['O1.ctrl','G1.a'],['O1.a','J2.a']]},
    noninv_amp:{cat:'Analog',name:'Non-Inverting Op-Amp (G = 2)',desc:'Unity + 10 kΩ / 10 kΩ gain divider op-amp stage',
      parts:[['O','O1',144,0,1e5,0],['R','R1',144,72,1e4,0],['R','R2',48,120,1e4,1],['G','G1',48,192,0,0],['J','J1',48,-24,0,0,'IN'],['J','J2',228,0,0,0,'OUT']],
      wires:[['J1.a','O1.ctrl'],['O1.a','R1.b'],['R1.a','O1.neg'],['O1.neg','R2.a'],['R2.b','G1.a'],['O1.a','J2.a']]},
    rc_lpf:{cat:'Analog',name:'Anti-Aliasing RC LPF',desc:'1 kΩ + 100 nF low-pass filter (~1.59 kHz cutoff)',
      parts:[['R','R1',72,0,1000,0],['C','C1',168,72,1e-7,1],['G','G1',168,144,0,0],['J','J1',0,0,0,0,'IN'],['J','J2',216,0,0,0,'OUT']],
      wires:[['J1.a','R1.a'],['R1.b','C1.a'],['R1.b','J2.a'],['C1.b','G1.a']]},
    i2c_pullup:{cat:'Digital',name:'I²C Bus Pull-Ups (4.7 kΩ)',desc:'Dual 4.7 kΩ pull-up resistors to VDD for SDA and SCL',
      parts:[['R','R1',48,72,4700,1],['R','R2',144,72,4700,1],['J','J1',96,0,0,0,'VDD'],['J','J2',48,144,0,0,'SDA'],['J','J3',144,144,0,0,'SCL']],
      wires:[['J1.a','R1.a'],['J1.a','R2.a'],['R1.b','J2.a'],['R2.b','J3.a']]},
    rc_reset:{cat:'Digital',name:'RC Power-On Reset',desc:'10 kΩ + 1 µF reset delay (~10 ms) with fast-discharge diode',
      parts:[['R','R1',72,72,1e4,1],['D','D1',144,72,1e-12,3],['C','C1',72,180,1e-6,1],['G','G1',72,252,0,0],['J','J1',72,0,0,0,'VDD'],['J','J2',192,132,0,0,'RST_N']],
      wires:[['J1.a','R1.a'],['J1.a','D1.b'],['R1.b','D1.a'],['R1.b','C1.a'],['R1.b','J2.a'],['C1.b','G1.a']]},
    can_term:{cat:'Interfaces',name:'CAN Split Termination (60+60 Ω)',desc:'Split 60 Ω + 60 Ω differential termination with 4.7 nF CM bypass',
      parts:[['R','R1',72,48,60,1],['R','R2',72,144,60,1],['C','C1',168,144,4.7e-9,1],['G','G1',168,216,0,0],['J','J1',0,0,0,0,'CANH'],['J','J2',0,192,0,0,'CANL']],
      wires:[['J1.a','R1.a'],['R1.b','R2.a'],['R1.b','C1.a'],['C1.b','G1.a'],['R2.b','J2.a']]},
    ovp_clamp:{cat:'Protection',name:'Input OVP Clamp',desc:'1 kΩ current-limiting resistor + clamping diode to VDD rail',
      parts:[['R','R1',72,48,1000,0],['D','D1',168,-24,1e-12,3],['J','J1',0,48,0,0,'IN'],['J','J2',168,-96,0,0,'VDD'],['J','J3',240,48,0,0,'CLAMP']],
      wires:[['J1.a','R1.a'],['R1.b','D1.a'],['D1.b','J2.a'],['R1.b','J3.a']]},
    adc_drv:{cat:'Data Acq',name:'SAR ADC Kickback RC',desc:'33 Ω + 1 nF charge-kickback reservoir for SAR ADC input',
      parts:[['R','R1',72,0,33,0],['C','C1',168,72,1e-9,1],['G','G1',168,144,0,0],['J','J1',0,0,0,0,'DRV'],['J','J2',228,0,0,0,'ADC_IN']],
      wires:[['J1.a','R1.a'],['R1.b','C1.a'],['R1.b','J2.a'],['C1.b','G1.a']]},
    bridge_sense:{cat:'Sensors',name:'Wheatstone Bridge (350 Ω)',desc:'Balanced 350 Ω strain/RTD bridge with EXC, OUT+, OUT- ports',
      parts:[['R','R1',48,48,350,1],['R','R2',168,48,350,1],['R','R3',48,168,350,1],['R','R4',168,168,350,1],['G','G1',108,240,0,0],['J','J1',108,-12,0,0,'EXC'],['J','J2',-12,108,0,0,'OUTP'],['J','J3',228,108,0,0,'OUTN']],
      wires:[['J1.a','R1.a'],['J1.a','R2.a'],['R1.b','R3.a'],['R1.b','J2.a'],['R2.b','R4.a'],['R2.b','J3.a'],['R3.b','G1.a'],['R4.b','G1.a']]}
  };

  function customBlocks(){
    try{const r=JSON.parse(localStorage.getItem(BLOCK_KEY)||'[]');return Array.isArray(r)?r:[];}catch{return [];}
  }
  function saveCustomBlock(name,s){
    const list=customBlocks().filter(b=>b.name!==name);
    const minX=Math.min(...s.parts.map(p=>p.x),0),minY=Math.min(...s.parts.map(p=>p.y),0);
    list.push({name,cat:'Custom',desc:s.parts.length+' parts · '+s.wires.length+' wires',
      parts:s.parts.map(p=>[p.t,p.id,p.x-minX,p.y-minY,p.v,p.rot,p.label||'']),
      wires:clone(s.wires)});
    try{localStorage.setItem(BLOCK_KEY,JSON.stringify(list.slice(-12)));}catch{}
  }

  function insertBlock(s,block){
    const maxX=s.parts.length?Math.max(...s.parts.map(p=>p.x))+168:144;
    const baseY=s.parts.length?Math.min(...s.parts.map(p=>p.y)):168;
    const map={};
    for(const [t,oldId,x,y,v,rot,label] of block.parts){
      let i=1;while(s.parts.some(p=>p.id===t+i)||Object.values(map).includes(t+i))i++;
      const id=t+i;map[oldId]=id;
      const p=create(t,id,Math.round((maxX+x)/12)*12,Math.round((baseY+y)/12)*12,v,rot||0);
      if(label)p.label=label;
      s.parts.push(p);
    }
    for(const [a,b] of block.wires){
      const [pa,ka]=a.split('.'),[pb,kb]=b.split('.');
      if(map[pa]&&map[pb])s.wires.push([map[pa]+'.'+ka,map[pb]+'.'+kb]);
    }
    return Object.values(map);
  }

  // Phase 7: PCB Design Integration
  function pcbSummary(s,m,run){
    const bias=run?.bias;
    const traces=[],thermal=[],decoupling=[];
    let maxI=0,totP=0,hotPart=null,hotP=0;
    for(const p of m.parts){
      const st=StudioBench.stress(s,p,bias);
      const i=Math.abs(st?.i||0),w=Math.max(0,st?.heat||0);
      if(i>maxI)maxI=i;
      totP+=w;
      if(w>hotP){hotP=w;hotPart=p.id;}
      if(i>=0.05&&!'GJ'.includes(p.t)){
        // IPC-2221 outer 1 oz (35 um) 10 C rise: A_mil2 = (I/(0.048*10^0.44))^(1/0.725), W_mm = (A_mil2/1.378)*0.0254
        const areaMil2=Math.pow(i/(0.048*Math.pow(10,0.44)),1/0.725);
        const wMm=Math.max(0.15,(areaMil2/1.378)*0.0254);
        traces.push({id:p.id,net:p.a,amps:i,wMm,loop:'ULM'.includes(p.t)?'Critical switching/power loop':'Standard'});
      }
      if(w>=0.15)thermal.push({id:p.id,watts:w,temp:st?.temp});
      if('UO'.includes(p.t)){
        const hasCap=m.parts.some(c=>c.t==='C'&&(c.a===p.a||c.b===p.a||c.a===p.ctrl||c.b===p.ctrl));
        decoupling.push({id:p.id,ok:hasCap,rec:hasCap?'Bypass cap present':'Add 100 nF X7R MLCC within 3 mm of '+p.id});
      }
    }
    return {maxI,totP,hotPart,hotP,traces:traces.sort((a,b)=>b.amps-a.amps),thermal,decoupling};
  }

  function sendToPcb(s,m,run){
    const sum=pcbSummary(s,m,run);
    if(typeof board!=='undefined'&&typeof boardGo==='function'){
      const iVal=Math.max(0.1,+(sum.maxI||0.5).toPrecision(3));
      board.values.amps=iVal;
      if(board.rails[board.rail])board.rails[board.rail].amps=iVal;
      if(sum.totP>0&&board.thermal)board.thermal.pdissW=+Math.max(0.1,sum.totP).toPrecision(3);
      boardValidate(board);boardSaveStorage();boardGo('dashboard');
      return true;
    }
    return false;
  }

  // Phase 8: Connectivity-Preserving Wired KiCad 7/8 (.kicad_sch) Export
  function kicadSch(s,m){
    const libOf={R:'Device:R',C:'Device:C',L:'Device:L',D:'Device:D',Q:'Device:Q_NPN_BCE',M:'Device:Q_NMOS_GDS',
      V:'Simulation_SPICE:VDC',I:'Simulation_SPICE:IDC',U:'Regulator_Linear:L7805',O:'Amplifier_Operational:OPAMP',E:'Simulation_SPICE:VCVS',G:'power:GND'};
    const toMm=v=>+(v*0.254).toFixed(2);
    const syms=[],wires=[],labels=[];
    for(const p of s.parts){
      if(p.t==='J')continue;
      const x=toMm(p.x),y=toMm(p.y),rot=(p.rot*90)%360;
      syms.push('  (symbol (lib_id "'+(libOf[p.t]||'Device:R')+'") (at '+x+' '+y+' '+rot+') (unit 1)\n'+
        '    (property "Reference" "'+p.id+'" (at '+x+' '+(y-4)+' 0))\n'+
        '    (property "Value" "'+StudioDrawing.value(p).replace(/"/g,"'")+'" (at '+x+' '+(y+4)+' 0)))');
    }
    for(const w of s.wires){
      const pts=StudioDrawing.route(s,m,w);
      for(let i=1;i<pts.length;i++){
        const [x1,y1]=pts[i-1],[x2,y2]=pts[i];
        wires.push('  (wire (pts (xy '+toMm(x1)+' '+toMm(y1)+') (xy '+toMm(x2)+' '+toMm(y2)+')))');
      }
    }
    const doneNet=new Set(['0']);
    for(const [k,net] of Object.entries(m.names)){
      if(doneNet.has(net)||!m.coords[k])continue;
      doneNet.add(net);
      const [x,y]=m.coords[k];
      labels.push('  (label "'+net.replace(/"/g,"'")+'" (at '+toMm(x)+' '+toMm(y)+' 0))');
    }
    return '(kicad_sch (version 20231120) (generator "schematic-studio")\n'+
      '  (paper "A4")\n'+
      '  (title_block (title "'+(s.name||'Schematic').replace(/"/g,"'")+'"))\n'+
      syms.join('\n')+'\n'+wires.join('\n')+'\n'+labels.join('\n')+'\n)\n';
  }

  // SPICE Netlist (.cir) Export
  function spice(s,m){
    const lines=['* Schematic Studio SPICE Netlist — '+s.name];
    for(const p of m.parts){
      if(p.t==='R')lines.push(p.id+' '+p.a+' '+p.b+' '+p.v);
      else if(p.t==='C')lines.push(p.id+' '+p.a+' '+p.b+' '+p.v);
      else if(p.t==='L')lines.push(p.id+' '+p.a+' '+p.b+' '+p.v);
      else if(p.t==='V')lines.push(p.id+' '+p.a+' '+p.b+' DC '+p.v+(p.id===s.drive?' AC 1':''));
      else if(p.t==='I')lines.push(p.id+' '+p.a+' '+p.b+' DC '+p.v);
      else if(p.t==='D')lines.push(p.id+' '+p.a+' '+p.b+' DMOD');
      else if(p.t==='Q')lines.push(p.id+' '+p.a+' '+p.ctrl+' '+p.b+' QMOD');
      else if(p.t==='M')lines.push(p.id+' '+p.a+' '+p.ctrl+' '+p.b+' '+p.b+' MMOD');
      else if(p.t==='E')lines.push(p.id+' '+p.a+' 0 '+p.ctrl+' 0 '+p.v);
      else if(p.t==='O')lines.push('E'+p.id+' '+p.a+' 0 '+p.ctrl+' '+p.neg+' '+p.v);
      else if(p.t==='U')lines.push('V'+p.id+' '+p.a+' 0 DC '+p.v+' ; LDO from '+p.ctrl);
    }
    if(m.parts.some(p=>p.t==='D'))lines.push('.model DMOD D(Is=1e-12)');
    if(m.parts.some(p=>p.t==='Q'))lines.push('.model QMOD NPN(Bf=100)');
    if(m.parts.some(p=>p.t==='M'))lines.push('.model MMOD NMOS(Vto=1.2 Kp=0.05)');
    lines.push(s.mode==='ac'?'.ac dec 40 '+s.start+' '+s.end:s.mode==='time'?'.tran '+(s.duration/200).toExponential(2)+' '+s.duration:'.op');
    lines.push('.end');
    return lines.join('\n')+'\n';
  }

  // BOM CSV Export
  function bomCsv(s,m,run){
    const pkg={R:'0603',C:'0603',L:'1210',D:'SOD-123',Q:'SOT-23',M:'SOT-23',U:'SOT-223',O:'SOIC-8',V:'HDR-2',I:'HDR-2',E:'IC'};
    const rows=[['Ref','Type','Value','Footprint','Rating','DC_V','DC_I','Power_W']];
    for(const p of m.parts){
      const st=StudioBench.stress(s,p,run?.bias);
      const rat=[p.maxV?schFmt(p.maxV,'V'):'',p.maxA?schFmt(p.maxA,'A'):'',p.limit?schFmt(p.limit,'W'):''].filter(Boolean).join(' / ')||'—';
      rows.push([p.id,types[p.t][0],StudioDrawing.value(p),p.pkg||pkg[p.t]||'SMD',rat,
        st?st.v.toPrecision(4):'—',st?st.i.toPrecision(4):'—',st?st.heat.toPrecision(4):'—']);
    }
    return rows.map(r=>r.map(v=>csvField(String(v))).join(',')).join('\n')+'\n';
  }

  // Engineering Design Review Report (.md)
  function reportMd(s,m,run){
    const rev=StudioBench.review(s,m,run,null,null);
    const pcb=pcbSummary(s,m,run);
    const lines=['# Engineering Design Report — '+s.name,'',
      '- **Components**: '+m.parts.length+' · **Nets**: '+Object.keys(m.nets).length,
      '- **Max Branch Current**: '+schFmt(pcb.maxI,'A')+' · **Total Dissipation**: '+schFmt(pcb.totP,'W'),'',
      '## Design Review Checklist','','| Check | Status | Finding |','|---|---|---|',
      ...rev.map(r=>'| '+(r.check||'Check')+' | '+String(r.status||'Info').toUpperCase()+' | '+(r.text||'')+' |'),'',
      '## DC Operating Point & Stress','','| Ref | Type | Value | V | I | Power |','|---|---|---|---:|---:|---:|'];
    for(const p of m.parts){
      const st=StudioBench.stress(s,p,run?.bias);
      lines.push('| '+p.id+' | '+types[p.t][0]+' | '+StudioDrawing.value(p)+' | '+(st?schFmt(st.v,'V'):'—')+' | '+(st?schFmt(st.i,'A'):'—')+' | '+(st?schFmt(st.heat,'W'):'—')+' |');
    }
    return lines.join('\n')+'\n';
  }

  function projectJson(s){
    return JSON.stringify({format:'STUDIO-1',project:s},null,2);
  }

  return {blocks,customBlocks,saveCustomBlock,insertBlock,pcbSummary,sendToPcb,kicadSch,spice,bomCsv,reportMd,projectJson};
})();
