
/* ============================================================
   Reference periodic table
   Data layer: ELEMENTS, PROPS, POS from elements.js (gen_data.py)
   ============================================================ */
const CAT_COLORS = {
  'alkali':'#e74c3c','alkaline':'#f39c12','transition':'#5b6ab0','post-transition':'#4c82b4',
  'metalloid':'#5cb85c','nonmetal':'#46b4dc','halogen':'#8c64e6','noble':'#b464f0',
  'lanthanide':'#e682b4','actinide':'#b46482'
};
const CAT_NAMES = {
  'alkali':'Alkali metal','alkaline':'Alkaline earth','transition':'Transition metal',
  'post-transition':'Post-transition','metalloid':'Metalloid','nonmetal':'Nonmetal',
  'halogen':'Halogen','noble':'Noble gas','lanthanide':'Lanthanide','actinide':'Actinide'
};
const BLOCK_COLORS = {s:'#7fbf7f',p:'#f7a27a',d:'#5b9bd5',f:'#a979b4'};
const PHASE_COLORS = {solid:'#89e0e9',liquid:'#81adf7',gas:'#c7e155'};
const TEMP_KEYS = ['mp','bp','sub','curie','crit_k','triple_k','superconducting'];

const state = {tab:'table', colorBy:'category', cellValue:'en', filter:'', search:'', tempUnit:'K', compare:[], selected:null, trendProp:'en'};

/* ============================================================
   Derived properties - calculated here, not scraped, so they are
   always internally consistent with the measured data above.
   ============================================================ */
const NA = 6.02214076e23;        // atoms per mole
const FC = 96485.332;            // C / mol
const RGAS = 8.314462618;        // J / mol K
const LORENTZ = 2.44e-8;         // W ohm / K2, Lorenz number
const HBAR = 1.054571817e-34;    // J s
const ME = 9.1093837015e-31;     // kg
const QE = 1.602176634e-19;      // C
const MU0 = 1.25663706212e-6;    // T m / A
const EPS0 = 8.8541878128e-12;   // F / m
const KB = 1.380649e-23;         // J / K
const RY = 13.605693;            // eV (half a hartree)
const HC = 1239.841984;          // eV nm (h c)
const C_LIGHT = 299792458;       // m / s
const KW = 1e-14;                // ionic product of water at 25 C

/* Shannon (1976) effective ionic radii in pm: [charge, coordination number, radius].
   Only the ions that actually show up in a lab or a plant are tabulated. */
const ION_RADII = {
  Li:[[1,6,90]], Be:[[2,4,45],[2,6,59]], B:[[3,3,27],[3,4,23]], C:[[4,4,16]],
  N:[[3,4,171],[5,4,61]], O:[[2,4,140],[2,6,140]], F:[[1,4,133],[1,6,133]],
  Na:[[1,4,99],[1,6,102]], Mg:[[2,4,72],[2,6,86]], Al:[[3,4,53.5],[3,6,67.5]], Si:[[4,4,40],[4,6,65]],
  P:[[3,6,115],[5,4,58],[5,6,67]], S:[[2,6,184],[4,6,69],[6,4,51]], Cl:[[1,4,181],[1,6,181]],
  K:[[1,6,138]], Ca:[[2,6,100]], Sc:[[3,6,74.5]], Ti:[[3,6,81],[4,6,60.5]], V:[[2,6,100],[3,6,78.5],[4,6,72],[5,6,68]],
  Cr:[[2,6,88],[3,6,61.5],[6,4,59]], Mn:[[2,6,83],[3,6,72.5],[4,6,89],[7,4,59]],
  Fe:[[2,4,77],[2,6,88],[3,4,65],[3,6,64.5]], Co:[[2,6,79.5],[3,6,61]], Ni:[[2,4,69],[2,6,69]],
  Cu:[[1,4,74],[1,6,91],[2,4,73],[2,6,73]], Zn:[[2,4,60],[2,6,74]], Ga:[[3,4,62],[3,6,62]],
  Ge:[[4,6,80]], As:[[3,6,72],[5,6,60]], Se:[[2,6,198],[4,6,78]], Br:[[1,6,196]],
  Rb:[[1,6,166]], Sr:[[2,6,118]], Y:[[3,6,89.5]], Zr:[[4,6,86]], Nb:[[5,6,68]],
  Mo:[[4,6,84],[6,6,72]], Ru:[[3,6,76]], Rh:[[3,6,66.5]], Pd:[[2,4,80],[2,6,80]],
  Ag:[[1,2,123],[1,4,134],[1,6,138]], Cd:[[2,4,90],[2,6,97]], In:[[3,4,82],[3,6,83]],
  Sn:[[2,6,118],[4,6,74]], Sb:[[3,6,94],[5,6,74]], Te:[[4,6,97]], I:[[1,6,220]],
  Cs:[[1,6,220]], Ba:[[2,6,135]], La:[[3,6,103.2]], Ce:[[3,6,101],[4,6,97]],
  Eu:[[2,6,117],[3,6,108]], Gd:[[3,6,93.8]], Tb:[[3,6,92.3]], Hf:[[4,6,83]],
  Ir:[[3,6,80]], Pt:[[2,4,94],[2,6,94],[4,6,84]], Au:[[1,2,151],[3,4,137]],
  Hg:[[1,6,119],[2,6,102]], Tl:[[1,6,153],[3,6,109]], Pb:[[2,6,119],[4,6,87]],
  Bi:[[3,6,103]], Th:[[4,6,94]], U:[[4,6,98.5],[5,6,92],[6,6,87]]
};
function ionLabel(el, ion){
  const q = ion[0];
  return (q > 0 ? '+' + q : q === -1 ? '-' : q) + (ion[1] ? ' (CN ' + ion[1] + ')' : '');
}
function commonIon(el){
  const list = ION_RADII[el.s];
  if(!list) return null;
  // prefer the charge the element actually uses most, then six-coordination
  const preferred = (el.ov || []).map(o => Math.abs(o));
  let best = list[0];
  for(const ion of list){
    if(preferred.indexOf(Math.abs(ion[0])) >= 0){
      if(!best || ion[1] === 6 || Math.abs(ion[0]) === Math.abs(best[0])) best = ion;
    }
  }
  return best;
}

/* Isotopes that engineers, spectroscopists and radiologists actually reach for */
const ISOTOPES = [
  ['H-2','Deuterium',1,2,'0.0156%','stable','2','heavy water, NMR lock, neutron moderation'],
  ['H-3','Tritium',1,2,'12.32 y','radioactive','1/2','beta source, self-lighting signs, fusion fuel'],
  ['He-3',null,2,1,'trace','stable','1/2','neutron-detector proportional counters'],
  ['C-13',null,6,7,'1.07%','stable','1/2','NMR spectroscopy'],
  ['C-14',null,6,8,'5730 y','radioactive','0','dating, radiolabelling, betavoltaics'],
  ['N-15',null,7,8,'0.37%','stable','1/2','isotope tracers, NMR'],
  ['O-16',null,8,8,'99.76%','stable','0','water, combustion, most oxygen'],
  ['F-19',null,9,10,'100%','stable','1/2','NMR (45 MHz), fluorine chemistry'],
  ['Na-22',null,11,11,'2.60 y','radioactive','3/2','positron source, calibration'],
  ['Na-23',null,11,12,'100%','stable','3/2','NMR, sodium-ion batteries'],
  ['Mg-25',null,12,13,'10.1%','stable','5/2','NMR'],
  ['Si-29',null,14,15,'4.7%','stable','1/2','NMR, detector doping'],
  ['S-32',null,16,16,'95.0%','stable','0','sulfur mass spectrometry'],
  ['S-34',null,16,18,'4.2%','stable','0','isotope tracing'],
  ['Cl-35',null,17,18,'75.8%','stable','3/2','chlorine NMR, mass spec'],
  ['Cl-37',null,17,20,'24.2%','stable','3/2','the 3:1 isotope pattern in MS'],
  ['K-40',null,19,21,'1.251e9 y','radioactive','4/2','natural radioactivity in salts and the body'],
  ['Ca-44',null,20,24,'2.09%','stable','0','tracers'],
  ['Ti-48',null,22,26,'73.8%','stable','0','the heaviest stable even-even nucleus'],
  ['V-51',null,23,28,'0.39%','stable','7/2','NMR'],
  ['Fe-57',null,26,31,'2.19%','stable','1/2','Mossbauer spectroscopy'],
  ['Ni-58',null,28,30,'68.1%','stable','0','most abundant nickel'],
  ['Cu-63',null,29,34,'69.2%','stable','3/2','copper NMR'],
  ['Zn-64',null,30,34,'48.6%','stable','0','neutron absorption'],
  ['Ge-72',null,32,40,'27.4%','stable','0','detector materials'],
  ['Mo-98',null,42,56,'24.1%','stable','0','neutron capture'],
  ['Ag-107',null,47,60,'51.8%','stable','1/2','silver NMR'],
  ['Cd-113',null,48,65,'12.3%','stable','1/2','strong neutron absorber'],
  ['Xe-129',null,54,75,'26.4%','stable','1/2','hyperpolarised MRI, NMR'],
  ['Xe-131',null,54,77,'21.2%','stable','3/2','NMR'],
  ['Ba-138',null,56,82,'70.7%','stable','0','most abundant barium'],
  ['La-139',null,57,82,'99.98%','stable','7/2','lanthanum NMR'],
  ['Eu-151',null,63,88,'47.6%','stable','5/2','Mossbauer, NMR'],
  ['W-184',null,74,110,'30.1%','stable','0','tungsten alloys'],
  ['Ir-191',null,77,114,'37.3%','stable','3/2','Mossbauer source'],
  ['Pt-195',null,78,117,'33.8%','stable','1/2','Pt NMR'],
  ['Au-197',null,79,118,'100%','stable','3/2','the only natural gold isotope'],
  ['Hg-199',null,80,119,'16.9%','stable','1/2','Hg NMR'],
  ['Tb-159',null,65,94,'100%','stable','5/2','the only natural terbium'],
  ['Tc-99',null,43,56,'211,000 y','radioactive','9/2','fission product, beta standard'],
  ['I-127',null,53,74,'100%','stable','5/2','iodine chemistry'],
  ['I-131',null,53,78,'8.02 d','radioactive','7/2','medical therapy, fission product'],
  ['Cs-133',null,55,78,'100%','stable','7/2','the atomic-clock definition of the second'],
  ['Cs-137',null,55,82,'30.17 y','radioactive','7/2','gamma source, reactor fission product'],
  ['Ba-137m',null,56,81,'2.55 min','radioactive','3/2','the gamma line from Cs-137 decay'],
  ['Pb-207',null,82,125,'22.1%','stable','1/2','end product of the uranium decay chain'],
  ['Bi-209',null,83,126,'1.9e19 y','radioactive','9/2','effectively stable'],
  ['Ra-226',null,88,138,'1600 y','radioactive','0','historical radioactivity standard'],
  ['Th-232',null,90,142,'1.41e10 y','radioactive','0','fertile nuclear fuel'],
  ['U-234',null,92,142,'2.46e5 y','radioactive','0','in natural uranium (0.0055%)'],
  ['U-235',null,92,143,'7.04e8 y','radioactive','1/2','fissile: 0.72% of natural uranium'],
  ['U-238',null,92,146,'4.47e9 y','radioactive','0','fertile: 99.27% of natural uranium'],
  ['Pu-238',null,94,144,'87.7 y','radioactive','0','RTG heat source'],
  ['Pu-239',null,94,145,'24,100 y','radioactive','1/2','fissile reactor and weapons material'],
  ['Am-241',null,95,146,'432 y','radioactive','5/2','smoke-detector alpha source'],
  ['Co-60',null,27,33,'5.27 y','radioactive','5/2','gamma source, sterilisation'],
  ['Sr-90',null,38,52,'28.8 y','radioactive','0','long-lived fission product'],
  ['Pu-244',null,94,150,'3.3e8 y','radioactive','0','the heaviest primordial isotope'],
  ['Bi-210',null,83,127,'5.01 d','radioactive','1/2','short-lived bismuth isotope'],
  ['F-18',null,9,9,'109.8 min','radioactive','0','PET tracer, the workhorse of nuclear medicine'],
  ['Na-24',null,11,13,'15.0 h','radioactive','0','activation product, flow tracer'],
  ['P-32',null,15,17,'14.29 d','radioactive','1','beta labelling of DNA and ATP'],
  ['S-35',null,16,19,'87.4 d','radioactive','3/2','beta labelling, autoradiography'],
  ['Tc-99m',null,43,56,'6.01 h','radioactive','1/2','SPECT imaging, the most used medical isotope'],
  ['Y-90',null,39,51,'64.1 h','radioactive','0','radiotherapy, brachytherapy spheres'],
  ['Ir-192',null,77,115,'73.8 y','radioactive','3/2','industrial gamma radiography'],
  ['In-111',null,49,62,'2.80 d','radioactive','1/2','white-cell imaging tracer'],
  ['Lu-177',null,71,106,'7.01 d','radioactive','7/2','theranostics (PSMA, somatostatin)'],
  ['Po-210',null,84,126,'138.4 d','radioactive','0','alpha source, RTG heat source'],
  ['Ac-225',null,89,136,'10.0 d','radioactive','3/2','targeted alpha therapy'],
  ['Ra-223',null,88,135,'11.4 d','radioactive','1/2','alpha therapy (Xynobi)'],
  ['Kr-85',null,36,49,'10.76 y','radioactive','9/2','fission product, leak tracing'],
  ['Co-57',null,27,30,'271.8 d','radioactive','7/2','Mossbauer and calibration source'],
  ['C-12',null,6,6,'98.93%','stable','0','the definition of the mole'],
  ['O-18',null,8,10,'0.20%','stable','0','heavy water tracer, isotopic hydrology']
];

const PHYS_CONSTANTS = [
  ['Avogadro constant','6.02214076e23','mol-1'],
  ['Gas constant','8.314462618','J / mol K'],
  ['Boltzmann constant','1.380649e-23','J / K = 8.617333e-5 eV / K'],
  ['Elementary charge','1.602176634e-19','C'],
  ['Planck constant','6.62607015e-34','J s = 4.1356677e-15 eV s'],
  ['Reduced Planck constant','1.054571817e-34','J s'],
  ['Electron rest mass','9.1093837015e-31','kg = 0.510999 MeV/c2'],
  ['Proton rest mass','1.67262192369e-27','kg = 938.272 MeV/c2'],
  ['Speed of light','299792458','m / s, exact'],
  ['Rydberg energy','13.605693','eV'],
  ['Bohr radius','0.529177','A'],
  ['Lorenz number','2.44e-8','W ohm / K2'],
  ['Vacuum permeability','1.25663706212e-6','T m / A'],
  ['Vacuum permittivity','8.8541878128e-12','F / m'],
  ['Faraday constant','96485.332','C / mol'],
  ['Standard molar volume (0 C, 1 atm)','22.414','L / mol'],
  ['h c','1239.84','eV nm'],
  ['kT at 298.15 K','0.02585','eV = 2.479 kJ/mol'],
  ['1 eV','96.485','kJ/mol = 8065.54 cm-1 = 11604.5 K']
];

const UNIT_GROUPS = {
  'energy (per kg)':{Jkg:['J/kg'],kJkg:['kJ/kg','kWh/kg (3.6e6 J/kg) per unit','cal/g (4184 J/kg)','BTU/lb (2326 J/kg)','eV/atom (1.602e-19 J)']},
  temperature:{K:['K','C','F'],C:['C','K','F'],F:['F','C','K']},
  pressure:{Pa:['Pa','kPa','MPa','bar','atm','psi','mmHg','Torr'],},
  'thermal conductivity':{WmK:['W/m K','W/cm K','BTU/h ft F (1.7307 W/m K)']},
  'specific heat':{JgK:['J/g K','J/mol K','cal/g K (4.184 J/g K)','BTU/lb F (4186.8 J/kg K)']},
  density:{gcm3:['g/cm3','kg/m3','lb/ft3 (16.018 kg/m3)','g/mL']},
  'thermal diffusivity':{mm2s:['mm2/s','cm2/s','m2/s'],},
  resistivity:{ohmm:['ohm m','ohm cm','uohm cm (1e-6 ohm m)','S/m conductivity']},
  power:{W:['W','kW','MW','BTU/h (0.29307 W)','cal/s (4.184 W)','hp (745.7 W)']},
  'mass flow':{gs:['g/s','kg/s','kg/h','t/yr (31557 t/yr per t/yr)']},
  length:{mm:['mm','cm','m','um','nm','A','pm','inch (25.4 mm)']},
  amount:{mol:['mol','mmol','g of the element','atoms (x6.022e23)']}
};

function configElectrons(el){
  // strip the noble-gas core, then count the electrons chemists and physicists care about
  const s = (el.ec || '').replace(/\[\s*[A-Za-z]+\]\s*/g, '');
  const CAP = {s:2, p:6, d:10, f:14};
  let ve = 0, unpaired = 0, dn = 0, fn = 0;
  for (const m of s.matchAll(/(\d)([sdfp])(\d*)/g)) {
    const n = +m[1], l = m[2], c = m[3] ? +m[3] : 0, cap = CAP[l] || 0;
    if (n === el.per) ve += c;                                   // outer shell
    else if (n === el.per - 1 && (l === 'd' || l === 'f')) ve += c;  // incomplete inner subshell
    if (l === 'd') dn += c;
    if (l === 'f') fn += c;
    // Hund's rule: subshell fills singly first, so n electrons in a capacity-c
    // subshell leaves c - n unpaired once it is more than half full
    if (c > 0) unpaired += c <= cap / 2 ? c : cap - c;
  }
  return {ve, unpaired, dn, fn};
}

