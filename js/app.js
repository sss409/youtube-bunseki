// YouTube StudioのCSVを読み、1画面にまとめる。CSVはこのブラウザの中だけで扱い、送らない
const APP_VERSION = '0.1.0';
const $=i=>document.getElementById(i);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const norm=s=>String(s).normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const DAY=864e5;

/* ---------- 読み込み ---------- */
function parseCSV(t){
  t=t.replace(/^\uFEFF/,'');const rows=[];let r=[],c='',q=false;
  for(let i=0;i<t.length;i++){const ch=t[i];
    if(q){if(ch==='"'){if(t[i+1]==='"'){c+='"';i++}else q=false}else c+=ch}
    else if(ch==='"')q=true;
    else if(ch===','){r.push(c);c=''}
    else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&t[i+1]==='\n')i++;r.push(c);c='';if(r.length>1||r[0]!=='')rows.push(r);r=[]}
    else c+=ch}
  if(c!==''||r.length){r.push(c);rows.push(r)}
  return rows}
const decode=buf=>{try{return new TextDecoder('utf-8',{fatal:true}).decode(buf)}catch{return new TextDecoder('shift_jis').decode(buf)}};
async function unzip(buf){
  const v=new DataView(buf),out=[];let e=buf.byteLength-22;
  while(e>=0&&v.getUint32(e,true)!==0x06054b50)e--;
  if(e<0)throw Error('zipが壊れているようです。もう一度書き出してください。');
  let p=v.getUint32(e+16,true);
  for(let n=v.getUint16(e+10,true);n--;){
    const flag=v.getUint16(p+8,true),m=v.getUint16(p+10,true),size=v.getUint32(p+20,true),nl=v.getUint16(p+28,true),xl=v.getUint16(p+30,true),cl=v.getUint16(p+32,true),o=v.getUint32(p+42,true);
    const name=new TextDecoder().decode(new Uint8Array(buf,p+46,nl));p+=46+nl+xl+cl;
    if(!/\.csv$/i.test(name)||/^__MACOSX/.test(name))continue;
    if(flag&1)throw Error('パスワード付きのzipは開けません。');
    const s=o+30+v.getUint16(o+26,true)+v.getUint16(o+28,true),raw=new Uint8Array(buf,s,size);
    if(m===0)out.push(decode(raw));
    else if(m===8)out.push(decode(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()));
    else throw Error('このzipの形式は開けません。中のCSVを取り出して開いてください。')}
  return out}

const num=s=>{s=String(s??'').normalize('NFKC').replace(/[,%\s]/g,'');if(s==='')return null;const n=Number(s);return Number.isFinite(n)?n:null};
const dur=s=>{s=String(s??'').trim();if(!s)return null;if(!s.includes(':'))return num(s);return s.split(':').reduce((a,b)=>a*60+Number(b),0)};
const MON='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
function date(s){ // 日付はUTCの0時として持つ(ずれ防止)
  s=String(s??'').trim();let m;
  if(m=s.match(/^(\d{4})\D(\d{1,2})\D(\d{1,2})/))return Date.UTC(m[1],m[2]-1,m[3]);
  if(m=s.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/)){const i=MON.indexOf(m[1].toLowerCase());if(i>=0)return Date.UTC(m[3],i,m[2])}
  if(m=s.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})/)){const i=MON.indexOf(m[2].toLowerCase());if(i>=0)return Date.UTC(m[3].length<3?2000+ +m[3]:m[3],i,m[1])}
  return null}

const COL={id:['コンテンツ'],title:['動画のタイトル'],pub:['動画公開時刻'],len:['長さ'],views:['視聴回数'],eng:['エンゲージビュー'],
 hours:['総再生時間(単位:時間)'],subs:['チャンネル登録者'],imp:['サムネイルのインプレッション','インプレッション数'],ctr:['サムネイルのクリック率(%)','インプレッションのクリック率(%)'],
 avd:['平均視聴時間'],avp:['平均視聴割合(%)','平均再生率(%)'],stay:['視聴を継続(%)'],live:['ストリーミング時間'],
 like:['高評価率(低評価比)(%)'],share:['共有数'],com:['コメントの追加回数']};
const PARSE={id:s=>s.trim(),title:s=>s.replace(/\s+/g,' ').trim(),pub:date,len:dur,avd:dur,live:dur};

function readSet(texts){
  const set={};
  for(const t of texts){
    const rows=parseCSV(t);if(rows.length<1)continue;
    const h=rows[0].map(norm),hasDate=h.includes('日付'),hasId=h.includes('コンテンツ');
    const kind=hasDate?(hasId?'graph':'total'):hasId?'table':null;
    if(!kind)continue;
    if(set[kind])throw Error('同じ種類のCSVが2つ以上あります。1つのチャンネル、1つの期間ずつ開いてください。');
    set[kind]=kind==='table'?readTable(rows,h):readSeries(rows,h,hasId)}
  return set}
