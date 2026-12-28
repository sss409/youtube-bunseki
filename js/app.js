// YouTube StudioのCSVを読み、1画面にまとめる。CSVはこのブラウザの中だけで扱い、送らない
const APP_VERSION = '0.3.0'; console.info("YouTube分析 "+APP_VERSION);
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

// 1回の書き出し(表、グラフ、合計のどれか)を読む
function readSet(texts){
  const set={total:[],graph:[]};
  for(const t of texts){
    const rows=parseCSV(t);if(rows.length<1)continue;
    const h=rows[0].map(norm),hasId=h.includes('コンテンツ');
    if(h.includes('日付'))set[hasId?'graph':'total'].push(...readSeries(rows,h,hasId));
    else if(hasId){if(set.table)throw Error('表データが2つ以上あります。書き出したzipのまま、まとめて落としてください。');set.table=readTable(rows,h)}}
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
  return{rows,head:rows[0].map(s=>s.trim()),at,total,vids,vName}}
const canon=n=>Object.keys(COL).find(k=>COL[k].includes(norm(n)))??norm(n);
function readSeries(rows,h,hasId){
  const di=h.indexOf('日付'),ii=h.indexOf('コンテンツ'),known=['日付','コンテンツ','動画のタイトル','動画公開時刻','長さ'];
  return h.map((x,mi)=>[x,mi]).filter(([x])=>x&&!known.includes(x)).map(([,mi])=>{
    const pts=[],by=new Map;
    for(const r of rows.slice(1)){const d=date(r[di]),x=String(r[mi]??''),v=x.includes(':')?dur(x):num(x);if(d==null)continue;
      if(hasId){const id=r[ii].trim();if(!by.has(id))by.set(id,[]);by.get(id).push({d,v})}else pts.push({d,v})}
    return{key:canon(rows[0][mi]),name:rows[0][mi].trim(),pts,by}})}

/* ---------- 書き出しをつなぐ ---------- */
// 同じ日は新しく読んだ方を使う
const joinPts=(a,b)=>[...new Map([...a,...b].map(q=>[q.d,q])).values()].sort((x,y)=>x.d-y.d);
function joinTable(a,b){ // 同じ期間の表は、動画IDで列を足し合わせる
  const id=x=>x.trim(),ai=a.at.id,bi=b.at.id,extra=b.head.map((h,i)=>[norm(h),i]).filter(([h])=>!a.head.some(x=>norm(x)===h)).map(([,i])=>i);
  const bm=new Map(b.rows.slice(1).map(r=>[id(r[bi]),r])),seen=new Set;
  const pos=a.head.map(h=>b.head.findIndex(x=>norm(x)===norm(h)));
  const rows=[[...a.rows[0],...extra.map(i=>b.rows[0][i])],...a.rows.slice(1).map(r=>{const k=id(r[ai]),m=bm.get(k);seen.add(k);return[...r.map((x,i)=>m&&pos[i]>=0?m[pos[i]]:x),...extra.map(i=>m?m[i]:'')]}),
    ...b.rows.slice(1).filter(r=>!seen.has(id(r[bi]))).map(r=>[...pos.map(i=>i<0?'':r[i]),...extra.map(i=>r[i])])];
  return readTable(rows,rows[0].map(norm))}
const idsOf=x=>new Set([...(x.table?.vids.map(v=>v.id)||[]),...x.graph.flatMap(g=>[...g.by.keys()])]);
function addSet(C,x){
  const ids=idsOf(x);
  if(ids.size&&C.ids.size&&![...ids].some(i=>C.ids.has(i)))return false; // 同じ動画が1本も無ければ別のチャンネル
  for(const i of ids)C.ids.add(i);
  for(const t of x.total){const o=C.series.get(t.key);C.series.set(t.key,{...t,pts:joinPts(o?.pts||[],t.pts)})}
  for(const g of x.graph){const o=C.vseries.get(g.key)||{key:g.key,name:g.name,by:new Map};for(const[i,p]of g.by)o.by.set(i,joinPts(o.by.get(i)||[],p));C.vseries.set(g.key,o)}
  if(x.table){
    let ds=x.total[0]?.pts.map(q=>q.d)||[];if(!ds.length)ds=[...(x.graph[0]?.by.values()||[])].flat().map(q=>q.d);
    const from=ds.length?ds.reduce((a,b)=>Math.min(a,b)):x.span?.[0]??null,to=ds.length?ds.reduce((a,b)=>Math.max(a,b)):x.span?.[1]??null;
    const o=C.periods.find(p=>p.from===from&&p.to===to);
    if(o)o.table=joinTable(o.table,x.table);else C.periods.push({from,to,table:x.table});
    C.periods.sort((a,b)=>(b.to??0)-(a.to??0)||(b.from??0)-(a.from??0))}
  return true}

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

let D=null;const S={type:'すべて',min:100,sort:'views',q:'',span:0};
const reclass=()=>{for(const p of D.periods)for(const v of p.table.vids)v.type=classify(v,p.table.at)};
const inType=()=>S.type==='すべて'?D.vids:D.vids.filter(v=>v.type===S.type);
const enough=v=>v.views!=null&&v.views>=S.min;
const whyType=()=>S.type!=='すべて'?S.type:TYPES.slice(0,3).map(t=>[t,sum(D.vids.filter(v=>v.type===t),'views')||0]).sort((a,b)=>b[1]-a[1])[0][0];
const medCache={};
const typeMed=(t,m)=>medCache[t+m.k]??=med(D.vids.filter(v=>v.type===t&&enough(v)).map(m.g));

