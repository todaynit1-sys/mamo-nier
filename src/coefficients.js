/* 성분별 계수 목록. 표 하나가 출처 하나이며(SOURCES), 출처에서 확인한 값만 넣는다.
   출처에 없는 성분은 비워 두고 '계수 없음'으로 처리한다(비슷한 물질의 값으로 추정하지 않는다). */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MamoCoefficients=api;})(typeof globalThis!=='undefined'?globalThis:this,()=>{
  'use strict';
  /* µg/m³ = ppb × 분자량 ÷ 22.4. 국내 대기오염공정시험기준(총칙 ES 01000)의 표준상태(0 °C, 1기압)에서 기체 1 mol의 부피(L)다.
     25 °C 기준(24.45)을 쓰는 외국 논문과 비교할 때는 8.4% 낮춰 본다. 모든 성분에 똑같이 곱해지므로 성분별 비중과 순위는 달라지지 않는다. */
  const MOLAR_VOLUME=22.4;
  const ATOMIC={H:1.008,C:12.011,N:14.007,O:15.999,S:32.06,Cl:35.45};

  // [키, 한글명, 분자식, 측정 파일에서 쓰는 다른 이름들, 이성질체 묶음(group), 같은 분자식 묶음(family)]
  const SPECIES=[
    ['1,3-butadiene','1,3-부타디엔','C4H6',['butadiene']],
    ['aniline','아닐린','C6H7N',[]],
    ['styrene','스티렌','C8H8',[]],
    ['trichloroethylene','트리클로로에틸렌','C2HCl3',['trichloroethene','tce']],
    ['acetaldehyde','아세트알데히드','C2H4O',[]],
    ['carbon tetrachloride','사염화탄소','CCl4',['tetrachloromethane','ccl4']],
    ['n-hexane','노말헥산','C6H14',['hexane']],
    ['methanol','메탄올','CH4O',[]],
    ['butanone','메틸에틸케톤(MEK)','C4H8O',['2-butanone','methyl ethyl ketone','mek']],
    ['tetrachloroethylene','테트라클로로에틸렌','C2Cl4',['tetrachloroethene','perchloroethylene','pce']],
    ['vinyl acetate','비닐아세테이트','C4H6O2',[]],
    ['mtbe','MTBE','C5H12O',['methyl tert-butyl ether','methyl t-butyl ether']],
    ['formaldehyde','포름알데히드','CH2O',[]],
    ['acrylonitrile','아크릴로니트릴','C3H3N',[]],
    ['benzene','벤젠','C6H6',[]],
    ['toluene','톨루엔','C7H8',[]],
    ['ethylbenzene','에틸벤젠','C8H10',[],'','C8H10'],
    ['m-xylene','m-자일렌','C8H10',[],'xylene','C8H10'],
    ['p-xylene','p-자일렌','C8H10',[],'xylene','C8H10'],
    ['o-xylene','o-자일렌','C8H10',[],'xylene','C8H10'],
    ['xylene','자일렌','C8H10',['xylenes'],'xylene','C8H10'],
    ['m,p-xylene','m,p-자일렌','C8H10',['m+p-xylene','p,m-xylene','m/p-xylene'],'xylene','C8H10'],
    ['1,2-dichloroethane','1,2-디클로로에탄','C2H4Cl2',['dichloroethane','ethylene dichloride']],
    ['vinyl chloride','염화비닐','C2H3Cl',['chloroethene']],
    ['2-propanol','이소프로필알코올','C3H8O',['isopropanol','isopropyl alcohol','ipa']],
    ['acrolein','아크롤레인','C3H4O',[]],
    ['chloroform','클로로포름','CHCl3',['trichloromethane']],
    ['dichloromethane','디클로로메탄','CH2Cl2',['methylene chloride']],
    ['dimethyl disulfide','디메틸디설파이드','C2H6S2',['dmds']],
    ['phenol','페놀','C6H6O',[]],
    ['naphthalene','나프탈렌','C10H8',[]],
    ['ethylene oxide','산화에틸렌','C2H4O',['oxirane']],
    ['acetone','아세톤','C3H6O',[]],
    ['acetonitrile','아세토니트릴','C2H3N',[]],
    ['butanal','부틸알데히드','C4H8O',['butyraldehyde','n-butanal']],
    ['propanal','프로피온알데히드','C3H6O',['propionaldehyde']],
    ['ethanol','에탄올','C2H6O',[]],
    ['ethyl acetate','에틸아세테이트','C4H8O2',[]],
    ['butyl acetate','부틸아세테이트','C6H12O2',['n-butyl acetate']],
    ['mibk','메틸이소부틸케톤(MIBK)','C6H12O',['methyl isobutyl ketone','4-methyl-2-pentanone']],
    ['ethane','에탄','C2H6',[]],
    ['ethene','에틸렌','C2H4',['ethylene']],
    ['propane','프로판','C3H8',[]],
    ['propene','프로필렌','C3H6',['propylene']],
    ['isobutane','이소부탄','C4H10',['i-butane']],
    ['butane','노말부탄','C4H10',['n-butane']],
    ['acetylene','아세틸렌','C2H2',['ethyne']],
    ['butene','부텐','C4H8',['butenes','butylene'],'butene'],
    ['1-butene','1-부텐','C4H8',[],'butene'],
    ['cis-2-butene','cis-2-부텐','C4H8',[],'butene'],
    ['trans-2-butene','trans-2-부텐','C4H8',[],'butene'],
    ['isobutene','이소부텐','C4H8',['isobutylene'],'butene'],
    ['cyclopentane','사이클로펜탄','C5H10',[]],
    ['isopentane','이소펜탄','C5H12',['i-pentane']],
    ['pentane','노말펜탄','C5H12',['n-pentane']],
    ['pentene','펜텐','C5H10',['pentenes'],'pentene'],
    ['1-pentene','1-펜텐','C5H10',[],'pentene'],
    ['cis-2-pentene','cis-2-펜텐','C5H10',[],'pentene'],
    ['trans-2-pentene','trans-2-펜텐','C5H10',[],'pentene'],
    ['methylpentane','메틸펜탄','C6H14',[],'methylpentane','C6 branched'],
    ['dimethylbutane','디메틸부탄','C6H14',[],'dimethylbutane','C6 branched'],
    ['2-methylpentane','2-메틸펜탄','C6H14',[],'methylpentane','C6 branched'],
    ['3-methylpentane','3-메틸펜탄','C6H14',[],'methylpentane','C6 branched'],
    ['2,2-dimethylbutane','2,2-디메틸부탄','C6H14',[],'dimethylbutane','C6 branched'],
    ['2,3-dimethylbutane','2,3-디메틸부탄','C6H14',[],'dimethylbutane','C6 branched'],
    ['isoprene','이소프렌','C5H8',[]],
    ['1-hexene','1-헥센','C6H12',[]],
    ['methylcyclopentane','메틸사이클로펜탄','C6H12',[]],
    ['cyclohexane','사이클로헥산','C6H12',[]],
    ['methylhexane','메틸헥산','C7H16',[],'methylhexane','C7 branched'],
    ['dimethylpentane','디메틸펜탄','C7H16',[],'dimethylpentane','C7 branched'],
    ['2-methylhexane','2-메틸헥산','C7H16',[],'methylhexane','C7 branched'],
    ['3-methylhexane','3-메틸헥산','C7H16',[],'methylhexane','C7 branched'],
    ['2,3-dimethylpentane','2,3-디메틸펜탄','C7H16',[],'dimethylpentane','C7 branched'],
    ['2,4-dimethylpentane','2,4-디메틸펜탄','C7H16',[],'dimethylpentane','C7 branched'],
    ['heptane','노말헵탄','C7H16',['n-heptane']],
    ['methylcyclohexane','메틸사이클로헥산','C7H14',[]],
    ['methylheptane','메틸헵탄','C8H18',[],'methylheptane','C8 branched'],
    ['trimethylpentane','트리메틸펜탄','C8H18',[],'trimethylpentane','C8 branched'],
    ['2-methylheptane','2-메틸헵탄','C8H18',[],'methylheptane','C8 branched'],
    ['3-methylheptane','3-메틸헵탄','C8H18',[],'methylheptane','C8 branched'],
    ['2,2,4-trimethylpentane','2,2,4-트리메틸펜탄','C8H18',[],'trimethylpentane','C8 branched'],
    ['2,3,4-trimethylpentane','2,3,4-트리메틸펜탄','C8H18',[],'trimethylpentane','C8 branched'],
    ['octane','노말옥탄','C8H18',['n-octane']],
    ['nonane','노말노난','C9H20',['n-nonane']],
    ['propylbenzene','프로필벤젠','C9H12',['n-propylbenzene'],'','C9H12'],
    ['isopropylbenzene','큐멘','C9H12',['cumene'],'','C9H12'],
    ['ethyltoluene','에틸톨루엔','C9H12',['ethyltoluenes'],'ethyltoluene','C9H12'],
    ['m-ethyltoluene','m-에틸톨루엔','C9H12',[],'ethyltoluene','C9H12'],
    ['p-ethyltoluene','p-에틸톨루엔','C9H12',[],'ethyltoluene','C9H12'],
    ['o-ethyltoluene','o-에틸톨루엔','C9H12',[],'ethyltoluene','C9H12'],
    ['trimethylbenzene','트리메틸벤젠','C9H12',['trimethylbenzenes'],'trimethylbenzene','C9H12'],
    ['1,2,3-trimethylbenzene','1,2,3-트리메틸벤젠','C9H12',[],'trimethylbenzene','C9H12'],
    ['1,2,4-trimethylbenzene','1,2,4-트리메틸벤젠','C9H12',[],'trimethylbenzene','C9H12'],
    ['1,3,5-trimethylbenzene','1,3,5-트리메틸벤젠','C9H12',[],'trimethylbenzene','C9H12'],
    ['diethylbenzene','디에틸벤젠','C10H14',['diethylbenzenes'],'diethylbenzene'],
    ['m-diethylbenzene','m-디에틸벤젠','C10H14',[],'diethylbenzene'],
    ['p-diethylbenzene','p-디에틸벤젠','C10H14',[],'diethylbenzene'],
    ['decane','노말데칸','C10H22',['n-decane']],
    ['undecane','노말운데칸','C11H24',['n-undecane']],
    ['dodecane','노말도데칸','C12H26',['n-dodecane']]
  ];
  // 이성질체가 합쳐져 측정되는 열(예: ethylbenzene+xylene). 분자식이 같아 질량 변환에는 가정이 필요 없다.
  const FAMILIES={
    'C8H10':['ethylbenzene+xylene','에틸벤젠+자일렌','C8H10'],
    'C9H12':['C9 aromatics','C9 방향족(트리메틸벤젠 등)','C9H12'],
    'C6 branched':['branched C6 alkanes','C6 가지형 알칸(메틸펜탄 등)','C6H14'],
    'C7 branched':['branched C7 alkanes','C7 가지형 알칸(메틸헥산 등)','C7H16'],
    'C8 branched':['branched C8 alkanes','C8 가지형 알칸(메틸헵탄 등)','C8H18']
  };

  /* MIR(최대증분반응성, g O₃/g VOC): 캘리포니아 규정 17 CCR §94700 표의 'New MIR Value (October 2, 2010)'. [값, 표의 행 번호]
     이성질체 묶음(C8H10 등)도 같은 표에 따로 실린 공식 항목이다. */
  const MIR={
    '1,3-butadiene':[12.61,262],'styrene':[1.73,430],'trichloroethylene':[.64,1050],'acetaldehyde':[6.54,654],'carbon tetrachloride':[0,1029],
    'n-hexane':[1.24,13],'methanol':[.67,619],'butanone':[1.48,924],'tetrachloroethylene':[.03,1053],'vinyl acetate':[3.2,697],'mtbe':[.73,870],
    'formaldehyde':[9.46,653],'acrylonitrile':[2.24,1056],'benzene':[.72,422],'toluene':[4,423],'ethylbenzene':[3.04,424],'m-xylene':[9.75,425],
    'o-xylene':[7.64,426],'p-xylene':[5.84,427],'xylene':[7.76,428,'C8 disubstituted benzenes'],'m,p-xylene':[7.76,428,'C8 disubstituted benzenes'],'1,2-dichloroethane':[.21,1047],'vinyl chloride':[2.83,1036],
    '2-propanol':[.61,621],'acrolein':[7.45,673],'chloroform':[.02,1027],'dichloromethane':[.04,1025],'phenol':[2.76,967],'naphthalene':[3.34,485],
    'ethylene oxide':[.03,680],'acetone':[.36,922],'butanal':[5.97,657],'propanal':[7.08,655],'ethanol':[1.53,620],'ethyl acetate':[.63,719],
    'butyl acetate':[.83,732],'mibk':[3.88,934],'ethane':[.28,2],'ethene':[9,252],'propane':[.49,3],'propene':[11.66,253],'isobutane':[1.23,6],
    'butane':[1.15,5],'acetylene':[.95,1032],'butene':[12.22,263,'C4 alkenes'],'1-butene':[9.73,255],'cis-2-butene':[14.24,258],'trans-2-butene':[15.16,259],
    'isobutene':[6.29,257],'cyclopentane':[2.39,12],'isopentane':[1.45,11],'pentane':[1.31,8],'pentene':[8.84,281,'C5 alkenes'],'1-pentene':[7.21,264],
    'cis-2-pentene':[10.38,269],'trans-2-pentene':[10.56,270],'2,2-dimethylbutane':[1.17,15],'2,3-dimethylbutane':[.97,16],'2-methylpentane':[1.5,17],
    '3-methylpentane':[1.8,18],'isoprene':[10.61,279],'1-hexene':[5.49,282],'methylcyclopentane':[2.19,22],'cyclohexane':[1.25,20],
    '2-methylhexane':[1.19,29],'3-methylhexane':[1.61,31],'2,3-dimethylpentane':[1.34,27],'2,4-dimethylpentane':[1.55,28],'heptane':[1.07,24],
    'methylcyclohexane':[1.7,40],'2-methylheptane':[1.07,51],'3-methylheptane':[1.24,52],'2,2,4-trimethylpentane':[1.26,45],'2,3,4-trimethylpentane':[1.03,47],
    'octane':[.9,42],'nonane':[.78,74],'propylbenzene':[2.03,433],'isopropylbenzene':[2.52,434],'ethyltoluene':[5.81,435,'C9 disubstituted benzenes'],
    'm-ethyltoluene':[7.39,436],'o-ethyltoluene':[5.59,437],'p-ethyltoluene':[4.44,438],'trimethylbenzene':[10.87,439,'C9 trisubstituted benzenes'],
    '1,2,3-trimethylbenzene':[11.97,440],'1,2,4-trimethylbenzene':[8.87,441],'1,3,5-trimethylbenzene':[11.76,442],
    'diethylbenzene':[5.68,460,'C10 disubstituted benzenes'],'m-diethylbenzene':[7.1,464],'p-diethylbenzene':[4.43,467],
    'decane':[.68,104],'undecane':[.61,135],'dodecane':[.55,148],
    'C8H10':[6.57,429,'isomers of ethylbenzene'],'C9H12':[6.23,443,'isomers of propyl benzene'],
    'C6 branched':[1.31,14,'branched C6 alkane(s)'],'C7 branched':[1.48,33,'branched C7 alkane(s)'],'C8 branched':[1.45,43,'branched C8 alkane(s)']
  };
  // 이성질체를 구분하지 않은 이름은 같은 표의 묶음 항목을 쓴다.
  const MIR_FAMILY_NAMES={methylpentane:'C6 branched',dimethylbutane:'C6 branched',methylhexane:'C7 branched',dimethylpentane:'C7 branched',methylheptane:'C8 branched',trimethylpentane:'C8 branched'};

  /* SOAP(2차 유기에어로졸 생성잠재량, 톨루엔=100): 같은 질량이 배출될 때 톨루엔에 비해 초미세먼지를 얼마나 만드는지.
     영국 환경부(Defra) 의뢰 사업에서 만든 지표로, 값은 Derwent 외(2010)의 것이다. 원 논문은 유료라 열지 못했고, 서로 다른 저자의 논문 두 편 이상에
     같은 값으로 옮겨 실린 성분만 넣었다. 염소 화합물·페놀·나프탈렌 등은 원 표에 값이 없어 비워 둔다(0이 아니다). */
  const SOAP={
    'benzene':92.9,'toluene':100,'ethylbenzene':111.6,'m-xylene':84.5,'p-xylene':67.1,'o-xylene':95.5,'styrene':212.3,
    'propylbenzene':109.7,'isopropylbenzene':95.5,'m-ethyltoluene':100.6,'p-ethyltoluene':69.7,'o-ethyltoluene':94.8,
    '1,2,3-trimethylbenzene':43.9,'1,2,4-trimethylbenzene':20.6,'1,3,5-trimethylbenzene':13.5,
    '1,3-butadiene':1.8,'isoprene':1.9,'ethene':1.3,'propene':1.6,'1-butene':1.2,'cis-2-butene':3.6,'trans-2-butene':4,'isobutene':.6,
    '1-pentene':0,'cis-2-pentene':3.1,'trans-2-pentene':3.1,'1-hexene':0,'acetylene':.1,
    'ethane':.1,'propane':0,'butane':.3,'isobutane':0,'pentane':.3,'isopentane':.2,'n-hexane':.1,'2-methylpentane':0,'3-methylpentane':.2,
    'heptane':.1,'2-methylhexane':0,'3-methylhexane':0,'2,3-dimethylpentane':.4,'cyclohexane':0,'octane':.8,'nonane':1.9,'decane':7,'undecane':16.2,'dodecane':34.5,
    'methanol':.3,'ethanol':.6,'2-propanol':.4,'acetone':.3,'butanone':.6,'mibk':.6,'ethyl acetate':.1,'formaldehyde':.7,'acetaldehyde':.6,'propanal':.5,'butanal':0
  };

  /* FAC(에어로졸 생성계수, 질량 %): 성분 1 g에서 만들어지는 2차 유기에어로졸(초미세먼지)의 비율.
     Grosjean & Seinfeld(1989)·Grosjean(1992)의 값이며, 서로 다른 두 논문에 같은 값으로 실린 표에서 확인했다.
     톨루엔 값(5.4%)으로 SOAP를 µg/m³로 바꾸고, 나머지 값은 SOAP로 정한 순위가 계수에 따라 달라지는지 견줘 보는 데 쓴다.
     원 표는 스티렌, 탄소수가 적은 알칸·알켄, 산소·염소 화합물에 값을 주지 않는다. */
  const FAC={
    'benzene':2,'toluene':5.4,'ethylbenzene':5.4,'m-xylene':4.7,'p-xylene':1.6,'o-xylene':5,'isoprene':2,'methylcyclopentane':.17,'cyclohexane':.17,
    'heptane':.06,'methylcyclohexane':2.7,'2-methylheptane':.5,'3-methylheptane':.5,'octane':.06,'nonane':1.5,'decane':2,'undecane':2.5,'dodecane':3,
    'isopropylbenzene':4,'propylbenzene':1.6,'m-ethyltoluene':6.3,'o-ethyltoluene':5.6,'p-ethyltoluene':2.5,
    '1,3,5-trimethylbenzene':2.9,'1,2,4-trimethylbenzene':2,'1,2,3-trimethylbenzene':3.6
  };

  /* 급성 참고노출농도(REL, 1시간, µg/m³): 캘리포니아 OEHHA/CARB 통합표. 이보다 낮으면 1시간 노출로 건강영향이 나타나지 않을 것으로 보는 농도다.
     국내 법정 기준이 아니며, 값이 없는 성분은 비워 둔다. */
  const REL={
    'acetaldehyde':470,'acrolein':2.5,'benzene':27,'1,3-butadiene':660,'carbon tetrachloride':1900,'chloroform':150,'formaldehyde':55,'2-propanol':3200,
    'methanol':28000,'butanone':13000,'dichloromethane':14000,'tetrachloroethylene':20000,'phenol':5800,'styrene':21000,'toluene':5000,'vinyl chloride':180000,
    'm-xylene':22000,'p-xylene':22000,'o-xylene':22000,'xylene':22000,'m,p-xylene':22000,
    '1,2,3-trimethylbenzene':2400,'1,2,4-trimethylbenzene':2400,'1,3,5-trimethylbenzene':2400,'trimethylbenzene':2400
  };

  /* 국내 법정 분류. 이름은 원문 표기가 아니라 이 앱의 성분 키로 적었다. 특정대기유해물질 35종은 모두 유해성대기감시물질 43종에도 들어 있어, 감시물질은 거기에만 있는 성분만 적는다. */
  const LAWS=[
    {id:'hap',label:'특정대기유해물질',short:'특정',keys:['1,3-butadiene','aniline','styrene','trichloroethylene','acetaldehyde','carbon tetrachloride','tetrachloroethylene','formaldehyde','acrylonitrile','benzene','ethylbenzene','1,2-dichloroethane','vinyl chloride','chloroform','dichloromethane','dimethyl disulfide','phenol','ethylene oxide']},
    {id:'watch',label:'유해성대기감시물질',short:'감시',keys:['vinyl acetate']},
    {id:'voc',label:'휘발성유기화합물 지정 고시',short:'VOC',keys:['1,3-butadiene','styrene','trichloroethylene','acetaldehyde','carbon tetrachloride','n-hexane','methanol','butanone','tetrachloroethylene','mtbe','formaldehyde','acrylonitrile','benzene','toluene','xylene','ethylbenzene','1,2-dichloroethane','2-propanol','acrolein','chloroform','dichloromethane','acetylene','butane','1-butene','cis-2-butene','trans-2-butene','cyclohexane','ethene','propene']},
    {id:'odor',label:'지정악취물질',short:'악취',keys:['styrene','acetaldehyde','butanone','toluene','xylene','dimethyl disulfide','butanal','propanal','butyl acetate','mibk']}
  ];

  /** 화면·보고서·문서에 쓰는 출처. status는 그 값이 법령에 실린 것인지 학술 값인지를 밝힌다. */
  const SOURCES={
    mir:{label:'오존 계수 MIR',name:'캘리포니아주 규정 17 CCR §94700 (2010년 개정값)',status:'미국 캘리포니아주 규정에 실린 공식 계수',url:'https://ww2.arb.ca.gov/sites/default/files/2022-04/cp_reg_mir-tables.pdf'},
    soap:{label:'초미세먼지 계수 SOAP',name:'Derwent 외(2010), Science of the Total Environment',status:'국제 학술 계수(영국 환경부 의뢰 사업에서 개발). 정부 공인 기준은 아님',url:'https://doi.org/10.1016/j.scitotenv.2010.04.013'},
    fac:{label:'초미세먼지 대조 계수 FAC',name:'Grosjean & Seinfeld(1989), Atmospheric Environment',status:'국제 학술 계수. 정부 공인 기준은 아님',url:'https://doi.org/10.1016/0004-6981(89)90058-9'},
    rel:{label:'급성 참고농도 REL',name:'미국 캘리포니아 OEHHA·CARB 통합표 (2025-07-18)',status:'캘리포니아주 정부의 건강 참고값(1시간). 국내 법정 기준은 아님',url:'https://ww2.arb.ca.gov/sites/default/files/classic/toxics/healthval/totables07182025.pdf'},
    volume:{label:'ppb → µg/m³ 환산',name:'대기오염공정시험기준 총칙 ES 01000 (0 °C, 1기압, 22.4 L/mol)',status:'국내 공정시험기준',url:'https://qaqc.nier.go.kr/qaqcnew/standard/standardlist.do'},
    law:{label:'법정 분류',name:'대기환경보전법 시행규칙 별표 2·별표 1의2, 휘발성유기화합물 지정 고시, 악취방지법 시행규칙 별표 1',status:'국내 법령·고시',url:'https://www.law.go.kr'}
  };

  // 측정 파일이 한글 이름을 쓰는 경우. 앞의 표에 적은 한글명은 자동으로 들어간다.
  const KOREAN_ALIASES={
    '1,3-butadiene':['부타디엔','1,3-뷰타다이엔'],'styrene':['스타이렌','스틸렌'],'trichloroethylene':['트라이클로로에틸렌'],'acetaldehyde':['아세트알데하이드'],
    'n-hexane':['헥산','n-헥산'],'butanone':['메틸에틸케톤','메틸에틸키톤'],'vinyl acetate':['아세트산비닐','초산비닐'],'formaldehyde':['폼알데하이드'],
    'xylene':['크실렌'],'m-xylene':['m-크실렌'],'p-xylene':['p-크실렌'],'o-xylene':['o-크실렌'],'m,p-xylene':['m,p-크실렌'],'1,2-dichloroethane':['1,2-다이클로로에테인'],
    'vinyl chloride':['비닐클로라이드'],'2-propanol':['이소프로판올','아이소프로필알코올','이소프로필알콜'],'chloroform':['클로로폼'],'dichloromethane':['메틸렌클로라이드','다이클로로메테인'],
    'dimethyl disulfide':['다이메틸다이설파이드','이황화메틸'],'ethylene oxide':['에틸렌옥사이드'],'butanal':['뷰틸알데하이드','부틸알데하이드'],'propanal':['프로피온알데하이드'],
    'butyl acetate':['뷰틸아세테이트','초산부틸'],'ethyl acetate':['초산에틸'],'mibk':['메틸이소부틸케톤','메틸아이소뷰틸케톤']
  };

  /* ---------- 이름 → 성분 ---------- */
  const molarMass=formula=>{let sum=0;for(const [,element,count] of formula.matchAll(/([A-Z][a-z]?)(\d*)/g))sum+=ATOMIC[element]*(count?+count:1);return sum;};
  const byKey=new Map(SPECIES.map(([key,name,formula,,group='',family=''])=>[key,{key,name,formula,group,family,molarMass:molarMass(formula)}]));
  for(const [key,[,name,formula]] of Object.entries(FAMILIES))byKey.set(key,{key,name,formula,group:'',family:key,molarMass:molarMass(formula)});
  const normalize=name=>String(name??'').normalize('NFKC').toLowerCase().replace(/[(\[]\s*ppb\s*[)\]]|ppb\s*$/g,'').replace(/[^a-z0-9가-힣+]/g,'');
  // "벤젠(Benzene)"처럼 괄호가 있으면 전체 → 괄호 밖 → 괄호 안 순서로 찾는다.
  const variants=name=>{const text=String(name??'').normalize('NFKC'),inside=text.match(/\(([^()]*)\)/);return inside?[text,text.replace(/\([^()]*\)/g,' '),inside[1]]:[text];};
  const index=new Map();
  for(const [key,name,,aliases] of SPECIES)for(const label of [key,...aliases,...variants(name),...(KOREAN_ALIASES[key]||[])]){const id=normalize(label);if(id&&!index.has(id))index.set(id,key);}
  // 묶음 가운데 일부 이성질체만 합쳐 부르는 이름.
  const PARTIAL={'m,p-xylene':['m-xylene','p-xylene']};
  /** 묶음 이름에 들어가는 개별 이성질체. 개별 성분이면 빈 배열. */
  function isomersOf(key){
    if(PARTIAL[key])return PARTIAL[key];
    const single=s=>s.key!==key&&s.key!==s.group&&!PARTIAL[s.key];
    if(FAMILIES[key])return [...byKey.values()].filter(s=>s.family===key&&single(s)).map(s=>s.key);
    return byKey.get(key)?.group===key?[...byKey.values()].filter(s=>s.group===key&&single(s)).map(s=>s.key):[];
  }
  /** 법정 분류 이름표. 합쳐진 열에서 일부 성분만 해당하면 그 성분을 괄호에 적는다. */
  function lawOf(resolved){
    const listed=(law,key)=>law.keys.includes(key)||law.keys.includes(byKey.get(key).group)||isomersOf(key).length>0&&isomersOf(key).every(isomer=>law.keys.includes(isomer));
    return LAWS.flatMap(law=>{
      const hits=resolved.keys.filter(key=>listed(law,key));if(!hits.length)return [];
      const part=hits.length<resolved.keys.length?`(${hits.map(key=>byKey.get(key).name).join('·')})`:'';
      return [{id:law.id,label:law.label+part,short:law.short+part}];
    });
  }
  /** 측정 파일의 열 이름 → {keys, shared}. shared: 이성질체가 합쳐진 열이면 그 묶음의 키. 모르는 성분이 하나라도 섞이면 null. */
  function resolve(name){
    for(const text of variants(name)){
      const whole=index.get(normalize(text));if(whole)return {keys:[whole],shared:whole};
      const parts=text.split('+').map(normalize).filter(Boolean);if(parts.length<2)continue;
      const keys=[...new Set(parts.map(part=>index.get(part)))];if(keys.includes(undefined))continue;
      const list=keys.map(key=>byKey.get(key)),same=field=>list.every(s=>s[field]&&s[field]===list[0][field])?list[0][field]:null;
      return {keys,shared:keys.length===1?keys[0]:same('group')||same('family')};
    }
    return null;
  }

  /* ---------- 계수 찾기 ---------- */
  const BASIS={direct:'해당 성분 값',group:'출처 표의 묶음 값',mean:'이성질체 값의 평균',equal:'섞인 성분을 같은 ppb로 가정'};
  /** 표에서 성분(또는 묶음)의 값을 찾는다. 묶음 값이 없으면 이성질체가 모두 있을 때만 평균을 쓰고, 하나라도 없으면 null(계수 없음). */
  function entryOf(table,key){
    const own=table[key]??table[table===MIR?MIR_FAMILY_NAMES[key]:''];
    if(own!==undefined){const [value,row,label]=[].concat(own);return {value,low:value,high:value,basis:label?'group':'direct',row:row??null,label:label||null};}
    const values=isomersOf(key).map(isomer=>table[isomer]);
    if(!values.length||values.includes(undefined))return null;
    return {value:values.reduce((sum,v)=>sum+v,0)/values.length,low:Math.min(...values),high:Math.max(...values),basis:'mean',row:null,label:null};
  }
  /** 서로 다른 물질이 합쳐진 열은 같은 ppb로 섞였다고 보고 질량으로 가중한다. 범위(low–high)는 한 성분만 있을 때의 값이다. */
  function coefficient(table,resolved){
    if(resolved.shared)return entryOf(table,resolved.shared);
    const entries=resolved.keys.map(key=>entryOf(table,key));if(entries.includes(null))return null;
    const mass=resolved.keys.map(key=>byKey.get(key).molarMass),total=mass.reduce((sum,m)=>sum+m,0);
    return {value:entries.reduce((sum,e,i)=>sum+e.value*mass[i],0)/total,low:Math.min(...entries.map(e=>e.low)),high:Math.max(...entries.map(e=>e.high)),basis:'equal',row:null,label:null};
  }
  /** 열 이름 하나에 붙는 모든 계수. 모르는 성분이면 null. */
  function lookup(name){
    const resolved=resolve(name);if(!resolved)return null;
    const species=resolved.keys.map(key=>byKey.get(key)),shared=resolved.shared?byKey.get(resolved.shared):null;
    const mass=shared?shared.molarMass:species.reduce((sum,s)=>sum+s.molarMass,0)/species.length;
    const members=[...new Set((resolved.shared?[resolved.shared]:resolved.keys).flatMap(key=>{const isomers=isomersOf(key);return isomers.length?isomers:[key];}))];
    // 참고농도가 없는 성분이 섞인 열은 비교하지 않고, 모두 있으면 더 엄격한(낮은) 값을 쓴다.
    const rels=(resolved.shared?[resolved.shared]:resolved.keys).map(key=>REL[key]);
    return {key:resolved.shared||resolved.keys.slice().sort().join('+'),name:shared?shared.name:species.map(s=>s.name).join('+'),formula:shared?shared.formula:species.map(s=>s.formula).join('+'),
      members,molarMass:mass,massFactor:mass/MOLAR_VOLUME,mir:coefficient(MIR,resolved),soap:coefficient(SOAP,resolved),fac:coefficient(FAC,resolved),rel:rels.includes(undefined)?null:Math.min(...rels),law:lawOf(resolved)};
  }

  return {MOLAR_VOLUME,SPECIES,FAMILIES,MIR,SOAP,FAC,REL,LAWS,BASIS,SOURCES,normalize,resolve,isomersOf,molarMass,lookup};
});
