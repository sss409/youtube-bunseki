// YouTube StudioのCSVを読み、1画面にまとめる。CSVはこのブラウザの中だけで扱い、送らない
const APP_VERSION = '0.2.0'; console.info("YouTube分析 "+APP_VERSION);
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

let D=null;const S={type:'すべて',min:100,sort:'views',q:'',span:0};
const reclass=()=>{for(const v of D.vids)v.type=classify(v,D.at)};
const inType=()=>S.type==='すべて'?D.vids:D.vids.filter(v=>v.type===S.type);
const enough=v=>v.views!=null&&v.views>=S.min;
const whyType=()=>S.type!=='すべて'?S.type:TYPES.slice(0,3).map(t=>[t,sum(D.vids.filter(v=>v.type===t),'views')||0]).sort((a,b)=>b[1]-a[1])[0][0];
const medCache={};
const typeMed=(t,m)=>medCache[t+m.k]??=med(D.vids.filter(v=>v.type===t&&enough(v)).map(m.g));

// 率を比べる動画の条件。手で選ぶまでは、種類ごとに12本以上残る一番高い回数にする
function autoMin(){if(!S.set)S.min=[1000,500,100,50].find(m=>D.vids.filter(v=>v.type===whyType()&&v.views>=m&&!fresh(v)).length>=12)??50;$('min').value=S.min}
function load(set,name){
  if(!set.table){
    if(!D||!(set.total||set.graph))throw Error('「表データ.csv」が見つかりません。YouTube Studioで書き出したzipをそのまま開くか、中のCSVを3つまとめて選んでください。');
    if(set.total){D.total=set.total;S.span=set.total.pts.length>400?365:0}if(set.graph)D.graph=set.graph;render();return}
  D={...set.table,sum:set.table.total,total:set.total,graph:set.graph,name};
  document.body.classList.remove('blank');
  reclass();Object.assign(S,{type:'すべて',sort:'views',q:''});$('q').value='';
  S.set=false;autoMin();S.span=D.total?.pts.length>400?365:0;render()}

function trend(){
  const p=D.total?.pts;if(!p||p.length<14)return null;
  const a=p.slice(-7).reduce((x,y)=>x+(y.v||0),0),b=p.slice(-14,-7).reduce((x,y)=>x+(y.v||0),0);
  return b>0?{a,b,r:(a/b-1)*100}:null}
const trendWord=t=>Math.abs(t.r)<3?'前の7日とほぼ同じ':t.r>=100?`前の7日の${(t.a/t.b).toFixed(1)}倍`:`前の7日より${Math.abs(t.r).toFixed(0)}%${t.r>0?'多い':'少ない'}`;
/* ---------- 画面 ---------- */
const col=t=>`var(--t${TYPES.indexOf(t)})`;
const dot=t=>`<i class="dot" style="--c:${col(t)}"></i>`;
const fresh=v=>{const e=D.total?.pts.at(-1)?.d;return e!=null&&v.pub!=null&&v.pub>e-7*DAY};
const total=()=>D.sum?.views??sum(D.vids,'views')??0;
const share=t=>total()?(sum(D.vids.filter(v=>v.type===t),'views')||0)/total()*100:0;
const pc=n=>n>0&&n<1?'1%未満':n.toFixed(0)+'%';

function render(){
  for(const k in medCache)delete medCache[k];
  const p=D.total?.pts;D.range=p?.length?`${F.d(p[0].d)} 〜 ${F.d(p.at(-1).d)}`:'期間はCSVに入っていません';
  $('name').textContent=D.name;$('range').textContent=D.range;
  $('tabs').innerHTML=['すべて',...TYPES].map(t=>{const n=t==='すべて'?D.vids.length:D.vids.filter(v=>v.type===t).length;
    return n?`<button data-t="${t}" aria-pressed="${S.type===t}">${t==='すべて'?'':dot(t)}${t}<span class="n">${n}</span></button>`:''}).join('');
  kpi();day();mix();why();list()}