// 率を比べる動画の条件。手で選ぶまでは、種類ごとに12本以上残る一番高い回数にする
function autoMin(){if(!S.set)S.min=[1000,500,100,50].find(m=>D.vids.filter(v=>v.type===whyType()&&v.views>=m&&!fresh(v)).length>=12)??50;$('min').value=S.min}
function load(sets,name){ // 同じチャンネルなら今の物に足し、違えば切り替える
  const fold=C=>{let w=[...sets],n;do{n=w.length;w=w.filter(x=>!addSet(C,x))}while(w.length&&w.length<n);return !w.length};
  const fresh0=()=>({ids:new Set,series:new Map,vseries:new Map,periods:[]});
  const N=fresh0();if(!fold(N))throw Error('別のチャンネルのCSVが混ざっています。1つのチャンネルずつ落としてください。');
  let note='';
  const same=D&&(!N.ids.size||[...N.ids].some(i=>D.ids.has(i)));
  if(same){const had=D.cur;fold(D);if(name)D.name=D.name===NONAME?name:D.name;use(D.periods.find(p=>p.from===had.from&&p.to===had.to));use(sets.some(x=>x.table)&&D.periods[0]||D.cur);note='今のデータに足しました。'}
  else{
    if(!N.periods.length)throw Error('「表データ.csv」が見つかりません。YouTube Studioで書き出したzipをそのまま開くか、中のCSVを3つまとめて選んでください。');
    if(D)note='別のチャンネルなので、切り替えました。';
    D={...N,name:name||NONAME};Object.assign(S,{type:'すべて',sort:'views',q:'',metric:null,top:false,set:false});$('q').value='';use(D.periods[0])}
  document.body.classList.remove('blank');render();return note}
const NONAME='チャンネル分析';
function use(p){ // 見る期間を選ぶ
  D.cur=p;const t=p.table;Object.assign(D,{head:t.head,at:t.at,vids:t.vids,sum:t.total,vName:t.vName});
  const n=p.from==null?0:p.to-p.from;
  D.prev=D.periods.filter(o=>o!==p&&o.to!=null&&o.to<p.from&&Math.abs(o.to-o.from-n)<=n*.1+DAY).sort((a,b)=>b.to-a.to)[0]||null;
  D.old=new Map((D.prev?.table.vids||[]).map(v=>[v.id,v]));
  reclass();S.span=n/DAY>400?365:0;autoMin()}
const within=a=>D.cur.from==null?a:a.filter(q=>q.d>=D.cur.from&&q.d<=D.cur.to);
const adds=n=>!/[%％率]|割合|平均|ユニーク|視聴者|リピーター/.test(n); // 日ごとの数字を足してよいか
const fmtOf=(k,n)=>k==='avd'?F.t:/[%％]/.test(n)?F.pct:adds(n)?F.int:x=>x>=100?F.int(x):F.one(x);
function pickMetric(){ // 推移に出せる指標
  D.keys=[...D.series.values()].filter(q=>within(q.pts).length).map(q=>q.key);
  if(!S.metric||(!D.keys.includes(S.metric)&&!Object.keys(KPI).includes(S.metric)))S.metric=['views','eng'].find(k=>D.keys.includes(k))||D.keys[0]||'views';
  const q=D.series.get(S.metric);D.total=q&&D.keys.includes(q.key)?{...q,pts:within(q.pts)}:null;
  const b=D.series.get(['views','eng'].find(k=>D.keys.includes(k)));D.base=b?{...b,pts:within(b.pts)}:null}

function trend(T=D.total){
  const p=T?.pts;if(!p||p.length<14||!adds(T.name))return null;
  const a=p.slice(-7).reduce((x,y)=>x+(y.v||0),0),b=p.slice(-14,-7).reduce((x,y)=>x+(y.v||0),0);
  return b>0?{a,b,r:(a/b-1)*100}:null}
const trendWord=t=>Math.abs(t.r)<3?'前の7日とほぼ同じ':t.r>=100?`前の7日の${(t.a/t.b).toFixed(1)}倍`:`前の7日より${Math.abs(t.r).toFixed(0)}%${t.r>0?'多い':'少ない'}`;
/* ---------- 画面 ---------- */
const col=t=>`var(--t${TYPES.indexOf(t)})`;
const dot=t=>`<i class="dot" style="--c:${col(t)}"></i>`;
const fresh=v=>{const e=D.cur.to;return e!=null&&v.pub!=null&&v.pub>e-7*DAY};
const total=()=>D.sum?.views??sum(D.vids,'views')??0;
const share=t=>total()?(sum(D.vids.filter(v=>v.type===t),'views')||0)/total()*100:0;
const pc=n=>n>0&&n<1?'1%未満':n.toFixed(0)+'%';

function render(){
  for(const k in medCache)delete medCache[k];
  const pr=p=>p.from==null?'期間は不明':`${F.d(p.from)} 〜 ${F.d(p.from).slice(0,5)===F.d(p.to).slice(0,5)?F.md(p.to):F.d(p.to)}`;D.range=pr(D.cur);
  $('name').textContent=D.name;
  $('range').innerHTML=D.periods.length>1?`<select id="per" aria-label="見る期間">${D.periods.map((p,i)=>`<option value="${i}"${p===D.cur?' selected':''}>${pr(p)}</option>`).join('')}</select>`:D.range;
  $('tabs').innerHTML=['すべて',...TYPES].map(t=>{const n=t==='すべて'?D.vids.length:D.vids.filter(v=>v.type===t).length;
    return n?`<button data-t="${t}" aria-pressed="${S.type===t}">${t==='すべて'?'':dot(t)}${t}<span class="n">${n}</span></button>`:''}).join('');
  pickMetric();kpi();day();mix();why();list()}