const DERIVED = [
  {k:'mvol', label:'Molar volume', unit:'cm3/mol', group:'derived', dec:1,
   fn:e => (isNum(e.rho) && isNum(e.m)) ? e.m/e.rho : null},
  {k:'ndens', label:'Number density', unit:'1e22 atoms/cm3', group:'derived', dec:2,
   fn:e => (isNum(e.rho) && isNum(e.m)) ? e.rho*NA/e.m/1e22 : null},
  {k:'edens', label:'Free electron density', unit:'1e22 e-/cm3', group:'derived', dec:2,
   fn:e => (isNum(e.ndens) && isNum(e.res) && e.res < 1e-6) ? e.ndens*configElectrons(e).ve : null},
  {k:'cp_g', label:'Specific heat', unit:'J/g K', group:'derived', dec:3,
   fn:e => (isNum(e.hc) && isNum(e.m)) ? e.hc/e.m : null},
  {k:'vhc', label:'Volumetric heat cap.', unit:'J/cm3 K', group:'derived', dec:3,
   fn:e => (isNum(e.hc) && isNum(e.rho) && isNum(e.m)) ? e.rho*e.hc/e.m : null},
  {k:'tdiff', label:'Thermal diffusivity', unit:'mm2/s', group:'derived', dec:3,
   fn:e => (isNum(e.tc) && isNum(e.rho) && isNum(e.m) && isNum(e.hc) && e.rho > 0 && e.hc > 0) ? e.tc*e.m/(e.rho*e.hc) : null},
  {k:'spec', label:'Specific modulus', unit:'GPa/(g/cm3)', group:'derived', dec:1,
   fn:e => (isNum(e.young) && isNum(e.rho) && e.rho > 0) ? e.young/e.rho : null},
  {k:'cond', label:'Conductivity', unit:'MS/m', group:'derived', dec:1,
   fn:e => isNum(e.res) && e.res > 0 ? 1/e.res/1e6 : null},
  {k:'wfk', label:'WF kappa (298 K)', unit:'W/m K', group:'derived', dec:1,
   fn:e => (isNum(e.res) && e.res > 0 && e.res < 1e-6) ? LORENTZ*298.15/e.res : null},
  {k:'accimp', label:'Acoustic impedance', unit:'MRayl', group:'derived', dec:1,
   fn:e => (isNum(e.rho) && isNum(e.sound)) ? e.rho*1000*e.sound/1e6 : null},
  {k:'fermi', label:'Fermi energy (free e-)', unit:'eV', group:'derived', dec:2,
   fn:e => {
     const cfg = configElectrons(e);
     if (!isNum(e.rho) || !cfg.ve || e.rho <= 0 || !isNum(e.res) || e.res >= 1e-6) return null;
     const n = e.rho*1e6*NA/e.m*cfg.ve;           // conduction electrons per m3
     const kF = Math.pow(3*Math.PI*Math.PI*n, 1/3);
     return (HBAR*HBAR*kF*kF)/(2*ME*QE);
   }},
  {k:'ve', label:'Valence electrons', unit:'', group:'derived', dec:0,
   fn:e => configElectrons(e).ve},
  {k:'unpaired', label:'Unpaired d/f e-', unit:'', group:'derived', dec:0,
   fn:e => configElectrons(e).unpaired},
  {k:'meltfrac', label:'MP / BP window', unit:'', group:'derived', dec:3,
   fn:e => (isNum(e.mp) && isNum(e.bp) && e.bp > e.mp) ? e.mp/e.bp : null},
  {k:'dt', label:'Liquid range', unit:'K', group:'derived', dec:0,
   fn:e => (isNum(e.mp) && isNum(e.bp)) ? e.bp - e.mp : null},
  {k:'specact', label:'Specific activity', unit:'TBq/g', group:'derived', dec:2,
   fn:e => (!e.stable && isNum(e.half_y) && isNum(e.m) && e.half_y > 0) ? NA*Math.LN2/(e.m*e.half_y*3.15576e7)/1e12 : null},
  {k:'nneu', label:'Neutrons (main isotope)', unit:'', group:'nuclear', dec:0,
   fn:e => Math.round(e.m) - e.z},
  {k:'mu_eff', label:'Spin-only moment', unit:'mu_B', group:'magnetic', dec:2,
   fn:e => { const n = configElectrons(e).unpaired; return n ? Math.sqrt(n*(n+2)) : 0; }},
  {k:'mu_chi', label:'Moment from Curie law', unit:'mu_B', group:'magnetic', dec:2,
   fn:e => (e.mag === 'paramagnetic' && isNum(e.susceptibility) && e.susceptibility > 0 && e.susceptibility < 10000)
     ? 2.828 * Math.sqrt(e.susceptibility * 1e-6 * 298) : null},
  {k:'kalpha', label:'K-alpha X-ray', unit:'keV', group:'nuclear', dec:3,
   fn:e => e.z >= 11 ? RY*0.75*(e.z-1)*(e.z-1)/1000 : null},
  {k:'kalpha_a', label:'K-alpha wavelength', unit:'A', group:'nuclear', dec:2,
   fn:e => e.z >= 11 ? HC/(RY*0.75*(e.z-1)*(e.z-1))*10 : null},
  {k:'plasma', label:'Plasma energy', unit:'eV', group:'electrical', dec:1,
   fn:e => {
     if (!isNum(e.edens) || e.edens <= 0) return null;
     const n = e.edens*1e28;                        // free electrons per m3
     const w = Math.sqrt(n*QE*QE/(EPS0*ME));
     return HBAR*w/QE;
   }},
  {k:'skin1k', label:'Skin depth at 1 kHz', unit:'um', group:'electrical', dec:2,
   fn:e => (isNum(e.res) && e.res > 0 && e.res < 1e-6) ? Math.sqrt(e.res/(Math.PI*1000*MU0))*1e6 : null},
  {k:'rws', label:'Wigner-Seitz radius', unit:'A', group:'structural', dec:3,
   fn:e => (isNum(e.ndens) && e.ndens > 0) ? Math.pow(3/(4*Math.PI*e.ndens*1e22), 1/3)*1e10 : null},
  {k:'effus', label:'Thermal effusivity', unit:'W s0.5/m2 K', group:'thermal', dec:0,
   fn:e => (isNum(e.tc) && isNum(e.rho) && isNum(e.cp_g) && e.rho > 0) ? 1000*Math.sqrt(e.tc*e.rho*e.cp_g) : null},
  {k:'rion', label:'Ionic radius', unit:'pm', group:'atomic', dec:1,
   fn:e => { const ion = commonIon(e); return ion ? ion[2] : null; }},
  {k:'photo_l', label:'Photoemission threshold', unit:'nm', group:'derived', dec:1,
   fn:e => isNum(e.wf) && e.wf > 0 ? 1239.842/e.wf : null},
  {k:'rich', label:'Thermionic emission at 1000 K', unit:'A/m2', group:'derived', dec:6,
   fn:e => isNum(e.wf) ? 1.2e6*1e6*Math.exp(-e.wf/(KB*1000)) : null}
];

function computeDerived(){
  for (const el of ELEMENTS) for (const d of DERIVED) el[d.k] = d.fn(el);
  for (const el of ELEMENTS){
    const ion = commonIon(el);
    el.rion_q = ion ? ion[0] : null;
    el.src = 'https://en.wikipedia.org/wiki/' + el.n.replace(/ /g, '_');
    el.iso_notes = ISOTOPES.filter(i => i[0].split('-')[0] === el.s)
      .map(i => i[0] + ' ' + (i[1] || '') + ' ' + i[7]).join('; ');
  }
  for (const d of DERIVED) {
    const vals = ELEMENTS.map(e => e[d.k]).filter(isNum);
    if (!vals.length) continue;
    PROPS[d.k] = {min: Math.min(...vals), max: Math.max(...vals), label: d.label, unit: d.unit, group: d.group, dec: d.dec};
  }
}

/* ---------- formatting ---------- */
function isNum(v){return typeof v === 'number' && isFinite(v)}
function propLabel(k){return PROPS[k] ? PROPS[k].label : k}
function propUnit(k){return PROPS[k] ? PROPS[k].unit : ''}
function propGroup(k){return PROPS[k] ? PROPS[k].group : 'other'}
function numProps(){return Object.keys(PROPS)}
function dec(k){return PROPS[k] ? PROPS[k].dec : 2}

function fmtNum(k,v){
  if(!isNum(v)) return '-';
  if(k === 'm') return String(v);
  if(k === 'res'){
    if(v < 1e-6) return v.toExponential(2);
    return v.toFixed(6).replace(/0+$/,'').replace(/\.$/,'');
  }
  if(k === 'ppm'){
    if(v >= 1000) return Math.round(v).toLocaleString();
    if(v >= 1) return v.toFixed(1);
    return v.toFixed(3);
  }
  if(k === 'prod') return v >= 1000 ? Math.round(v).toLocaleString() : v.toFixed(1);
  if(k === 'half_y'){
    if(v >= 1e6) return v.toExponential(2);
    if(v < 1) return v.toFixed(4);
    return v.toFixed(2);
  }
  return v.toFixed(dec(k));
}
function toTemp(k){
  if(state.tempUnit === 'C') return k - 273.15;
  if(state.tempUnit === 'F') return (k - 273.15)*1.8 + 32;
  return k;
}
function fmtVal(k,v){
  if(!isNum(v)) return '-';
  if(TEMP_KEYS.includes(k) && state.tempUnit !== 'K') return toTemp(v).toFixed(dec(k));
  if(k === 'rho'){
    if(v < 0.02) return (v*1000).toFixed(3)+' g/L';   // gases: report in the unit people expect
    return v.toFixed(dec(k))+' g/cm3';
  }
  const s = fmtNum(k,v);
  const u = propUnit(k);
  return u ? s+' '+u : s;
}
function tempText(v){
  if(!isNum(v)) return '-';
  if(state.tempUnit === 'K') return v.toFixed(dec('mp'))+' K';
  if(state.tempUnit === 'F') return v.toFixed(0)+' K ('+((v-273.15)*1.8+32).toFixed(0)+' F)';
  return v.toFixed(1)+' K ('+(v-273.15).toFixed(1)+' C)';
}
function fmtOv(ov){
  if(!ov || !ov.length) return 'none tabulated';
  return ov.map(o => o > 0 ? '+'+o : String(o)).join(', ');
}
function fmtOvFull(el){
  const common = fmtOv(el.ov);
  const rare = (el.ov_rare || []).filter(o => !el.ov.includes(o));
  return common + (rare.length ? ' <span style="color:var(--muted);font-size:9px">(rare: ' + fmtOv(rare) + ')</span>' : '');
}
function fmtHalf(el){
  if(el.half) return el.half;
  return el.stable ? 'stable' : 'no long-lived isotope';
}

/* ---------- colour scales ---------- */
const RAMP = [[0,[31,78,121]],[0.25,[47,143,156]],[0.5,[79,178,139]],[0.75,[217,178,60]],[1,[209,74,69]]];
function rampColor(t){
  t = Math.max(0, Math.min(1, t));
  for(let i=0;i<RAMP.length-1;i++){
    const a=RAMP[i], b=RAMP[i+1];
    if(t <= b[0]){
      const f=(t-a[0])/(b[0]-a[0]);
      const c=a[1].map((x,j)=>Math.round(x+(b[1][j]-x)*f));
      return 'rgb('+c.join(',')+')';
    }
  }
  return 'rgb(209,74,69)';
}
function normVal(k,v){
  const p=PROPS[k];
  if(!p || !isNum(v)) return null;
  const lo=p.min, hi=p.max;
  if(isNum(lo) && isNum(hi) && lo > 0 && hi/lo > 40){
    return (Math.log10(v)-Math.log10(lo))/(Math.log10(hi)-Math.log10(lo));
  }
  if(isNum(lo) && isNum(hi) && hi > lo) return (v-lo)/(hi-lo);
  return 0.5;
}
function textOn(bg){
  // WCAG-style contrast check: pick the text colour that reads best on this cell
  let r, g, b;
  const m = bg.match(/#([0-9a-f]{6})/i);
  if(m){ r = parseInt(m[1].slice(0,2),16); g = parseInt(m[1].slice(2,4),16); b = parseInt(m[1].slice(4,6),16); }
  else {
    const rgb = bg.match(/\d+,\s*\d+,\s*\d+/);
    if(!rgb) return '#e6edf3';
    [r,g,b] = rgb[0].split(',').map(Number);
  }
  const lin = c => { c /= 255; return c <= 0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055, 2.4); };
  const L = 0.2126*lin(r) + 0.7152*lin(g) + 0.0722*lin(b);
  const dark = 0.0075, light = 0.88;
  return (L + 0.05)/(dark + 0.05) > (light + 0.05)/(L + 0.05) ? '#12171f' : '#f2f6fb';
}
function colorFor(el){
  const k = state.colorBy;
  if(k === 'category') return CAT_COLORS[el.cat] || '#555';
  if(k === 'block') return BLOCK_COLORS[el.blk] || '#555';
  if(k === 'phase') return PHASE_COLORS[el.phase] || '#555';
  const t = normVal(k, el[k]);
  return t === null ? '#3a3f46' : rampColor(t);
}

/* ---------- filtering ---------- */
function matches(el){
  if(state.filter){
    const f = state.filter;
    const metals = ['alkali','alkaline','transition','post-transition','lanthanide','actinide'];
    if(f === 'metal' && !metals.includes(el.cat)) return false;
    if(f === 'natural' && !el.natural) return false;
    if(f === 'synthetic' && el.natural) return false;
    if(f === 'stable' && !el.stable) return false;
    if(f === 'radioactive' && el.stable) return false;
    if(f === 'solid' && el.phase !== 'solid') return false;
    if(f === 'liquid' && el.phase !== 'liquid') return false;
    if(f === 'gas' && el.phase !== 'gas') return false;
    if(!['metal','natural','synthetic','stable','radioactive','solid','liquid','gas'].includes(f) && el.cat !== f) return false;
  }
  if(state.search){
    // comma-separated conditions: "mp>1500, rho<8, refractory" all have to hold
    for(const part of state.search.split(',')){
      const p = part.trim();
      if(!p) continue;
      const query = p.match(/^([a-z_][a-z_0-9]*)\s*(>=|<=|>|<)\s*([0-9.]+)$/i);
      if(query && PROPS[query[1].toLowerCase()]){
        const key = query[1].toLowerCase(), n = parseFloat(query[3]), v = el[key];
        if(!isNum(v)) return false;
        if(query[2] === '>' && !(v > n)) return false;
        if(query[2] === '<' && !(v < n)) return false;
        if(query[2] === '>=' && !(v >= n)) return false;
        if(query[2] === '<=' && !(v <= n)) return false;
        continue;
      }
      const hay = [el.s,el.n,el.cat,el.blk,String(el.z),el.cas||'',el.uses||'',el.processes||'',
                   el.compounds||'',el.material||'',el.ec||'',fmtOv(el.ov),el.mag||'',el.cs||'',
                   el.reactivity||'',el.safety||'',el.gold||'',el.supply||'',el.recycle||'',
                   el.phase||'',el.iso_notes||'',el.half||'',
                   (el.redox||[]).map(r => r[0]).join(' ')||''].join(' ').toLowerCase();
      if(!hay.includes(p.toLowerCase())) return false;
    }
  }
  return true;
}

/* ---------- table ---------- */
function buildSelects(){
  const groups = {};
  numProps().forEach(k => {
    const g = propGroup(k);
    (groups[g] = groups[g] || []).push(k);
  });
  const sel = document.getElementById('colorBy');
  sel.innerHTML = '<option value="category">Category</option><option value="block">Block</option><option value="phase">Phase (25 C)</option>';
  Object.keys(groups).forEach(g => {
    sel.innerHTML += '<optgroup label="'+g+'">'+groups[g].map(k => '<option value="'+k+'">'+propLabel(k)+'</option>').join('')+'</optgroup>';
  });
}

function renderLegend(){
  const lg = document.getElementById('legend');
  lg.innerHTML = '';
  const add = html => { const d=document.createElement('div'); d.className='legend-item'; d.innerHTML=html; lg.appendChild(d); };
  if(state.colorBy === 'category'){
    Object.keys(CAT_COLORS).forEach(c => add('<span class="lc" style="background:'+CAT_COLORS[c]+'"></span>'+CAT_NAMES[c]));
  } else if(state.colorBy === 'block'){
    Object.keys(BLOCK_COLORS).forEach(b => add('<span class="lc" style="background:'+BLOCK_COLORS[b]+'"></span>'+b+'-block'));
  } else if(state.colorBy === 'phase'){
    Object.keys(PHASE_COLORS).forEach(p => add('<span class="lc" style="background:'+PHASE_COLORS[p]+'"></span>'+p));
  } else {
    const p = PROPS[state.colorBy];
    const lo = fmtVal(state.colorBy, p.min), hi = fmtVal(state.colorBy, p.max);
    add('<span class="scale-bar" style="background:linear-gradient(90deg,'+rampColor(0)+','+rampColor(.5)+','+rampColor(1)+')"></span>'+
        propLabel(state.colorBy)+': '+lo+' &rarr; '+hi);
  }
}

function renderTable(){
  const pt = document.getElementById('pt');
  pt.innerHTML = '';
  renderLegend();
  let shown = 0;
  for(const el of ELEMENTS){
    const pos = POS[el.z];
    if(!pos) continue;
    const cell = document.createElement('div');
    cell.className = 'cell b'+el.blk;
    if(!matches(el)){ cell.classList.add('dim'); }
    cell.style.gridRow = pos[0] + 1;
    cell.style.gridColumn = pos[1] + 1;
    cell.style.background = colorFor(el);
    cell.style.color = textOn(cell.style.background);
    if(!el.stable) cell.classList.add('dim');
    if(state.search && matches(el)) cell.classList.add('match');
    if(state.selected === el.z || state.compare.includes(el.z)) cell.classList.add('sel');

    let val = '';
    if(state.cellValue) val = '<span class="val">'+fmtVal(state.cellValue, el[state.cellValue])+'</span>';
    cell.innerHTML = '<span class="z">'+el.z+'</span><span class="grp">'+el.grp+'</span><span class="sym">'+el.s+
      '</span><span class="name">'+el.n+'</span>'+val;
    const dot = document.createElement('span');
    dot.className = 'phase-dot';
    dot.style.background = PHASE_COLORS[el.phase] || '#888';
    dot.style.border = '1px solid rgba(0,0,0,.4)';
    cell.appendChild(dot);
    if(!el.natural){ const r=document.createElement('span'); r.className='radio'; r.textContent='*'; cell.appendChild(r); }

    cell.addEventListener('click', e => onElementClick(el, e));
    cell.addEventListener('mouseenter', e => showTT(el, e));
    cell.addEventListener('mouseleave', hideTT);
    pt.appendChild(cell);
    if(matches(el)) shown++;
  }
  for(let g=1; g<=18; g++){
    const h = document.createElement('div');
    h.className = 'group-header'; h.style.gridRow = 1; h.style.gridColumn = g + 1; h.textContent = g;
    pt.appendChild(h);
  }
  const periodLabels = [[1,'1'],[2,'2'],[3,'3'],[4,'4'],[5,'5'],[6,'6'],[7,'7'],[9,'La-Lu'],[10,'Ac-No']];
  periodLabels.forEach(([p,txt]) => {
    const h = document.createElement('div');
    h.className = 'period-header'; h.style.gridRow = p + 1; h.style.gridColumn = 1;
    h.textContent = txt;
    pt.appendChild(h);
  });
  document.getElementById('count').textContent = shown + ' of 118 shown';
}

const PRESETS = [
  ['refractory','mp>1800'], ['best conductors','cond>10'], ['semiconductors','bandgap>0.2, bandgap<3'],
  ['ferromagnetic','ferromagnetic'], ['superconducting','superconducting>0.1'], ['light and stiff','rho<6, young>60'],
  ['heat sinks','tc>50'], ['heat spreaders','tdiff>40'], ['scarce supply','scarce'], ['liquid at 25 C','liquid'],
  ['low melting','mp<400'], ['X-ray targets','kalpha>8'], ['paramagnetic','paramagnetic'], ['widest liquid window','dt>2000']
];
function buildPresets(){
  const c = document.getElementById('presets');
  c.innerHTML = PRESETS.map(p => '<span class="chip" data-q="'+p[1]+'">'+p[0]+'</span>').join('');
  c.querySelectorAll('.chip').forEach(ch => ch.addEventListener('click', () => {
    state.search = ch.dataset.q;
    document.getElementById('search').value = ch.dataset.q;
    renderTable();
  }));
}

/* ---------- tooltip ---------- */
function showTT(el, e){
  const t = document.getElementById('tt');
  t.innerHTML = '<strong>'+el.s+'</strong> '+el.n+' &middot; Z='+el.z+' &middot; '+el.m+' u<br>'+
    CAT_NAMES[el.cat]+' &middot; '+el.blk+'-block &middot; group '+el.grp+', period '+el.per+' &middot; '+el.phase+'<br>'+
    'EN '+fmtVal('en',el.en)+' &middot; MP '+tempText(el.mp)+' &middot; BP '+tempText(el.bp)+' &middot; rho '+fmtVal('rho',el.rho);
  t.style.display = 'block';
  t.style.left = Math.min(window.innerWidth-340, e.clientX+12)+'px';
  t.style.top = (e.clientY-40)+'px';
}
function hideTT(){document.getElementById('tt').style.display='none'}

/* ---------- element click / compare ---------- */
function onElementClick(el, e){
  if(e.shiftKey){
    if(!state.compare.includes(el.z)){
      if(state.compare.length >= 4) state.compare.shift();
      state.compare.push(el.z);
    } else {
      state.compare = state.compare.filter(z => z !== el.z);
    }
    document.getElementById('cp').classList.add('active');
    document.getElementById('compareBtn').classList.add('on');
    renderCompare();
    return;
  }
  state.selected = el.z;
  showDetail(el);
  renderTable();
}

function toggleCompare(){
  state.compare = [];
  const cp = document.getElementById('cp'), btn = document.getElementById('compareBtn');
  if(state.compare.length === 0 && cp.classList.contains('active')){
    cp.classList.remove('active'); btn.classList.remove('on');
  } else {
    cp.classList.add('active'); btn.classList.add('on');
  }
  renderCompare();
  renderTable();
}