function kpi(){
  const a=inType(),whole=S.type==='すべて'&&D.sum,ok=a.filter(enough),tot=k=>whole?D.sum[k]:sum(a,k),mid=k=>whole&&D.sum[k]!=null?D.sum[k]:med(ok.map(v=>v[k]));
  const c=[['views',D.vName,F.int(tot('views'))],['subs','登録者の増減',F.sg(tot('subs'))],['hours','総再生時間',F.int(tot('hours'))+(tot('hours')==null?'':'<small>時間</small>')],
    S.type==='ショート'&&D.at.stay!=null?['stay','視聴を継続',F.pct(mid('stay'))]:['ctr','クリック率',F.pct(mid('ctr'))]];
  $('kpi').innerHTML=c.filter(x=>D.at[x[0]]!=null).map(x=>`<div><span>${esc(x[1])}</span><b>${x[2]}</b></div>`).join('')}

const nice=m=>{if(!(m>0))return 1;const e=10**Math.floor(Math.log10(m));return[1,1.2,1.6,2,3,4,5,6,8,10].find(x=>x*e>=m)*e};
let geo=null;
function buckets(p){ // 長い期間は週か月にまとめる。端数の日は古い側から落とす
  const n=p.length<=100?1:p.length<=800?7:30;if(n===1)return{n,b:p.map(q=>({d:q.d,e:q.d,v:q.v||0}))};
  const b=[];for(let i=p.length;i-n>=0;i-=n){const s=p.slice(i-n,i);b.unshift({d:s[0].d,e:s.at(-1).d,v:s.reduce((a,q)=>a+(q.v||0),0)})}return{n,b}}
function day(){
  const all=D.total?.pts,svg=$('day');geo=null;
  if(!all?.length){$('dayT').textContent='日ごとの推移';$('span').innerHTML=$('trend').innerHTML='';svg.innerHTML='<text x="0" y="30">「合計.csv」も一緒に開くと出ます</text>';return}
  const{n,b}=buckets(S.span?all.slice(-S.span):all),unit={1:'',7:'・週ごと',30:'・30日ごと'}[n];
  $('dayT').textContent=(S.type==='すべて'?'':'チャンネル全体の')+D.total.name+unit;
  const r=trend();$('trend').innerHTML=r?`<small>直近7日</small> <span class="${Math.abs(r.r)<3?'':r.r>0?'up':'dn'}">${Math.abs(r.r)<3?'横ばい':(r.r>0?'▲ ':'▼ ')+(r.r>=100?(r.a/r.b).toFixed(1)+'倍':Math.abs(r.r).toFixed(0)+'%')}</span>`:'';
  $('trend').title=r?'直近7日と、その前の7日の比較':'';
  const sp=[[28,'28日'],[90,'90日'],[365,'1年'],[0,'全部']].filter(([d])=>d<all.length);
  $('span').innerHTML=sp.length>1?sp.map(([d,t])=>`<button data-d="${d}" aria-pressed="${S.span===d}">${t}</button>`).join(''):'';
  const W=svg.clientWidth,H=svg.clientHeight;if(!W||!H)return;
  const L=66,B=24,T=22,mx=nice(Math.max(...b.map(q=>q.v))),bw=(W-L)/b.length,x=i=>L+i*bw,y=v=>T+(1-v/mx)*(H-T-B),gap=Math.min(3,bw*.25);
  let g='';for(const f of[0,.5,1])g+=`<line x1="${L}" x2="${W}" y1="${y(mx*f)}" y2="${y(mx*f)}" stroke="var(--rule)"/><text x="${L-8}" y="${y(mx*f)+5}" text-anchor="end">${F.int(mx*f)}</text>`;
  const top=b.reduce((m,q,i)=>q.v>b[m].v?i:m,0);
  g+=b.map((q,i)=>`<rect x="${(x(i)+gap/2).toFixed(1)}" y="${y(q.v).toFixed(1)}" width="${Math.max(1,bw-gap).toFixed(1)}" height="${Math.max(0,H-B-y(q.v)).toFixed(1)}" rx="${Math.min(3,bw/4)}" fill="${i===top?'var(--ink)':'var(--fill)'}"/>`).join('');
  const tx=Math.max(L+36,Math.min(W-36,x(top)+bw/2));g+=`<text x="${tx}" y="${Math.max(14,y(b[top].v)-6)}" text-anchor="middle" style="fill:var(--ink);font-weight:700">${F.int(b[top].v)}</text>`;
  const step=Math.max(1,Math.ceil(b.length/Math.max(2,W/105|0))),long=b.length*n>300;
  for(let i=0;i<b.length;i+=step){const s=long?F.d(b[i].d).replace(/\/\d+$/,''):F.md(b[i].d);if(x(i)+40<W)g+=`<text x="${i?x(i)+bw/2:L}" y="${H-4}" text-anchor="${i?'middle':'start'}">${s}</text>`}
  svg.innerHTML=g;geo={b,x,bw,L,n}}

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

