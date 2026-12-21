/* Quantum computing: federal contracts and supply bottlenecks. Data: the JSON block in index.html. */
(()=>{
'use strict';
const $=id=>document.getElementById(id), DB=JSON.parse($("db").textContent);
const esc=x=>String(x).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const fixed=(v,k=2)=>Number(v).toFixed(k), millions=v=>"$"+fixed(v)+"M", billions=v=>"$"+fixed(v)+"B";
const money=v=>Math.abs(v)<1?"$"+(v*1e6).toLocaleString("en-US",{maximumFractionDigits:0}):millions(v);
const cols=["#257de0","#00b894","#6a4ce2","#f47230"];
const names={repeat:"Repeat prior spending",average:"Three-year average",history:"Computing regression",equipment:"With cooling"};
const set=(id,v)=>$(id).textContent=v;
function table(id,caption,headers,rows,highlight=-1){
  $(id).innerHTML='<table class="data"><caption>'+esc(caption)+'</caption><thead><tr>'+headers.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map((r,j)=>'<tr'+(j===highlight?' class="hi"':'')+'>'+r.map((z,i)=>i?'<td>'+z+'</td>':'<th scope="row">'+z+'</th>').join("")+'</tr>').join('')+'</tbody></table>';
}
function download(name,rows){
  const keys=Object.keys(rows[0]);
  const quote=x=>'"'+String(x??"").replace(/"/g,'""')+'"';
  const file=[keys.map(quote).join(","),...rows.map(r=>keys.map(k=>quote(r[k])).join(","))].join("\r\n")+"\r\n";
  const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([file],{type:"text/csv;charset=utf-8"}));a.download=name+".csv";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
function frame(id,description,max,bars=false){
  const W=Math.max(255,Math.round($(id).getBoundingClientRect().width)),H=W<450?226:271;
  const L=33,R=bars?5:26,T=15,B=H-31;
  const raw=max/4, scale=Math.pow(10,Math.floor(Math.log10(raw||1)));
  const step=([1,1.25,1.5,2,2.5,3,4,5,6,7.5,8,10].find(v=>v*scale>=raw)||10)*scale;
  const count=Math.ceil(max/step),hi=step*count;
  const y=v=>B-(B-T)*v/hi,wide=W-L-R;
  let svg='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(description)+'">';
  for(let i=0;i<=count;i++){
    const py=y(i*step);
    svg+='<path d="M'+L+' '+py+'H'+(W-R)+'" stroke="'+(i?'#eeeeee':'#999999')+'"/><text x="'+(L-7)+'" y="'+(py+4)+'" text-anchor="end">'+(+fixed(i*step,3))+'</text>';
  }
  return {W,H,L,R,T,B,wide,y,svg};
}
function plot(id,summary,xlabels,lines,series,unit){
  const f=frame(id,summary,Math.max(...lines.flat())),sz=xlabels.length;
  const x=i=>f.L+i*f.wide/(sz-1);
  const n=Math.max(2,Math.min(sz,Math.floor(f.wide/(sz<=6?43:72))+1));
  let svg=f.svg;
  for(let i=0;i<n;i++){
    let j=Math.round(i*(sz-1)/(n-1));
    svg+='<text x="'+x(j)+'" y="'+(f.B+22)+'" text-anchor="middle">'+esc(xlabels[j])+'</text>';
  }
  lines.forEach((data,k)=>{
    let color=cols[k?3:0];
    const p=data.map((v,i)=>(i?'L':'M')+x(i)+' '+f.y(v)).join(' ');
    svg+='<path d="'+p+'" stroke="'+color+'" fill="none" stroke-width="'+(k?2.45:2.85)+'" '+(k?'stroke-dasharray="6 4"':'')+' stroke-linejoin="round"/>';
    data.forEach((z,i)=>{
      svg+='<circle cx="'+x(i)+'" cy="'+f.y(z)+'" r="'+(sz<10?3.5:2.3)+'" fill="'+(k?"white":color)+'" stroke="'+color+'" stroke-width="1.5"><title>'+esc(xlabels[i]+' · '+series[k]+' $'+fixed(z,3)+unit)+'</title></circle>';
    });
  });
  for(let i=0;i<sz;i++){
    const tt=xlabels[i]+" · "+lines.map((data,k)=>series[k]+' $'+fixed(data[i],3)+unit).join(" · ");
    const w=f.wide/(sz-1);
    svg+='<rect x="'+(x(i)-(i?w/2:2))+'" y="'+f.T+'" width="'+((i===0||i===sz-1)?w/2+2:w)+'" height="'+(f.B-f.T)+'" fill="transparent"><title>'+esc(tt)+'</title></rect>';
  }
  $(id).innerHTML=svg+'</svg>';
}
function stat(value,title,body,color='blue'){
  return '<div class="stat"><span class="number '+color+'">'+esc(value)+'</span><strong>'+esc(title)+'</strong><p class="small">'+esc(body)+'</p></div>';
}
let pathRows=[];
function world(){
  const {name,year,amount}=DB.anchors[+$("source").value];
  const g=+$("g").value/100,a=+$("a").value/100,c=+$("c").value/100,n=+$("n").value;
  for(const k of ["g","a","c","n"])set(k+"Out",$(k).value+(k==="n"?"":"%"));
  pathRows=[];
  for(let t=year;t<=2035;t++){
    const k=Math.min(n,Math.max(0,t-2026)),v=amount*(1+g)**(t-year);
    const w=v*((1-a)+a*((1+Math.min(g,c))/(1+g))**k);
    pathRows.push({source:name,year:t,annual_rate:g,affected_share:a,growth_limit:c,years_restricted:n,unconstrained_billions:+fixed(v,8),constrained_billions:+fixed(w,8),gap_billions:+fixed(v-w,8)});
  }
  const p=pathRows.filter(z=>z.year<=2030),r=p[p.length-1];
  set("base",billions(r.unconstrained_billions));set("lim",billions(r.constrained_billions));
  set("gap",r.gap_billions===0?'$0':r.gap_billions>=1?billions(r.gap_billions):('$'+fixed(1000*r.gap_billions,r.gap_billions<.01?1:0)+'M'));
  let msg=r.gap_billions>0?"Under these assumptions, 2030 revenue is "+fixed(100*r.gap_billions/r.unconstrained_billions,1)+"% below the baseline. ":"These settings put both paths at the same level. ";
  msg+=name==="QED-C"?"QED-C estimated the 2025 starting point. Its published growth outlook ends in 2028.":"Gartner forecast the 2026 starting point. Subsequent values use your assumptions.";
  set("caption",msg);
  plot("globalPlot",name+' scenario to 2030. '+msg,p.map(z=>z.year),[p.map(z=>z.unconstrained_billions),p.map(z=>z.constrained_billions)],["Baseline","Constrained"],"B");
  const variations=[...new Set([10,20,30,40,+$("g").value])].sort((a,b)=>a-b);
  const sensitivity=variations.map(pct=>{
    const rate=pct/100,base=amount*(1+rate)**(2030-year);
    const lim=base*((1-a)+a*((1+Math.min(rate,c))/(1+rate))**n);
    return [pct+"%",fixed(base,3),fixed(lim,3),fixed(base-lim,3)];
  });
  table("ratesTable","2030 revenue in USD billions, holding your supply assumptions fixed",["Growth","Baseline","Constrained","Gap"],sensitivity,variations.indexOf(+$("g").value));
  table("scenarioTable","Illustrative revenue in USD billions, extended to 2035",["Year","Baseline","Constrained","Gap"],pathRows.map(z=>[z.year,fixed(z.unconstrained_billions,3),fixed(z.constrained_billions,3),fixed(z.gap_billions,3)]),2030-year);
}
for(const k of ["source","g","c","a","n"]) $(k).addEventListener("input",world);
$("reset").onclick=()=>{for(const [k,v] of Object.entries({g:30,a:40,c:10,n:2,source:0})) $(k).value=v;world()};
$("paths").onclick=()=>download("quantum-global-scenario-billions",pathRows);
let panel="compute";
function fiscal(){
  const compute=panel==="compute",arr=DB.years.filter(z=>z.quarters===4);
  const keys=compute?["research","hardware","access"]:["cooling"];
  const desc=compute?["Research","Hardware","Access"]:["Cooling and related purchases"];
  const f=frame("fyPlot",(compute?"Quantum computing":"Cooling")+" obligations by fiscal year in USD millions",Math.max(...arr.map(z=>z[panel])),true);
  let svg=f.svg;
  set("fyHead",(compute?"Quantum computing":"Cooling")+" contracts by federal fiscal year");
  $("fyLegend").innerHTML=desc.map((t,i)=>'<span><i style="background:'+cols[compute?i:1]+'"></i>'+esc(t)+'</span>').join("")+'<span>USD millions</span>';
  const band=f.wide/arr.length,bar=band*.64;
  for(const [i,row] of arr.entries()){
    const x=f.L+band*(i+.5);
    let value=0;
    keys.forEach((key,j)=>{
      const y=f.y(value+row[key]),h=f.y(value)-y;
      svg+='<rect x="'+(x-bar/2)+'" width="'+bar+'" y="'+y+'" height="'+h+'" fill="'+cols[compute?j:1]+'"><title>FY'+row.fy+' · '+esc(desc[j])+' '+money(row[key])+'</title></rect>';
      value+=row[key];
    });
    svg+='<text x="'+x+'" y="'+(f.B+21)+'" text-anchor="middle">'+(f.W<493?'’'+String(row.fy).slice(2):row.fy)+'</text>';
  }
  $("fyPlot").innerHTML=svg+"</svg>";
  const partial=DB.years[10][panel],prior=DB.q.slice(-7,-4).reduce((sum,z)=>sum+Number(z[panel])/1e6,0);
  const diff=100*(partial/prior-1);
  $("facts").innerHTML=stat(money(arr[9][panel]),"FY2025 obligations",compute?'FY2024 totaled $8.69M. Five awards account for 55.4% of all computing obligations over the full sample.':'Across all 40 awards the cooling sample totaled $15.74M. These purchases can serve several kinds of research.')+stat(money(partial),"Oct 2025 – Jun 2026", (compute?fixed(Math.abs(diff),1)+"% "+(diff<0?"below":"above")+" ":"Compared with ")+money(prior)+" for the same nine months a year earlier. The sample stops in June.",'teal');
  table("fyTable","Net obligations in USD millions. FY2026 covers October–June.",["Year",...desc,...(compute?["Total"]:[])],DB.years.map(z=>['FY'+z.fy,...keys.map(k=>fixed(z[k],3)),...(compute?[fixed(z.compute,3)]:[])]));
  const mapped=new Map();
  DB.used.filter(z=>keys.includes(z.category)).forEach(z=>{
    if(!mapped.has(z.award_key))mapped.set(z.award_key,{...z,total:0});
    mapped.get(z.award_key).total+=Number(z.usd)/1e6;
  });
  const top=Array.from(mapped.values()).sort((a,b)=>b.total-a.total).slice(0,5);
  table("largest","Five largest awards by matched net obligations in the full sample",["Recipient and award","Category","USD millions"],top.map(z=>[esc(z.recipient)+'<br><a href="'+esc(z.url)+'">'+esc(z.award_id)+'</a>',esc(z.category),fixed(z.total,3)]));
}
document.querySelectorAll("[data-panel]").forEach(btn=>btn.onclick=()=>{
  panel=btn.dataset.panel;
  document.querySelectorAll("[data-panel]").forEach(e=>e.setAttribute("aria-pressed",String(e===btn)));fiscal();
});
function forecast(){
  const width=+$("width").value,method=$("method").value,annual=width===4;
  const scores=DB.s.filter(z=>z.width===width).sort((x,y)=>x.mae-y.mae);
  const s=scores.find(z=>z.model===method),t=DB.t.filter(z=>z.width===width),next=DB.f.find(z=>z.width===width);
  const title=annual?"Rolling annual obligations by ending quarter":"Quarterly obligations",sub=annual?"Calendar 2027":"Q1 2027";
  set("ftitle",title);
  plot("testPlot",title+" and forecasts using "+names[method]+". Average error "+millions(s.mae),t.map(z=>z.last_target),[t.map(z=>z.observed),t.map(z=>z[method])],["Actual","Forecast"],"M");
  set("gapNote",(annual?"Each point sums four quarters. Adjacent points share three of them. ":"Each point covers one calendar quarter. ")+"Every forecast leaves two quarters between the data cutoff and the target to allow for reporting delays.");
  $("ftStats").innerHTML=stat(millions(next[method]),sub+" estimate",names[method]+", using transactions through June 2026.")+stat(millions(s.mae),"Mean absolute error",s.n+" tests. After offsetting overestimates against underestimates, the forecast averaged "+millions(Math.abs(s.bias))+(s.bias>0?" below":" above")+" actual spending.",'amber');
  table("scores",s.n+" tests of past obligations · USD millions",["Method","MAE","RMSE",sub],scores.map(r=>[names[r.model],fixed(r.mae),fixed(r.rmse),fixed(next[r.model])]),scores.indexOf(s));
  const eq=scores.find(z=>z.model==="equipment"),hist=scores.find(z=>z.model==="history");
  set("verdict","Adding cooling purchases reduced the regression’s "+(annual?"annual":"quarterly")+" MAE by "+fixed(100*(1-eq.mae/hist.mae),1)+"%. It helped in "+eq.wins_vs_history+" of "+eq.n+" tests. The three-year average still beat both regressions. "+(annual?"For the year ending June 2023, that average predicted $3.28M against $65.60M observed.":"For the third quarter of 2022, that average predicted $0.82M against $38.69M observed."));
  table("rolling",names[method]+" · USD millions. Error equals actual minus forecast.",["Data through","Target ends","Actual","Forecast","Error"],t.map(z=>[z.last_observed,z.last_target,fixed(z.observed),fixed(z[method]),fixed(z.observed-z[method])]));
}
table("sensitivity","Annual mean absolute error in USD millions, lower is better",["Sample or rule","Tests","Repeat","Average","Computing","With cooling"],DB.sens.map(r=>[esc(r.check),r.n,fixed(r.repeat),fixed(r.average),fixed(r.history),fixed(r.equipment)]));
$("queries").innerHTML=Object.entries(DB.queries).map(([k,z])=>'<p class="small"><strong>'+esc({core:"Computing",extra:"Supplemental",tech:"Technical terms",firms:"Selected vendors",cooling:"Cooling"}[k])+'</strong> · '+z.map(esc).join(", ")+'</p>').join("");
for(const k of ["width","method"])$(k).onchange=forecast;
for(const [k,name,rows] of [["trials","tests-millions",DB.t],["records","actions-dollars",DB.used],["quarters","quarterly-dollars",DB.q],["forward","estimates-millions",DB.f],["scoreFile","scores-millions",DB.s]]) $(k).onclick=()=>download("quantum-"+name,rows);
function draw(){world();fiscal();forecast()}
let lastWidth=0;
function resize(){const w=$('globalPlot').clientWidth;if(w!==lastWidth){lastWidth=w;draw();}}
resize();
if("ResizeObserver" in window){new ResizeObserver(resize).observe($("globalPlot"))}else{window.addEventListener("resize",resize)}
window.addEventListener("beforeprint",draw);window.addEventListener("afterprint",draw);
})();