function renderCompare(){
  const cc = document.getElementById('cc');
  const els = state.compare.map(z => ELEMENTS.find(x => x.z === z)).filter(Boolean);
  if(els.length < 2){
    cc.innerHTML = '<p style="color:var(--muted)">Shift+click at least two elements</p>';
    if(els.length === 1) cc.innerHTML += '<p>'+els[0].s+' selected</p>';
    return;
  }
  const keys = ['m','en','i1','i2','mp','bp','rho','ar','cov','rion','epot','tc','hc','hv','young','mohs','bandgap','res','ppm','prod','wf','susceptibility',
                'mvol','cp_g','tdiff','spec','cond','ve','unpaired','mu_eff','mu_chi','fermi','kalpha','effus','skin1k','nneu'];
  const head = '<tr><th>Property</th>'+els.map(e => '<th style="color:var(--blue)">'+e.s+'</th>').join('')+'</tr>';
  let rows = '<tr><td>Category</td>'+els.map(e => '<td>'+CAT_NAMES[e.cat]+'</td>').join('')+'</tr>'+
             '<tr><td>Oxidation states</td>'+els.map(e => '<td>'+fmtOv(e.ov)+'</td>').join('')+'</tr>'+
             '<tr><td>Electron config</td>'+els.map(e => '<td class="mono">'+e.ec+'</td>').join('')+'</tr>'+
             '<tr><td>Crystal structure</td>'+els.map(e => '<td>'+ (e.cs||'-') +'</td>').join('')+'</tr>'+
             '<tr><td>Magnetism</td>'+els.map(e => '<td>'+ (e.mag||'-') +'</td>').join('')+'</tr>';
  for(const k of keys){
    const vals = els.map(e => e[k]);
    if(vals.every(v => !isNum(v))) continue;
    const maxIdx = vals.map((v,i) => [isNum(v) ? v : -Infinity, i]).sort((a,b) => b[0]-a[0])[0][1];
    rows += '<tr><td>'+propLabel(k)+'</td>'+vals.map((v,i) =>
      '<td class="'+(isNum(v) && i === maxIdx ? 'hi' : '')+'">'+fmtVal(k,v)+'</td>').join('')+'</tr>';
  }
  cc.innerHTML = '<table class="ct"><thead>'+head+'</thead><tbody>'+rows+'</tbody></table>';
}

/* ---------- element dossier ---------- */
function row(lb, vl){return '<div class="di"><span class="lb">'+lb+'</span><span class="vl">'+vl+'</span></div>'}
function section(title, rowsHtml){return '<div class="ds"><h3>'+title+'</h3><div class="dg">'+rowsHtml+'</div></div>'}
function xsText(el){
  if(!el.xs || !el.xs.length) return '-';
  return el.xs.map(x => (x[0] ? x[0]+el.s : el.s)+': '+(x[2]!=null ? fmtEng(x[2])+' b capture, '+fmtEng(x[1])+' b scatter' : fmtEng(x[1])+' b scatter')).join(' | ');
}

function ionSection(el){
  const list = ION_RADII[el.s];
  if(!list) return '';
  const rows = list.map(i => '<div class="di"><span class="lb mono">'+ionLabel(el,i)+'</span><span class="vl">'+i[2]+' pm'+
    (isNum(el.cov) ? ' <span style="color:var(--muted)">vs '+el.cov+' pm covalent</span>' : '')+'</span></div>').join('');
  return '<div class="ds"><h3>Ionic radii (Shannon, coordination number in brackets)</h3><div class="dg">'+rows+'</div></div>';
}

function redoxSection(el){
  const list = el.redox || [];
  if(!list.length) return '';
  const rows = list.slice(0, 10).map(r => '<div class="rxn"><span class="eq">'+r[0]+'</span><span class="ev">'+r[1].toFixed(3)+' V</span></div>').join('');
  return '<div class="ds"><h3>Standard reduction potentials (vs SHE, aqueous, 25 C)</h3>'+rows+
    '<div class="warn-note">More positive means the species on the left is the stronger oxidiser. Values are for 1 M activities; real mixtures shift with the Nernst equation.</div></div>';
}

let HALF_CACHE = null;
function allHalfReactions(){
  if(HALF_CACHE) return HALF_CACHE;
  HALF_CACHE = [];
  for(const el of ELEMENTS){
    for(const r of (el.redox || [])){
      HALF_CACHE.push({s: el.s, z: el.z, eq: r[0], e: r[1], n: r[2]});
    }
  }
  return HALF_CACHE;
}

function vpAt(el, T){
  const pts = (el.vp || []).map(([p,t]) => ({p,t})).sort((a,b) => a.t-b.t);
  if(pts.length < 2 || !isNum(T) || T <= 0) return null;
  let pair = null;
  for(let i=0;i<pts.length-1;i++){
    if(pts[i].t <= T && T <= pts[i+1].t){ pair = [pts[i], pts[i+1]]; break; }
  }
  if(!pair) pair = (T < pts[0].t) ? [pts[0], pts[1]] : [pts[pts.length-2], pts[pts.length-1]];
  const [a,b] = pair;
  if(a.t === b.t || a.p <= 0 || b.p <= 0) return null;
  const B = Math.log(b.p/a.p) / (1/a.t - 1/b.t);
  if(B <= 0) return null;
  const A = Math.log(a.p) + B/a.t;
  return Math.exp(A - B/T);
}

function vpFit(el){
  const pts = (el.vp || []).map(([p,t]) => ({p,t})).filter(p => p.p > 0 && p.t > 0).sort((a,b) => a.t - b.t);
  if(pts.length < 2) return null;
  const a = pts[0], b = pts[pts.length-1];
  const B = Math.log(b.p/a.p) / (1/a.t - 1/b.t);
  if(!isFinite(B) || B <= 0) return null;
  return {A: Math.log(a.p) + B/a.t, B, pts};
}
function iePlot(el){
  const ies = (el.ies || []).filter(v => isNum(v)).slice(0, 10);
  if(ies.length < 3) return '';
  const W = 340, H = 150, L = 44, R = 8, T = 16, B = 26;
  const lg1 = Math.max(1, Math.ceil(Math.log10(Math.max(...ies))));
  const n = ies.length, bw = (W - L - R)/n;
  const Y = v => H - B - Math.log10(v)/lg1*(H - T - B);
  // the first big jump marks where core electrons start to come off
  let jump = -1;
  for(let i = 1; i < n; i++) if(ies[i] > 2.5*ies[i-1]){ jump = i; break; }
  let grid = '', bars = '', labs = '';
  for(let k = 0; k <= lg1; k++){
    grid += '<line x1="'+L+'" y1="'+Y(Math.pow(10,k)).toFixed(1)+'" x2="'+(W-R)+'" y2="'+Y(Math.pow(10,k)).toFixed(1)+'" stroke="#30363d" stroke-width="1"/>' +
      '<text x="'+(L-5)+'" y="'+(Y(Math.pow(10,k))+3).toFixed(1)+'" fill="#8b949e" font-size="8" text-anchor="end">'+Math.pow(10,k)+'</text>';
  }
  for(let i = 0; i < n; i++){
    const x = L + i*bw + 2, w = bw - 4, y = Y(ies[i]);
    bars += '<rect x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'" width="'+w.toFixed(1)+'" height="'+(H-B-y).toFixed(1)+'" fill="'+(jump < 0 || i < jump ? '#58a6ff' : '#f85149')+'" opacity="0.7"/>';
    labs += '<text x="'+(x+w/2).toFixed(1)+'" y="'+(H-9)+'" fill="#8b949e" font-size="8" text-anchor="middle">'+(i+1)+'</text>';
  }
  const note = jump > 0 ? 'The first '+jump+(jump>1?' electrons come':' electron comes')+' off easily; the '+(jump+1)+'th costs '+
    (ies[jump]/ies[jump-1]).toFixed(1)+'x more, so '+el.s+(jump>1?'+'+jump:'+')+' is usually as far as chemistry goes.' :
    'No large jump in the first '+n+' steps - the electrons come off one at a time.';
  return '<svg width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'" style="margin:6px 0">' + grid + bars + labs +
    '<text x="'+L+'" y="10" fill="#8b949e" font-size="9">Successive ionisation energies (eV, log scale)</text>' +
    '<text x="'+(W-R)+'" y="'+(H-9)+'" fill="#8b949e" font-size="8" text-anchor="end">electron removed</text>' +
    '</svg><div class="hint">'+note+'</div>';
}

function vpPlot(el){
  const fit = vpFit(el);
  if(!fit) return '';
  const W = 340, H = 160, L = 38, R = 8, T = 10, B = 26;
  const t0 = Math.min(...fit.pts.map(p => p.t)), t1 = Math.max(...fit.pts.map(p => p.t));
  const lg0 = Math.log10(Math.min(...fit.pts.map(p => p.p))), lg1 = Math.log10(Math.max(...fit.pts.map(p => p.p)));
  if(t1 <= t0 || lg1 <= lg0) return '';
  const X = t => L + (t - t0)/(t1 - t0)*(W - L - R);
  const Y = lg => H - B - (lg - lg0)/(lg1 - lg0)*(H - T - B);
  let grid = '', curve = '';
  for(let k = Math.ceil(lg0); k <= Math.floor(lg1); k++){
    grid += '<line x1="'+L+'" y1="'+Y(k).toFixed(1)+'" x2="'+(W-R)+'" y2="'+Y(k).toFixed(1)+'" stroke="#30363d" stroke-width="1"/>' +
      '<text x="'+(L-5)+'" y="'+(Y(k)+3).toFixed(1)+'" fill="#8b949e" font-size="8" text-anchor="end">'+Math.pow(10,k)+' Pa</text>';
  }
  for(let i = 0; i <= 80; i++){
    const t = t0 + (t1 - t0)*i/80;
    curve += (i ? 'L' : 'M') + X(t).toFixed(1) + ',' + Y(Math.log10(Math.exp(fit.A - fit.B/t))).toFixed(1);
  }
  let marks = '';
  const mark = (t, label, colour) => {
    if(!isNum(t) || t < t0 || t > t1) return;
    const lg = fit.A - fit.B/t;
    marks += '<circle cx="'+X(t).toFixed(1)+'" cy="'+Y(lg).toFixed(1)+'" r="3.5" fill="'+colour+'"/>' +
      '<text x="'+X(t).toFixed(1)+'" y="'+(Y(lg)-8).toFixed(1)+'" fill="'+colour+'" font-size="9" text-anchor="middle">'+label+'</text>';
  };
  mark(el.mp, 'MP', '#f85149');
  mark(el.bp, 'BP', '#39d2c0');
  const tickStep = (t1 - t0) > 1200 ? 500 : 200;
  let ticks = '';
  for(let t = Math.ceil(t0/tickStep)*tickStep; t <= t1; t += tickStep){
    ticks += '<text x="'+X(t).toFixed(1)+'" y="'+(H-8)+'" fill="#8b949e" font-size="8" text-anchor="middle">'+t+'</text>';
  }
  return '<svg width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'" style="margin:6px 0">' +
    '<rect x="'+L+'" y="'+T+'" width="'+(W-L-R)+'" height="'+(H-T-B)+'" fill="#0d1117" stroke="#30363d"/>' +
    grid + marks +
    '<path d="'+curve+'" fill="none" stroke="#58a6ff" stroke-width="2"/>' +
    '<text x="'+(W-R)+'" y="'+(H-8)+'" fill="#8b949e" font-size="8" text-anchor="end">T (K)</text>' +
    ticks + '</svg>';
}

function vpSection(el){
  if(!el.vp || el.vp.length < 2) return '';
  const pts = el.vp.map(([p,t]) => '<tr><td>'+t.toFixed(0)+' K</td><td>'+p+' Pa</td></tr>').join('');
  return '<div class="ds"><h3>Vapour pressure (Clausius-Clapeyron fit of infobox points)</h3>'+
    vpPlot(el)+
    '<div class="vpform"><input id="vpT" type="number" value="298.15" min="1" step="10"><span>K &rarr;</span>'+
    '<span class="vpresult" id="vpOut"></span></div>'+
    '<div style="font-size:9px;color:var(--muted)">Measured points: '+el.vp.map(([p,t]) => t.toFixed(0)+' K @ '+p+' Pa').join(', ')+
    (el.vp25 != null ? ' &middot; extrapolated '+el.vp25.toExponential(2)+' Pa at 25 C' : '')+'</div>'+
    '<table class="qr-table" style="margin-top:6px"><thead><tr><th>T</th><th>P</th></tr></thead><tbody>'+pts+'</tbody></table></div>';
}

function showDetail(el){
  const db = document.getElementById('db'), dp = document.getElementById('dp');
  const ox = (el.ov && el.ov.length)
    ? el.ov.map(o => '<span class="ox-state '+(o>0?'ox-pos':o<0?'ox-neg':'ox-neutral')+'">'+(o>0?'+'+o:o)+'</span>').join('')
      + (el.ov_rare && el.ov_rare.length ? '<div style="font-size:9px;color:var(--muted);margin-top:4px">also observed: ' + fmtOv(el.ov_rare) + '</div>'
      : '<div style="font-size:9px;color:var(--muted);margin-top:4px">no other states tabulated</div>')
    : '<span class="flag">none tabulated</span>';
  const bars = ['en','i1','mp','bp','rho','tc'].map(k => {
    const t = normVal(k, el[k]);
    return '<div class="pb"><span class="bl">'+propLabel(k)+'</span><div class="bt"><div class="bf" style="width:'+
      (t===null?0:t*100)+'%;background:'+rampColor(t||0)+'"></div></div><span class="bv">'+fmtVal(k,el[k])+'</span></div>';
  }).join('');

  const ionLadder = ['i1','i2','i3','i4'].filter(k => isNum(el[k]))
    .map(k => '<tr><td>'+k.replace('i','I')+'</td><td>'+el[k].toFixed(2)+' eV</td><td>'+Math.round(el[k]*96.485)+' kJ/mol</td></tr>').join('');
  db.innerHTML =
    '<h2>'+el.s+' <span style="font-size:14px;font-weight:400;color:var(--muted)">'+el.n+'</span></h2>'+
    '<div class="sub">Z '+el.z+' &middot; '+CAT_NAMES[el.cat]+' &middot; '+el.blk+'-block &middot; group '+el.grp+', period '+el.per+
    ' &middot; '+(el.stable?'stable':'radioactive')+' &middot; '+(el.natural?'naturally occurring':'synthetic')+
    (el.cas ? ' &middot; CAS '+el.cas : '')+'</div>'+
    '<div class="navbtns">'+
      '<button id="prevEl">&larr; prev</button><button id="nextEl">next &rarr;</button>'+
      '<button id="cmpAdd">add to comparison</button>'+
      '<button id="copyEl">copy data (JSON)</button>'+
    '</div>'+
    '<div style="margin-bottom:8px">'+bars+'</div>'+
    '<div class="dgrid">'+
      section('Identity &amp; discovery',
        row('Atomic mass', el.m+' u')+row('Discovery', (el.disc||'-')+(el.disc_by?' ('+el.disc_by+')':''))+
        row('Standard state', el.phase)+row('Appearance', el.app||'-')+
        row('Electronegativity', fmtVal('en',el.en))+row('Goldschmidt class', el.gold||'-'))+
      section('Electronic structure',
        '<div class="mono" style="font-size:11px;color:var(--cyan);margin-bottom:4px">'+el.ec+' &nbsp; shells: '+
        (el.shells||[]).join(', ')+'</div>'+
        row('Ionisation ladder', (el.ies||[]).slice(0,6).map(k => k.toFixed(2)).join(' / ') + ' eV')+
        row('Electron affinity', fmtVal('ea',el.ea))+row('Band gap', fmtVal('bandgap',el.bandgap))+
        row('Resistivity (20 C)', fmtVal('res',el.res))+row('Magnetism', (el.mag||'-'))+iePlot(el))+
      section('Chemical behaviour',
        row('Oxidation states', ox)+row('Standard electrode potential', el.epot!=null ? el.epot+' V' : 'not tabulated')+
        row('Common compounds', el.compounds||'-')+row('Half-reaction', el.half_rxn||'-')+
        row('Reactivity', el.reactivity||'-')+row('Safety', el.safety||'-'))+
      section('Phase diagram &amp; thermodynamics',
        row('Melting point', tempText(el.mp))+row('Boiling point', tempText(el.bp))+
        row('Sublimation', tempText(el.sub))+row('Triple point', el.triple_k!=null ? el.triple_k+' K, '+el.triple_p+' kPa' : '-')+
        row('Critical point', el.crit_k!=null ? el.crit_k+' K, '+el.crit_p+' MPa' : '-')+
        row('Enthalpy of fusion', fmtVal('hf',el.hf))+row('Enthalpy of vapourisation', fmtVal('hv',el.hv))+
        row('Molar heat capacity', fmtVal('hc',el.hc))+row('Thermal conductivity', fmtVal('tc',el.tc))+
        row('Thermal expansion', fmtVal('texp',el.texp)))+
      section('Structure &amp; materials',
        row('Crystal structure', el.cs||'-')+row('Pearson symbol', el.pearson||'-')+
        row('Lattice constant', fmtVal('lat',el.lat))+row('Density', fmtVal('rho',el.rho)+(el.rho_gas?' (gas '+el.rho_gas+' g/L)':''))+
        row('Atomic radius', fmtVal('ar',el.ar))+row('Covalent radius', fmtVal('cov',el.cov))+
        row('van der Waals radius', fmtVal('vdw',el.vdw))+row('Young modulus', fmtVal('young',el.young))+
        row('Shear modulus', fmtVal('shear',el.shear))+row('Bulk modulus', fmtVal('bulk',el.bulk))+
        row('Poisson ratio', fmtVal('poisson',el.poisson))+row('Mohs hardness', fmtVal('mohs',el.mohs))+
        row('Vickers hardness', fmtVal('vickers',el.vickers))+row('Brinell hardness', fmtVal('brinell',el.brinell))+
        row('Tensile strength', fmtVal('tensile',el.tensile))+row('Speed of sound', fmtVal('sound',el.sound))+
        row('Material role', el.material||'-'))+
      section('Nuclear &amp; low-temperature physics',
        row('Neutrons in the main isotope', el.nneu)+row('Nuclear spin', el.spin!=null ? el.spin : '-')+
        row('Longest-lived isotope', fmtHalf(el))+row('Isotope abundance', el.iso_abundance!=null ? el.iso_abundance+'%' : '-')+
        row('Spin-only moment (free atom)', fmtVal('mu_eff', el.mu_eff))+
        row('Moment from measured χ', fmtVal('mu_chi', el.mu_chi))+
        row('Molar susceptibility (298 K)', fmtVal('susceptibility', el.susceptibility))+
        row('Specific activity', fmtVal('specact', el.specact))+
        row('Thermal neutron capture', xsText(el))+
        row('Curie temperature', tempText(el.curie))+row('Neel temperature', tempText(el.neel))+
        row('Superconducting Tc', el.superconducting!=null ? el.superconducting+' K' : '-'))+
      section('Resources &amp; industry',
        row('Crust abundance', fmtVal('ppm',el.ppm))+row('Annual production', fmtVal('prod',el.prod))+
        row('Supply risk', el.supply||'-')+row('Recyclability', el.recycle||'-')+
        row('Industrial processes', el.processes||'-')+row('Main uses', el.uses||'-'))+
      section('Derived from the data above',
        row('Molar volume', fmtVal('mvol', el.mvol))+row('Number density', fmtVal('ndens', el.ndens))+
        row('Specific heat', fmtVal('cp_g', el.cp_g))+row('Volumetric heat capacity', fmtVal('vhc', el.vhc))+
        row('Thermal diffusivity', fmtVal('tdiff', el.tdiff))+row('Free electron density', fmtVal('edens', el.edens))+row('Conductivity', fmtVal('cond', el.cond))+
        row('WF electronic kappa (298 K)', fmtVal('wfk', el.wfk))+row('Specific modulus', fmtVal('spec', el.spec))+
        row('Acoustic impedance', fmtVal('accimp', el.accimp))+row('Fermi energy (free-electron)', fmtVal('fermi', el.fermi))+
        row('Valence electrons', el.ve != null ? el.ve + ' ('+configElectrons(el).dn+' d, '+configElectrons(el).fn+' f)':'-')+
        row('Unpaired d/f electrons', el.unpaired != null ? el.unpaired : '-')+
        row('Specific activity (longest-lived isotope)', fmtVal('specact', el.specact))+
        row('Liquid range (BP - MP)', fmtVal('dt', el.dt))+row('MP/BP window', fmtVal('meltfrac', el.meltfrac))+
        row('Thermal effusivity', fmtVal('effus', el.effus))+row('Plasma energy', fmtVal('plasma', el.plasma))+
        row('Skin depth at 1 kHz', fmtVal('skin1k', el.skin1k))+row('Wigner-Seitz radius', fmtVal('rws', el.rws))+
        row('K-alpha X-ray line', fmtVal('kalpha', el.kalpha)+' ('+fmtVal('kalpha_a', el.kalpha_a)+' A)'))+
      vpSection(el)+
      ionSection(el)+
      redoxSection(el)+
      section('Notes', '<p style="font-size:10px;line-height:1.45">'+(el.summary||'')+'</p>'+
        '<div style="font-size:9px;color:var(--muted);margin-top:4px">data source: <a href="'+el.src+'" target="_blank" rel="noopener" style="color:var(--cyan)">'+el.n+' on Wikipedia</a></div>')+
    '</div>';

  dp.classList.add('active');
  document.getElementById('prevEl').onclick = () => step(-1);
  document.getElementById('nextEl').onclick = () => step(1);
  document.getElementById('cmpAdd').onclick = () => {
    if(!state.compare.includes(el.z)) state.compare.push(el.z);
    document.getElementById('cp').classList.add('active');
    document.getElementById('compareBtn').classList.add('on');
    renderCompare(); renderTable();
  };
  document.getElementById('copyEl').onclick = () => {
    try{ navigator.clipboard.writeText(JSON.stringify(el,null,2)); }catch(err){ console.warn('clipboard blocked', err); }
  };
  const inp = document.getElementById('vpT');
  if(inp){
    const out = document.getElementById('vpOut');
    const calc = () => {
      const T = parseFloat(inp.value);
      const p = vpAt(el, T);
      if(p === null){ out.textContent = 'no vapour-pressure data'; return; }
      const ph = (isNum(el.mp) && T < el.mp) ? 'solid' : ((isNum(el.bp) && T > el.bp) ? 'vapour' : 'liquid');
      const txt = p < 1e-9 ? 'P < 1e-9 Pa, effectively nothing' : (p >= 1e6 ? p.toExponential(3) : p.toFixed(p < 100 ? 3 : 0)) + ' Pa';
      out.textContent = txt + ' at ' + T + ' K (' + ph + ')' + (p > 101325 ? ' - above 1 atm' : '');
    };
    inp.addEventListener('input', calc); calc();
  }
}
function step(dir){
  const list = ELEMENTS.filter(e => matches(e));
  if(!list.length) return;
  let i = list.findIndex(e => e.z === state.selected);
  if(i < 0) i = 0;
  i = (i + dir + list.length) % list.length;
  state.selected = list[i].z;
  showDetail(list[i]);
}
function closeDetail(){document.getElementById('dp').classList.remove('active')}
document.getElementById('dp').addEventListener('click', e => { if(e.target === document.getElementById('dp')) closeDetail(); });