const SORT={views:['視聴回数',v=>v.views,F.int],subs:['登録者',v=>v.subs,F.sg],stay:['視聴を継続',v=>v.stay,F.pct,1],ctr:['クリック率',v=>v.ctr,F.pct,1],avp:['視聴割合',v=>v.avp,F.pct,1],pub:['公開が新しい順',v=>v.pub,F.d]};
let order=[];
function list(){
  const opts=Object.keys(SORT).filter(k=>D.at[k]!=null&&!(k==='stay'&&!['すべて','ショート'].includes(S.type)));
  if(!opts.includes(S.sort))S.sort='views';
  $('sort').innerHTML=opts.map(k=>`<option value="${k}"${k===S.sort?' selected':''}>${SORT[k][0]}${k==='pub'?'':'の順'}</option>`).join('');
  const[,g,f,rate]=SORT[S.sort],q=norm(S.q),base=inType().filter(v=>!q||norm(v.title||'').includes(q));
  const a=base.filter(v=>g(v)!=null&&(!rate||enough(v))).sort((x,y)=>g(y)-g(x));
  if(q||S.type==='不明'){const s=new Set(a);a.push(...base.filter(v=>!s.has(v)))} // 数字の無い動画は、探す時と「不明」の時だけ
  order=a.map(v=>v.id);
  const byPub=S.sort==='pub',val=byPub?v=>v.views:g,mx=Math.max(1e-9,...a.map(v=>val(v)||0));
  $('list').innerHTML=(rate?`<li class="cond">視聴${S.min.toLocaleString()}回以上の動画</li>`:'')+(a.map(v=>`<li><button data-id="${esc(v.id)}"><span class="t">${esc(v.title||'（題名なし）')}</span><b>${(byPub?F.int:f)(val(v))}</b><div class="tr"><i style="--c:${col(v.type)};width:${Math.max(0,(val(v)||0)/mx*100).toFixed(1)}%"></i></div></button></li>`).join('')||'<li class="none">当てはまる動画がありません</li>');
  $('list').scrollTop=0;more(a.length)}
const more=n=>{$('more').hidden=n<=5;$('more').textContent=$('list').classList.contains('all')?'5本に戻す':`${n}本すべて見る`};

