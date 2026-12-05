#!/usr/bin/env python3
import json, os, textwrap

# All 118 elements: (Z, symbol, name, mass, cat, blk, EN, rw, ph, act, I1, MP, BP, rho, covR, elPot, aR, ov, ec, common, uses)
ELEMS = [
(1,"H","Hydrogen",1.008,"nonmetal","s",2.20,20.37,"gas",True,1312,None,None,0.0899,74,None,None,None,None,"1s1","H2O, NH3, CH4","Fuel, ammonia synthesis, refining"),
(2,"He","Helium",4.003,"noble","s",None,50.0,"gas",False,2372,None,None,0.1786,None,None,None,None,"1s2",None,"Cooling, balloons, cryogenics"),
(3,"Li","Lithium",6.941,"alkali","s",1.00,182.0,"solid",True,520,454,1615,0.534,152,-3.04,152,None,"[He] 2s1","LiCl, Li2O, Li-ion batteries","Batteries, ceramics, nuclear"),
(4,"Be","Beryllium",9.012,"alkaline","s",1.57,112.0,"solid",True,900,1560,2742,1.85,112,-1.85,112,None,"[He] 2s2","BeO, BeCl2","Aerospace, X-ray windows, nuclear"),
(5,"B","Boron",10.81,"metalloid","p",2.04,82.0,"solid",False,801,2365,4273,2.34,82,None,None,None,"[He] 2s2 2p1","H3BO3, B2O3, Na2B4O7,"Borax","Glass, detergents, semiconductors"),
(6,"C","Carbon",12.01,"nonmetal","p",2.55,77.0,"solid",False,1087,3823,4098,2.27,77,None,None,None,"[He] 2s2 2p2","CO2, CH4, CaCO3","Steel, life, fuels, graphene"),
(7,"N","Nitrogen",14.01,"nonmetal","p",3.04,78.0,"gas",False,1402,631,774,1.25,75,None,None,None,"[He] 2s2 2p3","NH3, NOx, HNO3","Fertilizer, explosives, ammonia"),
(8,"O","Oxygen",16.00,"nonmetal","p",3.44,88.0,"gas",False,1314,548,902,1.43,73,None,None,None,"[He] 2s2 2p4","H2O, SiO2, Fe2O3","Combustion, respiration, steel"),
(9,"F","Fluorine",19.00,"nonmetal","p",3.98,66.0,"gas",False,1681,537,851,1.50,72,None,None,None,"[He] 2s2 2p5","HF, SF6, Teflon","U enrichment, refrigerants, polymers"),
(10,"Ne","Neon",20.18,"noble","p",None,71.0,"gas",False,2081,None,None,0.90,None,None,None,None,"[He] 2s2 2p6",None,"Neon lights, lasers, cryogenics"),
(11,"Na","Sodium",23.00,"alkali","s",0.93,166.0,"solid",True,496,371,1660,0.97,166,-2.71,190,None,"[Ne] 3s1","NaCl, NaOH, Na2CO3","Soap, glass, salt, sodium-cooled reactors"),
(12,"Mg","Magnesium",24.31,"alkaline","s",1.31,130.0,"solid",True,738,924,1363,1.74,141,-2.38,160,None,"[Ne] 3s2","MgO, MgCl2","Alloys, pyrotechnics, biology"),
(13,"Al","Aluminum",26.98,"post-transition","p",1.61,118.0,"solid",False,578,933,2743,2.70,118,-1.66,143,None,"[Ne] 3s2 3p1","Al2O3, AlCl3","Aerospace, cans, construction"),
(14,"Si","Silicon",28.09,"metalloid","p",1.90,84.0,"solid",False,787,1687,2833,2.33,111,None,None,None,"[Ne] 3s2 3p2","SiO2, SiC, SiCl4","Semiconductors, glass, solar cells"),
(15,"P","Phosphorus",30.97,"nonmetal","p",2.19,75.0,"solid",False,1012,317,553,1.82,106,None,None,None,"[Ne] 3s2 3p3","H3PO4, P4O10","Fertilizer, DNA, ATP"),
(16,"S","Sulfur",32.06,"nonmetal","p",2.58,81.0,"solid",False,1000,1357,718,2.07,104,-0.48,102,None,"[Ne] 3s2 3p4","H2SO4, SO2, FeS2","Sulfuric acid, rubber vulcanization"),
(17,"Cl","Chlorine",35.45,"nonmetal","p",3.16,67.0,"gas",False,1251,172,239,3.20,99,-1.36,99,None,"[Ne] 3s2 3p5","HCl, NaCl, NaOCl","Water treatment, PVC, bleach"),
(18,"Ar","Argon",39.95,"noble","p",None,74.0,"gas",False,1521,None,None,1.78,None,None,None,None,"[Ne] 3s2 3p6",None,"Welding, lighting, inert atmosphere"),
(19,"K","Potassium",39.10,"alkali","s",0.82,160.0,"solid",True,419,336,1643,0.86,171,-2.93,220,None,"[Ar] 4s1","KCl, K2CO3, KOH","Fertilizer, soap, biology"),
(20,"Ca","Calcium",40.08,"alkaline","s",1.00,120.0,"solid",True,590,1115,1757,1.55,131,-2.87,174,None,"[Ar] 4s2","CaCO3, CaO, CaSO4","Cement, steel, bones, water softening"),
]
print('Chunk A:', len(ELEMS))
with open('/Users/mymac/tt/periodic_data_a.json','w') as f:
    json.dump(ELEMS, f)