/* ---------- trends / heatmap ---------- */
function renderTrends(){
  const v = document.getElementById('trends-view');
  const groups = {};
  numProps().forEach(k => { const g = propGroup(k); (groups[g]=groups[g]||[]).push(k); });
  const opts = Object.keys(groups).map(g => '<optgroup label="'+g+'">'+groups[g].map(k => '<option value="'+k+'"'+(state.trendProp===k?' selected':'')+'>'+propLabel(k)+' ('+propUnit(k)+')</option>').join('')+'</optgroup>').join('');
  const vals = ELEMENTS.filter(e => isNum(e[state.trendProp])).map(e => e[state.trendProp]).sort((a,b) => a-b);
  const median = vals.length ? vals[Math.floor(vals.length/2)] : null;
  const lo = ELEMENTS.filter(e => isNum(e[state.trendProp])).sort((a,b) => a[state.trendProp]-b[state.trendProp])[0];
  const hi = ELEMENTS.filter(e => isNum(e[state.trendProp])).sort((a,b) => b[state.trendProp]-a[state.trendProp])[0];
  const log = (() => {
    const p = PROPS[state.trendProp];
    return p && p.min > 0 && p.max/p.min > 40;
  })();
  let html = '<h2>Periodic trends</h2>'+
    '<div class="controls" style="background:var(--bg3);border-radius:8px"><label style="font-size:11px;color:var(--muted)">Property</label>'+
    '<select id="trendProp">'+opts+'</select>'+
    '<label style="font-size:11px;color:var(--muted)">Display</label>'+
    '<select id="trendMode"><option value="grid">periodic grid</option><option value="list">sorted list</option></select>'+
    '</div>';
  html += '<div class="trend-note">'+propLabel(state.trendProp)+' ('+propUnit(state.trendProp)+') - '+vals.length+' elements with data. '+
    'Min: '+(lo?lo.s+' '+fmtVal(state.trendProp,lo[state.trendProp]):'-')+', median: '+(median!=null?fmtVal(state.trendProp,median):'-')+
    ', max: '+(hi?hi.s+' '+fmtVal(state.trendProp,hi[state.trendProp]):'-')+
    (log ? ' - colour scale is logarithmic.' : '')+'</div>';
  const byPeriod = {};
  ELEMENTS.forEach(e => {
    if(!isNum(e[state.trendProp])) return;
    (byPeriod[e.per] = byPeriod[e.per] || []).push(e[state.trendProp]);
  });
  const periodLine = Object.keys(byPeriod).sort((a,b) => a-b).map(p => {
    const arr = byPeriod[p];
    return 'period '+p+': mean '+fmtNum(state.trendProp, arr.reduce((a,b)=>a+b,0)/arr.length);
  }).join(' | ');
  html += '<div class="trend-note">Mean by period - '+periodLine+'</div>';

  if((document.getElementById('trendMode') ? document.getElementById('trendMode').value : 'grid') === 'grid'){
    let grid = '<div class="mini-pt">';
    for(const el of ELEMENTS){
      const pos = POS[el.z];
      if(!pos) continue;
      const t = normVal(state.trendProp, el[state.trendProp]);
      grid += '<div class="mini-cell" data-z="'+el.z+'" style="grid-row:'+(pos[0]+1)+';grid-column:'+(pos[1]+1)+
        ';background:'+(t===null?'#2b3036':rampColor(t))+';color:'+textOn(t===null?'#2b3036':rampColor(t))+'" title="'+el.n+' - '+fmtVal(state.trendProp,el[state.trendProp])+'">'+
        '<span class="ms">'+el.s+'</span><span class="mv">'+fmtNum(state.trendProp, el[state.trendProp])+'</span></div>';
    }
    grid += '</div>';
    html += grid;
  } else {
    const rows = ELEMENTS.filter(e => isNum(e[state.trendProp]))
      .sort((a,b) => b[state.trendProp]-a[state.trendProp])
      .map(e => '<tr><td>'+e.z+'</td><td>'+e.s+'</td><td>'+e.n+'</td><td>'+fmtVal(state.trendProp,e[state.trendProp])+'</td></tr>').join('');
    html += '<table class="qr-table sortable"><thead><tr><th>Z</th><th>Sym</th><th>Name</th><th>'+propLabel(state.trendProp)+'</th></tr></thead><tbody>'+rows+'</tbody></table>';
  }
  v.innerHTML = html;
  const sel = document.getElementById('trendProp');
  sel.addEventListener('change', () => { state.trendProp = sel.value; renderTrends(); });
  const mode = document.getElementById('trendMode');
  mode.addEventListener('change', renderTrends);
  v.querySelectorAll('.mini-cell').forEach(c => c.addEventListener('click', () => {
    const el = ELEMENTS.find(x => x.z === +c.dataset.z);
    state.selected = el.z; showDetail(el);
  }));
}

/* ---------- chemistry reference ---------- */
function renderChemistry(){
  const v = document.getElementById('chem-view');
  let h = '<h2>Chemistry reference</h2><div class="qr-grid">';

  // oxidation states by group, straight from the data
  const byGroup = {};
  ELEMENTS.forEach(el => { (byGroup[el.grp] = byGroup[el.grp] || []).push(el); });
  let oxRows = '';
  for(let g=1; g<=18; g++){
    const els = byGroup[g] || [];
    if(!els.length) continue;
    oxRows += '<tr><td><b>'+g+'</b> '+(g===1?'alkali':g===2?'alkaline earth':g===17?'halogen':g===18?'noble gas':els[0].cat)+'</td>'+
      '<td>'+els.map(e => e.s+(e.ov&&e.ov.length ? ' ['+fmtOv(e.ov)+']' : ' [none]')).join(', ')+'</td></tr>';
  }
  h += '<div class="qr-section"><h4>Common oxidation states (all groups)</h4><table class="qr-table"><thead><tr><th>Group</th><th>Elements (states)</th></tr></thead><tbody>'+oxRows+'</tbody></table></div>';

  // the same information laid out on the table itself
  let oxGrid = '<div class="mini-pt">';
  for(const el of ELEMENTS){
    const pos = POS[el.z];
    if(!pos) continue;
    const states = (el.ov || []).slice(0, 4).map(o => o > 0 ? '+'+o : (o === 0 ? '0' : o)).join('/');
    oxGrid += '<div class="mini-cell" data-z="'+el.z+'" title="'+el.n+': '+fmtOv(el.ov)+'" style="grid-row:'+(pos[0]+1)+';grid-column:'+(pos[1]+1)+';background:'+CAT_COLORS[el.cat]+';color:'+textOn(CAT_COLORS[el.cat])+'">'+
      '<span class="ms">'+el.s+'</span><span class="mv" style="font-size:7px">'+(states || '-')+'</span></div>';
  }
  oxGrid += '</div><div class="warn-note">Maximum states get rarer down the p-block: the inert pair effect leaves Pb2+, Tl+ and Bi3+ more durable than Pb4+, Tl3+ and Bi5+.</div>';
  h += '<div class="qr-section"><h4>Oxidation states on the grid</h4>'+oxGrid+'</div>';

  // electrochemical series: every half-reaction on the Wikipedia data page
  const ep = allHalfReactions().sort((a,b) => b.e-a.e);
  let epRows = ep.map(r => '<tr data-z="'+r.z+'"><td>'+r.s+'</td><td class="mono">'+r.eq+'</td><td>'+r.e.toFixed(3)+'</td><td>'+r.n+'</td>'+
    '<td style="color:'+(r.e>0?'var(--green)':'var(--red)')+'">'+(r.e>0?'oxidiser as written':'reducer in reverse')+'</td></tr>').join('');
  h += '<div class="qr-section"><h4>Standard reduction potentials E&#176; (V, most positive first)</h4>'+
    '<p style="font-size:9px;color:var(--muted);margin-bottom:4px">Every half-reaction catalogued on the Wikipedia data page, aqueous solution at 25 C against the standard hydrogen electrode. Use the cell calculator in Tools to pair two of them.</p>'+
    '<table class="qr-table sortable"><thead><tr><th>El.</th><th>Half-reaction</th><th>E&#176;</th><th>e-</th><th>Role</th></tr></thead><tbody>'+epRows+'</tbody></table></div>';

  // ionisation ladder
  const ionRows = ELEMENTS.map(e => '<tr><td>'+e.z+'</td><td>'+e.s+'</td><td>'+fmtNum('i1',e.i1)+'</td><td>'+fmtNum('i2',e.i2)+'</td><td>'+fmtNum('i3',e.i3)+'</td><td>'+fmtNum('i4',e.i4)+'</td><td>'+e.ie_tot+'</td></tr>').join('');
  h += '<div class="qr-section"><h4>Ionisation energies (eV) - total column is sum of the first four</h4>'+
    '<table class="qr-table sortable"><thead><tr><th>Z</th><th>Sym</th><th>I1</th><th>I2</th><th>I3</th><th>I4</th><th>&Sigma;1-4 (kJ/mol)</th></tr></thead><tbody>'+ionRows+'</tbody></table></div>';

  // compounds / reactivity
  const comp = ELEMENTS.filter(e => e.compounds && e.compounds !== '-').map(e => '<tr><td>'+e.s+'</td><td class="mono">'+e.compounds+'</td></tr>').join('');
  h += '<div class="qr-section"><h4>Common compounds</h4><table class="qr-table"><tbody>'+comp+'</tbody></table></div>';

  const reac = ELEMENTS.filter(e => e.reactivity).map(e => '<tr><td>'+e.s+'</td><td>'+e.reactivity+'</td></tr>').join('');
  h += '<div class="qr-section"><h4>Air / moisture behaviour</h4><table class="qr-table"><tbody>'+reac+'</tbody></table></div>';

  const safety = ELEMENTS.filter(e => e.safety && !/^Handle with standard/.test(e.safety)).map(e =>
    '<tr><td style="color:var(--red)">'+e.s+'</td><td>'+e.safety+'</td></tr>').join('');
  h += '<div class="qr-section"><h4>Hazard flags</h4><table class="qr-table"><tbody>'+safety+'</tbody></table></div>';

  const keyRxn = [
    ['Haber-Bosch','N2 + 3H2 &rarr; 2NH3 (Fe catalyst, 400-500 C, 150-250 bar)'],
    ['Contact process','SO2 + 1/2 O2 &rarr; SO3 (V2O5 catalyst)'],
    ['Ostwald process','4NH3 + 5O2 &rarr; 4NO + 6H2O (Pt/Rh gauze)'],
    ['Chlor-alkali','2NaCl + 2H2O &rarr; 2NaOH + Cl2 + H2'],
    ['Blast furnace','Fe2O3 + 3CO &rarr; 2Fe + 3CO2'],
    ['Thermite','Fe2O3 + 2Al &rarr; 2Fe + Al2O3 (dH = -850 kJ)'],
    ['Solvent/reflux','2H2O &rarr; 2H2 + O2 (electrolysis)'],
    ['Neutralisation','HCl + NaOH &rarr; NaCl + H2O'],
    ['Hydrogenation','C=C + H2 &rarr; C-C (Pd, Pt, Ni)'],
    ['Steam methane reforming','CH4 + H2O &rarr; CO + 3H2 (Ni, 700-1000 C)']
  ];
  h += '<div class="qr-section"><h4>Reactions worth memorising</h4><table class="qr-table"><tbody>'+
    keyRxn.map(r => '<tr><td><b>'+r[0]+'</b></td><td class="mono">'+r[1]+'</td></tr>').join('')+'</tbody></table></div>';

  // the rules of thumb every chemist keeps handy
  const solubility = [
    ['All group 1 and ammonium salts','soluble','NaCl, KNO3, (NH4)2SO4'],
    ['All nitrates, acetates, chlorates','soluble','NH4NO3, NaOAc'],
    ['Chlorides, bromides, iodides','soluble except Ag+, Pb2+, Hg2 2+ (PbCl2 dissolves in hot water)','AgCl Ksp 1.8e-10, PbCl2 1.7e-5'],
    ['Sulfates','soluble except Ba2+, Pb2+, Sr2+, Ca2+ (slightly)','BaSO4 1.1e-10, CaSO4 4.9e-5'],
    ['Carbonates, phosphates, chromates, sulfides','insoluble unless group 1 or NH4+','CaCO3 3.3e-9, Fe(OH)3 2.8e-39'],
    ['Hydroxides','insoluble except group 1; Ba(OH)2 strong, Sr/Ca slightly soluble','Mg(OH)2 5.6e-12'],
    ['Fluorides','many sparingly soluble','CaF2 3.9e-11, MgF2 5.2e-9']
  ];
  h += '<div class="qr-section"><h4>Solubility rules (25 C)</h4><table class="qr-table"><thead><tr><th>Class</th><th>Rule</th><th>Ksp / example</th></tr></thead><tbody>'+ 
    solubility.map(r => '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td class="mono">'+r[2]+'</td></tr>').join('')+'</tbody></table></div>';

  const ions = [
    ['ammonium','NH4+','+1'],['hydroxide','OH-','-1'],['nitrate','NO3-','-1'],['nitrite','NO2-','-1'],
    ['carbonate','CO3 2-','-2'],['hydrogen carbonate','HCO3-','-1'],['acetate','CH3COO-','-1'],
    ['sulfate','SO4 2-','-2'],['sulfite','SO3 2-','-2'],['sulfide','S2-','-2'],['phosphate','PO4 3-','-3'],
    ['hydrogen phosphate','HPO4 2-','-2'],['dihydrogen phosphate','H2PO4-','-1'],['chromate','CrO4 2-','-2'],
    ['dichromate','Cr2O7 2-','-2'],['permanganate','MnO4-','-1'],['cyanide','CN-','-1'],
    ['oxalate','C2O4 2-','-2'],['chlorate','ClO3-','-1'],['perchlorate','ClO4-','-1'],['hypochlorite','ClO-','-1'],
    ['thiocyanate','SCN-','-1'],['peroxide','O2 2-','-2'],['borate','BO3 3-','-3'],['silicate','SiO3 2-','-2']
  ].filter(r => r[1] !== '-');
  h += '<div class="qr-section"><h4>Polyatomic ions worth memorising</h4><table class="qr-table"><thead><tr><th>Name</th><th>Formula</th><th>Charge</th></tr></thead><tbody>'+ 
    ions.map(r => '<tr><td>'+r[0]+'</td><td class="mono">'+r[1]+'</td><td>'+r[2]+'</td></tr>').join('')+'</tbody></table></div>';

  const ionRadRows = Object.keys(ION_RADII).map(sym => {
    const el = elOf(sym); if(!el) return '';
    const list = ION_RADII[sym];
    return '<tr data-z="'+el.z+'"><td>'+sym+'</td><td class="mono">'+list.map(i => ionLabel(el,i)+' '+i[2]).join(' / ')+'</td>'+ 
      '<td>'+fmtVal('cov',el.cov)+'</td><td>'+fmtVal('ar',el.ar)+'</td>'+ 
      '<td>'+fmtOv(el.ov)+'</td></tr>';
  }).join('');
  h += '<div class="qr-section"><h4>Effective ionic radii (Shannon 1976, pm)</h4>'+ 
    '<p style="font-size:9px;color:var(--muted);margin-bottom:4px">Radius depends on coordination number and, for the 3d metals, on spin state. Cations are smaller than the parent atom, anions larger; in an isoelectronic series the radius shrinks as Z rises.</p>'+ 
    '<table class="qr-table sortable"><thead><tr><th>El.</th><th>Ion (CN) / radius pm</th><th>Covalent radius</th><th>Atomic radius</th><th>States</th></tr></thead><tbody>'+ionRadRows+'</tbody></table></div>';

  const acids = [
    ['HCl','strong','&rarr; fully dissociated in water'],
    ['HBr','strong',''],
    ['HI','strong',''],
    ['HNO3','strong',''],
    ['H2SO4','strong (1st proton)','pKa2 = 1.99'],
    ['HClO4','strong',''],
    ['CH3COOH','weak','pKa 4.76'],
    ['HF','weak','pKa 3.17 - and it attacks glass'],
    ['H2CO3','weak','pKa1 6.35, pKa2 10.33'],
    ['H3PO4','weak','pKa 2.15, 7.20, 12.35'],
    ['H2S','weak','pKa1 7.0, pKa2 14'],
    ['HCN','weak','pKa 9.21'],
    ['NH4+','weak acid','pKa 9.25'],
    ['H2O','amphoteric','pKa 15.7']
  ];
  h += '<div class="qr-section"><h4>Acids and bases at a glance</h4><table class="qr-table"><thead><tr><th>Species</th><th>Strength</th><th>Notes</th></tr></thead><tbody>'+ 
    acids.map(r => '<tr><td class="mono">'+r[0]+'</td><td>'+r[1]+'</td><td>'+r[2]+'</td></tr>').join('')+'</tbody></table></div>';

  const hsab = [
    ['Hard acids','H+, Li+, Na+, Mg2+, Al3+, Cr3+, Fe3+, BF3, Si(IV), SO3','bind F-, OH-, H2O, NH3, CO3 2-'],
    ['Borderline','Fe2+, Co2+, Ni2+, Cu2+, Zn2+, Pb2+, Sn2+','tolerate both, pH sensitive'],
    ['Soft acids','Cu+, Ag+, Hg2+, Hg2 2+, Cd2+, Pt2+, Au+, low-valent metals','bind I-, S2-, CN-, CO, PR3, alkenes']
  ];
  h += '<div class="qr-section"><h4>Hard / soft acid-base (HSAB) shortlist</h4><table class="qr-table"><thead><tr><th>Class</th><th>Examples</th><th>Preferred partners</th></tr></thead><tbody>'+ 
    hsab.map(r => '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td></tr>').join('')+'</tbody></table>'+ 
    '<div class="warn-note">Hard-hard pairs are the thermodynamically stable ones (Al-F in alumina, Ca-O in lime); soft-soft pairs are the kinetically labile, extractable ones.</div></div>';

  const flame = [
    ['Li','crimson','671 nm'],['Na','yellow','589 nm (the D lines)'],['K','lilac','766 nm'],
    ['Rb','red-violet','780 nm'],['Cs','red-orange','677 nm'],['Ca','orange-red','612 nm'],
    ['Sr','red','654 nm'],['Ba','apple green','554 nm'],['Cu','blue-green','521 nm'],['B','green','&gt;500 nm']
  ];
  h += '<div class="qr-section"><h4>Flame / emission colours (strongest visible line)</h4><table class="qr-table"><thead><tr><th>Element</th><th>Colour</th><th>Wavelength</th></tr></thead><tbody>'+ 
    flame.map(r => '<tr data-z="'+zOf(r[0])+'"><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td></tr>').join('')+'</tbody></table></div>';

  // displacement series straight from the tabulated E values
  const series = ELEMENTS.filter(e => isNum(e.epot) && e.cat !== 'noble').sort((a,b) => a.epot - b.epot);
  h += '<div class="qr-section"><h4>Displacement series (E&#176; of M n+/M, most negative first)</h4>'+ 
    '<p style="font-size:9px;color:var(--muted);margin-bottom:4px">Any metal on this list displaces every metal below it from its salt solution: Li dissolves in water and reduces everything; copper plates out of any solution of a metal above it.</p>'+ 
    '<div class="chips">'+series.map(e => '<span class="chip" data-z="'+e.z+'">'+e.s+' '+(e.epot>0?'+':'')+e.epot+' V</span>').join('')+'</div></div>';

  const thermo = [
    ['H2O(l)',-285.8,-237.1,69.9],['H2O(g)',-241.8,-228.6,188.8],['CO2(g)',-393.5,-394.4,213.8],
    ['CO(g)',-110.5,-137.2,197.7],['NH3(g)',-46.1,-16.5,192.8],['SO2(g)',-296.8,-300.2,248.2],
    ['SO3(g)',-395.7,-371.1,256.8],['H2SO4(l)',-814.0,-690.0,157.0],['NaCl(s)',-411.2,-384.0,72.1],
    ['CaO(s)',-635.1,-604.0,39.7],['CaCO3(s)',-1206.9,-1128.8,93.9],['Fe2O3(s)',-824.2,-742.2,87.4],
    ['Al2O3(s)',-1675.7,-1582.3,50.9],['CH4(g)',-74.8,-50.5,186.3],['C2H5OH(l)',-277.6,-174.2,160.7],
    ['TiO2(s)',-944.0,-888.9,50.3]
  ];
  h += '<div class="qr-section"><h4>Standard thermodynamics of common compounds (298 K)</h4>'+
    '<table class="qr-table sortable"><thead><tr><th>Compound</th><th>&Delta;fH&#176; kJ/mol</th><th>&Delta;fG&#176; kJ/mol</th><th>S&#176; J/mol K</th></tr></thead><tbody>'+
    thermo.map(t => '<tr><td class="mono">'+t[0]+'</td><td>'+t[1]+'</td><td>'+t[2]+'</td><td>'+t[3]+'</td></tr>').join('')+'</tbody></table></div>';

  const rules = [
    ['Atomic radius','falls left to right (rising Zeff), rises down a group','Cs 267 pm vs F 42 pm - a factor of 6'],
    ['Ionisation energy','rises across, falls down; dips where a subshell is just started or half filled','Be 9.32 eV > B 6.01 eV (2p1); N 14.5 eV > O 13.6 eV'],
    ['Electronegativity','rises across, falls down; F is the ceiling','En difference > 1.7 is mostly ionic, < 0.4 mostly non-polar covalent'],
    ['Metallic character','increases down and to the left; the B-Si-Ge-As-Sb-Te staircase is the borderline','metalloids sit exactly on the diagonal'],
    ['Oxidation states','the group number gives the maximum; down the p-block the inert ns2 pair makes the lower state the durable one','Pb2+ outlives Pb4+, Tl+ beats Tl3+, Bi3+ beats Bi5+'],
    ['Ionic radius','cations are smaller than the parent atom, anions larger; in an isoelectronic series radius shrinks as Z rises','O2- > F- > Ne > Na+ > Mg2+ (all 10 electrons)'],
    ['Melting point','molecular elements low, network solids high, transition metals peak at groups 5-6 where the d band is half filled','W 3695 K is the highest melting element; Hg 234 K the lowest metal'],
    ['Acidity of hydrated cations','charge over size controls hydrolysis; small highly charged cations acidify water','[Al(H2O)6]3+ around pH 3.5, Na+ neutral']
  ];
  h += '<div class="qr-section"><h4>Trend cheat sheet</h4>'+rules.map(r => '<div class="rule"><h4>'+r[0]+'</h4><p>'+r[1]+'</p><div class="eq">'+r[2]+'</div></div>').join('')+'</div>';
  h += '</div>';
  v.innerHTML = h;
  attachSort(v);
  attachRowLinks(v);
}