const KPI={views:['視聴回数',F.int],subs:['登録者の増減',F.sg],hours:['総再生時間',F.int],ctr:['クリック率',F.pct],stay:['視聴を継続',F.pct]};
function stat(T,k){ // 期間の合計。種類を選んでいる時、足せない数字は真ん中の値
  const whole=S.type==='すべて',a=whole?T.vids:T.vids.filter(v=>v.type===S.type);
  if(whole&&T.total?.[k]!=null)return T.total[k];
  return k==='ctr'||k==='stay'?med(a.filter(enough).map(v=>v[k])):sum(a,k)}
function kpi(){
  const keys=['views','subs','hours',S.type==='ショート'&&D.at.stay!=null?'stay':'ctr'].filter(k=>D.at[k]!=null);
  $('kpi').innerHTML=keys.map(k=>{const x=stat(D.cur.table,k),o=D.prev?stat(D.prev.table,k):null;let d='';
    if(x!=null&&o!=null){const pt=k==='ctr'||k==='stay',n=pt||k==='subs'?x-o:o>0?(x/o-1)*100:null;
      if(n!=null){const z=Math.abs(n)<(pt?.05:.5);d=`<em class="${z?'':n>0?'up':'dn'}">${z?'±0':(n>0?'▲':'▼')+(pt?Math.abs(n).toFixed(1)+'pt':k==='subs'?F.int(Math.abs(n)):Math.abs(n).toFixed(0)+'%')}</em>`}}
    return`<button data-k="${k}" aria-pressed="${S.metric===k}"><span>${k==='views'?esc(D.vName):KPI[k][0]}</span><b>${KPI[k][1](x)}${k==='hours'&&x!=null?'<small>時間</small>':''}</b>${d}</button>`}).join('');
  $('kpi').title=D.prev?`▲▼は ${F.d(D.prev.from)} 〜 ${F.d(D.prev.to)} との差`:''}

const nice=m=>{if(!(m>0))return 1;const e=10**Math.floor(Math.log10(m));return[1,1.2,1.6,2,3,4,5,6,8,10].find(x=>x*e>=m)*e};
let geo=null;
function buckets(p,add=true){ // 長い期間は週か30日にまとめる。足せない指標は平均にする。端数の日は古い側から落とす
  const n=p.length<=100?1:p.length<=800?7:30;if(n===1)return{n,b:p.map(q=>({d:q.d,e:q.d,v:q.v||0}))};
  const b=[];for(let i=p.length;i-n>=0;i-=n){const s=p.slice(i-n,i),t=s.reduce((a,q)=>a+(q.v||0),0);b.unshift({d:s[0].d,e:s.at(-1).d,v:add?t:t/n})}return{n,b}}
