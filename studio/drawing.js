const StudioDrawing=(()=>{
  const {pins,types,colors}=StudioParts;
  const path=d=>'<path d="'+d+'"/>';
  const dot=(x,y,r)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'"/>';
  function symbol(t){
    const two=inner=>path('M-48 0H-22M22 0H48')+inner;
    switch(t){
      case 'R':return two(path('M-22 0h4l3 -8 6 16 6 -16 6 16 6 -16 6 16 3 -8h4'));
      case 'C':return two(path('M-22 0H-5M-5 -15V15M5 -15V15M5 0H22'));
      case 'L':return two(path('M-22 0q5.5 -22 11 0q5.5 -22 11 0q5.5 -22 11 0q5.5 -22 11 0'));
      case 'V':return two(dot(0,0,22)+path('M-15 0H-5M-10 -5V5M10 -5V5'));
      case 'I':return two(dot(0,0,22)+path('M-12 0H12L5 -6M12 0L5 6'));
      case 'D':return two(path('M-22 0H-10V-13L10 0L-10 13V0M10 -13V13M10 0H22'));
      case 'G':return path('M0 0V13M-14 13H14M-9 19H9M-4 25H4');
      case 'J':return dot(0,0,5);
      case 'M':return path('M0 -48V-16H-10V16H0V48M-17 -16V16M-48 0H-17M-9 0H2L-4 -5M2 0L-4 5');
      case 'Q':return path('M-48 0H-14M-14 -18V18M0 -48V-24L-14 -8M-14 8L0 24V48M-10 20L0 24L-2 14');
      case 'U':return path('M-48 0H-28V-18H28V18H-28V0M28 0H48M-11 -7V7H-3M3 -7H11M7 -7V7M3 7H11');
      case 'E':return path('M-48 0H-24V-23L24 0L-24 23V0M24 0H48');
      case 'O':return path('M-48 -24H-34V24H-48M-34 -30L28 0L-34 30ZM28 0H48M-27 -13H-17M-22 -18V-8M-27 13H-17');
    }
  }
  function value(p){
    if(p.t==='J')return p.label;
    if(p.t==='G')return '';
    if(p.t==='Q')return 'β '+icFmt(p.v);
    if(p.t==='D')return 'Is '+schFmt(p.v,'A');
    if(p.t==='M')return 'Vt '+schFmt(p.vt,'V');
    if('EO'.includes(p.t))return icFmt(p.v)+'×';
    if('VI'.includes(p.t)&&p.shape==='Step')return 'Step · '+schFmt(p.amp,types[p.t][1]);
    if('VI'.includes(p.t)&&p.shape!=='DC')return p.shape+' · '+schFmt(p.hz,'Hz');
    return schFmt(p.v,types[p.t][1]);
  }
  function route(s,m,[a,b]){
    const A=m.coords[a],B=m.coords[b],[x,y]=A,[u,v]=B;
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
    return best;
  }
  function draw(svg,s,m,run,selected,pending,probe,view,group){
    const errors=new Set([...m.faults,...(run?.issues||[])].map(f=>f.id));
    let html='<defs><pattern id="stDots" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#223748"/></pattern></defs>'+
      '<rect x="-5000" y="-5000" width="10000" height="10000" fill="url(#stDots)"/>';
    const txt=(x,y,v,col,size=13,anchor='middle')=>'<text x="'+x+'" y="'+y+'" fill="'+col+'" stroke="none" font-size="'+size+'" text-anchor="'+anchor+'">'+esc(v)+'</text>';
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
    s.wires.forEach((w,i)=>{
      const c=channel(w[0]),net=m.names[w[0]],d='M'+route(s,m,w).map(pt=>pt.join(' ')).join('L');
      const vTxt=run?.bias&&run.bias.v[net]?' · '+schFmt(run.bias.v[net][0],'V'):'';
      const color=selected==='@'+i?'#fff':pending&&net===m.names[pending]?'#ffb95f':c>=0?colors[c]:heatMode?netHeat(net):'#63879c';
      html+='<g data-wire="'+i+'" fill="none"><title>'+esc(net+vTxt)+'</title><path d="'+d+'" stroke="transparent" stroke-width="17"/><path d="'+d+'" stroke="'+color+'" stroke-width="2.5"/></g>';
    });
    const pinLbl={M:{a:'D',b:'S',ctrl:'G'},Q:{a:'C',b:'E',ctrl:'B'},U:{a:'OUT',ctrl:'IN'},E:{a:'OUT',ctrl:'IN'}};
    const labelled=new Set();
    for(const p of s.parts){
      const sel=selected===p.id||group?.has(p.id),err=errors.has(p.id),color=err?'#ff806f':sel?'#61ebd7':'#d7e2ed';
      const side=p.rot%2===1||'QM'.includes(p.t),small='GJ'.includes(p.t);
      const [w,h]=small?[24,24]:side?[40,73]:[78,42];
      const label=p.t==='J'?p.label:p.id;
      const x=side?26:0,y=side?-4:p.t==='O'?-39:-26,anchor=side?'start':'middle';
      const dcTip=run?.bias&&run.bias.d[p.id]?' · '+schFmt(run.bias.d[p.id][0],'V')+' · '+schFmt(run.bias.i[p.id][0],'A')+' · '+schFmt(run.bias.d[p.id][0]*run.bias.i[p.id][0],'W'):'';
      html+='<g data-part="'+p.id+'" transform="translate('+p.x+' '+p.y+')" tabindex="0" role="button" aria-label="'+p.id+' '+types[p.t][0]+'">'+
        '<title>'+esc(p.id+' · '+types[p.t][0]+' ('+value(p)+')'+dcTip)+'</title>'+
        '<rect x="'+(-w/2)+'" y="'+(-h/2)+'" width="'+w+'" height="'+h+'" rx="6" fill="'+(sel?'#18313c':'transparent')+'" stroke="'+(err||sel?color:'none')+'"/>'+
        '<g transform="rotate('+(p.rot*90)+') scale('+(p.flip?-1:1)+' 1)" stroke="'+color+'" stroke-width="2.2" stroke-linejoin="round">'+symbol(p.t)+'</g>'+
        (p.t==='G'?'':txt(x,y,label,color,14,anchor))+
        (small?'':txt(x,side?15:p.t==='O'?46:35,value(p),sel?'#93ebdc':'#acbed0',12,anchor))+'</g>';
      for(const [k,[px,py]] of Object.entries(pins(p))){
        const key=p.id+'.'+k,n=m.names[key],c=channel(key);
        const hi=pending===key?'#ffb95f':c>=0?colors[c]:err?'#ff806f':heatMode?netHeat(n):'#7da8c2';
        const pl=pinLbl[p.t]?.[k];
        html+='<g data-pin="'+key+'" tabindex="0" role="button" aria-label="'+key+' '+esc(n)+'"><title>'+key+(pl?' ('+pl+')':'')+' · '+esc(n)+'</title><circle cx="'+px+'" cy="'+py+'" r="10" fill="transparent"/><circle cx="'+px+'" cy="'+py+'" r="'+(pending===key?7:4)+'" fill="'+(pending===key||p.t==='J'?hi:'#0b1520')+'" stroke="'+hi+'" stroke-width="2"/>'+
          (pl?txt(px+(px<p.x?-10:px>p.x?10:11),py+(py<p.y?-8:py>p.y?15:-7),pl,'#7da8c2',10,px<p.x?'end':'start'):'')+'</g>';
        if(c>=0&&!labelled.has(n)&&n!=='0'){
          labelled.add(n);
          html+='<g pointer-events="none">'+txt(px+9,py-9,'CH'+(c+1)+(run?.bias?' · '+schFmt(run.bias.v[n][0],'V'):''),hi,12,'start')+'</g>';
        }
      }
    }
    if(s.frame){
      const [vx,vy,vw,vh]=view,fx=vx+12,fy=vy+12,fw=vw-24,fh=vh-24;
      html+='<g pointer-events="none" data-sheet-frame><rect x="'+fx+'" y="'+fy+'" width="'+fw+'" height="'+fh+'" fill="none" stroke="#365066" stroke-width="1.6"/>'+
        '<rect x="'+(fx+fw-230)+'" y="'+(fy+fh-48)+'" width="230" height="48" fill="#0b1520" fill-opacity="0.92" stroke="#365066" stroke-width="1.4"/>'+
        txt(fx+fw-220,fy+fh-28,s.name||'Schematic','#d7e2ed',13,'start')+
        txt(fx+fw-220,fy+fh-11,m.parts.length+' parts · '+Object.keys(m.nets).length+' nets · '+(s.mode||'dc').toUpperCase(),'#8ba4ba',11,'start')+'</g>';
    }
    svg.setAttribute('viewBox',view.join(' '));
    svg.innerHTML=html;
    svg.classList.toggle('wiring',!!pending||probe!=null);
  }
  return {draw,symbol,value,route};
})();