/* ---------- engineering reference ---------- */
function renderEngineering(){
  const v = document.getElementById('eng-view');
  const ind = [
    ['Petrochemicals',['C','H','S','N','Cl','Fe','Al','Pt'],'H and C are the feedstock; S compounds must be hydro-treated; Cl for PVC; Pt/Al2O3 in reforming.','Steam cracking, catalytic reforming, hydrocracking, Fischer-Tropsch'],
    ['Fertilisers',['N','P','K','S','Ca','Mg'],'N from NH3 (Haber-Bosch), P from phosphate rock, K from sylvite, S for sulphate routes.','Haber-Bosch, contact process, wet/dry phosphate digestion'],
    ['Steels &amp; structural metals',['Fe','C','Cr','Ni','Mn','V','Mo','Al'],'Cr &gt;10.5% gives stainless; Mn deoxidises; Mo and V raise creep strength.','Blast furnace, basic oxygen, EAF, H2 direct reduction'],
    ['Electronics &amp; semiconductors',['Si','Ge','Ga','As','Cu','Au','Al','Ta','In','Sn'],'Si/Ge bulk, GaAs and InP for optoelectronics, Cu interconnects, Ta capacitors.','CVD, PVD, epitaxy, wet etch, CMP, electroplating'],
    ['Catalysis',['Pt','Pd','Rh','Ru','Ni','Fe','Co','V','Ce'],'Pd and Pt for hydrogenation; V2O5 for SO2 oxidation; Ni for hydrogenation and reforming.','Ostwald, SCR, catalytic converter, hydroprocessing'],
    ['Energy storage',['Li','Co','Ni','Mn','P','V','Pb','Cd','Na'],'Li-ion intercalation, V redox-flow, Pb-acid, NiMH; Na-ion as a low-cost route.','Intercalation, electrodeposition, flow-cell electrolysis'],
    ['Polymers',['C','H','Cl','O','N','S'],'C-H backbone; Cl for PVC; N for polyamides and polyurethanes; O for PET and epoxies.','Addition, condensation, Ziegler-Natta, metathesis'],
    ['Pharma &amp; fine chemicals',['C','H','O','N','S','P','F','I','Br','Cl'],'Halogens tune reactivity and lipophilicity; S for disulfides; P for phosphates.','Organic synthesis, biocatalysis, continuous flow'],
    ['Nuclear',['U','Pu','Th','Ra','Tc','Am','Po','Xe','Kr'],'Fissile and fertile isotopes; Xe and Kr are fission products; Tc and Pu are key by-products.','Enrichment, reprocessing, decay heat, shielding']
  ];
  let h = '<h2>Chemical engineering reference</h2><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:8px">';
  ind.forEach(([name, els, desc, proc]) => {
    h += '<div class="ind-card"><h4>'+name+'</h4><p>'+desc+'</p>'+
      '<p style="margin-top:4px"><b>Key elements:</b> '+els.map(s => '<a data-z="'+zOf(s)+'" style="color:var(--cyan);cursor:pointer">'+s+'</a>').join(', ')+'</p>'+
      '<div class="meta">Process routes: '+proc+'</div></div>';
  });
  h += '</div>';

  // material selection table
  const mats = ELEMENTS.filter(e => e.cat !== 'noble' && (isNum(e.young) || isNum(e.mohs) || isNum(e.rho)));
  const matRows = mats.map(e => '<tr data-z="'+e.z+'"><td>'+e.s+'</td><td>'+(e.material||'-')+'</td><td>'+fmtVal('rho',e.rho)+'</td><td>'+fmtVal('young',e.young)+
    '</td><td>'+fmtVal('mohs',e.mohs)+'</td><td>'+fmtVal('vickers',e.vickers)+'</td><td>'+fmtVal('tc',e.tc)+'</td><td>'+tempText(e.mp)+'</td></tr>').join('');
  h += '<h3>Materials shortlist (mechanical + thermal)</h3>'+
    '<table class="qr-table sortable" id="matTable"><thead><tr><th>El.</th><th>Role</th><th>Density</th><th>Young</th><th>Mohs</th><th>Vickers</th><th>Th cond.</th><th>MP</th></tr></thead><tbody>'+matRows+'</tbody></table>';

  // supply table
  const supplyRows = ELEMENTS.filter(e => e.supply || e.ppm != null || e.prod != null).map(e =>
    '<tr data-z="'+e.z+'"><td>'+e.s+'</td><td>'+fmtVal('ppm',e.ppm)+'</td><td>'+fmtVal('prod',e.prod)+'</td><td>'+
    '<span class="flag '+(e.supply==='scarce'?'warn':e.supply==='abundant'?'ok':'')+'">'+(e.supply||'-')+'</span></td><td>'+
    '<span class="flag '+(e.recycle==='high'?'ok':e.recycle==='low'?'warn':'')+'">'+(e.recycle||'-')+'</span></td><td>'+(e.processes||'-')+'</td></tr>').join('');
  h += '<h3>Supply, production and recycling</h3>'+
    '<table class="qr-table sortable" id="supplyTable"><thead><tr><th>El.</th><th>Crust (ppm)</th><th>Production (t/yr)</th><th>Supply</th><th>Recycle</th><th>Route</th></tr></thead><tbody>'+supplyRows+'</tbody></table>';

  // thermal window table
  const thermalRows = ELEMENTS.map(e => '<tr data-z="'+e.z+'"><td>'+e.s+'</td><td>'+tempText(e.mp)+'</td><td>'+tempText(e.bp)+'</td>'+
    '<td>'+fmtVal('dt',e.dt)+'</td><td>'+fmtVal('hf',e.hf)+'</td><td>'+fmtVal('hv',e.hv)+'</td><td>'+fmtVal('hc',e.hc)+'</td><td>'+fmtVal('effus',e.effus)+'</td><td>'+fmtVal('texp',e.texp)+'</td>'+
    '<td>'+fmtVal('crit_k',e.crit_k)+'</td><td>'+fmtVal('crit_p',e.crit_p)+'</td></tr>').join('');
  h += '<h3>Thermal / phase window (all 118)</h3>'+
    '<table class="qr-table sortable" id="thermalTable"><thead><tr><th>El.</th><th>MP</th><th>BP</th><th>liquid range (K)</th><th>&Delta;Hfus</th><th>&Delta;Hvap</th><th>Cp</th><th>effusivity</th><th>α (1e-6/K)</th><th>Tc (K)</th><th>Pc (MPa)</th></tr></thead><tbody>'+thermalRows+'</tbody></table>';

  const engRules = [
    ['Homologous temperature','mechanical behaviour is set by T divided by the melting point in kelvin','below 0.4 Tm a metal is elastic; above 0.5 Tm creep and stress relaxation dominate. Tungsten at 600 C is already 0.85 Tm'],
    ['Specific stiffness','for moving or load-bearing parts E/rho beats E','GPa per g/cm3: Be 156, Si 56, Mo 32, steel 27, Ti 27, Al 26, Cu 12, Au 4'],
    ['Thermal effusivity','this, not conductivity, is why metal feels cold and foam feels warm','sqrt(k rho cp) in W s^0.5/m2 K: Cu 37, Al 24, W 21, Fe 17, Si 16, Ti 7, Pb 7, air 6'],
    ['Refractory selection','choose by melting point and by the liquid window above it, not by room-temperature strength','W 3695 K, C 3823 K, Ta 3290 K, Re 3186 K, Mo 2896 K; the widest liquid windows are W (2508 K) and Ta (2441 K)'],
    ['Distillation window','the gap between melting and boiling decides how easy a separation is','Hg 396 K, Zn 487 K, Mg 481 K, Fe 1323 K, Sn 2370 K'],
    ['Corrosion potential','anything more negative than about -0.5 V dissolves in aerated water','Li -3.04, Mg -2.38, Al -1.66, Zn -0.76, Fe -0.44, Ni -0.25, Cu +0.34, Ag +0.80, Au +1.69 V'],
    ['Hardness in practice','Vickers (MPa) tracks wear and yield far better than Mohs','W 1310, steel 608, Ti 500, Cu 343, Al 160, Au 188'],
    ['Supply bottleneck','compare annual production with crust abundance: by-product elements have no independent mine','In, Te, Bi, Ge, Re and Sc come off other processes, so their supply follows the primary metal'],
    ['Heat-sink design','conductivity sets the steady gradient, diffusivity sets how fast it responds','Cu 401 W/m K and 117 mm2/s; Al 237 and 84; diamond 2200 and 60']
  ];
  h += '<h3>Engineering rules of thumb</h3>'+
    '<div class="qr-section">'+engRules.map(r => '<div class="rule"><h4>'+r[0]+'</h4><p>'+r[1]+'</p><div class="eq">'+r[2]+'</div></div>').join('')+'</div>';
  v.innerHTML = h;
  attachSort(v);
  attachRowLinks(v);
}

/* ---------- physics reference ---------- */
function renderPhysics(){
  const v = document.getElementById('phys-view');
  let h = '<h2>Physics reference</h2><div class="qr-grid">';

  const mag = ELEMENTS.filter(e => e.mag || isNum(e.curie) || isNum(e.neel)).map(e =>
    '<tr data-z="'+e.z+'"><td>'+e.s+'</td><td>'+(e.mag||'-')+'</td><td>'+fmtVal('curie',e.curie)+'</td><td>'+fmtVal('curie',e.neel)+'</td><td>'+
    (e.susceptibility!=null?fmtVal('susceptibility',e.susceptibility):'-')+'</td></tr>').join('');
  h += '<div class="qr-section"><h4>Magnetic ordering</h4><table class="qr-table sortable"><thead><tr><th>El.</th><th>Type</th><th>Tc (K)</th><th>TN (K)</th><th>χ (1e-6 cm3/mol)</th></tr></thead><tbody>'+mag+'</tbody></table></div>';

  const sc = ELEMENTS.filter(e => isNum(e.superconducting)).sort((a,b) => b.superconducting-a.superconducting).map(e =>
    '<tr data-z="'+e.z+'"><td>'+e.s+'</td><td>'+e.superconducting+'</td><td>'+(e.mag||'-')+'</td></tr>').join('');
  h += '<div class="qr-section"><h4>Elemental superconductors (Tc, K)</h4><table class="qr-table sortable"><thead><tr><th>El.</th><th>Tc</th><th>Normal magnetism</th></tr></thead><tbody>'+sc+'</tbody></table></div>';

  const cond = ELEMENTS.filter(e => isNum(e.res)).sort((a,b) => a.res-b.res).map(e =>
    '<tr data-z="'+e.z+'"><td>'+e.s+'</td><td>'+fmtVal('res',e.res)+'</td><td>'+ (1/e.res).toExponential(2) +' S/m</td><td>'+fmtVal('bandgap',e.bandgap)+'</td></tr>').join('');
  h += '<div class="qr-section"><h4>Electrical resistivity (20 C) - best conductor first</h4>'+
    '<table class="qr-table sortable"><thead><tr><th>El.</th><th>ρ (ohm m)</th><th>σ</th><th>Band gap (eV)</th></tr></thead><tbody>'+cond+'</tbody></table></div>';

  const nuc = ELEMENTS.filter(e => !e.stable || e.spin != null).map(e =>
    '<tr data-z="'+e.z+'"><td>'+e.s+'</td><td>'+(e.stable?'stable':'radioactive')+'</td><td>'+fmtHalf(e)+'</td><td>'+ 
    fmtVal('specact',e.specact)+'</td><td>'+(e.spin!=null?e.spin:'-')+'</td><td>'+(e.iso_abundance!=null?e.iso_abundance+'%':'-')+'</td></tr>').join('');
  h += '<div class="qr-section"><h4>Nuclear data</h4><table class="qr-table sortable"><thead><tr><th>El.</th><th>Stability</th><th>Longest-lived isotope</th><th>Specific activity (TBq/g)</th><th>Nuclear spin</th><th>Abundance</th></tr></thead><tbody>'+nuc+'</tbody></table></div>';

  const nx = ELEMENTS.filter(e => e.xs && e.xs.length).flatMap(e => e.xs.map(x => 
    '<tr data-z="'+e.z+'"><td class="mono">'+(x[0]?x[0]+e.s:e.s)+'</td><td>'+x[7]+'</td><td>'+fmtEng(x[1])+'</td><td>'+fmtEng(x[2])+'</td><td>'+(x[3]!=null?fmtEng(x[3]):'-')+'</td><td>'+fmtEng(x[4])+'</td><td>'+fmtEng(x[5])+'</td></tr>')).join('');
  h += '<div class="qr-section"><h4>Neutron cross sections (barn)</h4>'+
    '<p style="font-size:9px;color:var(--muted);margin-bottom:4px">Thermal neutrons are 0.025 eV (2.2 km/s). Capture cross sections vary by isotope by orders of magnitude, which is why B-10 and Cd-113 make control rods while C-12 and O-16 barely absorb anything.</p>'+
    '<table class="qr-table sortable"><thead><tr><th>Isotope</th><th>Reactor role</th><th>thermal scatter</th><th>thermal capture</th><th>thermal fission</th><th>fast scatter</th><th>fast capture</th></tr></thead><tbody>'+nx+'</tbody></table></div>';

  const isoRows = ISOTOPES.map(i => '<tr data-z="'+zOf(i[1] ? i[0].split('-')[0] : i[0].split('-')[0])+'"><td class="mono">'+i[0]+'</td><td>'+(i[1]||'')+'</td><td>'+i[2]+'</td><td>'+i[3]+'</td><td>'+i[4]+'</td><td>'+i[5]+'</td><td>'+i[6]+'</td><td>'+i[7]+'</td></tr>').join('');
  h += '<div class="qr-section"><h4>Isotopes worth knowing</h4>'+ 
    '<table class="qr-table sortable"><thead><tr><th>Isotope</th><th>Notes</th><th>Z</th><th>N</th><th>Abundance / half-life</th><th>Stability</th><th>Spin</th><th>What it is used for</th></tr></thead><tbody>'+isoRows+'</tbody></table></div>';

  const xr = ELEMENTS.filter(e => e.z >= 11).map(e => 
    '<tr data-z="'+e.z+'"><td>'+e.s+'</td><td>'+e.z+'</td><td>'+fmtVal('kalpha',e.kalpha)+'</td><td>'+fmtVal('kalpha_a',e.kalpha_a)+'</td><td>'+fmtVal('rion',e.rion)+'</td></tr>').join('');
  h += '<div class="qr-section"><h4>K-alpha X-ray lines (Moseley: E = 10.204 (Z-1)^2 eV)</h4>'+ 
    '<p style="font-size:9px;color:var(--muted);margin-bottom:4px">These are the lines you see in XRF and EDX: the beam energy needed to excite them is a little higher, and the lines broaden with the chemical state. Moseley law is accurate to about 1% for the K-alpha line.</p>'+ 
    '<table class="qr-table sortable"><thead><tr><th>El.</th><th>Z</th><th>K-alpha (keV)</th><th>wavelength (A)</th><th>ionic radius (pm)</th></tr></thead><tbody>'+xr+'</tbody></table></div>';

  const transport = ELEMENTS.filter(e => isNum(e.tc) || isNum(e.sound)).map(e =>
    '<tr data-z="'+e.z+'"><td>'+e.s+'</td><td>'+fmtVal('tc',e.tc)+'</td><td>'+fmtVal('sound',e.sound)+'</td><td>'+fmtVal('bulk',e.bulk)+'</td><td>'+fmtVal('young',e.young)+'</td><td>'+(e.cs||'-')+'</td><td>'+fmtVal('lat',e.lat)+'</td></tr>').join('');
  h += '<div class="qr-section"><h4>Transport &amp; elastic properties</h4><table class="qr-table sortable"><thead><tr><th>El.</th><th>κ (W/m K)</th><th>v sound (m/s)</th><th>K (GPa)</th><th>E (GPa)</th><th>Structure</th><th>a (pm)</th></tr></thead><tbody>'+transport+'</tbody></table></div>';

  const gaps = ELEMENTS.filter(e => isNum(e.bandgap)).sort((a,b) => b.bandgap-a.bandgap).map(e =>
    '<tr data-z="'+e.z+'"><td>'+e.s+'</td><td>'+e.bandgap+'</td><td>'+CAT_NAMES[e.cat]+'</td><td>'+(e.cs||'-')+'</td></tr>').join('');
  h += '<div class="qr-section"><h4>Band gaps of the elements (eV)</h4><table class="qr-table sortable"><thead><tr><th>El.</th><th>Gap</th><th>Class</th><th>Structure</th></tr></thead><tbody>'+gaps+'</tbody></table></div>';

  const wf = ELEMENTS.filter(e => isNum(e.wf)).sort((a,b) => a.wf-b.wf).map(e =>
    '<tr data-z="'+e.z+'"><td>'+e.s+'</td><td>'+fmtVal('wf',e.wf)+'</td><td>'+(e.wf_lo===e.wf_hi ? e.wf_lo : e.wf_lo+' - '+e.wf_hi)+'</td>'+
    '<td>'+fmtVal('photo_l',e.photo_l)+'</td><td>'+(isNum(e.rich) ? (e.rich<1e-3 ? e.rich.toExponential(2) : e.rich.toFixed(3)) : '-')+'</td></tr>').join('');
  h += '<div class="qr-section"><h4>Work function (clean polycrystalline surface, eV)</h4>'+
    '<p style="font-size:9px;color:var(--muted);margin-bottom:4px">Ranges are the CRC spread between crystal faces and contamination. The threshold wavelength is the longest light that can knock an electron out; the last column is the Richardson-Dushman current density J = 1.2e6 T^2 exp(-phi/kT) at 1000 K.</p>'+
    '<table class="qr-table sortable"><thead><tr><th>El.</th><th>phi (eV)</th><th>face range</th><th>threshold (nm)</th><th>J at 1000 K (A/m2)</th></tr></thead><tbody>'+wf+'</tbody></table></div>';

  const fe = ELEMENTS.filter(e => isNum(e.fermi)).sort((a,b) => b.fermi - a.fermi).map(e =>
    '<tr data-z="'+e.z+'"><td>'+e.s+'</td><td>'+fmtVal('edens',e.edens)+'</td><td>'+e.ve+'</td><td>'+fmtVal('fermi',e.fermi)+
    '</td><td>'+fmtVal('plasma',e.plasma)+'</td><td>'+fmtVal('skin1k',e.skin1k)+'</td><td>'+fmtVal('wfk',e.wfk)+'</td><td>'+fmtVal('tc',e.tc)+'</td><td>'+
    (isNum(e.tc) && isNum(e.wfk) ? (e.tc/e.wfk).toFixed(2) : '-')+'</td></tr>').join('');
  h += '<div class="qr-section"><h4>Free-electron metal physics</h4>'+
    '<table class="qr-table sortable"><thead><tr><th>El.</th><th>e- density (1e22 e-/cm3)</th><th>valence e-</th><th>E_F (eV)</th><th>plasmon (eV)</th><th>skin depth 1 kHz (um)</th><th>kappa from WF</th><th>kappa measured</th><th>measured/WF</th></tr></thead><tbody>'+fe+'</tbody></table>'+
    '<div class="warn-note">Electron density assumes every valence electron is free; ratios far from 1 mean the band structure matters (semimetals, correlated d/f metals).</div></div>';

  const rules = [
    ['Wiedemann-Franz','in a metal the same electrons carry charge and heat','kappa / sigma = L T, L = 2.44e-8 W ohm / K2; at 300 K kappa(W/m K) = 7.28e-6 / rho(ohm m) - copper: 433 vs 401 measured'],
    ['Dulong-Petit','most solids sit near 3R molar heat capacity above their Debye temperature','24.94 J/mol K; light stiff elements (C, Be, B, Si) fall below it'],
    ['Free-electron Fermi energy','conduction electrons fill states up to the Fermi level','E_F = hbar^2 (3 pi^2 n)^(2/3) / 2m - typically 2-12 eV'],
    ['Longitudinal sound speed','elastic stiffness over density','v = sqrt((K + 4G/3)/rho); diamond 18350 m/s follows directly from its moduli'],
    ['Thermal diffusivity','how fast a part equalises temperature','alpha = kappa/(rho cp) in m2/s; metals 1e-4 to 1e-5, insulators 1e-6 or less'],
    ['Spin-only moment','unpaired d or f electrons give the paramagnetic moment','mu = sqrt(n(n+2)) mu_B: Fe2+ (n=4) -> 4.90 mu_B'],
    ['Curie law','paramagnetic susceptibility falls with temperature','chi = C/T until ordering sets in at Curie or Neel temperature'],
    ['Specific activity','activity of a pure radioisotope per gram','A = NA ln2 / (M t_1/2); with t_1/2 in seconds and M in g/mol the answer is Bq/g'],
    ['Lindemann criterion','melting when root-mean-square vibration reaches ~10% of the lattice spacing','explains why Tm scales roughly with bonding energy per atom'],
    ['Homologous temperature','mechanical behaviour is set by T over the melting point in K','below 0.4 Tm a metal behaves elastically; above 0.5 Tm creep dominates'],
    ['Work function','the energy to pull an electron out of a surface sets emission, contacts and catalysis','phi spans 1.95 eV (Cs) to 5.9 eV (Se, Os); a 1 eV drop multiplies thermionic current by ~34 at 1000 K']
  ];
  h += '<div class="qr-section"><h4>Scaling rules worth keeping</h4>'+rules.map(r => '<div class="rule"><h4>'+r[0]+'</h4><p>'+r[1]+'</p><div class="eq">'+r[2]+'</div></div>').join('')+'</div>';
  h += '</div>';
  v.innerHTML = h;
  attachSort(v);
  attachRowLinks(v);
}