const STUDIO={views:'視聴回数',subs:'チャンネル登録者',hours:'総再生時間（単位: 時間）',ctr:'サムネイルのクリック率 (%)',stay:'視聴を継続 (%)'};
function day(){
  const T=D.total,all=T?.pts,svg=$('day'),V=D.vseries.get(S.metric),five=V&&S.top;geo=null;
  const names=new Map(D.keys.map(k=>[k,D.series.get(k).name]));if(!names.has(S.metric))names.set(S.metric,KPI[S.metric]?.[0]||S.metric);
  $('met').innerHTML=[...names].map(([k,n])=>`<option value="${esc(k)}"${k===S.metric?' selected':''}>${esc(n)}</option>`).join('');$('met').disabled=names.size<2;
  $('mode').innerHTML=V?[['','全体'],['1','上位5本']].map(([v,t])=>`<button data-m="${v}" aria-pressed="${!!v===S.top}">${t}</button>`).join(''):'';
  const show=(a,b,c)=>{svg.style.display=a?'':'none';$('five').hidden=!b;$('miss').hidden=!c};
  $('trend').innerHTML='';$('span').innerHTML='';
  if(!all&&!five){show(0,0,1);$('miss').innerHTML=`<p><b>「${esc(names.get(S.metric))}」の日ごとの数字が、読んだCSVにありません</b></p><p>Studioで、グラフの指標を「${esc(STUDIO[S.metric]||names.get(S.metric))}」にして同じ期間を書き出し、そのzipもここに落とすと出ます。</p>`;return}
  const len=all?.length||0,sp=[[28,'28日'],[90,'90日'],[365,'1年'],[0,'全部']].filter(([d])=>d<len);
  $('span').innerHTML=sp.length>1?sp.map(([d,t])=>`<button data-d="${d}" aria-pressed="${S.span===d}">${t}</button>`).join(''):'';
  if(five){show(0,1,0);fiveRows(V);return}
  show(1,0,0);
  const add=adds(T.name),f=fmtOf(T.key,T.name),{n,b}=buckets(S.span?all.slice(-S.span):all,add);
  const r=trend(),u=n===7?(add?'週ごと':'週の平均'):n===30?(add?'30日ごと':'30日の平均'):'';
  $('trend').innerHTML=(u?`<small>${u}</small> `:'')+(r?`<small>直近7日</small> <span class="${Math.abs(r.r)<3?'':r.r>0?'up':'dn'}">${Math.abs(r.r)<3?'横ばい':(r.r>0?'▲ ':'▼ ')+(r.r>=100?(r.a/r.b).toFixed(1)+'倍':Math.abs(r.r).toFixed(0)+'%')}</span>`:'')+(S.type==='すべて'?'':'<small>チャンネル全体</small>');
  $('trend').title=r?'直近7日と、その前の7日の比較':'';
  const W=svg.clientWidth,H=svg.clientHeight;if(!W||!H)return;
  const lo=Math.min(0,...b.map(q=>q.v)),mx=nice(Math.max(...b.map(q=>q.v),-lo*.2)),mn=lo<0?-nice(-lo):0,L=66,B=24,Tp=22,bw=(W-L)/b.length,x=i=>L+i*bw,y=v=>Tp+(mx-v)/(mx-mn)*(H-Tp-B),gap=Math.min(3,bw*.25);
  let g='';for(const v of mn<0?[mn,0,mx]:[0,mx/2,mx])g+=`<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)"/><text x="${L-8}" y="${y(v)+5}" text-anchor="end">${f(v)}</text>`;
  const top=b.reduce((m,q,i)=>q.v>b[m].v?i:m,0);
  g+=b.map((q,i)=>`<rect x="${(x(i)+gap/2).toFixed(1)}" y="${y(Math.max(0,q.v)).toFixed(1)}" width="${Math.max(1,bw-gap).toFixed(1)}" height="${Math.abs(y(0)-y(q.v)).toFixed(1)}" rx="${Math.min(3,bw/4)}" fill="${i===top?'var(--ink)':'var(--fill)'}"/>`).join('');
  const tx=Math.max(L+36,Math.min(W-36,x(top)+bw/2));g+=`<text x="${tx}" y="${Math.max(14,y(b[top].v)-6)}" text-anchor="middle" style="fill:var(--ink);font-weight:700">${f(b[top].v)}</text>`;
  const step=Math.max(1,Math.ceil(b.length/Math.max(2,W/105|0))),long=b.length*n>300;
  for(let i=0;i<b.length;i+=step){const s=long?F.d(b[i].d).replace(/\/\d+$/,''):F.md(b[i].d);if(x(i)+40<W)g+=`<text x="${i?x(i)+bw/2:L}" y="${H-4}" text-anchor="${i?'middle':'start'}">${s}</text>`}
  svg.innerHTML=g;geo={b,x,bw,L,n,f}}
// 上位5本の推移。高さは5本で共通
function fiveRows(V){
  const add=adds(V.name),f=fmtOf(V.key,V.name),a=[...V.by].map(([id,p])=>{p=within(p);if(S.span)p=p.slice(-S.span);return{v:D.vids.find(v=>v.id===id),id,b:buckets(p,add).b,t:p.reduce((s,q)=>s+(q.v||0),0)/(add?1:p.length||1)}}).filter(q=>q.b.length).sort((x,y)=>y.t-x.t).slice(0,5);
  const mx=Math.max(1e-9,...a.flatMap(q=>q.b.map(z=>z.v)));
  $('five').innerHTML=a.map(q=>`<button data-id="${esc(q.id)}"${q.v?'':' disabled'}><span class="t">${esc(q.v?.title||q.id)}</span><svg viewBox="0 0 ${q.b.length} 100" preserveAspectRatio="none" aria-hidden="true">${q.b.map((z,i)=>{const h=Math.max(0,z.v)/mx*100;return`<rect x="${i+.1}" width=".8" y="${(100-h).toFixed(1)}" height="${h.toFixed(1)}" fill="${col(q.v?.type||'不明')}"/>`}).join('')}</svg><b>${f(q.t)}</b></button>`).join('')||'<p class="none">この期間の数字がありません</p>'}

function mix(){
  const a=TYPES.map(t=>[t,share(t)]).filter(q=>q[1]>0),s=a.reduce((x,q)=>x+q[1],0)||1,R=42,C=2*Math.PI*R;let o=0;
  const off=t=>S.type!=='すべて'&&S.type!==t?' class="off"':'';
  const arcs=a.map(([t,v])=>{const l=v/s*C,g=a.length>1?Math.min(2,l*.3):0,e=`<circle${off(t)} r="${R}" cx="60" cy="60" fill="none" stroke="${col(t)}" stroke-width="22" stroke-dasharray="${(l-g).toFixed(2)} ${(C-l+g).toFixed(2)}" stroke-dashoffset="${(-o).toFixed(2)}" transform="rotate(-90 60 60)"/>`;o+=l;return e}).join('');
  $('mix').innerHTML=`<svg viewBox="0 0 120 120" role="img" aria-label="種類ごとの視聴の割合">${arcs}</svg><ul>${a.map(([t,v])=>`<li${off(t)}>${dot(t)}${t}<b>${pc(v)}</b></li>`).join('')}</ul>`}

function compare(){
  const t=whyType(),a=D.vids.filter(v=>v.type===t&&enough(v)&&!fresh(v)).sort((x,y)=>y.views-x.views);
  if(a.length<8)return{t,a,rows:[]};
  const n=Math.max(3,Math.round(a.length/4)),A=a.slice(0,n),B=a.slice(n);
  const rows=cmpFor(t).filter(m=>!['share','com','like'].includes(m.k)).map(m=>({m,x:med(A.map(m.g)),y:med(B.map(m.g))})).filter(r=>r.x>0&&r.y>0).map(r=>({...r,r:r.x/r.y})).sort((p,q)=>Math.abs(Math.log(q.r))-Math.abs(Math.log(p.r)));
  return{t,a,n,rows}}