function readTable(rows,h){
  const at={};for(const k in COL){const i=h.findIndex(x=>COL[k].includes(x));if(i>=0)at[k]=i}
  if(at.views==null&&at.eng==null)throw Error('表データに「視聴回数」の列がありません。YouTube Studioで視聴回数を入れて書き出してください。');
  const vName=rows[0][at.views??at.eng].trim();if(at.views==null)at.views=at.eng;
  let total=null;const vids=[];
  for(const r of rows.slice(1)){
    const o={raw:r};for(const k in at)o[k]=(PARSE[k]||num)(r[at[k]]??'');
    if(o.id==='合計'||norm(o.id)==='total')total=o;else if(o.id)vids.push(o)}
  if(!vids.length)throw Error('表データに動画がありません。');
  return{head:rows[0].map(s=>s.trim()),at,total,vids,vName}}
function readSeries(rows,h,hasId){
  const di=h.indexOf('日付'),known=['日付','コンテンツ','動画のタイトル','動画公開時刻','長さ'],mi=h.findIndex(x=>!known.includes(x)),ii=h.indexOf('コンテンツ');
  if(mi<0)return null;
  const pts=[],by=new Map;
  for(const r of rows.slice(1)){const d=date(r[di]),v=num(r[mi]);if(d==null)continue;
    if(hasId){const id=r[ii].trim();if(!by.has(id))by.set(id,[]);by.get(id).push({d,v})}else pts.push({d,v})}
  const o=(a,b)=>a.d-b.d;pts.sort(o);for(const a of by.values())a.sort(o);
  return{name:rows[0][mi].trim(),pts,by}}

