#!/usr/bin/env python3
import json
ELEMS = []

def E(z,s,n,m,cat,blk,en,rw,ph,act,I1,mp,bp,rho,cov,ep,ar,ov,ec,uses=''):
    ELEMS.append(dict(z=z,s=s,n=n,m=m,cat=cat,blk=blk,en=en,rw=rw,ph=ph,active=act,ion1=I1,mp=mp,bp=bp,rho=rho,cov=cov,epot=ep,ar=ar,ov=ov if isinstance(ov,list) else ([ov] if ov is not None else []),ec=ec,uses=uses))

E(1,'H','Hydrogen',1.008,'nonmetal','s',2.2,20.37,'gas',True,1312,None,None,0.0899,74,None,None,None,'1s1','Fuel, ammonia')
E(2,'He','Helium',4.003,'noble','s',None,50.0,'gas',False,2372,None,None,0.1786,None,None,None,None,'1s2','Cooling')
E(3,'Li','Lithium',6.941,'alkali','s',1.0,182.0,'solid',True,520,454,1615,0.534,152,-3.04,152,[1],'[He] 2s1','Batteries')
E(4,'Be','Beryllium',9.012,'alkaline','s',1.57,112.0,'solid',True,900,1560,2742,1.85,112,-1.85,112,[2],'[He] 2s2','Aerospace')
E(5,'B','Boron',10.81,'metalloid','p',2.04,82.0,'solid',False,801,2365,4273,2.34,82,None,None,None,'[He] 2s2 2p1','Glass')
E(6,'C','Carbon',12.01,'nonmetal','p',2.55,77.0,'solid',False,1087,3823,4098,2.27,77,None,None,None,'[He] 2s2 2p2','Steel')
E(7,'N','Nitrogen',14.01,'nonmetal','p',3.04,78.0,'gas',False,1402,631,774,1.25,75,None,None,None,'[He] 2s2 2p3','Fertilizer')
E(8,'O','Oxygen',16.00,'nonmetal','p',3.44,88.0,'gas',False,1314,548,902,1.43,73,None,None,None,'[He] 2s2 2p4','Combustion')
E(9,'F','Fluorine',19.00,'nonmetal','p',3.98,66.0,'gas',False,1681,537,851,1.50,72,None,None,None,'[He] 2s2 2p5','U enrichment')
E(10,'Ne','Neon',20.18,'noble','p',None,71.0,'gas',False,2081,None,None,0.90,None,None,None,None,'[He] 2s2 2p6','Lights')
E(11,'Na','Sodium',23.00,'alkali','s',0.93,166.0,'solid',True,496,371,1660,0.97,166,-2.71,190,[1],'[Ne] 3s1','Soap')
E(12,'Mg','Magnesium',24.31,'alkaline','s',1.31,130.0,'solid',True,738,924,1363,1.74,141,-2.38,160,[2],'[Ne] 3s2','Alloys')
E(13,'Al','Aluminum',26.98,'post-transition','p',1.61,118.0,'solid',False,578,933,2743,2.70,118,-1.66,143,[3],'[Ne] 3s2 3p1','Aerospace')
E(14,'Si','Silicon',28.09,'metalloid','p',1.90,84.0,'solid',False,787,1687,2833,2.33,111,None,None,None,'[Ne] 3s2 3p2','Semiconductors')
E(15,'P','Phosphorus',30.97,'nonmetal','p',2.19,75.0,'solid',False,1012,317,553,1.82,106,None,None,None,'[Ne] 3s2 3p3','DNA')
E(16,'S','Sulfur',32.06,'nonmetal','p',2.58,81.0,'solid',False,1000,1357,718,2.07,104,-0.48,102,[6],'[Ne] 3s2 3p4','Acid')
E(17,'Cl','Chlorine',35.45,'nonmetal','p',3.16,67.0,'gas',False,1251,172,239,3.20,99,-1.36,99,[1],'[Ne] 3s2 3p5','Water treatment')
E(18,'Ar','Argon',39.95,'noble','p',None,74.0,'gas',False,1521,None,None,1.78,None,None,None,None,'[Ne] 3s2 3p6','Welding')
E(19,'K','Potassium',39.10,'alkali','s',0.82,160.0,'solid',True,419,336,1643,0.86,171,-2.93,220,[1],'[Ar] 4s1','Fertilizer')
E(20,'Ca','Calcium',40.08,'alkaline','s',1.00,120.0,'solid',True,590,1115,1757,1.55,131,-2.87,174,[2],'[Ar] 4s2','Cement')
# Transition metals 21-36
E(21,'Sc','Scandium',44.96,'transition','d',1.36,144.0,'solid',False,633,1814,3109,2.97,None,None,None,[3],'[Ar] 3d1 4s2','Alloys')
E(22,'Ti','Titanium',47.87,'transition','d',1.54,120.0,'solid',False,659,1941,3560,4.51,None,None,None,[4],'[Ar] 3d2 4s2','Aerospace')
E(23,'V','Vanadium',50.94,'transition','d',1.63,134.0,'solid',False,650,2183,3817,6.11,None,None,None,[5],'[Ar] 3d3 4s2','Steel alloys')
E(24,'Cr','Chromium',52.00,'transition','d',1.66,123.0,'solid',False,653,2180,2944,7.15,None,None,None,[6],'[Ar] 3d5 4s1','Stainless steel')
E(25,'Mn','Manganese',54.94,'transition','d',1.55,130.0,'solid',False,717,1519,2334,7.44,None,None,None,[7],'[Ar] 3d5 4s2','Steel')
E(26,'Fe','Iron',55.85,'transition','d',1.83,124.0,'solid',True,762,1811,3134,7.87,None,-0.44,126,[3],'[Ar] 3d6 4s2','Steel')
E(27,'Co','Cobalt',58.93,'transition','d',1.88,118.0,'solid',False,760,1768,3200,8.90,None,None,None,[3],'[Ar] 3d7 4s2','Batteries')
E(28,'Ni','Nickel',58.69,'transition','d',1.91,124.0,'solid',False,737,1728,3186,8.90,None,-0.25,124,[2],'[Ar] 3d8 4s2','Stainless steel')
E(29,'Cu','Copper',63.55,'transition','d',1.90,128.0,'solid',False,746,1358,2835,8.96,None,0.34,128,[2],'[Ar] 3d10 4s1','Wiring')
E(30,'Zn','Zinc',65.38,'transition','d',1.65,133.0,'solid',False,906,693,1185,7.13,None,-0.76,122,[2],'[Ar] 3d10 4s2','Galvanizing')
E(31,'Ga','Gallium',69.72,'post-transition','p',1.81,133.0,'solid',False,599,303,2673,5.90,None,None,None,[3],'[Ar] 3d10 4s2 4p1','Semiconductors')
E(32,'Ge','Germanium',72.63,'metalloid','p',2.01,123.0,'solid',False,762,1211,2833,5.32,None,None,None,[4],'[Ar] 3d10 4s2 4p2','Fiber optics')
E(33,'As','Arsenic',74.92,'metalloid','p',2.18,114.0,'solid',False,947,817,887,5.78,None,None,None,[5],'[Ar] 3d10 4s2 4p3','Semiconductors')
E(34,'Se','Selenium',78.97,'nonmetal','p',2.55,116.0,'solid',False,941,494,958,4.81,None,None,None,[6],'[Ar] 3d10 4s2 4p4','Glass')
E(35,'Br','Bromine',79.90,'nonmetal','p',2.96,94.0,'liquid',False,1140,266,332,3.10,None,-1.09,114,[1],'[Ar] 3d10 4s2 4p5','Flame retardants')
E(36,'Kr','Krypton',83.80,'noble','p',None,106.0,'gas',False,1351,None,None,3.00,None,None,None,None,'[Ar] 3d10 4s2 4p6','Lighting')
# Period 5
E(37,'Rb','Rubidium',85.47,'alkali','s',0.82,149.0,'solid',True,418,313,961,1.53,None,-2.93,248,[1],'[Kr] 5s1','Atomic clocks')
E(38,'Sr','Strontium',87.62,'alkaline','s',1.00,125.0,'solid',True,550,1050,1655,2.64,None,-2.89,219,[2],'[Kr] 5s2','Fireworks')
E(39,'Y','Yttrium',88.91,'transition','d',1.22,145.0,'solid',False,600,1799,4002,4.47,None,None,None,[3],'[Kr] 4d1 5s2','Superconductors')
E(40,'Zr','Zirconium',91.22,'transition','d',1.33,141.0,'solid',False,640,2128,4657,6.50,None,None,None,[4],'[Kr] 4d2 5s2','Nuclear reactors')
E(41,'Nb','Niobium',92.91,'transition','d',1.60,138.0,'solid',False,652,2750,5009,8.57,None,None,None,[5],'[Kr] 4d4 5s1','Steel alloys')
E(42,'Mo','Molybdenum',95.95,'transition','d',2.16,137.0,'solid',False,684,2896,4916,10.22,None,None,None,[6],'[Kr] 4d5 5s1','Steel')
E(43,'Tc','Technetium',98,'transition','d',1.90,135.0,'solid',False,543,2430,4538,11.41,None,None,None,[7],'[Kr] 4d5 5s2','Medical imaging')
E(44,'Ru','Ruthenium',101.07,'transition','d',2.28,136.0,'solid',False,680,2607,4464,12.41,None,None,None,[8],'[Kr] 4d7 5s1','Catalysis')
E(45,'Rh','Rhodium',102.91,'transition','d',2.28,143.0,'solid',False,720,2237,4005,12.41,None,None,None,[6],'[Kr] 4d8 5s1','Catalytic converters')
E(46,'Pd','Palladium',106.42,'transition','d',2.20,149.0,'solid',False,804,1828,3997,12.02,None,None,None,[4],'[Kr] 4d10','Catalysis, H2 uptake')
E(47,'Ag','Silver',107.87,'transition','d',1.93,149.0,'solid',False,731,1235,2466,10.49,None,0.80,149,[2],'[Kr] 4d10 5s1','Electronics')
E(48,'Cd','Cadmium',112.41,'transition','d',1.69,144.0,'solid',False,868,594,1040,8.65,None,-0.40,144,[2],'[Kr] 4d10 5s2','Batteries')
E(49,'In','Indium',114.82,'post-transition','p',1.78,143.0,'solid',False,558,429,2072,7.31,None,None,None,[3],'[Kr] 4d10 5s2 5p1','Touch screens')
E(50,'Sn','Tin',118.71,'post-transition','p',1.96,141.0,'solid',False,709,505,2596,7.27,None,-0.14,141,[4],'[Kr] 4d10 5s2 5p2','Solder')
E(51,'Sb','Antimony',121.76,'metalloid','p',2.05,133.0,'solid',False,786,904,1860,6.69,None,None,None,[5],'[Kr] 4d10 5s2 5p3','Flame retardants')
E(52,'Te','Tellurium',127.6,'metalloid','p',2.10,136.0,'solid',False,868,723,1000,6.24,None,None,None,[6],'[Kr] 4d10 5s2 5p4','Solar panels')
E(53,'I','Iodine',126.9,'nonmetal','p',2.66,98.5,'solid',False,1008,387,457,4.95,None,-0.54,133,[1],'[Kr] 4d10 5s2 5p5','Antiseptic')
E(54,'Xe','Xenon',131.29,'noble','p',None,106.0,'gas',False,1170,None,None,3.50,None,None,None,None,'[Kr] 4d10 5s2 5p6','Lighting')
# Period 6 main (55-86)
E(55,'Cs','Cesium',132.91,'alkali','s',0.79,145.0,'solid',True,376,303,1643,1.87,None,-2.92,267,[1],'[Xe] 6s1','Atomic clocks')
E(56,'Ba','Barium',137.33,'alkaline','s',1.00,130.0,'solid',True,503,1000,2167,3.59,None,-2.91,253,[2],'[Xe] 6s2','Drilling fluids')
E(57,'La','Lanthanum',138.91,'transition','d',1.10,147.0,'solid',False,548,1193,3758,6.54,None,None,None,[3],'[Xe] 5d1 6s2','Optics')
E(58,'Ce','Cerium',140.12,'lanthanide','f',1.10,147.0,'solid',False,534,1068,3716,6.63,None,None,None,[4],'[Xe] 4f1 5d1 6s2','Auto catalysts')
E(59,'Pr','Praseodymium',140.91,'lanthanide','f',1.13,147.0,'solid',False,527,1204,3527,6.73,None,None,None,[3],'[Xe] 4f3 6s2','Magnets')
E(60,'Nd','Neodymium',144.24,'lanthanide','f',1.14,147.0,'solid',False,533,1291,3338,7.00,None,None,None,[3],'[Xe] 4f4 6s2','Magnets')
E(61,'Pm','Promethium',145,'lanthanide','f',1.15,147.0,'solid',False,554,1315,3000,4.51,None,None,None,[3],'[Xe] 4f5 6s2','Nuclear batteries')
E(62,'Sm','Samarium',150.36,'lanthanide','f',1.17,147.0,'solid',False,545,1345,2067,7.52,None,None,None,[3],'[Xe] 4f6 6s2','Magnets')
E(63,'Eu','Europium',151.96,'lanthanide','f',1.21,147.0,'solid',False,561,1095,1870,5.24,None,None,None,[3],'[Xe] 4f7 6s2','Phosphors')
E(64,'Gd','Gadolinium',157.25,'lanthanide','f',1.20,147.0,'solid',False,616,1586,3563,7.89,None,-2.28,212,[3],'[Xe] 4f8 6s2','MRI')
E(65,'Tb','Terbium',158.93,'lanthanide','f',1.22,147.0,'solid',False,536,1629,3493,8.22,None,None,None,[4],'[Xe] 4f9 6s2','Green phosphors')
E(66,'Dy','Dysprosium',162.50,'lanthanide','f',1.22,147.0,'solid',False,573,1685,2861,8.55,None,None,None,[3],'[Xe] 4f10 6s2','Nuclear rods')
E(67,'Ho','Holmium',164.93,'lanthanide','f',1.23,147.0,'solid',False,581,1773,3102,8.79,None,None,None,[3],'[Xe] 4f11 6s2','Lasers')
E(68,'Er','Erbium',167.26,'lanthanide','f',1.24,147.0,'solid',False,581,1802,3141,9.06,None,None,None,[3],'[Xe] 4f12 6s2','Fiber amps')
E(69,'Tm','Thulium',168.93,'lanthanide','f',1.25,147.0,'solid',False,597,1812,2228,9.32,None,None,None,[3],'[Xe] 4f13 6s2','X-rays')
E(70,'Yb','Ytterbium',173.05,'lanthanide','f',1.10,147.0,'solid',False,603,1097,1404,6.90,None,None,None,[3],'[Xe] 4f14 6s2','Atomic beams')
E(71,'Lu','Lutetium',174.97,'lanthanide','f',1.10,147.0,'solid',False,524,1925,3670,9.84,None,None,None,[3],'[Xe] 4f14 6d1 7s2','PET detectors')
E(72,'Hf','Hafnium',178.49,'transition','d',1.30,141.0,'solid',False,699,2504,4876,13.31,None,None,None,[4],'[Xe] 4f14 5d2 6s2','Nuclear rods')
E(73,'Ta','Tantalum',180.95,'transition','d',1.63,138.0,'solid',False,711,3291,5738,16.65,None,None,None,[5],'[Xe] 4f14 5d1 6s2','Capacitors')
E(74,'W','Tungsten',183.84,'transition','d',2.36,139.0,'solid',False,770,3695,5846,19.25,None,None,None,[6],'[Xe] 4f14 5d4 6s2','Filament')
E(75,'Re','Rhenium',186.21,'transition','d',1.90,137.0,'solid',False,719,3459,5858,21.02,None,None,None,[7],'[Xe] 4f14 5d5 6s2','Jet engines')
E(76,'Os','Osmium',190.23,'transition','d',2.20,136.0,'solid',False,754,3303,5290,22.59,None,None,None,[8],'[Xe] 4f14 5d6 6s2','Tips')
E(77,'Ir','Iridium',192.22,'transition','d',2.20,136.0,'solid',False,760,2740,4700,22.56,None,None,None,[4],'[Xe] 4f14 5d7 6s2','Spark plugs')
E(78,'Pt','Platinum',195.08,'transition','d',2.28,137.0,'solid',False,870,2042,4024,21.45,None,0.76,137,[4],'[Xe] 4f14 5d9 6s1','Catalytic converters')
E(79,'Au','Gold',196.97,'transition','d',2.41,136.0,'solid',False,890,1337,3129,19.30,None,1.69,136,[3],'[Xe] 4f14 5d10 6s1','Jewelry')
E(80,'Hg','Mercury',200.59,'transition','d',2.00,149.0,'liquid',False,1007,234,630,13.53,None,0.85,149,[2],'[Xe] 4f14 5d10 6s2','Thermometers')
E(81,'Tl','Thallium',204.38,'post-transition','p',1.62,146.0,'solid',False,589,752,1746,11.85,None,-0.34,170,[3],'[Xe] 4f14 5d10 6s2 6p1','Radiation detectors')
E(82,'Pb','Lead',207.2,'post-transition','p',2.33,144.0,'solid',False,716,601,2022,11.34,None,-0.13,175,[4],'[Xe] 4f14 5d10 6s2 6p2','Batteries')
E(83,'Bi','Bismuth',208.98,'post-transition','p',2.02,143.0,'solid',False,603,545,1837,9.73,None,0.32,170,[5],'[Xe] 4f14 5d10 6s2 6p3','Pharmaceuticals')
E(84,'Po','Polonium',209,'metalloid','p',2.00,148.0,'solid',False,577,527,1235,9.23,None,None,None,[4],'[Xe] 4f14 5d10 6s2 6p4','Neutron sources')
E(85,'At','Astatine',210,'nonmetal','p',2.80,140.0,'solid',False,926,577,610,5.00,None,None,None,[1],'[Xe] 4f14 5d10 6s2 6p5','Cancer therapy')
E(86,'Rn','Radon',222,'noble','p',None,140.0,'gas',False,1037,None,None,5.50,None,None,None,None,'[Xe] 4f14 5d10 6s2 6p6','Radiotherapy')
# Period 7 main
E(87,'Fr','Francium',223,'alkali','s',0.67,140.0,'solid',True,380,300,1437,1.87,None,-2.90,None,[1],'[Rn] 7s1','Research')
E(88,'Ra','Radium',226,'alkaline','s',0.89,148.0,'solid',True,538,1123,2010,5.50,None,-2.91,240,[2],'[Rn] 7s2','Radiotherapy')
E(89,'Ac','Actinium',227,'actinide','f',1.10,147.0,'solid',False,515,1323,3456,10.07,None,-2.11,215,[3],'[Rn] 6d1 7s2','Neutron sources')
E(90,'Th','Thorium',232.04,'actinide','f',1.30,147.0,'solid',False,587,2115,3680,11.72,None,-1.09,213,[4],'[Rn] 6d2 7s2','Nuclear fuel')
E(91,'Pa','Protactinium',231.04,'actinide','f',1.50,143.0,'solid',False,568,1435,4300,15.37,None,-1.18,211,[5],'[Rn] 5f2 6d1 7s2','Research')
E(92,'U','Uranium',238.03,'actinide','f',1.38,143.0,'solid',False,638,1408,4404,18.95,None,-0.84,210,[6],'[Rn] 5f3 6d1 7s2','Nuclear reactors')
E(93,'Np','Neptunium',237,'actinide','f',1.36,143.0,'solid',False,644,1173,4447,20.45,None,-1.20,207,[7],'[Rn] 5f4 6d1 7s2','Research')
E(94,'Pu','Plutonium',244,'actinide','f',1.28,143.0,'solid',False,605,1135,3600,19.84,None,-0.93,207,[4],'[Rn] 5f6 7s2','Nuclear weapons')
E(95,'Am','Americium',243,'actinide','f',1.20,143.0,'solid',False,601,1176,2760,12.02,None,-2.07,206,[3],'[Rn] 5f7 7s2','Smoke detectors')
E(96,'Cm','Curium',247,'actinide','f',1.27,142.0,'solid',False,646,1613,3413,13.51,None,-2.17,205,[4],'[Rn] 5f7 6d1 7s2','RTG power')
E(97,'Bk','Berkelium',247,'actinide','f',1.30,143.0,'solid',False,626,1259,2900,14.77,None,-1.60,205,[4],'[Rn] 5f9 7s2','Research')
E(98,'Cf','Californium',251,'actinide','f',1.33,143.0,'solid',False,631,1173,2100,15.10,None,None,None,[2],'[Rn] 5f10 7s2','Neutron source')
E(99,'Es','Einsteinium',252,'actinide','f',1.33,143.0,'solid',False,661,1113,1300,9.84,None,None,None,[3],'[Rn] 5f11 7s2','Research')
E(100,'Fm','Fermium',257,'actinide','f',1.40,143.0,'solid',False,1800,None,None,None,None,None,None,[3],'[Rn] 5f12 7s2','Research')
E(101,'Md','Mendelevium',258,'actinide','f',1.40,143.0,'solid',False,1100,None,None,None,None,None,None,[3],'[Rn] 5f13 7s2','Research')
E(102,'No','Nobelium',259,'actinide','f',1.35,143.0,'solid',False,834,1100,None,None,None,None,None,[2],'[Rn] 5f14 7s2','Research')
E(103,'Lr','Lawrencium',266,'actinide','f',1.20,143.0,'solid',False,1900,None,None,None,None,None,None,[3],'[Rn] 5f14 7s2 7p1','Research')
E(104,'Rf','Rutherfordium',267,'transition','d',None,None,'solid',False,None,None,None,None,None,None,None,[],'[Rn] 5f14 6d2 7s2','Research')
E(105,'Db','Dubnium',268,'transition','d',None,None,'solid',False,None,None,None,None,None,None,None,[],'[Rn] 5f14 6d3 7s2','Research')
E(106,'Sg','Seaborgium',269,'transition','d',None,None,'solid',False,None,None,None,None,None,None,None,[],'[Rn] 5f14 6d4 7s2','Research')
E(107,'Bh','Bohrium',270,'transition','d',None,None,'solid',False,None,None,None,None,None,None,None,[],'[Rn] 5f14 6d5 7s2','Research')
E(108,'Hs','Hassium',277,'transition','d',None,None,'solid',False,None,None,None,None,None,None,None,[],'[Rn] 5f14 6d6 7s2','Research')
E(109,'Mt','Meitnerium',278,'transition','d',None,None,'solid',False,None,None,None,None,None,None,None,[],'[Rn] 5f14 6d7 7s2','Research')
E(110,'Ds','Darmstadtium',281,'transition','d',None,None,'solid',False,None,None,None,None,None,None,None,[],'[Rn] 5f14 6d8 7s2','Research')
E(111,'Rg','Roentgenium',282,'transition','d',None,None,'solid',False,None,None,None,None,None,None,None,[],'[Rn] 5f14 6d9 7s2','Research')
E(112,'Cn','Copernicium',285,'transition','d',None,None,'solid',False,None,None,None,None,None,None,None,[],'[Rn] 5f14 6d10 7s2','Research')
E(113,'Nh','Nihonium',286,'post-transition','p',None,None,'solid',False,None,None,None,None,None,None,None,[],'[Rn] 5f14 6d10 7s2 7p1','Research')
E(114,'Fl','Flerovium',289,'post-transition','p',None,None,'solid',False,None,None,None,None,None,None,None,[],'[Rn] 5f14 6d10 7s2 7p2','Research')
E(115,'Mc','Moscovium',290,'post-transition','p',None,None,'solid',False,None,None,None,None,None,None,None,[],'[Rn] 5f14 6d10 7s2 7p3','Research')
E(116,'Lv','Livermorium',293,'post-transition','p',None,None,'solid',False,None,None,None,None,None,None,None,[],'[Rn] 5f14 6d10 7s2 7p4','Research')
E(117,'Ts','Tennessine',294,'halogen','p',None,None,'solid',False,None,None,None,None,None,None,None,[],'[Rn] 5f14 6d10 7s2 7p5','Research')
E(118,'Og','Oganesson',294,'noble','p',None,None,'solid',False,None,None,None,None,None,None,None,[],'[Rn] 5f14 6d10 7s2 7p6','Research')
# Position map
# --- Derived, well-established facts (fixes the mis-populated `active` flag) ---
NATURAL = set(range(1, 95))          # H (1) through Pu (94) occur naturally
STABLE = {z for z in range(1, 119) if z <= 83 and z not in (43, 61)}  # no stable isotope otherwise
for e in ELEMS:
    e['natural'] = e['z'] in NATURAL
    e['stable'] = e['z'] in STABLE
    if 57 <= e['z'] <= 71:
        e['cat'] = 'lanthanide'
        e['blk'] = 'f'
    if 89 <= e['z'] <= 103:
        e['cat'] = 'actinide'
        e['blk'] = 'f'