const SHORT={ctr:'クリック率',avp:'視聴割合',avd:'視聴時間',subs:'登録者',share:'共有',com:'コメント',len:'動画の長さ'},WORDS={len:['長い','短い'],avd:['長い','短い'],subs:['多い','少ない'],share:['多い','少ない'],com:['多い','少ない']};
const per1000=k=>['subs','share','com'].includes(k);
const diff=r=>{const w=WORDS[r.m.k]||['高い','低い'];return Math.abs(r.r-1)<.05?'ほぼ同じ':r.r>=2?r.r.toFixed(1)+'倍':Math.abs((r.r-1)*100).toFixed(0)+'%'+w[r.r>1?0:1]};
function why(){
  const c=compare(),k=c.a.length-(c.n||0);
  $('why').innerHTML=c.rows.length?`<div class="cap"><span>${dot(c.t)}${c.t}の上位${c.n}本</span><span><i class="dot" style="--c:var(--fill)"></i>ほかの${k}本</span></div>`+c.rows.slice(0,3).map(r=>{const m=Math.max(r.x,r.y),b=(v,z)=>`<span class="b"><i style="--c:${z};width:calc((100% - 66px)*${(v/m).toFixed(3)})"></i>${r.m.f(v)}</span>`;
    return`<div class="cr"><span>${SHORT[r.m.k]||r.m.n}</span><div class="bs">${b(r.x,col(c.t))}${b(r.y,'var(--fill)')}</div><strong>${diff(r)}</strong></div>`}).join(''):`<p class="none">${c.t}は比べられる動画が${c.a.length}本で、足りません（8本から）。「?」で視聴の条件を下げられます。</p>`}

const SORT={views:['視聴回数',v=>v.views,F.int],subs:['登録者',v=>v.subs,F.sg],stay:['視聴を継続',v=>v.stay,F.pct,1],ctr:['クリック率',v=>v.ctr,F.pct,1],avp:['視聴割合',v=>v.avp,F.pct,1],pub:['公開が新しい順',v=>v.pub,F.d],diff:['視聴の増減',v=>{const o=D.old.get(v.id);return o?.views!=null&&v.views!=null?v.views-o.views:null},F.sg]};
let order=[];
function list(){
  const opts=Object.keys(SORT).filter(k=>(k==='diff'?D.prev:D.at[k]!=null)&&!(k==='stay'&&!['すべて','ショート'].includes(S.type)));
  if(!opts.includes(S.sort))S.sort='views';
  $('sort').innerHTML=opts.map(k=>`<option value="${k}"${k===S.sort?' selected':''}>${SORT[k][0]}${k==='pub'?'':'の順'}</option>`).join('');
  const[,g,f,rate]=SORT[S.sort],q=norm(S.q),base=inType().filter(v=>!q||norm(v.title||'').includes(q));
  const a=base.filter(v=>g(v)!=null&&(!rate||enough(v))).sort((x,y)=>g(y)-g(x));
  if(q||S.type==='不明'){const s=new Set(a);a.push(...base.filter(v=>!s.has(v)))} // 数字の無い動画は、探す時と「不明」の時だけ
  order=a.map(v=>v.id);
  const byPub=S.sort==='pub',val=byPub?v=>v.views:g,mx=Math.max(1e-9,...a.map(v=>Math.abs(val(v)||0)));
  $('list').innerHTML=(rate?`<li class="cond">視聴${S.min.toLocaleString()}回以上の動画</li>`:'')+(a.map(v=>`<li><button data-id="${esc(v.id)}"><span class="t">${esc(v.title||'（題名なし）')}</span><b>${(byPub?F.int:f)(val(v))}</b><div class="tr"><i style="--c:${col(v.type)};width:${(Math.abs(val(v)||0)/mx*100).toFixed(1)}%"></i></div></button></li>`).join('')||'<li class="none">当てはまる動画がありません</li>');
  $('list').scrollTop=0;more(a.length);if($('all').open)table()}
const more=n=>{$('more').hidden=n<=5;$('more').textContent=$('list').classList.contains('all')?'5本に戻す':`${n}本すべて見る`};