/* ---------- calculators ---------- */
const PRESS = {Pa:1, kPa:1000, bar:1e5, atm:101325, psi:6894.757, mmHg:133.322, MPa:1e6};
const UNITS = {
  'energy per mass':{base:'J/kg', u:{'J/kg':1, 'kJ/kg':1e3, 'kWh/kg':3.6e6, 'cal/g':4184, 'kcal/kg':4184, 'BTU/lb':2326, 'eV/atom':1.602176634e-19, 'erg/g':1e-4}},
  'energy':{base:'J', u:{'J':1, 'kJ':1e3, 'kWh':3.6e6, 'cal':4.184, 'kcal':4184, 'BTU':1055.06, 'eV':1.602176634e-19}},
  temperature:{base:'K', u:{'K':1, 'C':1, 'F':1, 'R':1}},
  pressure:{base:'Pa', u:{'Pa':1, 'kPa':1e3, 'MPa':1e6, 'bar':1e5, 'atm':101325, 'psi':6894.757, 'mmHg':133.322, 'Torr':133.322, 'inHg':3386.39, 'kPound/in2':6894.757, 'bar abs':1e5}},
  'thermal conductivity':{base:'W/m K', u:{'W/m K':1, 'W/cm K':100, 'BTU/h ft F':1.73073, 'cal/s cm K':4.1868}},
  'specific heat':{base:'J/kg K', u:{'J/kg K':1, 'J/g K':1000, 'J/mol K':1, 'cal/g K':4184, 'BTU/lb F':4186.8, 'kWh/kg K':3.6e6}},
  density:{base:'kg/m3', u:{'kg/m3':1, 'g/cm3':1000, 'g/mL':1000, 'lb/ft3':16.0185, 'g/L':1}},
  'thermal diffusivity':{base:'m2/s', u:{'m2/s':1, 'mm2/s':1e-6, 'cm2/s':1e-4}},
  resistivity:{base:'ohm m', u:{'ohm m':1, 'ohm cm':1e-2, 'uohm cm':1e-6, 'nohm m':1e-9}},
  power:{base:'W', u:{'W':1, 'kW':1e3, 'MW':1e6, 'BTU/h':0.29307, 'cal/s':4.184, 'hp':745.7, 'kWh/h':3600}},
  'mass flow':{base:'kg/s', u:{'kg/s':1, 'g/s':1e-3, 'kg/h':1/3600, 't/yr':3.1688e-5, 'lb/h':4.5359e-4}},
  length:{base:'m', u:{'m':1, 'mm':1e-3, 'um':1e-6, 'nm':1e-9, 'A':1e-10, 'pm':1e-12, 'cm':1e-2, 'km':1e3, 'in':0.0254, 'ft':0.3048}},
  'volume per mole':{base:'L/mol', u:{'L/mol':1, 'cm3/mol':1e-3, 'm3/mol':1e3, 'mL/mol':1e-3}}
};
function convertUnit(group, value, from){
  const g = UNITS[group];
  if(!g || !g.u[from] || !isFinite(value)) return null;
  if(group === 'temperature'){                            // offsets, not just scales
    const toK = {K:v => v, C:v => v + 273.15, F:v => (v - 32)/1.8 + 273.15, R:v => v/1.8};
    const fromK = {K:k => k, C:k => k - 273.15, F:k => (k - 273.15)*1.8 + 32, R:k => k*1.8};
    if(!toK[from]) return null;
    const k = toK[from](value);
    if(k < 0) return null;
    return Object.keys(g.u).map(u => [u, fromK[u](k)]);
  }
  const base = value*g.u[from];
  return Object.keys(g.u).map(u => [u, base/g.u[u]]);
}
const PKA = [
  ['HCl','strong',null], ['HBr','strong',null], ['HI','strong',null], ['HNO3','strong',null],
  ['HClO4','strong',null], ['H2SO4 (1st)','strong',null], ['H2SO4 (2nd)','weak',1.99],
  ['HSO4-','weak',1.99], ['H3PO4','weak',2.15], ['HF','weak',3.17], ['CH3COOH','weak',4.76],
  ['HCOOH','weak',3.76], ['H2CO3','weak',6.35], ['H2S','weak',7.0], ['NH4+','weak',9.25],
  ['HCN','weak',9.21], ['HCO3-','weak',10.33], ['H2O','weak',15.7]
];
const tools = {
  formula:'Fe2O3', grams:10,
  solM:1, solV:1, solVolUnit:'L',
  dM1:1, dV1:0.5, dM2:0.1,
  gT:298.15, gTUnit:'K', gP:1, gPUnit:'atm', gFormula:'CO2', gMass:44,
  pEl:'Fe', pT:1000, pTUnit:'K', pP:1, pPUnit:'atm',
  hEl:'Al', hMass:100, hT1:25, hT2:1000, hTUnit:'C', hT1Unit:'C', hT2Unit:'C', hPower:5000,
  aIso:'Co-60', aMass:1, aTime:1, aTimeUnit:'y',
  phSpecies:'CH3COOH', phC:0.1, phBase:0.1,
  pct:'Fe 70, O 30',
  cellCat:'Cu²⁺ + 2 e⁻ = Cu(s)', cellAn:'Zn²⁺ + 2 e⁻ = Zn(s)',
  uGroup:'energy per mass', uValue:1000, uFrom:'kJ/kg',
  cellT:298.15, cellQ:1,
  sel:{cat:'', minMp:'', maxRho:'', minYoung:'', minTc:'', sort:'young'}
};
const TIME_Y = {y:1, d:1/365.25, h:1/8766, min:1/525960, s:3.15576e-8};
function num(x){ const v = parseFloat(x); return isFinite(v) ? v : null; }
function fmtSig(v, d){ return v === null ? '-' : (Math.abs(v) >= 1000 ? v.toLocaleString(undefined,{maximumFractionDigits:1}) : v.toFixed(d)); }
function fmtConv(v){
  if(!isFinite(v)) return '-';
  const a = Math.abs(v);
  if(a >= 1e6 || a < 1e-4) return v.toExponential(3);
  if(a >= 100) return v.toFixed(1);
  return String(parseFloat(v.toFixed(4)));
}
function fmtDuration(s){
  if(!isFinite(s) || s <= 0) return '-';
  if(s < 60) return s.toFixed(1)+' s';
  if(s < 3600) return (s/60).toFixed(1)+' min';
  if(s < 86400) return (s/3600).toFixed(2)+' h';
  if(s < 3.15576e7) return (s/86400).toFixed(2)+' days';
  if(s < 3.15576e10) return (s/3.15576e7).toFixed(2)+' years';
  return (s/3.15576e7).toExponential(3)+' years';
}
function fmtEng(v){
  if(!isFinite(v)) return '-';
  if(Math.abs(v) >= 1e6 || (Math.abs(v) > 0 && Math.abs(v) < 1e-3)) return v.toExponential(3);
  return v.toLocaleString(undefined, {maximumFractionDigits: Math.max(0, 3 - Math.floor(Math.log10(Math.abs(v) || 1)))});
}
function elOf(sym){ return ELEMENTS.find(e => e.s === sym); }

// formula parser: nested parentheses/brackets, hydrate dots (CuSO4.5H2O), leading
// multipliers on a hydrate segment, and no charge or whitespace noise.
function parseFormula(f){
  const s = String(f).replace(/[\u00b7\u2022\u2219]/g, '.').replace(/\s+/g, '');
  const total = {};
  for(const part of s.split('.')){
    if(!part) return null;
    let seg = part, mult = 1;
    const lead = /^(\d+)/.exec(seg);
    if(lead){ mult = parseInt(lead[1], 10); seg = seg.slice(lead[1].length); }
    const c = parseSegment(seg);
    if(!c) return null;
    for(const e in c) total[e] = (total[e] || 0) + c[e] * mult;
  }
  return Object.keys(total).length ? total : null;
}
function parseSegment(str){
  const stack = [{}];
  let i = 0;
  while(i < str.length){
    const ch = str[i];
    if(ch === '(' || ch === '['){ stack.push({}); i++; }
    else if(ch === ')' || ch === ']'){
      if(stack.length === 1) return null;
      const top = stack.pop();
      let j = i + 1;
      while(j < str.length && /\d/.test(str[j])) j++;
      const mult = j > i + 1 ? parseInt(str.slice(i + 1, j), 10) : 1;
      const below = stack[stack.length - 1];
      for(const e in top) below[e] = (below[e] || 0) + top[e] * mult;
      i = j;
    } else if(/[A-Za-z]/.test(ch)){
      const m = /^([A-Z][a-z]?)/.exec(str.slice(i));
      if(!m || !elOf(m[1])) return null;
      let j = i + m[0].length;
      while(j < str.length && /\d/.test(str[j])) j++;
      const n = j > i + m[0].length ? parseInt(str.slice(i + m[0].length, j), 10) : 1;
      stack[stack.length - 1][m[1]] = (stack[stack.length - 1][m[1]] || 0) + n;
      i = j;
    } else return null;
  }
  return stack.length === 1 ? stack[0] : null;
}

function formulaReport(){
  const counts = parseFormula(tools.formula);
  const out = document.getElementById('formulaOut');
  if(!counts){ out.innerHTML = '<span class="warn-note">Could not read that formula. Use element symbols, e.g. Ca(OH)2, CuSO4.5H2O, Al2(SO4)3.</span>'; return; }
  let M = 0, atoms = 0;
  const rows = [];
  for(const sym of Object.keys(counts)){
    const el = elOf(sym), n = counts[sym];
    M += el.m * n; atoms += n;
  }
  for(const sym of Object.keys(counts)){
    const el = elOf(sym), n = counts[sym], mass = el.m * n;
    rows.push('<tr data-z="'+el.z+'"><td><b>'+sym+'</b></td><td>'+n+'</td><td>'+mass.toFixed(3)+'</td><td>'+(mass/M*100).toFixed(2)+'%</td>'+
      '<td>'+fmtSig(el.mvol,1)+'</td><td>'+(el.ov&&el.ov.length?fmtOv(el.ov):'-')+'</td></tr>');
  }
  const grams = num(tools.grams);
  out.innerHTML = '<div class="out"><b>'+M.toFixed(3)+' g/mol</b> - '+atoms+' atoms/formula unit'+
    (grams ? ' - '+grams+' g = '+(grams/M).toFixed(4)+' mol, '+ (grams/M*atoms).toFixed(3)+' mol of atoms' : '')+'</div>'+
    '<div class="chips" style="margin-top:4px">'+Object.keys(counts).map(s => '<span class="chip" data-z="'+elOf(s).z+'">'+s+'</span>').join('')+'</div>'+
    '<table class="qr-table" style="margin-top:6px"><thead><tr><th>Element</th><th>Atoms</th><th>g per mol</th><th>wt %</th><th>molar vol</th><th>oxid. states</th></tr></thead><tbody>'+rows.join('')+'</tbody></table>'; 
  out.querySelectorAll('.chip, tr[data-z]').forEach(c => c.addEventListener('click', () => {
    const el = ELEMENTS.find(x => x.z === +c.dataset.z);
    if(el){ state.selected = el.z; showDetail(el); }
  }));
}

function solutionReport(){
  const counts = parseFormula(tools.solFormula || 'NaCl');
  const out = document.getElementById('solOut');
  if(!counts){ out.innerHTML = '<span class="warn-note">Unknown solute formula.</span>'; return; }
  let M = 0; for(const s in counts) M += elOf(s).m * counts[s];
  const mol = tools.solM * tools.solV;
  out.innerHTML = '<div class="out"><b>'+(mol*M).toFixed(2)+' g of '+tools.solFormula+'</b> ('+mol.toFixed(3)+' mol) for '+tools.solV+' '+tools.solVolUnit+' of '+tools.solM+' M solution</div>'+ 
    '<div class="out">Dilution: '+tools.dM1+' M x '+tools.dV1+' L = '+tools.dM2+' M x <b>'+(tools.dM1*tools.dV1/tools.dM2).toFixed(3)+' L</b> final volume</div>'+ 
    '<div class="hint">Normality needs the reactive equivalents per mole (acid protons, redox electrons); M x n = N.</div>';
}

function gasReport(){
  const counts = parseFormula(tools.gFormula);
  const out = document.getElementById('gasOut');
  if(!counts){ out.innerHTML = '<span class="warn-note">Unknown gas formula.</span>'; return; }
  let M = 0; for(const s in counts) M += elOf(s).m * counts[s];
  const T = toKelvinRaw(tools.gT, tools.gTUnit), P = tools.gP * PRESS[tools.gPUnit];
  if(T <= 0 || P <= 0){ out.innerHTML = '<span class="warn-note">T and P must be positive.</span>'; return; }
  const n = num(tools.gMass) !== null ? num(tools.gMass)/M : null;
  const V = (n === null ? null : n*RGAS*T/P);          // RGAS J/mol K, P in Pa -> m3
  const rho = P*M/(RGAS*T)/1000;                    // g/L
  const molarVol = RGAS*T/P*1000;                   // L/mol
  out.innerHTML = '<div class="out"><b>'+(V === null ? '-' : V.toFixed(4)+' m3 ('+(V*1000).toFixed(1)+' L)')+'</b> from '+ 
    (V === null ? 'unknown mass' : num(tools.gMass)+' g of '+tools.gFormula)+' at '+T.toFixed(1)+' K, '+tools.gP+' '+tools.gPUnit+
    ' (M = '+M.toFixed(3)+' g/mol, '+fmtSig(n, 4)+' mol)</div>'+ 
    '<div class="out">Ideal-gas density: <b>'+rho.toFixed(4)+' g/L</b> - molar volume '+molarVol.toFixed(2)+' L/mol '+ 
    '(22.414 L/mol at 0 C and 1 atm)</div>'+ 
    '<div class="hint">Ideal gas is a poor assumption within ~20 K of the boiling point of the species; check the vapour-pressure calculator.</div>';
}
function toKelvinRaw(v, unit){ return unit === 'K' ? v : unit === 'C' ? v + 273.15 : (v - 32)/1.8 + 273.15; }

