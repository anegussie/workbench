const StudioDrawing=(()=>{
  const {pins,types,colors}=StudioParts;
  const path=d=>'<path d="'+d+'"/>';
  const dot=(x,y,r)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'"/>';
  function symbol(t,std='ansi'){
    const two=inner=>path('M-48 0H-22M22 0H48')+inner;
    switch(t){
      case 'R':return two(std==='iec'?path('M-22 -9H22V9H-22Z'):path('M-22 0h4l3 -8 6 16 6 -16 6 16 6 -16 6 16 3 -8h4'));
      case 'C':return two(path('M-22 0H-5M-5 -15V15M5 -15V15M5 0H22'));
      case 'L':return two(std==='iec'?path('M-22 -8H22V8H-22Z'):path('M-22 0q5.5 -22 11 0q5.5 -22 11 0q5.5 -22 11 0q5.5 -22 11 0'));
      case 'V':return two(dot(0,0,22)+path('M-15 0H-5M-10 -5V5M10 -5V5'));
      case 'I':return two(dot(0,0,22)+path('M-12 0H12L5 -6M12 0L5 6'));
      case 'D':return two(path('M-22 0H-10V-13L10 0L-10 13V0M10 -13V13M10 0H22'));
      case 'Z':return two(path('M-22 0H-10V-13L10 0L-10 13V0M5 -13H10V13H15M10 0H22'));
      case 'G':return path('M0 0V13M-14 13H14M-9 19H9M-4 25H4');
      case 'J':return dot(0,0,5);
      case 'M':return path('M0 -48V-16H-10V16H0V48M-17 -16V16M-48 0H-17M-9 0H2L-4 -5M2 0L-4 5');
      case 'F':return path('M0 -48V-16H-10V16H0V48M-17 -16V16M-48 0H-23M-9 0H2M-9 0L-3 -5M-9 0L-3 5')+dot(-20,0,3);
      case 'Q':return path('M-48 0H-14M-14 -18V18M0 -48V-24L-14 -8M-14 8L0 24V48M-10 20L0 24L-2 14');
      case 'P':return path('M-48 0H-14M-14 -18V18M0 -48V-24L-14 -8M-14 8L0 24V48M-14 8L-4 12M-14 8L-10 18');
      case 'U':return path('M-48 0H-28V-18H28V18H-28V0M28 0H48M-11 -7V7H-3M3 -7H11M7 -7V7M3 7H11');
      case 'E':return path('M-48 0H-24V-23L24 0L-24 23V0M24 0H48');
      case 'H':return path('M-48 0H-22L0 -22L22 0L0 22L-22 0M22 0H48M-10 0H10L4 -5M10 0L4 5');
      case 'O':return path('M-48 -24H-34V24H-48M-34 -30L28 0L-34 30ZM28 0H48M-27 -13H-17M-22 -18V-8M-27 13H-17');
    }
  }
  function value(p){
    if(p.t==='J')return p.label;
    if(p.t==='G')return '';
    if(p.t==='Q'||p.t==='P')return 'β '+icFmt(p.v);
    if(p.t==='D')return 'Is '+schFmt(p.v,'A');
    if(p.t==='Z')return 'Vz '+schFmt(p.v,'V');
    if(p.t==='M'||p.t==='F')return p.w&&p.l?icFmt(p.w)+'u/'+icFmt(p.l)+'u'+(p.mult>1?' ×'+p.mult:''):'Vt '+schFmt(p.vt,'V');
    if('EO'.includes(p.t))return icFmt(p.v)+'×';
    if(p.t==='H')return 'gm '+schFmt(p.v,'S');
    if('VI'.includes(p.t)&&p.shape==='Step')return 'Step · '+schFmt(p.amp,types[p.t][1]);
    if('VI'.includes(p.t)&&p.shape!=='DC')return p.shape+' · '+schFmt(p.hz,'Hz');
    return schFmt(p.v,types[p.t][1]);
  }
  // Geometry lives apart from the two electrical endpoints. Moving a symbol
  // stretches the last leg without changing the net or the intermediate bends.
  function simplify(path){
    const out=[];
    for(const p of path){
      const a=out.at(-2),b=out.at(-1);
      if(b&&b[0]===p[0]&&b[1]===p[1])continue;
      if(a&&[0,1].some(k=>a[k]===b[k]&&b[k]===p[k]))out.pop();
      out.push(p);
    }
    return out;
  }
  function route(s,m,[a,b]){
    const A=m.coords[a],B=m.coords[b],[x,y]=A,[u,v]=B;
    const saved=s.routes?.[a+'|'+b];
    if(Array.isArray(saved)&&saved.length>2&&saved.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))){
      const path=[A];
      for(const p of [...saved.slice(1,-1),B]){
        const prev=path.at(-1);
        if(prev[0]!==p[0]&&prev[1]!==p[1]){
          const i=p===B?saved.length-2:0;
          const vertical=saved[i][0]===saved[i+1][0];
          path.push(vertical?[prev[0],p[1]]:[p[0],prev[1]]);
        }
        path.push(p);
      }
      return simplify(path);
    }
    const paths=[[[u,y]],[[x,v]]];
    for(const d of [0,-72,72]){
      const h=d<0?Math.min(y,v)+d:d?Math.max(y,v)+d:(y+v)/2;
      const w=d<0?Math.min(x,u)+d:d?Math.max(x,u)+d:(x+u)/2;
      paths.push([[x,h],[u,h]],[[w,y],[w,v]]);
    }
    let best,score=Infinity;
    for(const turns of paths){
      const path=[A,...turns,B];
      let cost=turns.length;
      for(let i=1;i<path.length;i++){
        const [l,t]=path[i-1],[r,bottom]=path[i];
        cost+=Math.abs(l-r)+Math.abs(t-bottom);
        for(const p of s.parts){
          if('JG'.includes(p.t))continue;
          const dx=Math.max(0,Math.min(l,r)-p.x,p.x-Math.max(l,r));
          const dy=Math.max(0,Math.min(t,bottom)-p.y,p.y-Math.max(t,bottom));
          if(dx<26&&dy<26)cost+=10000;
        }
      }
      if(cost<score){score=cost;best=path;}
    }
    return simplify(best);
  }
  function draw(svg,s,m,run,selected,pending,probe,view,group){
    const errors=new Set([...m.faults,...(run?.issues||[])].map(f=>f.id));
    const light=s.theme==='light'||s.theme==='print';
    const bg=s.theme==='print'?'#ffffff':light?'#f4f7fb':'#0b1520';
    const dotCol=s.theme==='print'?'#d8e1ea':light?'#c4d3e0':'#1d3142';
    const wireW=s.wireW||2.4,std=s.symbolStd||'ansi';
    let html='<defs><pattern id="stDots" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="0.9" fill="'+dotCol+'"/></pattern></defs>'+
      '<rect x="-5000" y="-5000" width="10000" height="10000" fill="'+bg+'"/><rect x="-5000" y="-5000" width="10000" height="10000" fill="url(#stDots)"/>';
    const txt=(x,y,v,col,size=13,anchor='middle',extra='')=>'<text x="'+x+'" y="'+y+'" fill="'+col+'" stroke="none" font-size="'+size+'" text-anchor="'+anchor+'"'+extra+'>'+esc(v)+'</text>';
    const channel=k=>s.probes.findIndex(x=>x.startsWith('v:')&&m.names[x.slice(2)]===m.names[k]);
    const heatMode=run?.bias&&(s.layer==='volts'||s.layer==='all');
    let vMax=1;
    if(heatMode)for(const v of Object.values(run.bias.v))vMax=Math.max(vMax,Math.abs(v[0]));
    const netHeat=net=>{
      const v=run.bias.v[net]?.[0]??0;
      if(Math.abs(v)<1e-4)return '#527085';
      const r=Math.min(1,Math.abs(v)/vMax);
      return v<0?'#a78bfa':r>0.85?'#ff9868':r>0.4?'#48dfcc':'#6bb8e8';
    };
    const wireDeg=new Map();
    for(const [a,b] of s.wires){wireDeg.set(a,(wireDeg.get(a)||0)+1);wireDeg.set(b,(wireDeg.get(b)||0)+1);}
    const activeNet=m.names[pending||s.wires[selected?.startsWith('@')?+selected.slice(1):-1]?.[0]||selected+'.a'];
    s.wires.forEach((w,i)=>{
      const pts=route(s,m,w),net=m.names[w[0]],c=channel(w[0]),d='M'+pts.map(pt=>pt.join(' ')).join('L');
      const vTxt=run?.bias&&run.bias.v[net]?' · '+schFmt(run.bias.v[net][0],'V'):'';
      const hot=net===activeNet&&(pending||selected?.startsWith('@')||s.parts.some(p=>p.id===selected&&p.t==='J'));
      const color=hot?(light?'#c46b00':'#ffca69'):c>=0?colors[c]:heatMode?netHeat(net):(light?'#2b506e':'#789cb2');
      html+='<g data-wire="'+i+'" data-net="'+esc(net)+'" fill="none"'+(hot?' class="lit"':'')+'><title>'+esc(net+vTxt)+'</title>'+
        '<path d="'+d+'" stroke="transparent" stroke-width="17"/><path d="'+d+'" stroke="'+bg+'" stroke-width="'+(wireW+6)+'" stroke-linejoin="round"/>'+
        '<path d="'+d+'" stroke="'+color+'" stroke-width="'+(hot?wireW+1.4:wireW)+'" stroke-linejoin="round"/>';
      if(selected==='@'+i)pts.slice(1,-1).forEach(([x,y],j)=>html+='<rect data-bend="'+(j+1)+'" x="'+(x-6)+'" y="'+(y-6)+'" width="12" height="12" rx="2" fill="#ffca69" stroke="'+bg+'" stroke-width="1.2"/>');
      html+='</g>';
    });
    const pinLbl={M:{a:'D',b:'S',ctrl:'G'},F:{a:'D',b:'S',ctrl:'G'},Q:{a:'C',b:'E',ctrl:'B'},P:{a:'C',b:'E',ctrl:'B'},U:{a:'OUT',ctrl:'IN'},E:{a:'OUT',ctrl:'IN'},H:{a:'OUT',ctrl:'IN'}};
    const labelled=new Set();
    for(const p of s.parts){
      const sel=selected===p.id||group?.has(p.id),err=errors.has(p.id),color=err?'#e04836':sel?(light?'#0b7a75':'#61ebd7'):(light?'#142433':'#d7e2ed');
      const side=p.rot%2===1||'QPMF'.includes(p.t),small='GJ'.includes(p.t);
      const [w,h]=small?[24,24]:side?[40,73]:[78,42];
      const label=p.t==='J'?p.label:p.id;
      const x=side?26:0,y=side?-4:p.t==='O'?-39:-26,anchor=side?'start':'middle';
      const rx=x+(p.refOff?.[0]||0),ry=y+(p.refOff?.[1]||0);
      const vx=x+(p.valOff?.[0]||0),vy=(side?15:p.t==='O'?46:35)+(p.valOff?.[1]||0);
      const dcTip=run?.bias&&run.bias.d[p.id]?' · '+schFmt(run.bias.d[p.id][0],'V')+' · '+schFmt(run.bias.i[p.id][0],'A')+' · '+schFmt(run.bias.d[p.id][0]*run.bias.i[p.id][0],'W'):'';
      html+='<g data-part="'+p.id+'" transform="translate('+p.x+' '+p.y+')" tabindex="0" role="button" aria-label="'+p.id+' '+types[p.t][0]+'">'+
        '<title>'+esc(p.id+' · '+types[p.t][0]+' ('+value(p)+')'+dcTip)+'</title>'+
        '<rect x="'+(-w/2)+'" y="'+(-h/2)+'" width="'+w+'" height="'+h+'" rx="6" fill="'+(sel?(light?'#d6f3ef':'#18313c'):'transparent')+'" stroke="'+(err||sel?color:'none')+'"/>'+
        '<g transform="rotate('+(p.rot*90)+') scale('+(p.flip?-1:1)+' 1)" stroke="'+color+'" stroke-width="2.2" stroke-linejoin="round">'+
          (p.t==='J'&&/^(VDD|VCC|3V3|5V)/i.test(p.label||'')?path('M0 0V-14M-10 -14H10'):symbol(p.t,std))+'</g>'+
        (p.t==='G'||!label?'':txt(rx,ry,label,color,14,anchor,' data-label="ref" data-for="'+p.id+'"'))+
        (small?'':txt(vx,vy,value(p),sel?(light?'#0a6e6a':'#93ebdc'):(light?'#475d73':'#acbed0'),12,anchor,' data-label="val" data-for="'+p.id+'"'))+
        (p.match?txt(x,side?30:50,'['+p.match+']','#c084fc',10.5,anchor):'')+'</g>';
      for(const [k,[px,py]] of Object.entries(pins(p))){
        const key=p.id+'.'+k,n=m.names[key],c=channel(key),deg=wireDeg.get(key)||0;
        const isJunction=(p.t==='J'&&deg>=3)||(p.t!=='J'&&deg>=2);
        const hi=pending===key?'#ffb95f':c>=0?colors[c]:err?'#e04836':heatMode?netHeat(n):(light?'#2b506e':'#7da8c2');
        const pl=pinLbl[p.t]?.[k];
        const r=pending===key?7:isJunction?5.5:4;
        const fill=pending===key||isJunction||p.t==='J'?hi:bg;
        const stroke=isJunction?bg:hi;
        html+='<g data-pin="'+key+'"'+(isJunction?' data-junction="1"':'')+' tabindex="0" role="button" aria-label="'+key+' '+esc(n)+'"><title>'+key+(pl?' ('+pl+')':'')+' · '+esc(n)+(isJunction?' · Connected junction':'')+'</title><circle cx="'+px+'" cy="'+py+'" r="10" fill="transparent"/><circle cx="'+px+'" cy="'+py+'" r="'+r+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+(isJunction?1.6:2)+'"/>'+
          (pl?txt(px+(px<p.x?-10:px>p.x?10:11),py+(py<p.y?-8:py>p.y?15:-7),pl,light?'#475d73':'#7da8c2',10,px<p.x?'end':'start'):'')+'</g>';
        if(c>=0&&!labelled.has(n)&&n!=='0'){
          labelled.add(n);
          html+='<g pointer-events="none">'+txt(px+9,py-9,'CH'+(c+1)+(run?.bias?' · '+schFmt(run.bias.v[n][0],'V'):''),hi,12,'start')+'</g>';
        }
      }
    }
    for(const note of (s.notes||[])){
      const nsel=selected==='note:'+note.id;
      const lines=String(note.text||'Note').split('\n'),maxL=Math.max(6,...lines.map(l=>l.length));
      const nw=maxL*7.5+18,nh=lines.length*16+12;
      html+='<g data-note="'+esc(note.id)+'" transform="translate('+note.x+' '+note.y+')" style="cursor:move">'+
        '<rect x="0" y="0" width="'+nw+'" height="'+nh+'" rx="5" fill="'+(light?'#fffbeb':'#172736')+'" stroke="'+(nsel?'#61ebd7':light?'#d97706':'#47647d')+'" stroke-width="'+(nsel?2:1.2)+'"/>'+
        lines.map((l,idx)=>txt(9,16+idx*16,l,light?'#1e293b':'#e2e8f0',12,'start')).join('')+'</g>';
    }
    if(s.frame){
      const [vx,vy,vw,vh]=view,fx=vx+12,fy=vy+12,fw=vw-24,fh=vh-24;
      const fCol=light?'#334155':'#365066',fTxt=light?'#0f172a':'#d7e2ed',fSub=light?'#475569':'#8ba4ba';
      const sz=s.sheetSize||'A4',rev=s.rev||'Rev A',sh=s.sheetNo||'1/1';
      html+='<g pointer-events="none" data-sheet-frame><rect x="'+fx+'" y="'+fy+'" width="'+fw+'" height="'+fh+'" fill="none" stroke="'+fCol+'" stroke-width="1.6"/>'+
        '<rect x="'+(fx+fw-260)+'" y="'+(fy+fh-54)+'" width="260" height="54" fill="'+bg+'" fill-opacity="0.94" stroke="'+fCol+'" stroke-width="1.4"/>'+
        txt(fx+fw-250,fy+fh-34,(s.name||'Schematic')+' · '+rev,fTxt,13,'start')+
        txt(fx+fw-250,fy+fh-18,m.parts.length+' parts · '+Object.keys(m.nets).length+' nets · '+(s.mode||'dc').toUpperCase(),fSub,11,'start')+
        txt(fx+fw-250,fy+fh-5,'Size '+sz+' · Sheet '+sh+' · '+std.toUpperCase(),fSub,10,'start')+'</g>';
    }
    svg.setAttribute('viewBox',view.join(' '));
    svg.innerHTML=html;
    svg.classList.toggle('wiring',!!pending||probe!=null);
  }
  function minimap(el,s,view){
    if(!el)return;
    const show=s.parts.length>=10;
    el.hidden=!show;
    if(!show)return;
    const xs=s.parts.map(p=>p.x),ys=s.parts.map(p=>p.y);
    const minX=Math.min(...xs,view[0])-60,minY=Math.min(...ys,view[1])-60;
    const maxX=Math.max(...xs,view[0]+view[2])+60,maxY=Math.max(...ys,view[1]+view[3])+60;
    const w=Math.max(100,maxX-minX),h=Math.max(60,maxY-minY);
    el.innerHTML='<svg viewBox="'+minX+' '+minY+' '+w+' '+h+'" aria-hidden="true">'+
      s.parts.map(p=>'<circle cx="'+p.x+'" cy="'+p.y+'" r="14" fill="#61ebd7"/>').join('')+
      '<rect x="'+view[0]+'" y="'+view[1]+'" width="'+view[2]+'" height="'+view[3]+'" fill="#61ebd722" stroke="#ffca69" stroke-width="'+(w/70)+'"/></svg>';
    el.dataset.bounds=[minX,minY,w,h].join(',');
  }
  return {draw,symbol,value,route,simplify,minimap};
})();