/* ---------- 全部の指標の表 ---------- */
let tSort={i:-1,up:false};
function table(){
  const T=D.cur.table,skip=[T.at.id,T.at.title,T.at.pub,T.at.len],cols=T.head.map((h,i)=>[h,i]).filter(([,i])=>!skip.includes(i)).sort((x,y)=>(y[1]===T.at.views)-(x[1]===T.at.views));
  if(tSort.i<0||!cols.some(([,i])=>i===tSort.i)&&tSort.i<1000)tSort={i:T.at.views,up:false};
  const cell=s=>{s=String(s??'').trim();return s.includes(':')?dur(s):num(s)},show=s=>{s=String(s??'').trim();const n=num(s);return s===''?'—':n==null?esc(s):n.toLocaleString('ja-JP',{maximumFractionDigits:2})};
  const val=v=>tSort.i===1000?v.pub:tSort.i===1001?v.len:cell(v.raw[tSort.i]),q=norm(S.q);
  const a=inType().filter(v=>!q||norm(v.title||'').includes(q)).sort((x,y)=>{const m=val(x),n=val(y);return m==null?(n==null?0:1):n==null?-1:tSort.up?m-n:n-m});
  const th=(h,i)=>`<th aria-sort="${tSort.i===i?(tSort.up?'ascending':'descending'):'none'}"><button data-i="${i}">${esc(h)}${tSort.i===i?(tSort.up?' ▲':' ▼'):''}</button></th>`;
  $('allN').textContent=`${a.length}本・${D.range}`;
  $('allB').innerHTML=`<table><thead><tr><th class="ti">動画</th>${th('公開日',1000)}${th('長さ',1001)}${cols.map(([h,i])=>th(h,i)).join('')}</tr></thead><tbody>${T.total&&S.type==='すべて'&&!q?`<tr class="sum"><td class="ti">合計（チャンネル全体）</td><td></td><td></td>${cols.map(([,i])=>`<td>${show(T.total.raw[i])}</td>`).join('')}</tr>`:''}${a.map(v=>`<tr><td class="ti"><button data-id="${esc(v.id)}">${dot(v.type)}<span>${esc(v.title||'（題名なし）')}</span></button></td><td>${v.pub==null?'—':F.d(v.pub)}</td><td>${F.t(v.len)}</td>${cols.map(([,i])=>`<td>${show(v.raw[i])}</td>`).join('')}</tr>`).join('')}</tbody></table>`}

/* ---------- 動画1本 ---------- */
function detail(id){
  const v=D.vids.find(x=>x.id===id);if(!v)return;
  const i=order.indexOf(id),ss=[...D.vseries.values()].map(g=>({...g,p:within(g.by.get(id)||[])})).filter(g=>g.p.length),s=ss.find(g=>g.key===S.metric)||ss[0],ok=enough(v)&&v.type!=='不明';
  const real=/^[\w-]{11}$/.test(id),url=real?`<a href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">YouTubeで開く</a>`:'';
  // 再生画面はここだけ。YouTubeに渡るのは動画のIDと、このアプリのアドレス
  const play=real&&v.pub!=null&&v.pub<=Date.now()?`<iframe class="play" title="動画の再生" src="https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1" referrerpolicy="strict-origin-when-cross-origin" allow="fullscreen; encrypted-media; picture-in-picture" allowfullscreen></iframe>`:'';
  const rows=CMP.filter(m=>D.at[m.k]!=null&&m.k!=='len'&&m.g(v)!=null).map(m=>{const x=m.g(v),c=ok?typeMed(v.type,m):null,mx=Math.max(x,c||0,1e-9)*1.08,k=c>0?x/c:null,up=k>=1.25,dn=k!=null&&k<=.75;
    return`<div class="mt"><div><span>${per1000(m.k)?SHORT[m.k]+'（視聴1,000回あたり）':SHORT[m.k]||m.n}</span><b class="${up?'up':dn?'dn':''}">${up?'▲ ':dn?'▼ ':''}${m.f(x)}</b>${c==null?'':`<small>ふつう ${m.f(c)}</small>`}</div><div class="mb"><i style="--c:${col(v.type)};width:${Math.max(0,x/mx*100).toFixed(1)}%"></i>${c>0?`<u style="left:${(c/mx*100).toFixed(1)}%"></u>`:''}</div></div>`}).join('');
  $('dlg').innerHTML=`<div class="dh"><div><button id="prev" ${i>0?'':'disabled'}>前</button><button id="next" ${i>=0&&i<order.length-1?'':'disabled'}>次</button></div><button data-x>閉じる</button></div>
  <h2 id="dlgT">${esc(v.title||'（題名なし）')}</h2>
  <div class="fix"><label>${dot(v.type)}<select id="fix" aria-label="動画の種類">${TYPES.map(t=>`<option${t===v.type?' selected':''}>${t}</option>`).join('')}</select></label>${v.fixed||!v.guess?'':'<span class="note">種類は推測</span>'}${url}</div>
  <div class="${play?(v.type==='ショート'?'tall':'wide'):''}">${play}<div class="big"><div><span>視聴回数</span><b>${F.int(v.views)}</b></div><div><span>登録者</span><b>${F.sg(v.subs)}</b></div><div><span>長さ</span><b>${F.t(v.len)}</b></div></div></div>
  <p class="note">${v.pub==null?'公開日なし':F.d(v.pub)+' 公開'}${v.views!=null&&fresh(v)?'（7日以内。まだ伸びる途中）':''}</p>
  ${s?`<div class="dlh"><strong>推移</strong>${ss.length>1?`<select id="dm" aria-label="推移の指標">${ss.map(g=>`<option value="${esc(g.key)}"${g===s?' selected':''}>${esc(g.name)}</option>`).join('')}</select>`:esc(s.name)}</div><svg id="dl" role="img" aria-label="この動画の推移"></svg>`:'<p class="note">日ごとの推移は、書き出した時の上位5本だけがCSVに入っています。</p>'}
  ${rows}
  <p class="note">${v.views==null?'この期間の視聴はありません。':!enough(v)?`視聴が${S.min.toLocaleString()}回に届かず率がぶれるため、比べていません。`:ok?`縦の線と「ふつう」は、${v.type}の真ん中の値。▲▼は25%以上の差です。`:''}</p>
  <details><summary>CSVの数字をすべて見る</summary><table class="dt">${D.head.map((h,j)=>j===D.at.title?'':`<tr><td>${esc(h)}</td><td>${esc((v.raw[j]??'').trim()||'—')}</td></tr>`).join('')}</table></details>`;
  if(!$('dlg').open)$('dlg').showModal();$('dlg').scrollTop=0;
  $('prev').onclick=()=>detail(order[i-1]);$('next').onclick=()=>detail(order[i+1]);
  $('fix').onchange=e=>{fixes[id]=e.target.value;try{localStorage.setItem('yt-type-fix',JSON.stringify(fixes))}catch{}reclass();render();detail(id);$('fix').focus()};
  if($('dm'))$('dm').onchange=e=>line(ss.find(g=>g.key===e.target.value));
  const line=s=>{const f=fmtOf(s.key,s.name),{b}=buckets(s.p,adds(s.name)),g=$('dl'),W=g.clientWidth,H=130,mx=nice(Math.max(...b.map(q=>q.v))),L=62,bw=(W-L)/b.length,y=q=>8+(1-Math.max(0,q)/mx)*(H-34);
    g.innerHTML=[0,mx].map(q=>`<line x1="${L}" x2="${W}" y1="${y(q)}" y2="${y(q)}" stroke="var(--rule)"/><text x="${L-7}" y="${y(q)+5}" text-anchor="end">${f(q)}</text>`).join('')+b.map((q,j)=>`<rect x="${(L+j*bw).toFixed(1)}" y="${y(q.v).toFixed(1)}" width="${Math.max(1,bw*.8).toFixed(1)}" height="${(y(0)-y(q.v)).toFixed(1)}" fill="${col(v.type)}"/>`).join('')+`<text x="${L}" y="${H-4}">${F.d(b[0].d)}</text><text x="${W}" y="${H-4}" text-anchor="end">${F.d(b.at(-1).e)}</text>`};
  if(s)line(s)}

