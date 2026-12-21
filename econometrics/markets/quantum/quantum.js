/* Quantum computing market study. Data: the JSON block in index.html. */
'use strict';
(()=>{
const $=id=>document.getElementById(id), DB=JSON.parse($('data').textContent);
const H=DB.history, N=H.length, blue='#257de0', purple='#6a4ce2', orange='#f47230', grey='#999999', grid='#eeeeee';
const rules={median:'Four-quarter median',last:'Last quarter',seasonal:'One year ago',ses:'Exponential smoothing'};
const sum=v=>v.reduce((a,b)=>a+b,0);
const fmt=(n,d=1)=>Number(n).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const money=n=>'$'+fmt(n/1000,3)+'M';
const percent=n=>(n>=0?'+':'−')+fmt(Math.abs(n)*100)+'%';
const qlabel=i=>'Q'+(i%4+1)+' '+(2022+Math.floor(i/4));
const short=s=>s.slice(0,4)+' '+s.slice(4);
const which=(o,t,h,r)=>o.series===t&&o.horizon===h&&o.rule===r;
const setPressed=(s,k,v)=>document.querySelectorAll(s).forEach(b=>b.setAttribute('aria-pressed',String(b.dataset[k]===String(v))));
function csv(rows,name){
 const keys=Object.keys(rows[0]);
 const quote=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
 const s=[keys.join(','),...rows.map(r=>keys.map(k=>quote(r[k])).join(','))].join('\r\n')+'\r\n';
 const url=URL.createObjectURL(new Blob([s],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download='quantum-'+name+'.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function table(id,cap,head,rows,active=-1){
 $(id).innerHTML='<table class="data narrow"><caption>'+cap+'</caption><thead><tr>'+head.map(s=>'<th scope="col">'+s+'</th>').join('')+'</tr></thead><tbody>'+rows.map((row,i)=>'<tr'+(i===active?' class="sel"':'')+'><th scope="row">'+row[0]+'</th>'+row.slice(1).map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
}
const line=(x,y,X,Y,c,w=1,style='')=>'<line x1="'+x+'" y1="'+y+'" x2="'+X+'" y2="'+Y+'" stroke="'+c+'" stroke-width="'+w+'" '+style+'/>';
const rect=(x,y,w,h,c)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+Math.max(0,h)+'" fill="'+c+'"/>';
const txt=(x,y,s,at='middle',cl='')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+at+'" class="'+cl+'">'+s+'</text>';
const dot=(x,y,c,r=3,fill=c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+fill+'" stroke="'+c+'" stroke-width="1.6"/>';
const path=(v,c,dash='',w=2.3)=>'<polyline fill="none" stroke="'+c+'" stroke-linecap="round" stroke-linejoin="round" stroke-width="'+w+'" stroke-dasharray="'+dash+'" points="'+v.map(p=>p.join(',')).join(' ')+'"/>';
function scale(id,maxValue,desc,kind){
 const W=Math.max(235,Math.round($(id).getBoundingClientRect().width)), M=W<480;
 const h=M?238:264, L=M?34:41, R=kind==='bar'?4:(M?24:33), T=23, B=h-31, w=W-L-R;
 const base=Math.pow(10,Math.floor(Math.log10(maxValue/4)));
 const tick=base*[1,1.25,1.5,2,2.5,3,4,5,6,8,10].find(v=>v*base>=maxValue/4);
 const max=Math.ceil(maxValue/tick)*tick;
 const y=v=>B-(B-T)*v/max;
 let baseSvg='<svg viewBox="0 0 '+W+' '+h+'" role="img" aria-label="'+desc+'" xmlns="http://www.w3.org/2000/svg">';
 for(let i=0;i<=Math.round(max/tick);i++){
  const n=tick*i;
  baseSvg+=line(L,y(n),W-R,y(n),i?grid:'#999999')+txt(L-7,y(n)+4,String(Number(n.toFixed(3))),'end');
 }
 return {W,M,L,R,T,B,w,y,baseSvg,h};
}
const nine=Array.from({length:5},(_,i)=>{
 const part=H.slice(4*i,4*i+3), z={year:2022+i};
 for(const k of ['dwave_access','rigetti_access','dwave_total','rigetti_total','total','access'])z[k]=sum(part.map(v=>v[k]));
 return z;
});
let metric='access';
function bars(){
 const access=metric==='access', d='dwave_'+metric, r='rigetti_'+metric;
 const {L,w,y,B,baseSvg,M}=scale('bars',Math.max(...nine.map(z=>z[metric]))/1000,
  (access?'Paid access':'Total revenue')+' in millions of dollars, January through September. '+nine.map(z=>z.year+' '+fmt(z[metric]/1000,3)).join(', '),'bar');
 let svg=baseSvg;
 nine.forEach((z,i)=>{
  const x=L+w*(i+.5)/5, bw=w*.126, top=y(z[metric]/1000), mid=y(z[d]/1000);
  svg+='<g><title>'+z.year+' · D-Wave '+money(z[d])+' · Rigetti '+money(z[r])+'</title>'+rect(x-bw/2,mid,bw,B-mid,blue)+rect(x-bw/2,top,bw,mid-top-1.5,purple)+txt(x,B+21,z.year)+txt(x,top-8,fmt(z[metric]/1000,2),'middle','lbl')+'</g>';
 });
 $('bars').innerHTML=svg+'</svg>';
 const z=nine[4][metric];
 $('mixTitle').textContent=(access?'Access revenue':'Total revenue')+', January–September';
 $('mixCaption').textContent='The same nine months each year. Each bar adds the two firms’ '+(access?'reported access revenues.':'revenues across all products and services.');
 $('findings').innerHTML=[3,0].map((i,j)=>'<div><div class="big '+(!j?'blue':'')+'">'+percent(z/nine[i][metric]-1)+'</div><p>Change from '+(!j?'the first nine months of 2025':'the same months in 2022')+'</p></div>').join('')+
 '<div class="wide"><strong>'+(access?'What counts as access?':'What changed in 2025?')+'</strong><p class="small">'+
 (access?'D-Wave reports cloud subscriptions. Rigetti reports access to its systems. Revenue can rise because of prices or contract terms, even if the number of users stays flat.':'D-Wave recognized $12.65 million in system sales in Q1 2025 alone. A large installation can move the annual comparison even as subscriptions grow.')+'</p></div>';
 setPressed('[data-metric]','metric',metric);
 table('matched',(access?'Paid access':'All revenue')+' · January–September · USD thousands',['Year','D-Wave','Rigetti','Combined'],nine.map(z=>[z.year,fmt(z[d],0),fmt(z[r],0),fmt(z[metric],0)]));
}
let selectedTests=[],worldRows=[];
function forecast(){
 const t=$('series').value, h=Number($('horizon').value), r=$('method').value, four=h===4;
 const tests=DB.tests.filter(o=>which(o,t,h,r)), future=DB.forecasts.find(o=>which(o,t,h,r));
 selectedTests=tests;
 const s=DB.scores.filter(o=>o.series===t&&o.horizon===h&&o.window==='all').sort((a,b)=>a.mae-b.mae);
 const score=s.find(z=>z.rule===r);
 const start=h-1, end=N+h-1;
 const actual=Array.from({length:N-start},(_,i)=>({i:i+start,v:sum(H.slice(i,i+h).map(z=>z[t]))}));
 const forecasts=tests.map((z,i)=>({i:i+4+start,v:z.prediction}));
 const all=actual.concat(forecasts,[{i:end,v:future.prediction}]);
 const label=$('series').selectedOptions[0].textContent;
 const {L,w,y,B,T,baseSvg,M}=scale('plot',Math.max(...all.map(z=>z.v))/1000,label+'. '+(four?'Four-quarter sums':'Quarterly revenue')+'. Reported values and '+rules[r]+' predictions. The latest projection is '+money(future.prediction)+'.','line');
 const x=i=>L+(i-start)*w/(end-start), xy=z=>[x(z.i),y(z.v/1000)];
 let svg=baseSvg;
 const shade=x(N-0.5);
 svg+=rect(shade,T,x(end)-shade,B-T,'#eff3f8');
 for(let i=start;i<=end;i++){
  if(i%4===3&&end-i>=3)svg+=txt(x(i),B+21,M?'’'+String(qlabel(i)).slice(-2):qlabel(i).slice(-4));
 }
 svg+=txt(x(end),B+21,four?'Q3 ’27':'Q4 ’26','middle','lbl');
 svg+=path(actual.map(xy),blue)+path(forecasts.map(xy),orange,'5 5',2.1);
 if(!four)svg+=path([xy(forecasts[forecasts.length-1]),[x(end),y(future.prediction/1000)]],orange,'5 5',2.1);
 actual.forEach(z=>{svg+=dot(...xy(z),blue,M?1.7:2.6)});
 forecasts.forEach(z=>{svg+=dot(...xy(z),orange,M?1.5:2.1,'#fff')});
 svg+=dot(x(end),y(future.prediction/1000),orange,4.7,'#fff');
 svg+='<line id="guide" x1="0" y1="'+T+'" x2="0" y2="'+B+'" stroke="#566575" stroke-width="1" stroke-dasharray="2 3" visibility="hidden"/>';
 $('plot').innerHTML=svg+'</svg>';
 let index=end;
 const vals=actual.map(z=>z.i).concat([end]);
 function show(i){
   index=i;
   const f=forecasts.find(o=>o.i===i), a=actual.find(o=>o.i===i);
   const forecastVal=i===end?future.prediction:f?.v;
   const label=(four?qlabel(i-3)+' – ':'')+qlabel(i);
   $('point').textContent=label+(a?'   ·   Reported '+money(a.v):'')+(forecastVal!=null?'   ·   '+(i===end?'Outlook ':'Predicted ')+money(forecastVal):'   ·   Training period');
   const g=$('guide');g.setAttribute('x1',x(i));g.setAttribute('x2',x(i));g.setAttribute('visibility',i===end?'hidden':'visible');
 }
 show(end);
 $('plot').onpointermove=$('plot').onpointerdown=e=>{
   const dx=e.clientX-$('plot').getBoundingClientRect().left;
   show(vals.reduce((p,i)=>Math.abs(x(i)-dx)<Math.abs(x(p)-dx)?i:p,vals[0]));
 };
 $('plot').onpointerleave=e=>{if(e.pointerType==='mouse')show(end)};
 $('plot').onkeydown=e=>{if(['ArrowRight','ArrowLeft','Home','End'].includes(e.key)){
  e.preventDefault();const j=vals.indexOf(index);show(e.key==='Home'?start:e.key==='End'?end:vals[Math.max(0,Math.min(vals.length-1,j+(e.key==='ArrowLeft'?-1:1)))]);
 }};
 $('fTitle').textContent=label+(four?' · four-quarter totals':' · quarterly');
 $('testInfo').textContent=four?'Each point marks the final quarter of a four-quarter sum. The last point spans Q4 2026 through Q3 2027. The 12 completed tests overlap.':'Each test used only earlier quarters. The hollow endpoint is the Q4 2026 estimate. Tap a point or use the arrow keys for details.';
 const misses=tests.map(z=>Math.abs(z.error)).sort((a,b)=>a-b);
 const medianMiss=(misses[Math.floor((misses.length-1)/2)]+misses[Math.ceil((misses.length-1)/2)])/2;
 $('forecastStats').innerHTML='<div><div class="small">'+(four?'Q4 2026 – Q3 2027 forecast':'Q4 2026 nowcast')+'</div><div class="big blue">'+money(future.prediction)+'</div><p class="small">'+rules[r]+(r==='ses'?' · α = '+fmt(future.alpha):'')+'</p></div>'+
 '<div><div class="small">Average absolute miss</div><div class="big">'+money(score.mae)+'</div><p class="small">'+tests.length+' historical tests</p></div>'+
 '<div class="wide"><strong>How wide were the misses?</strong><p class="small">The median size was '+money(medianMiss)+'. The largest was '+money(misses[misses.length-1])+'. Future errors can exceed both.</p></div>';
 $('scoreLabel').textContent=label+' · '+(four?'Four-quarter sums':'One quarter ahead')+' · sorted by mean absolute error';
 table('scoreTable','USD millions except WAPE · selected method shaded',['Method','MAE','RMSE','WAPE'],s.map(o=>[rules[o.rule],fmt(o.mae/1000,3),fmt(o.rmse/1000,3),fmt(o.wape_pct)+'%']),s.findIndex(o=>o.rule===r));
 table('attempts','USD millions · error = reported minus predicted',[(four?'Year ending':'Quarter'),'Reported','Predicted','Error'],tests.map(z=>[short(z.end),fmt(z.actual/1000,3),fmt(z.prediction/1000,3),fmt(z.error/1000,3)]));
}
function world(){
 const a=DB.anchors.find(z=>z.source===$('anchor').value),g=Number($('growth').value);
 const val=(yr,r)=>a.usd_billions*Math.pow(1+r/100,yr-a.year);
 const years=Array.from({length:2030-a.year+1},(_,i)=>a.year+i);
 const max=Math.max(val(2030,g),val(2030,30));
 const {L,w,y,B,baseSvg,M}=scale('world',max,'Conditional projection from '+a.source+' using '+g+' percent growth. 2030 revenue is '+fmt(val(2030,g),2)+' billion dollars.','line');
 const x=yr=>L+w*(yr-a.year)/(2030-a.year);
 let svg=baseSvg;
 for(const r of [10,30,g]){
  const primary=r===g;
  svg+=path(years.map(yr=>[x(yr),y(val(yr,r))]),primary?blue:grey,primary?'':'2 5',primary?2.8:1.6);
 }
 years.forEach(yr=>{
  svg+=dot(x(yr),y(val(yr,g)),blue,yr===2030?4:2.9)+txt(x(yr),B+21,yr);
 });
 svg+=txt(x(2030)+5,y(val(2030,g))-10,'$'+fmt(val(2030,g),2)+'B','end','lbl');
 $('world').innerHTML=svg+'</svg>';
 $('rate').textContent=g+'%';
 $('globalValue').textContent='$'+fmt(val(2030,g),2)+'B';
 const needed=100*(Math.pow(5/a.usd_billions,1/(2030-a.year))-1);
 $('needed').textContent='Reaching $5 billion by 2030 requires '+fmt(needed)+'% annual growth from this starting point.';
 $('worldCaption').textContent=(a.source==='QEDC'?'QED-C’s 2025 estimate':'Gartner’s 2026 forecast')+' anchors the paths. The selected rate applies every year. The dotted lines are reference assumptions and can coincide with the selected line.';
 setPressed('[data-rate]','rate',g);
 worldRows=Array.from({length:2035-a.year+1},(_,i)=>({source:a.source,year:a.year+i,growth_pct:g,usd_billions:Number(val(a.year+i,g).toFixed(8)),reference_10_pct:Number(val(a.year+i,10).toFixed(8)),reference_30_pct:Number(val(a.year+i,30).toFixed(8))}));
 table('worldTable','Conditional paths in USD billions · 2035 extends the same assumption',['Annual rate','2028','2030','2035'],[...new Set([10,20,30,g])].sort((a,b)=>a-b).map(r=>[r+'%'+(r===g?' •':''),...([2028,2030,2035].map(yr=>fmt(val(yr,r),2)))]),[...new Set([10,20,30,g])].sort((a,b)=>a-b).indexOf(g));
}
document.querySelectorAll('[data-metric]').forEach(b=>b.onclick=()=>{metric=b.dataset.metric;bars()});
document.querySelectorAll('[data-rate]').forEach(b=>b.onclick=()=>{$('growth').value=b.dataset.rate;world()});
['series','horizon','method'].forEach(id=>$(id).onchange=forecast);
$('anchor').onchange=world;$('growth').oninput=world;
$('resetForecast').onclick=()=>{$('series').value='access';$('method').value='median';$('horizon').value='1';forecast()};
$('resetWorld').onclick=()=>{$('anchor').value='QEDC';$('growth').value='30';world()};
$('downloadTests').onclick=()=>csv(selectedTests,'selected-tests-usd-thousands');
$('downloadWorld').onclick=()=>csv(worldRows,'global-scenario');
$('downloadData').onclick=()=>csv(H,'quarters-usd-thousands');
$('downloadAll').onclick=()=>csv(DB.tests,'all-tests-usd-thousands');
$('downloadMix').onclick=()=>csv(DB.mix,'mix-usd-thousands');
$('downloadForecasts').onclick=()=>csv(DB.forecasts,'forecasts-usd-thousands');
table('history','Standalone quarters · USD thousands',['Period','D-Wave<br>access','Rigetti<br>access','Combined<br>access','Combined<br>total','Filings'],H.map(z=>[short(z.period),...[z.dwave_access,z.rigetti_access,z.access,z.total].map(n=>fmt(n,0)),'<a href="'+z.dwave_source+'" aria-label="D-Wave '+z.period+' source">D</a> &nbsp; <a href="'+z.rigetti_source+'" aria-label="Rigetti '+z.period+' source">R</a>']));
const openData=()=>{if(location.hash==='#ledger')$('ledger').open=true};
openData();window.addEventListener('hashchange',openData);
function draw(){bars();forecast();world()}
let frame;
window.addEventListener('resize',()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(draw)});
window.addEventListener('beforeprint',draw);window.addEventListener('afterprint',draw);
draw();
})();
