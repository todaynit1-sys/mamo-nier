// 에어코리아 흉내(공공데이터포털 명세의 응답 형식). 측정소 이름과 값은 모두 가상이며 시험과 로컬 화면 확인에만 쓴다.
const HOUR=3600000,DAY=24*HOUR,KST=9*HOUR,pad=v=>String(v).padStart(2,'0');
/** dmX가 위도, dmY가 경도이고 모든 값이 글자다(공식 명세 예시와 같음). */
export const STATIONS=[
  ['가상시화','도시대기','경기 시흥시 가상로 1',37.3400,126.7400],['가상정왕','도로변대기','경기 시흥시 가상로 2',37.3450,126.7000],
  ['가상반월','도시대기','경기 안산시 가상로 3',37.3130,126.8100],['가상송도','항만','인천 연수구 가상로 4',37.3850,126.6400],
  ['가상군포','교외대기','경기 군포시 가상로 5',37.3600,126.9300],['가상안양','도시대기','경기 안양시 가상로 6',37.3900,126.9300],
  ['가상서울','도시대기','서울 중구 가상로 7',37.5650,126.9750]
].map(([stationName,mangName,addr,x,y])=>({stationName,mangName,addr,year:'2020',item:'SO2, CO, O3, NO2, PM10, PM2.5',dmX:String(x),dmY:String(y)}));
/** 자정은 에어코리아처럼 앞날의 24:00으로 적는다. */
export function stamp(at){const d=new Date(at-HOUR+KST);return `${d.toISOString().slice(0,10)} ${pad(d.getUTCHours()+1)}:00`;}
function values(name,at){
  const hour=new Date(at-HOUR+KST).getUTCHours()+1,day=Math.floor((at+KST)/DAY),seed=[...name].reduce((s,c)=>s+c.charCodeAt(0),0),wave=Math.sin((hour-8)/24*2*Math.PI),shift=(seed%7)/7,drift=((day*13+seed)%10)/10;
  const o3=Math.max(.002,.024+.018*wave+.006*shift),no2=Math.max(.004,.03-.014*wave+.01*drift),pm25=Math.round(18+10*drift+6*shift-4*wave);
  return {so2Value:(.002+.002*shift).toFixed(3),coValue:(.4+.2*drift).toFixed(1),o3Value:o3.toFixed(3),no2Value:no2.toFixed(3),pm10Value:String(Math.round(pm25*1.7)),pm25Value:String(pm25)};
}
export const reply=(data,status=200)=>({status,text:async()=>typeof data==='string'?data:JSON.stringify(data)});
const success=(items,{pageNo,numOfRows,totalCount})=>reply({response:{body:{totalCount,items,pageNo,numOfRows},header:{resultMsg:'NORMAL_CODE',resultCode:'00'}}});
/** 게이트웨이 오류(인증키·한도 등). */
export const refuse=(code,errMsg='ERROR',status=200)=>reply({OpenAPI_ServiceResponse:{cmmMsgHeader:{errMsg,returnAuthMsg:errMsg,returnReasonCode:code}}},status);
/** now: 지금 시각. ascending: 오래된 순. lag: 최신 자료가 늦는 시간. gap(name,at): 행이 아예 없는 시각. edit(name,at,row): 값을 바꿔 상태 표시 등을 넣는다. */
export function airkorea({now,stations=STATIONS,ascending=false,lag=0,gap=()=>false,edit=(name,at,row)=>row,hourly,list}={}){
  const calls=[];
  const fetchImpl=async url=>{
    const q=Object.fromEntries(url.searchParams),service=url.pathname.split('/').pop();calls.push({service,...q,url:String(url)});
    const numOfRows=Number(q.numOfRows),pageNo=Number(q.pageNo),page=all=>success(all.slice((pageNo-1)*numOfRows,pageNo*numOfRows),{pageNo,numOfRows,totalCount:all.length});
    if(service==='getMsrstnList')return list?list(q):page(stations);
    if(service!=='getMsrstnAcctoRltmMesureDnsty')return refuse('12','NO_OPENAPI_SERVICE_ERROR',400);
    const custom=hourly?.(q);if(custom)return custom;
    const newest=Math.floor(now()/HOUR)*HOUR-lag*HOUR,hours={DAILY:24,MONTH:30*24,'3MONTH':92*24}[q.dataTerm],rows=[];
    if(stations.some(s=>s.stationName===q.stationName))for(let i=0;i<hours;i++){const at=newest-i*HOUR;if(!gap(q.stationName,at))rows.push(edit(q.stationName,at,{dataTime:stamp(at),mangName:'도시대기',...values(q.stationName,at),so2Flag:null,coFlag:null,o3Flag:null,no2Flag:null,pm10Flag:null,pm25Flag:null}));}
    return page(ascending?rows.reverse():rows);
  };
  return {fetchImpl,calls,hourlyCalls:()=>calls.filter(c=>c.service!=='getMsrstnList')};
}