function report(){
  const a=inType().filter(v=>v.views!=null).sort((x,y)=>y.views-x.views),c=compare(),whole=S.type==='すべて'&&D.sum,tot=k=>whole?D.sum[k]:sum(inType(),k),r=trend(D.base);
  const l=[`■ ${D.name}`,`期間: ${D.range}`,`対象: ${S.type==='すべて'?'すべての動画':S.type}`,'','【全体】',`${D.vName}: ${F.int(tot('views'))}`];
  if(D.prev){const o=stat(D.prev.table,'views'),n=stat(D.cur.table,'views');if(o>0)l.push(`前の期間（${F.d(D.prev.from)} 〜 ${F.d(D.prev.to)}）との比較: ${n>=o?'+':'-'}${Math.abs((n/o-1)*100).toFixed(0)}%`)}
  if(D.at.hours!=null)l.push(`総再生時間: ${F.int(tot('hours'))}時間`);
  if(D.at.subs!=null)l.push(`登録者の増減: ${F.sg(tot('subs'))}`);
  if(r)l.push(`チャンネル全体の直近7日の${D.base.name}: ${F.int(r.a)}（${trendWord(r)}）`);
  if(S.type==='すべて')l.push('視聴の内訳: '+TYPES.filter(t=>share(t)>0).map(t=>`${t} ${pc(share(t))}`).join('、'));
  l.push('','【伸びた動画】',...a.slice(0,5).map((v,i)=>`${i+1}. ${v.title||v.id}（${v.type}、${F.int(v.views)}回）`));
  if(c.rows.length)l.push('',`【伸びた動画の特徴】${c.t}の上位${c.n}本 / ほかの${c.a.length-c.n}本`,...c.rows.slice(0,3).map(q=>`・${q.m.n}: ${q.m.f(q.x)} / ${q.m.f(q.y)}（上位が${diff(q)}）`),'※一緒に動いている数字で、原因とは限りません。');
  return l.join('\n')}

/* ---------- 操作 ---------- */
function tip(e,html){const t=$('tip');t.innerHTML=html;t.hidden=false;const r=t.getBoundingClientRect();
  t.style.left=Math.max(8,Math.min(innerWidth-r.width-8,e.clientX+14))+'px';t.style.top=(e.clientY-r.height-14<8?e.clientY+18:e.clientY-r.height-14)+'px'}
const hide=()=>{$('tip').hidden=true};
$('day').addEventListener('pointermove',e=>{if(!geo)return;const i=Math.floor((e.clientX-$('day').getBoundingClientRect().left-geo.L)/geo.bw),q=geo.b[i];if(!q)return hide();
  const v=inType().filter(z=>z.pub>=q.d&&z.pub<=q.e);
  tip(e,`${F.d(q.d)}${geo.n>1?' 〜 '+F.md(q.e):''}<br><b>${geo.f(q.v)}</b>${v.length?'<br>公開した動画'+(v.length>2?` ${v.length}本`:'')+v.slice(0,2).map(z=>'<br>・'+esc((z.title||z.id).slice(0,30))).join(''):''}`)});