POS = {
1:(1,1),2:(1,18),3:(2,1),4:(2,2),5:(2,13),6:(2,14),7:(2,15),8:(2,16),9:(2,17),10:(2,18),
11:(3,1),12:(3,2),13:(3,13),14:(3,14),15:(3,15),16:(3,16),17:(3,17),18:(3,18),
19:(4,1),20:(4,2),21:(4,3),22:(4,4),23:(4,5),24:(4,6),25:(4,7),26:(4,8),27:(4,9),
28:(4,10),29:(4,11),30:(4,12),31:(4,13),32:(4,14),33:(4,15),34:(4,16),35:(4,17),36:(4,18),
37:(5,1),38:(5,2),39:(5,3),40:(5,4),41:(5,5),42:(5,6),43:(5,7),44:(5,8),45:(5,9),
46:(5,10),47:(5,11),48:(5,12),49:(5,13),50:(5,14),51:(5,15),52:(5,16),53:(5,17),54:(5,18),
55:(6,1),56:(6,2),72:(6,4),73:(6,5),74:(6,6),75:(6,7),76:(6,8),77:(6,9),78:(6,10),
79:(6,11),80:(6,12),81:(6,13),82:(6,14),83:(6,15),84:(6,16),85:(6,17),86:(6,18),
87:(7,1),88:(7,2),104:(7,4),105:(7,5),106:(7,6),107:(7,7),108:(7,8),109:(7,9),110:(7,10),
111:(7,11),112:(7,12),113:(7,13),114:(7,14),115:(7,15),116:(7,16),117:(7,17),118:(7,18),
# f-block rows sit below the main table; columns 3-17 hold the 15 f-block elements
57:(9,3),58:(9,4),59:(9,5),60:(9,6),61:(9,7),62:(9,8),63:(9,9),64:(9,10),65:(9,11),
66:(9,12),67:(9,13),68:(9,14),69:(9,15),70:(9,16),71:(9,17),
89:(10,3),90:(10,4),91:(10,5),92:(10,6),93:(10,7),94:(10,8),95:(10,9),96:(10,10),97:(10,11),
98:(10,12),99:(10,13),100:(10,14),101:(10,15),102:(10,16),103:(10,17),
}

with open('/Users/mymac/tt/elements.json', 'w') as f:
    json.dump({'elems': ELEMS, 'pos': POS}, f, indent=2)
print(f'Written {len(ELEMS)} elements to elements.json')