/* ---------- 種類 ---------- */
const TYPES=['ショート','横動画','配信','不明'];
let fixes={};try{fixes=JSON.parse(localStorage.getItem('yt-type-fix'))||{}}catch{}
function classify(v,at){
  v.guess=false;v.fixed=false;
  if(TYPES.includes(fixes[v.id])){v.fixed=true;return fixes[v.id]}
  if(v.stay!=null)return'ショート';
  if(v.live!=null||v.len>=3600)return'配信';
  v.guess=true;
  if(v.len==null)return'不明';
  if(v.len<=180&&/#?shorts|ショート/i.test(v.title||''))return'ショート';
  if(v.len<=60)return'ショート';
  if(v.len<=180&&(at.stay==null||!v.views))return'不明';
  v.guess=at.stay==null;return'横動画'}

/* ---------- 計算と書き方 ---------- */
const med=a=>{a=a.filter(x=>x!=null).sort((x,y)=>x-y);if(!a.length)return null;const m=a.length>>1;return a.length%2?a[m]:(a[m-1]+a[m])/2};
const sum=(a,k)=>{const b=a.map(v=>v[k]).filter(x=>x!=null);return b.length?b.reduce((x,y)=>x+y,0):null};
const F={
 int:n=>n==null?'—':Math.abs(n)>=1e8?(n/1e8).toFixed(1)+'億':Math.abs(n)>=1e5?(n/1e4).toFixed(1)+'万':Math.round(n).toLocaleString('ja-JP'),
 pct:n=>n==null?'—':n.toFixed(1)+'%',
 sg:n=>n==null?'—':(n>0?'+':'')+F.int(n),
 one:n=>n==null?'—':n.toFixed(n<10?2:1),
 t:n=>{if(n==null)return'—';n=Math.round(n);const h=n/3600|0,m=(n%3600)/60|0,s=String(n%60).padStart(2,'0');return h?`${h}:${String(m).padStart(2,'0')}:${s}`:`${m}:${s}`},
 d:t=>{if(t==null)return'公開日なし';const d=new Date(t);return`${d.getUTCFullYear()}/${d.getUTCMonth()+1}/${d.getUTCDate()}`},
 md:t=>{const d=new Date(t);return`${d.getUTCMonth()+1}/${d.getUTCDate()}`}};
const per=k=>v=>v[k]==null||!v.views?null:v[k]/v.views*1000;
// 動画どうしで比べてよい数字だけ
const CMP=[
 {k:'stay',n:'視聴を継続',f:F.pct,g:v=>v.stay,only:['ショート']},
 {k:'ctr',n:'サムネイルのクリック率',f:F.pct,g:v=>v.ctr,not:['ショート']},
 {k:'avp',n:'平均視聴割合',f:F.pct,g:v=>v.avp},
 {k:'avd',n:'平均視聴時間',f:F.t,g:v=>v.avd},
 {k:'len',n:'動画の長さ',f:F.t,g:v=>v.len},
 {k:'subs',n:'視聴1,000回あたりの登録者',f:F.one,g:per('subs')},
 {k:'share',n:'視聴1,000回あたりの共有',f:F.one,g:per('share')},
 {k:'com',n:'視聴1,000回あたりのコメント',f:F.one,g:per('com')},
 {k:'like',n:'高評価率',f:F.pct,g:v=>v.like}];
const cmpFor=t=>CMP.filter(m=>D.at[m.k]!=null&&(!m.only||m.only.includes(t))&&(!m.not||!m.not.includes(t)));

let D=null;const S={type:'すべて',min:100,sort:'views',q:'',show:10};
const reclass=()=>{for(const v of D.vids)v.type=classify(v,D.at)};
const inType=()=>S.type==='すべて'?D.vids:D.vids.filter(v=>v.type===S.type);
const enough=v=>v.views!=null&&v.views>=S.min;
const whyType=()=>S.type!=='すべて'?S.type:TYPES.slice(0,3).map(t=>[t,sum(D.vids.filter(v=>v.type===t),'views')||0]).sort((a,b)=>b[1]-a[1])[0][0];
const medCache={};
const typeMed=(t,m)=>medCache[t+m.k]??=med(D.vids.filter(v=>v.type===t&&enough(v)).map(m.g));

function load(set,name){
  if(!set.table){
    if(!D||!(set.total||set.graph))throw Error('「表データ.csv」が見つかりません。YouTube Studioで書き出したzipをそのまま開くか、中のCSVを3つまとめて選んでください。');
    if(set.total){D.total=set.total;S.span=set.total.pts.length>400?365:0}if(set.graph)D.graph=set.graph;render();return}
  D={...set.table,sum:set.table.total,total:set.total,graph:set.graph,name};
  document.body.classList.remove('blank');
  reclass();Object.assign(S,{type:'すべて',sort:'views',q:'',show:10});$('q').value='';
  const big=whyType();S.min=[1000,500,100,10].find(m=>D.vids.filter(v=>v.type===big&&v.views>=m).length>=12)??0;
  $('min').value=S.min;S.span=D.total?.pts.length>400?365:0;render()}

function trend(){
  const p=D.total?.pts;if(!p||p.length<14)return null;
  const a=p.slice(-7).reduce((x,y)=>x+(y.v||0),0),b=p.slice(-14,-7).reduce((x,y)=>x+(y.v||0),0);
  return b>0?{a,b,r:(a/b-1)*100}:null}
const trendWord=t=>Math.abs(t.r)<3?'前の7日とほぼ同じ':t.r>=100?`前の7日の${(t.a/t.b).toFixed(1)}倍`:`前の7日より${Math.abs(t.r).toFixed(0)}%${t.r>0?'多い':'少ない'}`;

/* ---------- 画面 ---------- */
function render(){
  for(const k in medCache)delete medCache[k];
  const all=D.vids,tv=D.sum?.views??sum(all,'views')??0,share=t=>tv?(sum(all.filter(v=>v.type===t),'views')||0)/tv*100:0;
  const p=D.total?.pts,range=p?.length?`${F.d(p[0].d)} 〜 ${F.d(p.at(-1).d)}`:'期間はCSVに入っていません';
  D.range=range;
  $('file').textContent=D.name+'　'+range;
  const lead=TYPES.slice(0,3).map(t=>[t,share(t)]).sort((a,b)=>b[1]-a[1])[0],tr=trend();
  D.headline=`視聴の${lead[1].toFixed(0)}%は${lead[0]}。`+(tr?`直近7日の${D.total.name}は${trendWord(tr)}`:'');
  $('h1').textContent=D.headline;
  $('tabs').innerHTML=['すべて',...TYPES].map(t=>{const n=t==='すべて'?all.length:all.filter(v=>v.type===t).length;
    return n?`<button data-t="${t}" aria-pressed="${S.type===t}">${t}<small>${n}本${t==='すべて'?'':'・視聴の'+share(t).toFixed(0)+'%'}</small></button>`:''}).join('');
  kpi();day();list();why();report()}

function kpi(){
  const a=inType(),whole=S.type==='すべて'&&D.sum,ok=a.filter(enough);
  const tot=k=>whole?D.sum[k]:sum(a,k),mid=k=>whole&&D.sum[k]!=null?D.sum[k]:med(ok.map(v=>v[k]));
  const n=k=>whole&&D.sum[k]!=null?'':'真ん中の値';
  const c=[['views',D.vName,F.int(tot('views')),''],['hours','総再生時間（時間）',F.int(tot('hours')),''],['subs',whole?'登録者の増減':'動画からの登録者',F.sg(tot('subs')),''],
   ['imp','サムネイルの表示',F.int(tot('imp')),''],S.type==='ショート'?['stay','視聴を継続',F.pct(mid('stay')),n('stay')]:['ctr','クリック率',F.pct(mid('ctr')),n('ctr')],
   D.at.avd!=null?['avd','平均視聴時間',F.t(mid('avd')),n('avd')]:['avp','平均視聴割合',F.pct(mid('avp')),n('avp')]];
  $('kpi').innerHTML=c.filter(x=>D.at[x[0]]!=null).map(x=>`<div><span>${esc(x[1])}</span><b>${x[2]}</b><small>${x[3]}</small></div>`).join('')}

const nice=m=>{if(!(m>0))return 1;const e=10**Math.floor(Math.log10(m));return[1,2,2.5,5,10].find(x=>x*e>=m)*e};
let dayGeo=null;
function day(){
  const T=D.total,all=T?.pts,p=all&&S.span?all.slice(-S.span):all,svg=$('day');$('dayBox').hidden=!p?.length;dayGeo=null;if(!p?.length)return;
  $('spanL').hidden=all.length<=28;for(const o of $('span').options)o.hidden=+o.value>=all.length;$('span').value=S.span;
  $('dayT').textContent=`日ごとの${T.name}（チャンネル全体）`;
  const W=svg.clientWidth,H=svg.clientHeight;if(!W)return;
  const L=48,R=12,B=44,Tp=12,d0=p[0].d,d1=Math.max(p.at(-1).d,d0+DAY),mx=nice(Math.max(...p.map(x=>x.v||0)));
  const x=d=>L+(d-d0)/(d1-d0)*(W-L-R),y=v=>Tp+(1-v/mx)*(H-Tp-B);
  const avg=p.length>=14?p.map((q,i)=>i<6?null:{d:q.d,v:p.slice(i-6,i+1).reduce((s,z)=>s+(z.v||0),0)/7}).filter(Boolean):null;
  const path=a=>'M'+a.map(q=>`${x(q.d).toFixed(1)} ${y(q.v||0).toFixed(1)}`).join('L');
  $('dayN').textContent=(avg?'太い線は7日平均、細い線は1日ごと。':'')+'下の点は動画を公開した日';
  const pubs=new Map;for(const v of inType())if(v.pub>=d0&&v.pub<=d1)pubs.set(v.pub,[...(pubs.get(v.pub)||[]),v]);
  const nt=Math.max(2,Math.min(7,W/110|0)),span=Math.round((d1-d0)/DAY),step=Math.max(1,Math.ceil(span/nt));
  let g='';
  for(const f of[0,.5,1])g+=`<line x1="${L}" x2="${W-R}" y1="${y(mx*f)}" y2="${y(mx*f)}" stroke="#fff" stroke-opacity="${f?.2:.6}"/><text x="${L-8}" y="${y(mx*f)+4}" text-anchor="end">${F.int(mx*f)}</text>`;
  for(let i=0;i<=span;i+=step)g+=`<text x="${x(d0+i*DAY)}" y="${H-4}" text-anchor="${i?'middle':'start'}">${span>300?F.d(d0+i*DAY).replace(/\/\d+$/,''):F.md(d0+i*DAY)}</text>`;
  g+=`<path d="${path(p)}" fill="none" stroke="#fff" stroke-opacity="${avg?.5:1}" stroke-width="${avg?1.2:2.5}"/>`;
  if(avg)g+=`<path d="${path(avg)}" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>`;
  for(const d of pubs.keys())g+=`<circle cx="${x(d)}" cy="${H-B+14}" r="3.5" fill="#ffb394"/>`;
  svg.innerHTML=g+`<line id="cur" y1="${Tp}" y2="${H-B}" stroke="#ffb394" visibility="hidden"/>`;
  dayGeo={p,x,pubs}}

const fresh=v=>{const e=D.total?.pts.at(-1)?.d;return e!=null&&v.pub!=null&&v.pub>e-7*DAY};
const typeTag=v=>esc(v.type)+(v.fixed?'（直した）':v.guess&&v.type!=='不明'?'（推測）':'');
const mark=(v,m)=>{const c=typeMed(v.type,m),x=m.g(v);if(!enough(v)||x==null||!(c>0)||v.type==='不明')return'';return x>=c*1.25?' <span class="up" title="同じ種類より高い">▲</span>':x<=c*.75?' <span class="dn" title="同じ種類より低い">▼</span>':''};
const SORT={views:['視聴が多い',v=>v.views],subs:['登録者が増えた',v=>v.subs],stay:['視聴を継続が高い',v=>v.stay,1],ctr:['クリック率が高い',v=>v.ctr,1],avp:['平均視聴割合が高い',v=>v.avp,1],pub:['公開が新しい',v=>v.pub]};
function list(){
  const opts=Object.keys(SORT).filter(k=>D.at[k]!=null&&!(k==='stay'&&!['すべて','ショート'].includes(S.type))&&!(k==='ctr'&&S.type==='ショート'&&D.at.stay!=null));
  if(!opts.includes(S.sort))S.sort='views';
  $('sort').innerHTML=opts.map(k=>`<option value="${k}"${k===S.sort?' selected':''}>${SORT[k][0]}</option>`).join('');
  const[,g,rate]=SORT[S.sort],q=norm(S.q);
  const base=inType().filter(v=>!q||norm(v.title||'').includes(q)||v.id.toLowerCase()===q),a=base.filter(v=>g(v)!=null&&(!rate||enough(v))).sort((x,y)=>g(y)-g(x));
  // 数字の無い動画は、探している時と「不明」を見ている時だけ後ろに出す
  if(q||S.type==='不明')a.push(...base.filter(v=>!a.includes(v)));
  const mx=Math.max(1,...a.map(v=>v.views||0));
  $('listN').textContent=`${a.length}本。${rate?`視聴${S.min.toLocaleString()}回以上で比較。`:''}▲▼は同じ種類の真ん中の値から25%以上の差。押すと詳しい数字と種類の直しが開きます。`;
  const C=k=>CMP.find(m=>m.k===k);
  $('list').className=D.at.avp==null||D.at.ctr==null&&D.at.stay==null?'few':'';
  $('list').innerHTML=a.slice(0,S.show).map((v,i)=>{
    const first=v.type==='ショート'&&D.at.stay!=null?C('stay'):C('ctr');
    const st=[[first,first.k==='stay'?'視聴を継続':'クリック率'],[C('avp'),'視聴割合']].filter(([m])=>D.at[m.k]!=null).map(([m,n],i)=>`<span class="st${i?'':' s1'}">${n}<b>${m.f(m.g(v))+mark(v,m)}</b></span>`).join('');
    return`<li><button data-id="${esc(v.id)}"><span class="rk num">${i+1}</span><span class="tx"><span class="ti">${esc(v.title||'（題名なし）')}</span><span class="me">${typeTag(v)}・${F.t(v.len)}・${F.d(v.pub)}${fresh(v)&&v.views!=null?'・公開から7日以内':''}</span></span><span class="vw"><b>${F.int(v.views)}</b><span class="me"> 回</span><div class="trk"><i style="width:${(v.views||0)/mx*100}%"></i></div></span>${st}<span class="st">登録者<b>${F.sg(v.subs)}</b></span></button></li>`}).join('')||'<li class="mute" style="padding:18px 4px">当てはまる動画がありません。</li>';
  $('more').hidden=a.length<=S.show;$('more').textContent=`もっと見る（残り${a.length-S.show}本）`}

let pts=[];
function compare(){
  const t=whyType(),a=D.vids.filter(v=>v.type===t&&enough(v)&&!fresh(v)).sort((x,y)=>y.views-x.views);
  if(a.length<8)return{t,a,rows:[]};
  const n=Math.max(3,Math.round(a.length/4)),A=a.slice(0,n),B=a.slice(n);
  const rows=cmpFor(t).map(m=>({m,x:med(A.map(m.g)),y:med(B.map(m.g))})).filter(r=>r.x>0&&r.y>0).map(r=>({...r,r:r.x/r.y})).sort((p,q)=>Math.abs(Math.log(q.r))-Math.abs(Math.log(p.r)));
  return{t,a,n,rows}}
const diff=r=>Math.abs(r-1)<.05?'ほぼ同じ':r>=2?`上位が${r.toFixed(1)}倍`:`上位が${Math.abs((r-1)*100).toFixed(0)}%${r>1?'高い':'低い'}`;
const diffM=r=>r.m.k==='len'||r.m.k==='avd'?diff(r.r).replace('高い','長い').replace('低い','短い'):r.m.k==='subs'||r.m.k==='share'||r.m.k==='com'?diff(r.r).replace('高い','多い').replace('低い','少ない'):diff(r.r);
function why(){
  const c=compare(),t=c.t;
  $('whyN').textContent=`${t}どうしで比較（${c.a.length}本）。公開から7日以内の動画は、まだ伸びる途中なので外しています。`+(S.type==='すべて'?'種類で数字の出方が違うため、視聴が一番多い種類だけを見ています。':'');
  $('cmpT').textContent='よく見られた動画は、ほかと何が違うか';
  $('cmpN').textContent=c.rows.length?`視聴の上位${c.n}本と、残り${c.a.length-c.n}本の真ん中の値。差が大きい順。`:'比べるには8本以上必要です。視聴の条件を下げるか、別の種類を選んでください。';
  $('cmp').innerHTML=c.rows.slice(0,6).map(r=>{const m=Math.max(r.x,r.y);return`<div><h4>${r.m.n}<span>${diffM(r)}</span></h4><div class="pr a"><span>上位</span><i style="width:${r.x/m*100}%"></i><b>${r.m.f(r.x)}</b></div><div class="pr"><span>残り</span><i style="width:${r.y/m*100}%"></i><b>${r.m.f(r.y)}</b></div></div>`}).join('');
  scatter(t,c.a)}
function scatter(t,a){
  const sh=t==='ショート',xm=CMP.find(m=>m.k===(sh?'stay':'ctr')),ym=CMP.find(m=>m.k==='avp'),svg=$('sc'),has=D.at.avp!=null&&D.at[xm.k]!=null;pts=[];
  $('scBox').hidden=!has;$('why').classList.toggle('one',!has);
  if(!has){$('cmpN').textContent+=' 平均視聴割合などを入れて書き出すと、見られ方の図も出ます。';return}
  $('scT').textContent=sh?'見始めてもらえたか、続けて見てもらえたか':'選んでもらえたか、続けて見てもらえたか';
  const b=a.filter(v=>xm.g(v)!=null&&v.avp!=null);pts=[];
  const W=svg.clientWidth,H=svg.clientHeight;
  if(b.length<3){svg.innerHTML=`<text x="0" y="40">比べられる動画が足りません。</text>`;return}
  const L=46,R=14,T=26,B=48,ext=f=>{const s=b.map(f),lo=Math.min(...s),hi=Math.max(...s),p=(hi-lo||1)*.08;return[Math.max(0,lo-p),hi+p]};
  const[x0,x1]=ext(xm.g),[y0,y1]=ext(ym.g),x=v=>L+(v-x0)/(x1-x0)*(W-L-R),y=v=>T+(1-(v-y0)/(y1-y0))*(H-T-B);
  const mx=med(b.map(xm.g)),my=med(b.map(ym.g)),vm=Math.max(...b.map(v=>v.views));
  let g=`<rect x="${L}" y="${T}" width="${W-L-R}" height="${H-T-B}" fill="var(--soft)"/><line x1="${x(mx)}" x2="${x(mx)}" y1="${T}" y2="${H-B}" stroke="var(--grey)"/><line x1="${L}" x2="${W-R}" y1="${y(my)}" y2="${y(my)}" stroke="var(--grey)"/>`;
  for(const f of[0,.5,1]){const u=x0+(x1-x0)*f,w=y0+(y1-y0)*f;g+=`<text x="${x(u)}" y="${H-B+18}" text-anchor="${f===0?'start':f===1?'end':'middle'}" fill-opacity=".75">${u.toFixed(xm.k==='ctr'?1:0)}%</text><text x="${L-7}" y="${y(w)+4}" text-anchor="end" fill-opacity=".75">${w.toFixed(0)}%</text>`}
  g+=`<text x="${L+(W-L-R)/2}" y="${H-6}" text-anchor="middle">${xm.n} →</text><text x="0" y="12">↑ 平均視聴割合</text>`;
  pts=b.map(v=>({v,x:x(xm.g(v)),y:y(v.avp),r:4+10*Math.sqrt(v.views/vm)})).sort((p,q)=>q.r-p.r);
  g+=pts.map(p=>`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${p.r.toFixed(1)}" fill="var(--key)" fill-opacity=".72" stroke="var(--bg)" stroke-width="1.5"/>`).join('');
  const halo='paint-order="stroke" stroke="var(--soft)" stroke-width="4" font-weight="700"';
  if(x(mx)-L>112)g+=`<text x="${L+8}" y="${T+18}" ${halo}>${sh?'出だしを見直す候補':'題名・サムネを見直す候補'.slice(0,x(mx)-L>175?99:0)||'入口を見直す候補'}</text>`;
  if(W-R-x(mx)>112)g+=`<text x="${W-R-8}" y="${H-B-10}" text-anchor="end" ${halo}>途中の離脱を見直す候補</text><text x="${W-R-8}" y="${T+18}" text-anchor="end" ${halo}>どちらも高い</text>`;
  svg.innerHTML=g+'<circle id="ring" fill="none" stroke="var(--hot)" stroke-width="3" visibility="hidden"/>';
  svg.dataset.x=xm.k}

function report(){
  const a=inType().filter(v=>v.views!=null).sort((x,y)=>y.views-x.views),c=compare(),whole=S.type==='すべて'&&D.sum,tot=k=>whole?D.sum[k]:sum(inType(),k),tr=trend();
  const l=[`■ チャンネル分析（${D.range}）`,S.type==='すべて'?'対象: すべての動画':`対象: ${S.type}`,'','【全体】',`${D.vName}: ${F.int(tot('views'))}`];
  if(D.at.hours!=null)l.push(`総再生時間: ${F.int(tot('hours'))}時間`);
  if(D.at.subs!=null)l.push(`${whole?'登録者の増減':'動画からの登録者'}: ${F.sg(tot('subs'))}`);
  if(tr)l.push(`チャンネル全体の直近7日の${D.total.name}: ${F.int(tr.a)}（${trendWord(tr)}）`);
  l.push('','【伸びた動画】',...a.slice(0,5).map((v,i)=>`${i+1}. ${v.title||v.id}（${v.type}、${F.int(v.views)}回）`));
  if(c.rows.length)l.push('',`【手がかり】${c.t}の上位${c.n}本と残り${c.a.length-c.n}本の比較（視聴${S.min.toLocaleString()}回以上）`,...c.rows.slice(0,3).map(r=>`・${r.m.n}: ${r.m.f(r.x)} / ${r.m.f(r.y)}（${diffM(r)}）`),'※一緒に動いている数字で、原因とは限りません。');
  $('rep').textContent=l.join('\n')}

/* ---------- 動画の詳しい数字 ---------- */
function detail(id){
  const v=D.vids.find(x=>x.id===id);if(!v)return;
  const ms=CMP.filter(m=>D.at[m.k]!=null&&m.k!=='len'),n=D.vids.filter(x=>x.type===v.type&&enough(x)).length,s=D.graph?.by.get(v.id);
  const row=m=>`<tr><td>${m.n}</td><td>${m.f(m.g(v))}${mark(v,m)}</td><td>${m.f(typeMed(v.type,m))}</td></tr>`;
  const url=/^[\w-]{11}$/.test(v.id)?`<a href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener">YouTubeで見る</a>`:'';
  $('dlg').innerHTML=`<div class="dh"><div><h2 id="dlgT">${esc(v.title||'（題名なし）')}</h2><p class="mute">${F.t(v.len)}・${F.d(v.pub)}${v.views==null?'・この期間の視聴なし':''}</p></div><button id="shut">閉じる</button></div>
  <div class="fix"><label>種類 <select id="fix">${TYPES.map(t=>`<option${t===v.type?' selected':''}>${t}</option>`).join('')}</select></label><span class="mute">${v.fixed?'手で直した種類です':v.guess?'長さと題名からの推測です':'CSVの数字から判定'}</span>${url}</div>
  ${s?`<strong>日ごとの${esc(D.graph.name)}</strong><svg id="dl" role="img" aria-label="この動画の日ごとの推移"></svg>`:''}
  <table class="dt"><tr><th>比べられる数字</th><th>この動画</th><th>${v.type}の真ん中（${n}本）</th></tr>${ms.map(row).join('')}</table>
  ${enough(v)?'':`<p class="note">視聴が${S.min.toLocaleString()}回に届かないため、率は大きくぶれます。▲▼は付けていません。</p>`}
  <details><summary>CSVの数字をすべて見る</summary><table class="dt">${D.head.map((h,i)=>i===D.at.title?'':`<tr><td>${esc(h)}</td><td>${esc((v.raw[i]??'').trim()||'—')}</td></tr>`).join('')}</table></details>`;
  if(!$('dlg').open)$('dlg').showModal();
  $('shut').onclick=()=>$('dlg').close();
  $('fix').onchange=e=>{fixes[v.id]=e.target.value;try{localStorage.setItem('yt-type-fix',JSON.stringify(fixes))}catch{}reclass();render();detail(v.id);$('fix').focus()};
  if(s){const g=$('dl'),W=g.clientWidth,H=130,mx=nice(Math.max(...s.map(q=>q.v||0))),d0=s[0].d,d1=Math.max(s.at(-1).d,d0+DAY),x=d=>44+(d-d0)/(d1-d0)*(W-50),y=q=>8+(1-(q||0)/mx)*(H-34);
    g.innerHTML=`<line x1="44" x2="${W-6}" y1="${y(0)}" y2="${y(0)}" stroke="var(--grey)"/><text x="38" y="${y(mx)+6}" text-anchor="end">${F.int(mx)}</text><text x="38" y="${y(0)+4}" text-anchor="end">0</text><text x="44" y="${H-3}">${F.md(d0)}</text><text x="${W-6}" y="${H-3}" text-anchor="end">${F.md(d1)}</text><path d="M${s.map(q=>x(q.d).toFixed(1)+' '+y(q.v).toFixed(1)).join('L')}" fill="none" stroke="var(--key)" stroke-width="2.5"/>`;
    g.onpointermove=e=>{const X=e.clientX-g.getBoundingClientRect().left,q=s.reduce((a,b)=>Math.abs(x(b.d)-X)<Math.abs(x(a.d)-X)?b:a);g.nextElementSibling;tip(e,`${F.d(q.d)}<br><b>${F.int(q.v)}</b>`,$('dlg'))};g.onpointerleave=hide}}

/* ---------- 操作 ---------- */
function tip(e,html,host=document.body){const t=$('tip');host.append(t);t.innerHTML=html;t.hidden=false;const r=t.getBoundingClientRect();
  t.style.left=Math.max(8,Math.min(innerWidth-r.width-8,e.clientX+14))+'px';t.style.top=(e.clientY-r.height-14<8?e.clientY+18:e.clientY-r.height-14)+'px'}
const hide=()=>{$('tip').hidden=true};
$('dlg').addEventListener('close',()=>{document.body.append($('tip'));hide()});
$('dlg').addEventListener('click',e=>{if(e.target===$('dlg'))$('dlg').close()});
$('day').addEventListener('pointermove',e=>{if(!dayGeo)return;const X=e.clientX-$('day').getBoundingClientRect().left,q=dayGeo.p.reduce((a,b)=>Math.abs(dayGeo.x(b.d)-X)<Math.abs(dayGeo.x(a.d)-X)?b:a),v=dayGeo.pubs.get(q.d);
  const c=$('cur');c.setAttribute('x1',dayGeo.x(q.d));c.setAttribute('x2',dayGeo.x(q.d));c.setAttribute('visibility','visible');
  tip(e,`${F.d(q.d)}<br><b>${esc(D.total.name)} ${F.int(q.v)}</b>${v?'<br>公開: '+v.slice(0,3).map(z=>esc((z.title||z.id).slice(0,28))).join('<br>')+(v.length>3?`<br>ほか${v.length-3}本`:''):''}`)});
$('day').addEventListener('pointerleave',()=>{hide();$('cur')?.setAttribute('visibility','hidden')});
const near=e=>{const r=$('sc').getBoundingClientRect(),X=e.clientX-r.left,Y=e.clientY-r.top;let b=null,d=26;for(const p of pts){const k=Math.hypot(p.x-X,p.y-Y);if(k<d){d=k;b=p}}return b};
$('sc').addEventListener('pointermove',e=>{const p=near(e),g=$('ring');if(!p){hide();g?.setAttribute('visibility','hidden');return}
  for(const[k,z]of[['cx',p.x],['cy',p.y],['r',p.r+3],['visibility','visible']])g.setAttribute(k,z);
  const m=CMP.find(z=>z.k===$('sc').dataset.x);tip(e,`<b>${esc((p.v.title||p.v.id).slice(0,50))}</b><br>視聴 ${F.int(p.v.views)}回<br>${m.n} ${m.f(m.g(p.v))}<br>平均視聴割合 ${F.pct(p.v.avp)}`)});
$('sc').addEventListener('pointerleave',()=>{hide();$('ring')?.setAttribute('visibility','hidden')});
$('sc').addEventListener('click',e=>{const p=near(e);if(p){hide();detail(p.v.id)}});
$('tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(b){S.type=b.dataset.t;S.show=10;render();$('tabs').querySelector(`[data-t="${S.type}"]`)?.focus()}});
$('list').addEventListener('click',e=>{const b=e.target.closest('button');if(b)detail(b.dataset.id)});
$('sort').onchange=e=>{S.sort=e.target.value;S.show=10;list()};
$('q').oninput=e=>{S.q=e.target.value;S.show=10;list()};
$('min').onchange=e=>{S.min=+e.target.value;render()};
$('span').onchange=e=>{S.span=+e.target.value;day()};
$('more').onclick=()=>{S.show+=30;list()};
$('copy').onclick=async()=>{let ok=true;try{await navigator.clipboard.writeText($('rep').textContent)}catch{ok=false;getSelection().selectAllChildren($('rep'))}
  $('copy').textContent=ok?'コピーしました':'選択しました。Ctrl+Cでコピー';setTimeout(()=>$('copy').textContent='まとめをコピー',2500)};
const say=(t,err)=>{const m=$('msg');m.hidden=!t;m.textContent=t;m.className=err?'err':''};
async function open(files){
  if(!files.length)return;
  try{let texts=[];for(const f of files){const b=await f.arrayBuffer(),u=new Uint8Array(b);if(u[0]===0x50&&u[1]===0x4b){if(/\.xlsx$/i.test(f.name))throw Error('Excelのファイルは開けません。CSVかzipを選んでください。');texts.push(...await unzip(b))}else texts.push(decode(b))}
    const set=readSet(texts);load(set,files.length>1?`${files.length}つのファイル`:files[0].name.replace(/\.(zip|csv)$/i,''));
    const w=[];if(!D.total)w.push('「合計.csv」が無いので、日ごとの動きは出ていません。');
    if(D.at.stay==null)w.push('このCSVには「視聴を継続」が無いので、動画の種類は長さと題名からの推測です。違う物は動画を押して直せます。');
    say(w.join(' '))}
  catch(e){say(/[ぁ-ん]/.test(e.message)?e.message:'このファイルは読めませんでした。YouTube Studioで書き出したzipかCSVを選んでください。',true)}}
$('open').onclick=()=>$('pick').click();
$('pick').onchange=e=>{open([...e.target.files]);e.target.value=''};
let dragN=0;const isF=e=>e.dataTransfer?.types.includes('Files');
addEventListener('dragenter',e=>{if(isF(e)){dragN++;document.body.classList.add('drag')}});
addEventListener('dragleave',e=>{if(isF(e)&&--dragN<=0){dragN=0;document.body.classList.remove('drag')}});
addEventListener('dragover',e=>e.preventDefault());
addEventListener('drop',e=>{e.preventDefault();dragN=0;document.body.classList.remove('drag');open([...e.dataTransfer.files])});

$('ver').textContent=APP_VERSION;
let lastW=innerWidth;const ro=new ResizeObserver(()=>{if(innerWidth!==lastW){lastW=innerWidth;hide();if(D){day();why()}}});ro.observe(document.body);

// ホーム画面に追加した時、電波がなくても開けるようにする(httpsかlocalhostの時だけ)
if('serviceWorker'in navigator&&location.protocol!=='file:'&&self===top)navigator.serviceWorker.register('sw.js').catch(()=>{});