$('day').addEventListener('pointerleave',hide);
$('kpi').onclick=e=>{const b=e.target.closest('button');if(b){S.metric=b.dataset.k;pickMetric();kpi();day();$('kpi').querySelector(`[data-k="${S.metric}"]`)?.focus()}};
$('met').onchange=e=>{S.metric=e.target.value;pickMetric();kpi();day()};
$('mode').onclick=e=>{const b=e.target.closest('button');if(b){S.top=!!b.dataset.m;day()}};
$('five').onclick=e=>{const b=e.target.closest('button');if(b)detail(b.dataset.id)};
$('range').onchange=e=>{S.metric=null;use(D.periods[+e.target.value]);render()};
$('full').onclick=()=>{table();$('all').showModal()};
$('allB').onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.id)return detail(b.dataset.id);const i=+b.dataset.i;tSort={i,up:tSort.i===i&&!tSort.up};table()};
$('dlg').addEventListener('close',()=>{$('dlg').innerHTML=''}); // 再生も止める
$('span').onclick=e=>{const b=e.target.closest('button');if(b){S.span=+b.dataset.d;day()}};
$('tabs').onclick=e=>{const b=e.target.closest('button');if(b){S.type=b.dataset.t;autoMin();render();$('tabs').querySelector(`[data-t="${S.type}"]`)?.focus()}};
$('list').onclick=e=>{const b=e.target.closest('button');if(b)detail(b.dataset.id)};
$('more').onclick=()=>{$('list').classList.toggle('all');more(order.length)};
$('sort').onchange=e=>{S.sort=e.target.value;list()};
$('q').oninput=e=>{S.q=e.target.value;list()};
$('min').onchange=e=>{S.min=+e.target.value;S.set=true;render();help()};
const help=()=>{const c=compare();$('helpB').innerHTML=`<p>${c.t}を視聴が多い順に並べ、上位4分の1とほかの動画の真ん中の値を比べて、差が大きい3つを出しています。</p><p>一緒に動いている数字で、伸びた原因とは言い切れません。登録者は視聴1,000回あたりの人数です。</p><p>公開から7日以内の動画は、まだ伸びる途中なので外しています。${S.type==='すべて'?'「すべて」の時は、視聴が一番多い種類を見ます。':''}</p>`};
$('whyQ').onclick=()=>{help();$('help').showModal()};
$('sum').onclick=()=>{$('repB').textContent=report();$('rep').showModal()};
for(const d of document.querySelectorAll('dialog'))d.addEventListener('click',e=>{if(e.target===d||e.target.closest('[data-x]'))d.close()});
$('copy').onclick=async()=>{let ok=true;try{await navigator.clipboard.writeText($('repB').textContent)}catch{ok=false;getSelection().selectAllChildren($('repB'))}
  $('copy').textContent=ok?'コピーしました':'選択しました。Ctrl+Cでコピー';setTimeout(()=>$('copy').textContent='コピーする',2500)};
const say=(t,err)=>{const m=$('msg');m.hidden=!t;m.firstElementChild.textContent=t;m.className=err?'err':'';clearTimeout(say.t);if(t&&!err)say.t=setTimeout(()=>say(''),6000)};
$('msg').lastElementChild.onclick=()=>say('');
async function open(files){
  if(!files.length)return;
  try{const sets=[],loose=[];let name='';
    // zipの名前「コンテンツ 開始_終了 チャンネル名」から、期間とチャンネル名を取る
    const label=n=>{const m=n.replace(/\.(zip|csv)$/i,'').match(/(\d{4}-\d\d-\d\d)[\s_]+(\d{4}-\d\d-\d\d)[\s_]*(.*)$/);return{span:m&&[date(m[1]),date(m[2])],name:m?m[3].replace(/\s*\(\d+\)$/,'').trim():''}};
    for(const f of files){const b=await f.arrayBuffer(),u=new Uint8Array(b);
      if(u[0]===0x50&&u[1]===0x4b){if(/\.xlsx$/i.test(f.name))throw Error('Excelのファイルは開けません。CSVかzipを選んでください。');const l=label(f.name);sets.push({...readSet(await unzip(b)),span:l.span});name||=l.name}
      else loose.push(decode(b))}
    if(loose.length)sets.push(readSet(loose));
    if(!sets.some(x=>x.table||x.total.length||x.graph.length))throw Error('YouTube Studioの「コンテンツ」の書き出しではないようです。zipをそのまま落としてください。');
    const note=load(sets,name);
    say(note+(D.at.stay==null?'「視聴を継続」の列が無いので、動画の種類は長さからの推測です。':''))}
  catch(e){say(/[ぁ-ん]/.test(e.message)?e.message:'このファイルは読めませんでした。YouTube Studioで書き出したzipかCSVを選んでください。',true)}}
$('open').onclick=$('open2').onclick=()=>$('pick').click();
$('pick').onchange=e=>{open([...e.target.files]);e.target.value=''};
let dragN=0;const isF=e=>e.dataTransfer?.types.includes('Files');
addEventListener('dragenter',e=>{if(isF(e)){dragN++;document.body.classList.add('drag')}});
addEventListener('dragleave',e=>{if(isF(e)&&--dragN<=0){dragN=0;document.body.classList.remove('drag')}});
addEventListener('dragover',e=>e.preventDefault());
addEventListener('drop',e=>{e.preventDefault();dragN=0;document.body.classList.remove('drag');open([...e.dataTransfer.files])});
let last='';const ro=new ResizeObserver(()=>{const k=$('dayBox').clientWidth+'x'+$('dayBox').clientHeight;if(D&&k!==last){last=k;hide();day()}});ro.observe($('dayBox'));

// ホーム画面に追加した時、電波がなくても開けるようにする(httpsかlocalhostの時だけ)
if('serviceWorker'in navigator&&location.protocol!=='file:'&&self===top)navigator.serviceWorker.register('sw.js').catch(()=>{});