/* ---------- 動画1本 ---------- */
function detail(id){
  const v=D.vids.find(x=>x.id===id);if(!v)return;
  const i=order.indexOf(id),s=D.graph?.by.get(id),ok=enough(v)&&v.type!=='不明';
  const url=/^[\w-]{11}$/.test(id)?`<a href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">YouTubeで見る</a>`:'';
  const rows=CMP.filter(m=>D.at[m.k]!=null&&m.k!=='len'&&m.g(v)!=null).map(m=>{const x=m.g(v),c=ok?typeMed(v.type,m):null,mx=Math.max(x,c||0,1e-9)*1.08,k=c>0?x/c:null,up=k>=1.25,dn=k!=null&&k<=.75;
    return`<div class="mt"><div><span>${per1000(m.k)?SHORT[m.k]+'（視聴1,000回あたり）':SHORT[m.k]||m.n}</span><b class="${up?'up':dn?'dn':''}">${up?'▲ ':dn?'▼ ':''}${m.f(x)}</b>${c==null?'':`<small>ふつう ${m.f(c)}</small>`}</div><div class="mb"><i style="--c:${col(v.type)};width:${Math.max(0,x/mx*100).toFixed(1)}%"></i>${c>0?`<u style="left:${(c/mx*100).toFixed(1)}%"></u>`:''}</div></div>`}).join('');
  $('dlg').innerHTML=`<div class="dh"><div><button id="prev" ${i>0?'':'disabled'}>前</button><button id="next" ${i>=0&&i<order.length-1?'':'disabled'}>次</button></div><button data-x>閉じる</button></div>
  <h2 id="dlgT">${esc(v.title||'（題名なし）')}</h2>
  <div class="fix"><label>${dot(v.type)}<select id="fix" aria-label="動画の種類">${TYPES.map(t=>`<option${t===v.type?' selected':''}>${t}</option>`).join('')}</select></label>${v.fixed||!v.guess?'':'<span class="note">種類は推測</span>'}${url}</div>
  <div class="big"><div><span>視聴回数</span><b>${F.int(v.views)}</b></div><div><span>登録者</span><b>${F.sg(v.subs)}</b></div><div><span>長さ</span><b>${F.t(v.len)}</b></div></div>
  <p class="note">${v.pub==null?'公開日なし':F.d(v.pub)+' 公開'}${v.views!=null&&fresh(v)?'（7日以内。まだ伸びる途中）':''}</p>
  ${s?`<strong>${esc(D.graph.name)}の推移</strong><svg id="dl" role="img" aria-label="この動画の推移"></svg>`:''}
  ${rows}
  <p class="note">${v.views==null?'この期間の視聴はありません。':!enough(v)?`視聴が${S.min.toLocaleString()}回に届かず率がぶれるため、比べていません。`:ok?`縦の線と「ふつう」は、${v.type}の真ん中の値。▲▼は25%以上の差です。`:''}</p>
  <details><summary>CSVの数字をすべて見る</summary><table class="dt">${D.head.map((h,j)=>j===D.at.title?'':`<tr><td>${esc(h)}</td><td>${esc((v.raw[j]??'').trim()||'—')}</td></tr>`).join('')}</table></details>`;
  if(!$('dlg').open)$('dlg').showModal();$('dlg').scrollTop=0;
  $('prev').onclick=()=>detail(order[i-1]);$('next').onclick=()=>detail(order[i+1]);
  $('fix').onchange=e=>{fixes[id]=e.target.value;try{localStorage.setItem('yt-type-fix',JSON.stringify(fixes))}catch{}reclass();render();detail(id);$('fix').focus()};
  if(s){const{b}=buckets(s),g=$('dl'),W=g.clientWidth,H=130,mx=nice(Math.max(...b.map(q=>q.v))),L=62,bw=(W-L)/b.length,y=q=>8+(1-q/mx)*(H-34);
    g.innerHTML=[0,mx].map(q=>`<line x1="${L}" x2="${W}" y1="${y(q)}" y2="${y(q)}" stroke="var(--rule)"/><text x="${L-7}" y="${y(q)+5}" text-anchor="end">${F.int(q)}</text>`).join('')+b.map((q,j)=>`<rect x="${(L+j*bw).toFixed(1)}" y="${y(q.v).toFixed(1)}" width="${Math.max(1,bw*.8).toFixed(1)}" height="${(y(0)-y(q.v)).toFixed(1)}" fill="${col(v.type)}"/>`).join('')+`<text x="${L}" y="${H-4}">${F.d(b[0].d)}</text><text x="${W}" y="${H-4}" text-anchor="end">${F.d(b.at(-1).e)}</text>`}}