function phaseReport(){
  const el = elOf(tools.pEl), out = document.getElementById('phaseOut');
  if(!el){ out.innerHTML = '<span class="warn-note">Pick an element.</span>'; return; }
  const T = toKelvinRaw(tools.pT, tools.pTUnit), P = tools.pP * PRESS[tools.pPUnit];
  const psat = vpAt(el, T);
  let phase;
  if(isNum(el.mp) && isNum(el.bp)){
    if(T < el.mp) phase = 'solid';
    else if(T < el.bp) phase = 'liquid';
    else phase = isNum(el.crit_k) && T > el.crit_k ? 'supercritical fluid' : 'gas';
  } else phase = el.phase;
  if(isNum(el.crit_k) && T > el.crit_k) phase = 'supercritical fluid';
  const cond = psat === null ? 'no fit' : (P < psat ? 'gas' : P > psat ? (T < el.mp ? 'solid' : 'liquid') : 'on the coexistence line');
  out.innerHTML = '<div class="out"><b>'+el.s+' at '+T.toFixed(1)+' K ('+(T-273.15).toFixed(1)+' C), '+tools.pP+' '+tools.pPUnit+'</b> '+ 
    '&rarr; <b>'+phase+'</b>'+(psat !== null ? ' - saturation pressure '+psat.toExponential(3)+' Pa ('+(psat/1000).toFixed(3)+' kPa), '+ 
    'so at this pressure the element is '+cond : '')+'</div>'+ 
    '<div class="hint">MP '+tempText(el.mp)+' - BP '+tempText(el.bp)+' - triple '+(el.triple_k ? el.triple_k+' K / '+el.triple_p+' kPa' : '-')+ 
    ' - critical '+(el.crit_k ? el.crit_k+' K / '+el.crit_p+' MPa' : '-')+'. Clausius-Clapeyron fit of the infobox points; long extrapolations are order-of-magnitude only.</div>';
}

function heatReport(){
  const el = elOf(tools.hEl), out = document.getElementById('heatOut');
  if(!el){ out.innerHTML = '<span class="warn-note">Pick an element.</span>'; return; }
  const T1 = toKelvinRaw(tools.hT1, tools.hTUnit), T2 = toKelvinRaw(tools.hT2, tools.hTUnit);
  const m = num(tools.hMass), P = num(tools.hPower);
  if(!isNum(T1) || !isNum(T2) || T2 <= T1 || !isNum(m) || m <= 0){
    out.innerHTML = '<span class="warn-note">Give a mass and a final temperature above the starting one.</span>'; return;
  }
  if(!isNum(el.cp_g)){ out.innerHTML = '<span class="warn-note">No heat-capacity data for '+el.s+'.</span>'; return; }
  const pts = [T1];
  if(isNum(el.mp) && el.mp > T1 && el.mp < T2) pts.push(el.mp);
  if(isNum(el.bp) && el.bp > T1 && el.bp < T2) pts.push(el.bp);
  pts.push(T2);
  let E = 0;
  const steps = [];
  for(let i = 0; i < pts.length; i++){
    if(i > 0){
      const q = el.cp_g*(pts[i] - pts[i-1])*m;
      E += q;
      steps.push('heat '+el.s+' '+pts[i-1].toFixed(0)+' K to '+pts[i].toFixed(0)+' K: '+q.toFixed(0)+' J');
    }
    if(i > 0 && i < pts.length - 1 && pts[i] === el.mp){
      const q = el.hf/el.m*1000*m; E += q;
      steps.push('melt at '+el.mp+' K: '+q.toFixed(0)+' J (fusion '+el.hf+' kJ/mol)');
    }
    if(i > 0 && i < pts.length - 1 && pts[i] === el.bp){
      const q = el.hv/el.m*1000*m; E += q;
      steps.push('vaporise at '+el.bp+' K: '+q.toFixed(0)+' J (vapourisation '+el.hv+' kJ/mol)');
    }
  }
  out.innerHTML = '<div class="out"><b>'+fmtSig(E,0)+' J</b> = '+(E/1000).toFixed(1)+' kJ = '+(E/3600).toFixed(2)+' Wh = '+(E/4184).toFixed(1)+' kcal '+
    'to take '+m+' g of '+el.s+' from '+T1.toFixed(1)+' to '+T2.toFixed(1)+' K</div>'+
    '<div class="out">specific energy <b>'+(E/m).toFixed(1)+' kJ/kg</b> ('+(E/(m*3600)).toFixed(3)+' kWh/kg)'+
    (isNum(P) && P > 0 ? ' - a '+P+' W heater needs <b>'+fmtDuration(E/P)+'</b>, losses aside' : '')+'</div>'+
    '<div class="out-list">'+steps.map(s => '<div class="hint">'+s+'</div>').join('')+'</div>'+
    '<div class="hint">Cp is the 298 K value; close to the melting point it is a few percent higher and the vapour has a different Cp. Cooling is the same number with the sign reversed.</div>';
}

function halfYears(str){
  const t = String(str).replace(/,/g, '');
  const m = /([0-9.]+(?:e\+?-?\d+)?)/.exec(t);
  if(!m) return null;
  const unit = (t.slice(m[1].length).match(/[A-Za-z]+/) || ['y'])[0].toLowerCase();
  const f = {y:1, yr:1, year:1, kyr:1e3, myr:1e6, ga:1e9, kya:1e3, d:1/365.25, day:1/365.25,
             h:1/8766, hr:1/8766, hour:1/8766, min:1/525960, s:3.15576e-8, sec:3.15576e-8}[unit];
  return f ? parseFloat(m[1])*f : null;
}
function activityReport(){
  const out = document.getElementById('actOut');
  const iso = ISOTOPES.find(i => i[0] === tools.aIso);
  const hy = iso ? halfYears(iso[4]) : null;
  if(!iso || !isNum(hy) || hy <= 0){ out.innerHTML = '<span class="warn-note">Pick a radioisotope with a usable half-life.</span>'; return; }
  const A_num = iso[2] + iso[3];
  const m = num(tools.aMass) || 1;
  const lam = Math.LN2/(hy*3.15576e7);                  // 1/s
  const atoms = m/A_num*NA;
  const A = lam*atoms;                                  // Bq
  const spec = lam*NA/A_num;                            // Bq per gram
  const years = (num(tools.aTime) || 0)*(TIME_Y[tools.aTimeUnit] || 1);
  const left = Math.exp(-lam*years*3.15576e7);
  out.innerHTML = '<div class="out"><b>'+fmtEng(A)+' Bq</b> ('+fmtEng(A/1e6)+' MBq, '+fmtEng(A/3.7e10)+' Ci) '+
    'in '+m+' g of '+iso[0]+' - half-life '+iso[4]+' ('+fmtDuration(hy*3.15576e7)+'), mean life '+fmtDuration(hy/Math.LN2*3.15576e7)+', '+
    fmtEng(spec/3.7e10)+' Ci/g</div>'+ 
    '<div class="out">after '+years+' '+tools.aTimeUnit+' ('+(years/hy).toFixed(2)+' half-lives): <b>'+(left*100).toFixed(2)+'% left</b> '+
    '('+(m*left).toFixed(6)+' g), '+((1 - left)*100).toFixed(2)+'% decayed, '+fmtEng(A*left)+' Bq remaining</div>'+ 
    '<div class="out">'+fmtEng(1e9/spec)+' g gives 1 GBq - '+fmtEng(3.7e10/spec)+' g gives 1 Ci</div>'+ 
    '<div class="hint">'+(iso[7] ? iso[7] : 'radioisotope')+'. Activity scales with mass and inversely with half-life; a natural or reactor mixture is proportionally less active. Beta- decay moves to Z+1, electron capture and beta+ to Z-1, alpha to Z-2.</div>';
}

function phReport(){
  const out = document.getElementById('phOut');
  const C = num(tools.phC) || 0, CB = num(tools.phBase) || 0;
  const sp = PKA.find(p => p[0] === tools.phSpecies);
  if(!sp){ out.innerHTML = '<span class="warn-note">Pick a species.</span>'; return; }
  let pH = null, how = '';
  if(sp[1] === 'strong'){
    if(Math.abs(C - CB) < 1e-12){ pH = 7; how = 'equal strong acid and strong base - neutral'; }
    else if(C > CB){ const h = (C + Math.sqrt(C*C + 4*KW))/2; pH = -Math.log10(h); how = 'strong acid, fully dissociated'; }
    else { const oh = (CB + Math.sqrt(CB*CB + 4*KW))/2; pH = 14 + Math.log10(oh); how = 'strong base in excess'; }
  } else if(CB > 0){
    pH = sp[2] + Math.log10(CB/C);
    how = 'buffer: pH = pKa + log(base/acid)';
  } else {
    const Ka = Math.pow(10, -sp[2]);
    const h = (-Ka + Math.sqrt(Ka*Ka + 4*Ka*C))/2;
    pH = -Math.log10(h);
    how = 'weak acid alone: [H+] from Ka and the analytical concentration';
  }
  out.innerHTML = '<div class="out"><b>pH '+pH.toFixed(2)+'</b> - '+how+'</div>'+
    '<div class="out">[H+] = '+(Math.pow(10, -pH)).toExponential(2)+' M, [OH-] = '+(KW/Math.pow(10, -pH)).toExponential(2)+' M, pOH '+(14 - pH).toFixed(2)+'</div>'+
    '<div class="hint">At half-neutralisation (base = acid) pH = pKa, which is where a buffer resists change hardest. Diluting a strong acid tenfold drops pH by exactly 1; a weak acid only by 0.5.</div>';
}

function percentReport(){
  const out = document.getElementById('pctOut');
  const parts = String(tools.pct).split(/[,;]/).map(p => p.trim()).filter(Boolean);
  const rows = [];
  for(const p of parts){
    const m = /^([A-Za-z]+)\s*:?\s*([0-9.]+)%?$/.exec(p);
    if(!m) continue;
    const el = elOf(m[1]);
    if(el) rows.push({el, pct:parseFloat(m[2])});
  }
  if(!rows.length){ out.innerHTML = '<span class="warn-note">Type the analysis as "Fe 70, O 30" or "C:40, H:6.7, O:53.3".</span>'; return; }
  const total = rows.reduce((a, b) => a + b.pct, 0);
  const moles = rows.map(r => ({el: r.el, pct: r.pct, mol: r.pct/r.el.m}));
  const min = Math.min(...moles.map(m => m.mol));
  moles.forEach(m => m.ratio = m.mol/min);
  let mult = 1;
  for(const cand of [1,2,3,4,5,6,7,8]){
    if(moles.every(m => Math.abs(m.ratio*cand - Math.round(m.ratio*cand)) < 0.03)){ mult = cand; break; }
  }
  const formula = moles.map(m => m.el.s + (Math.round(m.ratio*mult) === 1 ? '' : Math.round(m.ratio*mult))).join('');
  const M = moles.reduce((a, m) => a + Math.round(m.ratio*mult)*m.el.m, 0);
  out.innerHTML = '<div class="out">empirical formula <b class="mono">'+formula+'</b> - formula mass <b>'+M.toFixed(2)+' g/mol</b> (analysis totals '+total.toFixed(1)+'%)</div>'+
    '<table class="qr-table" style="margin-top:6px"><thead><tr><th>Element</th><th>wt %</th><th>mol per 100 g</th><th>ratio</th><th>whole number</th></tr></thead><tbody>'+
    moles.map(m => '<tr data-z="'+m.el.z+'"><td>'+m.el.s+'</td><td>'+m.pct.toFixed(2)+'</td><td>'+m.mol.toFixed(4)+'</td><td>'+m.ratio.toFixed(3)+'</td><td>'+Math.round(m.ratio*mult)+'</td></tr>').join('')+'</tbody></table>'+
    '<div class="hint">The molecular formula is a whole multiple of this; the multiple comes from the molar mass (mass spectrometry, freezing point, vapour density).</div>';
  out.querySelectorAll('tr[data-z]').forEach(tr => tr.addEventListener('click', () => {
    const el = ELEMENTS.find(x => x.z === +tr.dataset.z); state.selected = el.z; showDetail(el);
  }));
}

function unitReport(){
  const out = document.getElementById('unitOut');
  const conv = convertUnit(tools.uGroup, num(tools.uValue), tools.uFrom);
  if(!conv){ out.innerHTML = '<span class="warn-note">Pick a unit.</span>'; return; }
  out.innerHTML = '<div class="out">'+tools.uValue+' '+tools.uFrom+' = '+
    conv.filter(c => c[0] !== tools.uFrom).map(c => '<b>'+fmtConv(c[1])+'</b> '+c[0]).join(' = ')+'</div>'+
    '<div class="hint">'+PHYS_CONSTANTS.slice(0, 6).map(c => c[0]+': '+c[1]+' '+c[2]).join(' | ')+'</div>';
}

function selectorReport(){
  const s = tools.sel, out = document.getElementById('selOut');
  const rows = ELEMENTS.filter(e => {
    if(s.cat && e.cat !== s.cat) return false;
    if(num(s.minMp) !== null && !(isNum(e.mp) && e.mp >= +s.minMp)) return false;
    if(num(s.maxRho) !== null && !(isNum(e.rho) && e.rho <= +s.maxRho)) return false;
    if(num(s.minYoung) !== null && !(isNum(e.young) && e.young >= +s.minYoung)) return false;
    if(num(s.minTc) !== null && !(isNum(e.tc) && e.tc >= +s.minTc)) return false;
    return true;
  });
  const key = s.sort;
  rows.sort((a,b) => (isNum(b[key]) ? b[key] : -Infinity) - (isNum(a[key]) ? a[key] : -Infinity));
  out.innerHTML = '<div class="hint">'+rows.length+' elements match. Click a row for the dossier.</div>'+ 
    '<table class="qr-table sortable"><thead><tr><th>El.</th><th>MP</th><th>BP</th><th>rho</th><th>E</th><th>spec. E</th><th>κ</th><th>α (mm2/s)</th><th>hardness</th><th>uses</th></tr></thead><tbody>'+ 
    rows.map(e => '<tr data-z="'+e.z+'"><td>'+e.s+'</td><td>'+tempText(e.mp)+'</td><td>'+tempText(e.bp)+'</td><td>'+fmtVal('rho',e.rho)+ 
      '</td><td>'+fmtVal('young',e.young)+'</td><td>'+fmtVal('spec',e.spec)+'</td><td>'+fmtVal('tc',e.tc)+'</td><td>'+fmtVal('tdiff',e.tdiff)+ 
      '</td><td>'+fmtVal('mohs',e.mohs)+'</td><td>'+(e.uses||'-')+'</td></tr>').join('')+'</tbody></table>'; 
  out.querySelectorAll('tr[data-z]').forEach(tr => tr.addEventListener('click', () => {
    const el = ELEMENTS.find(x => x.z === +tr.dataset.z); state.selected = el.z; showDetail(el);
  }));
  attachSort(out);
}

const CELL_PAIRS = [
  ['Daniell cell', 'Cu²⁺ + 2 e⁻ = Cu(s)', 'Zn²⁺ + 2 e⁻ = Zn(s)'],
  ['Alkaline battery', 'MnO₂(s) + 4 H⁺ + 2 e⁻ = Mn²⁺ + 2 H₂O', 'Zn²⁺ + 2 e⁻ = Zn(s)'],
  ['Lead-acid (discharge)', 'α-PbO₂(s) + 4 H⁺ + 2 e⁻ = Pb²⁺ + 2 H₂O', 'Pb²⁺ + 2 e⁻ = Pb(s)'],
  ['Rust forming', 'O₂(g) + 4 H⁺ + 4 e⁻ = 2 H₂O', 'Fe²⁺ + 2 e⁻ = Fe(s)'],
  ['Li metal vs hydrogen', '2 H₂O + 2 e⁻ = H₂(g) + 2 OH⁻', 'Li⁺ + e⁻ = Li(s)'],
  ['Silver chloride electrode', 'AgCl(s) + e⁻ = Ag(s) + Cl⁻', 'Zn²⁺ + 2 e⁻ = Zn(s)']
];

function halfOptions(sel){
  return allHalfReactions().sort((a,b) => b.e-a.e).map((r,i) =>
    '<option value="'+i+'"'+(r.eq===sel?' selected':'')+'>'+r.eq+' ('+r.e.toFixed(3)+' V)</option>').join('');
}

function gcd(a,b){ while(b){ const t = a%b; a = b; b = t; } return a; }

function cellReport(){
  const out = document.getElementById('cellOut');
  const list = allHalfReactions().sort((a,b) => b.e-a.e);
  const ci = list.findIndex(r => r.eq === tools.cellCat);
  const ai = list.findIndex(r => r.eq === tools.cellAn);
  if(ci < 0 || ai < 0){ out.innerHTML = '<div class="warn-note">pick two half-reactions from the list</div>'; return; }
  const cat = list[ci], an = list[ai];
  const E = cat.e - an.e;
  const n = cat.n*an.n/gcd(cat.n, an.n);
  const kc = n/cat.n, ka = n/an.n;
  const terms = s => s.split(' + ').map(t => t.trim()).filter(Boolean);
  const noE = s => terms(s).filter(t => /e\u207b$/.test(t) === false);
  const scale = (arr, k) => arr.map(t => (k > 1 ? k+' '+t : t));
  const lhs = scale(noE(cat.eq.split(' = ')[0]), kc).concat(scale(terms(an.eq.split(' = ')[1]), ka));
  const rhs = scale(terms(cat.eq.split(' = ')[1]), kc).concat(scale(noE(an.eq.split(' = ')[0]), ka));
  const dG = -n*FC*E/1000;                       // kJ/mol
  const logK = n*E/0.05916;                      // at 25 C
  const T = isNum(tools.cellT) && tools.cellT > 0 ? tools.cellT : 298.15;
  const Q = isNum(tools.cellQ) && tools.cellQ > 0 ? tools.cellQ : 1;
  const Eact = E - RGAS*T/(n*FC)*Math.log(Q);   // Nernst equation at the given temperature
  out.innerHTML = '<div class="out">'+
    '<b>E&#176; cell = '+E.toFixed(3)+' V</b> '+ (E > 0 ? '(spontaneous as written)' : '(not spontaneous as written; swap the two halves)') + '<br>'+
    'balanced: '+lhs.join(' + ')+' = '+rhs.join(' + ')+'<br>'+
    'electrons transferred '+n+' - ΔG&#176; = '+dG.toFixed(1)+' kJ/mol - K = '+
    (logK > 6 ? '10^'+logK.toFixed(1) : (logK < -6 ? '10^'+logK.toFixed(1) : Math.pow(10, logK).toFixed(3))) + '<br>'+
    (Q !== 1 ? 'at Q = '+Q+' and '+T.toFixed(1)+' K the Nernst equation gives '+Eact.toFixed(3)+' V ('+(Eact-E).toFixed(3)+' V from standard)<br>' : '')+
    'energy per mole of reaction '+Math.abs(dG).toFixed(1)+' kJ - per gram of the anode metal '+
    (isNum(ELEMENTS.find(e => e.s === an.s).m) ? (Math.abs(dG)/(ELEMENTS.find(e => e.s === an.s).m*ka)).toFixed(1) : '-')+' kJ/g'+
    '</div><div class="hint">Standard conditions: 1 M, 25 C, 1 atm. Real cells sit lower once concentrations, overpotentials and resistance are included. At 25 C each decade of Q shifts the voltage by 59.16/n mV.</div>';
}

