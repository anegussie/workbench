#!/usr/bin/env python3
import json, sys, os

ELEMENTS = []

# Categories with colors and positions
CAT_COLORS = {
    'alkali': '#57cbff',
    'alkaline': '#89cff0',
    'transition': '#7aaf4e',
    'post-transition': '#6bae6d',
    'metalloid': '#b2b892',
    'nonmetal': '#ff8c6e',
    'halogen': '#ffd45c',
    'noble': '#d183e0',
    'lanthanide': '#e888d8',
    'actinide': '#d486c4',
    'superheavy': '#b872a8'
}

def E(z, sym, name, mass, cat, blk, en, rw, ph, act, I1, mp, bp, rho, cov, ep, ar, ov, ec, uses):
    return dict(z=z, s=sym, n=name, m=mass, cat=cat, blk=blk, en=en, rw=rw, ph=ph, active=act, ion1=I1, mp=mp, bp=bp, rho=rho, cov=cov, epot=ep, ar=ar, ov=ov, ec=ec, uses=uses)

ELEMENTS.append(E(1,'H','Hydrogen',1.008,'nonmetal','s',2.20,20.37,'gas',True,1312,None,None,0.0899,74,None,None,None,'1s1','Fuel, ammonia synthesis'))
ELEMENTS.append(E(2,'He','Helium',4.003,'noble','s',None,50.0,'gas',False,2372,None,None,0.1786,None,None,None,None,'1s2','Cooling, balloons'))
ELEMENTS.append(E(3,'Li','Lithium',6.941,'alkali','s',1.00,182.0,'solid',True,520,454,1615,0.534,152,-3.04,152,'[He] 2s1','Batteries, ceramics'))
ELEMENTS.append(E(4,'Be','Beryllium',9.012,'alkaline','s',1.57,112.0,'solid',True,900,1560,2742,1.85,112,-1.85,112,'[He] 2s2','Aerospace, X-ray'))
ELEMENTS.append(E(5,'B','Boron',10.81,'metalloid','p',2.04,82.0,'solid',False,801,2365,4273,2.34,82,None,None,'[He] 2s2 2p1','Glass, detergents'))
ELEMENTS.append(E(6,'C','Carbon',12.01,'nonmetal','p',2.55,77.0,'solid',False,1087,3823,4098,2.27,77,None,None,'[He] 2s2 2p2','Steel, life, fuels'))
ELEMENTS.append(E(7,'N','Nitrogen',14.01,'nonmetal','p',3.04,78.0,'gas',False,1402,631,774,1.25,75,None,None,'[He] 2s2 2p3','Fertilizer, ammonia'))
ELEMENTS.append(E(8,'O','Oxygen',16.00,'nonmetal','p',3.44,88.0,'gas',False,1314,548,902,1.43,73,None,None,'[He] 2s2 2p4','Combustion, respiration'))
ELEMENTS.append(E(9,'F','Fluorine',19.00,'nonmetal','p',3.98,66.0,'gas',False,1681,537,851,1.50,72,None,None,'[He] 2s2 2p5','U enrichment, Teflon'))
ELEMENTS.append(E(10,'Ne','Neon',20.18,'noble','p',None,71.0,'gas',False,2081,None,None,0.90,None,None,None,'[He] 2s2 2p6','Neon lights'))
ELEMENTS.append(E(11,'Na','Sodium',23.00,'alkali','s',0.93,166.0,'solid',True,496,371,1660,0.97,166,-2.71,190,'[Ne] 3s1','Soap, glass'))
ELEMENTS.append(E(12,'Mg','Magnesium',24.31,'alkaline','s',1.31,130.0,'solid',True,738,924,1363,1.74,141,-2.38,160,'[Ne] 3s2','Alloys, pyrotechnics'))
ELEMENTS.append(E(13,'Al','Aluminum',26.98,'post-transition','p',1.61,118.0,'solid',False,578,933,2743,2.70,118,-1.66,143,'[Ne] 3s2 3p1','Aerospace, cans'))
ELEMENTS.append(E(14,'Si','Silicon',28.09,'metalloid','p',1.90,84.0,'solid',False,787,1687,2833,2.33,111,None,None,'[Ne] 3s2 3p2','Semiconductors, glass'))
ELEMENTS.append(E(15,'P','Phosphorus',30.97,'nonmetal','p',2.19,75.0,'solid',False,1012,317,553,1.82,106,None,None,'[Ne] 3s2 3p3','Fertilizer, DNA'))
ELEMENTS.append(E(16,'S','Sulfur',32.06,'nonmetal','p',2.58,81.0,'solid',False,1000,1357,718,2.07,104,-0.48,102,'[Ne] 3s2 3p4','Sulfuric acid, rubber'))
ELEMENTS.append(E(17,'Cl','Chlorine',35.45,'nonmetal','p',3.16,67.0,'gas',False,1251,172,239,3.20,99,-1.36,99,'[Ne] 3s2 3p5','Water treatment, PVC'))
ELEMENTS.append(E(18,'Ar','Argon',39.95,'noble','p',None,74.0,'gas',False,1521,None,None,1.78,None,None,None,'[Ne] 3s2 3p6','Welding, lighting'))
ELEMENTS.append(E(19,'K','Potassium',39.10,'alkali','s',0.82,160.0,'solid',True,419,336,1643,0.86,171,-2.93,220,'[Ar] 4s1','Fertilizer, soap'))
ELEMENTS.append(E(20,'Ca','Calcium',40.08,'alkaline','s',1.00,120.0,'solid',True,590,1115,1757,1.55,131,-2.87,174,'[Ar] 4s2','Cement, steel'))

print('Elements so far:', len(ELEMENTS))
print('Script skeleton created successfully')