function report(){
  const a=inType().filter(v=>v.views!=null).sort((x,y)=>y.views-x.views),c=compare(),whole=S.type==='すべて'&&D.sum,tot=k=>whole?D.sum[k]:sum(inType(),k),r=trend();
  const l=[`■ ${D.name}`,`期間: ${D.range}`,`対象: ${S.type==='すべて'?'すべての動画':S.type}`,'','【全体】',`${D.vName}: ${F.int(tot('views'))}`];
  if(D.at.hours!=null)l.push(`総再生時間: ${F.int(tot('hours'))}時間`);
  if(D.at.subs!=null)l.push(`登録者の増減: ${F.sg(tot('subs'))}`);
  if(r)l.push(`チャンネル全体の直近7日の${D.total.name}: ${F.int(r.a)}（${trendWord(r)}）`);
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
  tip(e,`${F.d(q.d)}${geo.n>1?' 〜 '+F.md(q.e):''}<br><b>${F.int(q.v)}</b>${v.length?'<br>公開した動画'+(v.length>2?` ${v.length}本`:'')+v.slice(0,2).map(z=>'<br>・'+esc((z.title||z.id).slice(0,30))).join(''):''}`)});
$('day').addEventListener('pointerleave',hide);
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
const say=(t,err)=>{const m=$('msg');m.hidden=!t;m.firstElementChild.textContent=t;m.className=err?'err':'';if(D)day()};
$('msg').lastElementChild.onclick=()=>say('');
async function open(files){
  if(!files.length)return;
  try{const texts=[];for(const f of files){const b=await f.arrayBuffer(),u=new Uint8Array(b);if(u[0]===0x50&&u[1]===0x4b){if(/\.xlsx$/i.test(f.name))throw Error('Excelのファイルは開けません。CSVかzipを選んでください。');texts.push(...await unzip(b))}else texts.push(decode(b))}
    // 書き出したzipの名前から、期間を除いてチャンネル名らしい所を出す
    const z=files.length===1?files[0].name.replace(/\.(zip|csv)$/i,'').replace(/^(コンテンツ|Content)?[\s_]*\d{4}-\d\d-\d\d[\s_]*\d{4}-\d\d-\d\d[\s_]*/i,'').replace(/\s*\(\d+\)$/,'').trim():'';
    load(readSet(texts),z||'チャンネル分析');
    say(D.at.stay==null?'「視聴を継続」の列が無いので、動画の種類は長さからの推測です。':'')}
  catch(e){say(/[ぁ-ん]/.test(e.message)?e.message:'このファイルは読めませんでした。YouTube Studioで書き出したzipかCSVを選んでください。',true)}}
$('open').onclick=$('open2').onclick=()=>$('pick').click();
$('pick').onchange=e=>{open([...e.target.files]);e.target.value=''};
let dragN=0;const isF=e=>e.dataTransfer?.types.includes('Files');
addEventListener('dragenter',e=>{if(isF(e)){dragN++;document.body.classList.add('drag')}});
addEventListener('dragleave',e=>{if(isF(e)&&--dragN<=0){dragN=0;document.body.classList.remove('drag')}});
addEventListener('dragover',e=>e.preventDefault());
addEventListener('drop',e=>{e.preventDefault();dragN=0;document.body.classList.remove('drag');open([...e.dataTransfer.files])});
let last='';const ro=new ResizeObserver(()=>{const k=$('day').clientWidth+'x'+$('day').clientHeight;if(D&&k!==last){last=k;hide();day()}});ro.observe($('day'));

// ホーム画面に追加した時、電波がなくても開けるようにする(httpsかlocalhostの時だけ)
if('serviceWorker'in navigator&&location.protocol!=='file:'&&self===top)navigator.serviceWorker.register('sw.js').catch(()=>{});