function renderTools(){
  const v = document.getElementById('tools-view');
  v.innerHTML = '<h2>Calculators</h2><div class="calc-grid">'+
    '<div class="calc"><h4>Molar mass & composition</h4>'+ 
      '<div class="fields"><input type="text" id="formulaIn" value="'+tools.formula+'">'+ 
      '<input type="number" id="formulaGrams" value="'+tools.grams+'" title="grams of the compound">'+ 
      '<span class="chips"><span class="chip" data-f="Fe2O3">Fe2O3</span><span class="chip" data-f="Ca(OH)2">Ca(OH)2</span>'+ 
      '<span class="chip" data-f="CuSO4.5H2O">CuSO4.5H2O</span><span class="chip" data-f="Al2(SO4)3">Al2(SO4)3</span>'+ 
      '<span class="chip" data-f="C6H12O6">C6H12O6</span></span></div>'+ 
      '<div id="formulaOut"></div><div class="hint">Parentheses, brackets and hydrate dots are understood. wt % is the basis for stoichiometry and yield calculations.</div></div>'+ 
    '<div class="calc"><h4>Making a solution</h4>'+ 
      '<div class="fields"><input type="text" id="solFormula" value="NaCl">'+ 
      '<input type="number" id="solM" value="'+tools.solM+'" title="molarity, mol/L"><span>M</span>'+ 
      '<input type="number" id="solV" value="'+tools.solV+'" title="volume"><span>L</span></div>'+ 
      '<div class="fields">dilution: <input type="number" id="dM1" value="'+tools.dM1+'"> M x '+ 
      '<input type="number" id="dV1" value="'+tools.dV1+'"> L &rarr; '+ 
      '<input type="number" id="dM2" value="'+tools.dM2+'"> M = ? L</div>'+ 
      '<div id="solOut"></div></div>'+ 
    '<div class="calc"><h4>Ideal gas</h4>'+ 
      '<div class="fields"><input type="text" id="gasFormula" value="'+tools.gFormula+'">'+ 
      '<input type="number" id="gasMass" value="'+tools.gMass+'" title="mass in grams"> g at'+ 
      '<input type="number" id="gasT" value="'+tools.gT+'"><select id="gasTUnit"><option>K</option><option>C</option><option>F</option></select>'+ 
      '<input type="number" id="gasP" value="'+tools.gP+'"><select id="gasPUnit"><option>atm</option><option>bar</option><option>kPa</option><option>MPa</option><option>psi</option><option>Pa</option></select></div>'+ 
      '<div id="gasOut"></div></div>'+ 
    '<div class="calc"><h4>Phase state at T and P</h4>'+ 
      '<div class="fields"><select id="phaseEl">'+ELEMENTS.map(e => '<option value="'+e.s+'"'+(e.s===tools.pEl?' selected':'')+'>'+e.s+' '+e.n+'</option>').join('')+'</select>'+ 
      '<input type="number" id="phaseT" value="'+tools.pT+'"><select id="phaseTUnit"><option>K</option><option>C</option><option>F</option></select>'+ 
      '<input type="number" id="phaseP" value="'+tools.pP+'"><select id="phasePUnit"><option>atm</option><option>bar</option><option>kPa</option><option>MPa</option><option>psi</option><option>Pa</option></select></div>'+ 
      '<div id="phaseOut"></div></div>'+
    '<div class="calc"><h4>Heat a chunk of element</h4>'+
      '<div class="fields"><select id="heatEl">'+ELEMENTS.map(e => '<option value="'+e.s+'"'+(e.s===tools.hEl?' selected':'')+'>'+e.s+' '+e.n+'</option>').join('')+'</select>'+
      '<input type="number" id="heatMass" value="'+tools.hMass+'"> g from '+
      '<input type="number" id="heatT1" value="'+tools.hT1+'"><select id="heatT1Unit"><option>K</option><option>C</option><option>F</option></select> to '+
      '<input type="number" id="heatT2" value="'+tools.hT2+'"><select id="heatT2Unit"><option>K</option><option>C</option><option>F</option></select> '+
      'heater <input type="number" id="heatPower" value="'+tools.hPower+'"> W</div>'+
      '<div id="heatOut"></div></div>'+
    '<div class="calc"><h4>Radioactivity and decay</h4>'+
      '<div class="fields"><select id="actIso">'+ISOTOPES.filter(i => i[5] === 'radioactive').map(i => '<option value="'+i[0]+'"'+(i[0]===tools.aIso?' selected':'')+'>'+i[0]+' ('+i[4]+')</option>').join('')+'</select>'+
      '<input type="number" id="actMass" value="'+tools.aMass+'"> g - elapsed time '+
      '<input type="number" id="actTime" value="'+tools.aTime+'"><select id="actTimeUnit"><option value="y">years</option><option value="d">days</option><option value="h">hours</option><option value="min">minutes</option><option value="s">seconds</option></select></div>'+
      '<div id="actOut"></div></div>'+
    '<div class="calc"><h4>pH and buffers</h4>'+
      '<div class="fields"><select id="phSpecies">'+PKA.map(p => '<option value="'+p[0]+'"'+(p[0]===tools.phSpecies?' selected':'')+'>'+p[0]+' '+(p[1]==='strong'?'(strong)':'pKa '+p[2])+'</option>').join('')+'</select>'+
      'acid <input type="number" id="phC" value="'+tools.phC+'"> M '+
      'conjugate base <input type="number" id="phBase" value="'+tools.phBase+'"> M</div>'+
      '<div id="phOut"></div></div>'+
    '<div class="calc"><h4>Cell voltage from two half-reactions</h4>'+
      '<div class="fields"><select id="cellCat" class="halfsel">'+halfOptions(tools.cellCat)+'</select>'+ 
      '<span style="color:var(--muted)">cathode (reduced) / anode (oxidised)</span>'+ 
      '<select id="cellAn" class="halfsel">'+halfOptions(tools.cellAn)+'</select></div>'+
      '<div class="chips">'+CELL_PAIRS.map(p => '<span class="chip" data-cat="'+p[1]+'" data-an="'+p[2]+'">'+p[0]+'</span>').join('')+'</div>'+
      '<div class="fields">temperature <input type="number" id="cellT" value="'+tools.cellT+'"> K, reaction quotient Q <input type="number" id="cellQ" value="'+tools.cellQ+'"> (1 M activities give Q = 1)</div>'+
      '<div id="cellOut"></div></div>'+
    '<div class="calc"><h4>Empirical formula from an analysis</h4>'+
      '<div class="fields"><input type="text" id="pctIn" value="'+tools.pct+'" style="min-width:220px">'+
      '<span class="chips"><span class="chip" data-p="C 40, H 6.7, O 53.3">glucose analysis</span>'+ 
      '<span class="chip" data-p="Ca 40, C 12, O 48">limestone</span></span></div>'+
      '<div id="pctOut"></div></div>'+
    '<div class="calc"><h4>Unit converter</h4>'+
      '<div class="fields"><input type="number" id="unitVal" value="'+tools.uValue+'"><select id="unitFrom">'+Object.keys(UNITS[tools.uGroup].u).map(u => '<option value="'+u+'"'+(u===tools.uFrom?' selected':'')+'>'+u+'</option>').join('')+'</select>'+
      '<select id="unitGroup">'+Object.keys(UNITS).map(g => '<option value="'+g+'"'+(g===tools.uGroup?' selected':'')+'>'+g+'</option>').join('')+'</select></div>'+
      '<div id="unitOut"></div></div>'+
    '<div class="calc"><h4>Constants you keep needing</h4>'+ 
      '<table class="qr-table"><tbody>'+PHYS_CONSTANTS.map(c => '<tr><td class="mono">'+c[0]+'</td><td>'+c[1]+'</td><td>'+c[2]+'</td></tr>').join('')+'</tbody></table></div>'+ 
    '<div class="calc"><h4>Screen elements by requirement</h4>'+ 
      '<div class="fields"><select id="selCat"><option value="">any category</option>'+ 
      Object.keys(CAT_NAMES).map(c => '<option value="'+c+'"'+(tools.sel.cat===c?' selected':'')+'>'+CAT_NAMES[c]+'</option>').join('')+'</select>'+ 
      'MP &ge; <input type="number" id="selMp" value="'+tools.sel.minMp+'"> K '+ 
      'rho &le; <input type="number" id="selRho" value="'+tools.sel.maxRho+'"> g/cm3 '+ 
      'E &ge; <input type="number" id="selYoung" value="'+tools.sel.minYoung+'"> GPa '+ 
      'κ &ge; <input type="number" id="selTc" value="'+tools.sel.minTc+'"> W/m K '+ 
      'sort <select id="selSort"><option value="young">stiffness</option><option value="spec">specific stiffness</option>'+ 
      '<option value="tc">thermal conductivity</option><option value="tdiff">thermal diffusivity</option>'+ 
      '<option value="cond">conductivity</option><option value="mohs">hardness</option><option value="mp">melting point</option>'+ 
      '<option value="fermi">Fermi energy</option></select></div>'+ 
      '<div id="selOut"></div></div>'+ 
    '</div>';
  const on = (id, handler) => document.getElementById(id).addEventListener('input', handler);
  on('formulaIn', e => { tools.formula = e.target.value; formulaReport(); });
  on('formulaGrams', e => { tools.grams = num(e.target.value); formulaReport(); });
  v.querySelectorAll('.chip[data-f]').forEach(c => c.addEventListener('click', () => {
    tools.formula = c.dataset.f; document.getElementById('formulaIn').value = c.dataset.f; formulaReport();
  }));
  on('solFormula', e => { tools.solFormula = e.target.value; solutionReport(); });
  on('solM', e => { tools.solM = num(e.target.value); solutionReport(); });
  on('solV', e => { tools.solV = num(e.target.value); solutionReport(); });
  on('dM1', e => { tools.dM1 = num(e.target.value); solutionReport(); });
  on('dV1', e => { tools.dV1 = num(e.target.value); solutionReport(); });
  on('dM2', e => { tools.dM2 = num(e.target.value); solutionReport(); });
  on('gasFormula', e => { tools.gFormula = e.target.value; gasReport(); });
  on('gasMass', e => { tools.gMass = num(e.target.value); gasReport(); });
  on('gasT', e => { tools.gT = num(e.target.value); gasReport(); });
  document.getElementById('gasTUnit').addEventListener('change', e => { tools.gTUnit = e.target.value; gasReport(); });
  on('gasP', e => { tools.gP = num(e.target.value); gasReport(); });
  document.getElementById('gasPUnit').addEventListener('change', e => { tools.gPUnit = e.target.value; gasReport(); });
  document.getElementById('phaseEl').addEventListener('change', e => { tools.pEl = e.target.value; phaseReport(); });
  on('phaseT', e => { tools.pT = num(e.target.value); phaseReport(); });
  document.getElementById('phaseTUnit').addEventListener('change', e => { tools.pTUnit = e.target.value; phaseReport(); });
  on('phaseP', e => { tools.pP = num(e.target.value); phaseReport(); });
  document.getElementById('phasePUnit').addEventListener('change', e => { tools.pPUnit = e.target.value; phaseReport(); });
  document.getElementById('heatEl').addEventListener('change', e => { tools.hEl = e.target.value; heatReport(); });
  on('heatMass', e => { tools.hMass = num(e.target.value); heatReport(); });
  on('heatT1', e => { tools.hT1 = num(e.target.value); heatReport(); });
  on('heatT2', e => { tools.hT2 = num(e.target.value); heatReport(); });
  on('heatPower', e => { tools.hPower = num(e.target.value); heatReport(); });
  document.getElementById('heatT1Unit').addEventListener('change', e => { tools.hT1Unit = e.target.value; heatReport(); });
  document.getElementById('heatT2Unit').addEventListener('change', e => { tools.hT2Unit = e.target.value; heatReport(); });
  document.getElementById('actIso').addEventListener('change', e => { tools.aIso = e.target.value; activityReport(); });
  on('actMass', e => { tools.aMass = num(e.target.value); activityReport(); });
  on('actTime', e => { tools.aTime = num(e.target.value); activityReport(); });
  document.getElementById('actTimeUnit').addEventListener('change', e => { tools.aTimeUnit = e.target.value; activityReport(); });
  document.getElementById('phSpecies').addEventListener('change', e => { tools.phSpecies = e.target.value; phReport(); });
  on('phC', e => { tools.phC = num(e.target.value); phReport(); });
  on('phBase', e => { tools.phBase = num(e.target.value); phReport(); });
  on('pctIn', e => { tools.pct = e.target.value; percentReport(); });
  on('cellT', e => { tools.cellT = num(e.target.value); cellReport(); });
  on('cellQ', e => { tools.cellQ = num(e.target.value); cellReport(); });
  document.getElementById('cellCat').addEventListener('change', e => {
    const list = allHalfReactions().sort((a,b) => b.e-a.e);
    tools.cellCat = list[+e.target.value].eq; cellReport();
  });
  document.getElementById('cellAn').addEventListener('change', e => {
    const list = allHalfReactions().sort((a,b) => b.e-a.e);
    tools.cellAn = list[+e.target.value].eq; cellReport();
  });
  v.querySelectorAll('.chip[data-cat]').forEach(c => c.addEventListener('click', () => {
    tools.cellCat = c.dataset.cat; tools.cellAn = c.dataset.an;
    document.getElementById('cellCat').innerHTML = halfOptions(tools.cellCat);
    document.getElementById('cellAn').innerHTML = halfOptions(tools.cellAn);    cellReport();
  }));
  v.querySelectorAll('.chip[data-p]').forEach(c => c.addEventListener('click', () => {
    tools.pct = c.dataset.p; document.getElementById('pctIn').value = c.dataset.p; percentReport();
  }));
  on('unitVal', e => { tools.uValue = num(e.target.value); unitReport(); });
  document.getElementById('unitFrom').addEventListener('change', e => { tools.uFrom = e.target.value; unitReport(); });
  document.getElementById('unitGroup').addEventListener('change', e => {
    tools.uGroup = e.target.value;
    document.getElementById('unitFrom').innerHTML = Object.keys(UNITS[tools.uGroup].u).map(u => '<option value="'+u+'">'+u+'</option>').join('');
    tools.uFrom = Object.keys(UNITS[tools.uGroup].u)[0];
    unitReport();
  });
  document.getElementById('selCat').addEventListener('change', e => { tools.sel.cat = e.target.value; selectorReport(); });
  on('selMp', e => { tools.sel.minMp = e.target.value; selectorReport(); });
  on('selRho', e => { tools.sel.maxRho = e.target.value; selectorReport(); });
  on('selYoung', e => { tools.sel.minYoung = e.target.value; selectorReport(); });
  on('selTc', e => { tools.sel.minTc = e.target.value; selectorReport(); });
  document.getElementById('selSort').addEventListener('change', e => { tools.sel.sort = e.target.value; selectorReport(); });
  formulaReport(); solutionReport(); gasReport(); phaseReport(); selectorReport();
  heatReport(); activityReport(); phReport(); percentReport(); unitReport(); cellReport();
}

/* ---------- full data table ---------- */
const DATA_COLS = ['z','s','n','cat','grp','per','blk','m','phase','natural','stable','ec','en','ea','i1','i2','i3','i4','epot','ov','ov_rare',
  'mp','bp','sub','triple_k','crit_k','crit_p','hf','hv','hc','tc','texp','vp25','rho','rho_gas','res','ar','cov','vdw',
  'cs','pearson','lat','young','shear','bulk','poisson','mohs','vickers','brinell','tensile','sound','mag','curie','neel',
  'superconducting','bandgap','spin','half_y','iso_abundance','ppm','prod','gold','supply','recycle','cas','disc',
  'wf','wf_lo','wf_hi','susceptibility',
  've','unpaired','nneu','mu_eff','mu_chi','kalpha','kalpha_a','rion','effus','tdiff','dt','mvol','cp_g','cond','wfk',
  'fermi','plasma','skin1k','rws','edens','spec','accimp','specact','meltfrac','vhc'];

let sortCol = 'z', sortDir = 1;
function renderData(){
  const v = document.getElementById('data-view');
  const rows = ELEMENTS.slice().sort((a,b) => {
    const x = a[sortCol], y = b[sortCol];
    if(x === null || x === undefined) return 1;
    if(y === null || y === undefined) return -1;
    if(typeof x === 'number' && typeof y === 'number') return (x-y)*sortDir;
    return String(x).localeCompare(String(y))*sortDir;
  });
  const head = DATA_COLS.map(c => '<th data-col="'+c+'" class="'+(c===sortCol?'sorted':'')+'">'+c+'</th>').join('');
  const body = rows.map(e => '<tr data-z="'+e.z+'">'+DATA_COLS.map(c => {
    let val = e[c];
    if(val === null || val === undefined) return '<td></td>';
    if(Array.isArray(val)) return '<td>'+val.join(', ')+'</td>';
    if(TEMP_KEYS.includes(c) && state.tempUnit === 'C') return '<td>'+(val-273.15).toFixed(dec(c))+'</td>';
    return '<td>'+val+'</td>';
  }).join('')+'</tr>').join('');
  v.innerHTML = '<h2>All data ('+DATA_COLS.length+' columns)</h2>'+
    '<div class="result-count">Click a header to sort. Rows open the element dossier. Export CSV saves every field.</div>'+
    '<div class="scroll-x"><table class="qr-table sortable" id="dataTable"><thead><tr>'+head+'</tr></thead><tbody>'+body+'</tbody></table></div>';
  v.querySelectorAll('th[data-col]').forEach(th => th.addEventListener('click', () => {
    const c = th.dataset.col;
    if(sortCol === c) sortDir = -sortDir; else { sortCol = c; sortDir = 1; }
    renderData();
  }));
  attachRowLinks(v);
}

function exportCSV(){
  const cols = DATA_COLS.concat(numProps());
  const uniq = [...new Set(cols)];
  const lines = [uniq.join(',')];
  for(const e of ELEMENTS){
    lines.push(uniq.map(c => {
      let v = e[c];
      if(v === null || v === undefined) return '';
      if(Array.isArray(v)) v = v.join('; ');
      v = String(v).replace(/"/g,'""');
      return v.includes(',') ? '"'+v+'"' : v;
    }).join(','));
  }
  const blob = new Blob([lines.join('\n')], {type:'text/csv'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'periodic-table-data.csv';
  a.click();
}

function attachSort(view){
  view.querySelectorAll('table.sortable').forEach(table => {
    const ths = table.querySelectorAll('th');
    ths.forEach((th, idx) => {
      th.style.cursor = 'pointer';
      th.addEventListener('click', () => {
        const rows = [...table.querySelectorAll('tbody tr')];
        const dir = th.dataset.dir === 'asc' ? 'desc' : 'asc';
        th.dataset.dir = dir;
        rows.sort((r1, r2) => {
          const a = r1.children[idx], b = r2.children[idx];
          const na = parseFloat(a.textContent.replace(/[^\d.-]/g,''));
          const nb = parseFloat(b.textContent.replace(/[^\d.-]/g,''));
          if(!isNaN(na) && !isNaN(nb)) return dir === 'asc' ? na-nb : nb-na;
          return dir === 'asc' ? a.textContent.localeCompare(b.textContent) : b.textContent.localeCompare(a.textContent);
        });
        rows.forEach(r => table.querySelector('tbody').appendChild(r));
      });
    });
  });
}
function attachRowLinks(view){
  view.querySelectorAll('[data-z]').forEach(node => node.addEventListener('click', () => {
    const el = ELEMENTS.find(x => x.z === +node.dataset.z);
    if(el){ state.selected = el.z; showDetail(el); }
  }));
}
function zOf(sym){ const e = ELEMENTS.find(x => x.s === sym); return e ? e.z : 0; }

/* ---------- tabs / controls ---------- */
function switchTab(tab){
  state.tab = tab;
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
  ['table','trends','chem','eng','phys','tools','data'].forEach(t => {
    document.getElementById(t+'-view').style.display = (t === tab) ? 'block' : 'none';
  });
  if(tab === 'trends') renderTrends();
  if(tab === 'chem') renderChemistry();
  if(tab === 'eng') renderEngineering();
  if(tab === 'phys') renderPhysics();
  if(tab === 'tools') renderTools();
  if(tab === 'data') renderData();
}

function init(){
  computeDerived();
  buildSelects();
  buildPresets();
  document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => switchTab(t.dataset.tab)));
  document.getElementById('search').addEventListener('input', e => { state.search = e.target.value.trim(); renderTable(); });
  document.getElementById('colorBy').addEventListener('change', e => { state.colorBy = e.target.value; renderTable(); });
  document.getElementById('cellValue').addEventListener('change', e => { state.cellValue = e.target.value; renderTable(); });
  document.getElementById('filter').addEventListener('change', e => { state.filter = e.target.value; renderTable(); });
  document.getElementById('tempUnit').addEventListener('change', e => { state.tempUnit = e.target.value; renderTable(); renderLegend(); });
  document.getElementById('compareBtn').addEventListener('click', toggleCompare);
  document.getElementById('exportBtn').addEventListener('click', exportCSV);
  document.getElementById('resetBtn').addEventListener('click', () => {
    state.search = ''; state.filter = ''; state.colorBy = 'category'; state.cellValue = 'en';
    state.compare = []; state.selected = null;
    document.getElementById('search').value = '';
    document.getElementById('filter').value = '';
    document.getElementById('colorBy').value = 'category';
    document.getElementById('cp').classList.remove('active');
    document.getElementById('compareBtn').classList.remove('on');
    closeDetail();
    renderTable();
  });
  document.addEventListener('keydown', e => {
    if(e.key === 'Escape'){ closeDetail(); document.getElementById('cp').classList.remove('active'); }
    if(e.key === '/' && !e.ctrlKey && !e.metaKey && document.activeElement.tagName !== 'INPUT'){
      e.preventDefault(); document.getElementById('search').focus();
    }
    if(document.getElementById('dp').classList.contains('active')){
      if(e.key === 'ArrowLeft') step(-1);
      if(e.key === 'ArrowRight') step(1);
    }
  });
  renderTable();
}

if(typeof ELEMENTS === 'undefined' || ELEMENTS.length === 0){
  document.getElementById('count').textContent = 'data missing - elements.js not loaded';
} else {
  init();
  console.log('Loaded '+ELEMENTS.length+' elements, '+numProps().length+' numeric properties');
}
