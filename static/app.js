const $=id=>document.getElementById(id);
const CSRF=(document.querySelector('meta[name="csrf-token"]')||{}).content||'';
if(new URLSearchParams(location.search).has('key')){
 try{const u=new URL(location.href);u.searchParams.delete('key');history.replaceState(null,'',u.toString())}catch(e){}
}

const t=$('t'),f=$('f'),b=$('b'),l=$('l'),m=$('m'),pg=$('pg'),pi=$('pi'),app=$('app');
const LABEL={waiting:'Waiting',skipped:'Skipped',duplicate:'Duplicate',converting:'Converting',searching:'Searching',downloading:'Downloading',done:'Saved','not found':'Not found',failed:'Failed'};
const ICON={done:'\u2713',duplicate:'\u2298',failed:'\u2715','not found':'?',waiting:'\u2022'};
let timer=null,rows=[],wasRunning=false,shown=0;
const EMO=['😄','🎉','🎶','💚','🔥','✨','🥳','🎧'],HAPPY=['😄','😎','🥳','🤩','😍'];
const ov=$('ov'),op=$('op'),DONE=['done','duplicate','failed','not found','skipped'],BUSY=['searching','downloading','converting'];

async function post(path,body={}){
 const res=await fetch(path,{
  method:'POST',
  headers:{'Content-Type':'application/json','X-CSRF-Token':CSRF},
  body:JSON.stringify(body)
 });
 return res.json();
}

t.addEventListener('input',()=>{
 const n=t.value.split('\n').filter(s=>s.trim()).length;
 $('c').textContent=n+(n===1?' song':' songs')+(n>100?' (only the first 100 will run)':'');
});
$('clr').onclick=()=>{t.value='';t.dispatchEvent(new Event('input'));t.focus()};
$('paste').onclick=async()=>{
 try{
  const txt=await navigator.clipboard.readText();
  if(txt){t.value=(t.value.trim()?t.value.replace(/\s+$/,'')+'\n':'')+txt.trim();t.dispatchEvent(new Event('input'))}
 }catch(e){t.focus()}
};
t.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.key==='Enter')b.click()});
f.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();b.click()}});

b.addEventListener('click',async e=>{
 const r=document.createElement('span');r.className='rip';
 const bb=b.getBoundingClientRect();r.style.cssText=`width:40px;height:40px;left:${e.clientX-bb.left-20}px;top:${e.clientY-bb.top-20}px`;
 b.append(r);setTimeout(()=>r.remove(),650);
 try{
  const j=await post('/start',{songs:t.value,folder:f.value});
  m.textContent=j.msg||'';
  if(j.msg&&j.msg.startsWith('Started')){rows=[];l.innerHTML='';shown=0;op.textContent='0%';pi.style.width='0%';ov.classList.remove('show');wasRunning=true}
  poll();
 }catch(err){m.textContent='Could not reach the app. Is the Python script still running?'}
});

function mkRow(k){
 const d=document.createElement('div');d.className='row waiting';d.style.animationDelay=Math.min(k*40,400)+'ms';
 d.innerHTML=stk(k)+'<div class=ic></div><div class=t><div class=n></div><div class=q></div><div class=track><i></i></div></div><span class=pill></span><button class="mini rty" hidden>Retry</button><button class=dots title="Other versions">\u22EE</button>';
 d.querySelector('.dots').onclick=e=>{e.stopPropagation();menu(d,k)};
 d.querySelector('.rty').onclick=async e=>{e.stopPropagation();wasRunning=true;await post('/retry',{i:k});poll()};
 return {d,rty:d.querySelector('.rty'),ic:d.querySelector('.ic'),n:d.querySelector('.n'),q:d.querySelector('.q'),bar:d.querySelector('.track i'),pill:d.querySelector('.pill'),st:''};
}

function countTo(v){
 const from=shown,t0=performance.now();shown=v;
 (function step(now){const k=Math.min((now-t0)/500,1);op.textContent=Math.round(from+(v-from)*k)+'%';if(k<1)requestAnimationFrame(step)})(t0);
}

function render(s){
 if(!s.items.length)return;
 const total=s.items.length;
 if(rows.length!==total){l.innerHTML='';rows=s.items.map((_,k)=>{const r=mkRow(k);l.append(r.d);return r})}
 let sum=0,fin=0,ok=0,dups=0,bad=0;
 s.items.forEach((i,k)=>{
  const r=rows[k],fd=DONE.includes(i.status),p=fd?100:(i.pct||0);
  sum+=p;if(fd)fin++;if(i.status==='done')ok++;if(i.status==='duplicate')dups++;if(i.status==='failed'||i.status==='not found')bad++;
  if(r.st!==i.status){
   const was=r.st;r.st=i.status;r.rty.hidden=!(i.status==='failed'||i.status==='not found');
   r.d.className='row '+(i.status==='not found'?'nf':i.status)+(was&&i.status==='done'?' pop':'');
   const busy=BUSY.includes(i.status);
   r.ic.className=busy?'eq':'ic';
   r.ic.innerHTML=busy?'<s></s><s></s><s></s>':(ICON[i.status]||'\u2022');
   if(was&&i.status==='done'){const e=document.createElement('span');e.className='emo';e.textContent=HAPPY[Math.floor(Math.random()*HAPPY.length)];r.d.append(e)}
  }
  r.n.textContent=i.found||i.query;
  r.q.textContent=(i.status==='failed'||i.status==='not found'||i.status==='duplicate')&&i.hint?i.hint:(i.found&&i.found!==i.query?'matched from: '+i.query:'');
  r.q.title=i.err||i.hint||'';
  r.bar.style.width=p+'%';
  r.pill.textContent=i.status==='downloading'?Math.round(p)+'%':(LABEL[i.status]||i.status);
 });
 const all=Math.round(sum/total);
 ov.classList.add('show');pi.style.width=all+'%';if(all!==shown)countTo(all);
 const rt=$('rt');rt.hidden=!bad||s.running||s.items.some(i=>i.status==='waiting'||BUSY.includes(i.status));rt.textContent='Retry '+bad+' failed';
 if(!s.running&&fin===total&&wasRunning){wasRunning=false;celebrate(ok,dups,total,s.folder)}
}

function celebrate(ok,dups,total,folder){
 if(!ok&&dups){m.textContent=`All ${dups} skipped (already on your Mac).`;return}
 if(!ok){m.textContent='Nothing was saved this time. Check the song names and try again.';return}
 m.textContent=`All done! ${ok} saved`+(dups?`, ${dups} duplicate${dups===1?'':'s'} skipped`:'')+` in ~/Music/${folder}`;
 const tz=document.createElement('div');tz.className='toast';
 tz.innerHTML='<span>😄</span> '+ok+' of '+total+' songs saved';
 document.body.append(tz);setTimeout(()=>tz.remove(),4300);
 for(let k=0;k<34;k++){
  const e=document.createElement('span');e.className='fx';e.textContent=EMO[Math.floor(Math.random()*EMO.length)];
  e.style.cssText=`left:${Math.random()*100}vw;font-size:${18+Math.random()*24}px;animation-delay:${Math.random()*.9}s;--dx:${(Math.random()-.5)*140}px;--r:${(Math.random()-.5)*70}deg`;
  document.body.append(e);setTimeout(()=>e.remove(),3700);
 }
}

async function poll(){
 clearTimeout(timer);
 try{
  const s=await (await fetch('/status')).json();
  if(s.running)wasRunning=true;
  const act=s.running||s.items.some(i=>BUSY.includes(i.status));
  render(s);app.classList.toggle('on',act);b.disabled=s.running;
  b.textContent=s.running?'Working...':'Download all';
  if(act)timer=setTimeout(poll,600);
 }catch(e){timer=setTimeout(poll,3000)}
}

const COL=['--pink','--cyan','--lime','--org','--vio'],ROT=[-7,5,-3,8,-6];
function stk(k){return `<svg class=stk style="color:var(${COL[k%5]});transform:rotate(${ROT[k%5]}deg)"><use href="#s${k%6}"/></svg>`}
function closeMenus(){document.querySelectorAll('.menu').forEach(m=>m.remove());document.querySelectorAll('.row.open').forEach(r=>r.classList.remove('open'))}
document.addEventListener('click',closeMenus);

async function menu(d,k){
 const had=d.querySelector('.menu');closeMenus();if(had)return;
 const m=document.createElement('div');m.className='menu';m.onclick=e=>e.stopPropagation();
 m.innerHTML='<div class=mh>Other versions of this song</div><div class=mi>Looking...</div>';
 d.append(m);d.classList.add('open');
 let list=[];try{list=await (await fetch('/alts?i='+k)).json()}catch(e){}
 const w=m.querySelector('.mi');
 if(!list.length){w.textContent='No other versions found.';return}
 w.remove();
 let last='';
 list.forEach(c=>{
  const kd=c.cur?'cur':c.kind;
  if(!c.cur&&kd!==last){last=kd;const h=document.createElement('div');h.className='mk';h.textContent=kd==='video'?'Video versions':'Audio versions';m.append(h)}
  const w=document.createElement('div');w.className='alt';
  w.innerHTML='<div class=ar><button class="mini pv" title="Preview">\u25B6</button><span class=al></span><a class=yt target=_blank rel=noopener title="Open on YouTube Music">\u2197</a></div>';
  w.querySelector('.al').textContent=(c.cur?'Current match: ':'')+c.label+(c.dur?'  \u00b7  '+c.dur:'');
  w.querySelector('.yt').href='https://music.youtube.com/watch?v='+c.vid;
  w.querySelector('.pv').onclick=()=>preview(w,c.vid);
  if(!c.cur){
   const g=document.createElement('button');g.className='mini get';g.textContent='Get';
   g.onclick=async()=>{closeMenus();wasRunning=true;await post('/alt',{vid:c.vid,label:c.label+(c.kind==='video'?' (video)':'')});poll()};
   w.querySelector('.ar').append(g);
  }
  m.append(w);
 });
}

function preview(w,vid){
 const had=w.querySelector('iframe');document.querySelectorAll('.menu iframe').forEach(f=>f.remove());
 if(had)return;
 if(typeof au!=='undefined')au.pause();
 const f=document.createElement('iframe');f.src='https://www.youtube.com/embed/'+vid+'?autoplay=1&rel=0&playsinline=1';
 f.allow='autoplay; encrypted-media';f.setAttribute('referrerpolicy','strict-origin-when-cross-origin');f.allowFullscreen=true;w.append(f);
}

async function reveal(folder){await post('/reveal',{folder})}

const bt=$('beats');for(let k=0;k<30;k++){const s=document.createElement('s');s.style.cssText=`--d:${(.35+Math.random()*.5).toFixed(2)}s;--h:${20+Math.random()*80|0}%`;bt.append(s)}
const tabs=document.querySelectorAll('.tabs button');
tabs.forEach(x=>x.onclick=()=>{
 tabs.forEach(y=>y.classList.toggle('on',y===x));
 const isLib=x.dataset.v==='vlib';
 $('vdl').hidden=isLib;$('vlib').hidden=!isLib;
 if(window.setCRTColor)window.setCRTColor(isLib?'#2B59C3':'#1D7496');
 if(isLib)loadLib();
});

const lib=$('lib'),au=$('au'),lq=$('lq'),ls=$('ls');
let LIB=[],queue=[],cur='';const shut=new Set();
const nm=fn=>fn.replace(/\.mp3$/i,'');
const split=fn=>{const n=nm(fn),i=n.indexOf(' - ');return i>0?[n.slice(i+3),n.slice(0,i)]:[n,'']};
const mb=b=>(b/1048576).toFixed(1)+' MB';
const url=(f,fn)=>'/f/'+encodeURIComponent(f)+'/'+encodeURIComponent(fn);
async function loadLib(force=false){try{LIB=await (await fetch('/lib'+(force?'?refresh=1':''))).json()}catch(e){LIB=[]}drawLib()}

$('rf').onclick=async()=>{
 $('rf').textContent='Syncing...';
 try{await post('/refresh');await loadLib(true)}finally{$('rf').textContent='Refresh'}
};

function drawLib(){
 const q=lq.value.trim().toLowerCase(),mode=ls.value;
 lib.innerHTML='';queue=[];
 [...LIB].sort((a,b)=>b.mtime-a.mtime).forEach(g=>{
  const fs=g.files.filter(f=>!q||nm(f).toLowerCase().includes(q));
  if(q&&!fs.length)return;
  const key=f=>mode==='az'?split(f)[0].toLowerCase():(split(f)[1]+' '+split(f)[0]).toLowerCase();
  fs.sort(mode==='new'?(a,b)=>g.meta[b][0]-g.meta[a][0]:(a,b)=>key(a).localeCompare(key(b)));
  const open=q||!shut.has(g.folder);
  const h=document.createElement('div');h.className='gh';
  h.innerHTML='<span class=car></span><b></b><i></i><span class=acts><button class=mini data-a=zip>Zip</button><button class=mini data-a=fnd>Finder</button><button class=mini data-a=del>Delete</button></span>';
  h.querySelector('.car').textContent=open?'\u25BE':'\u25B8';
  h.querySelector('b').textContent=g.folder;h.querySelector('i').textContent=g.files.length+(g.files.length===1?' song':' songs');
  h.onclick=e=>{const a=e.target.dataset.a;
   if(a==='zip')location.href='/zip/'+encodeURIComponent(g.folder);
   else if(a==='fnd')reveal(g.folder);
   else if(a==='del')delFolder(g.folder,g.files.length);
   else{shut.has(g.folder)?shut.delete(g.folder):shut.add(g.folder);drawLib()}};
  lib.append(h);
  if(!open)return;
  fs.forEach(fn=>{
   const n=queue.length,k=g.folder+'/'+fn,[t,a]=split(fn);queue.push({folder:g.folder,fn});
   const r=document.createElement('div');r.className='trk'+(cur===k?' cur':'');r.dataset.k=k;
   r.innerHTML='<span class=pn>\u25B6</span><span class=tt><b></b><small></small></span><span class=sz></span><button class=mini data-a=sh>Share</button><button class="mini x" data-a=rm title="Delete">\u2715</button>';
   r.querySelector('b').textContent=t;r.querySelector('small').textContent=a;r.querySelector('.sz').textContent=mb(g.meta[fn][1]);
   r.onclick=e=>{const x=e.target.dataset.a;if(x==='sh')share(g.folder,fn);else if(x==='rm')delSong(g.folder,fn);else play(n)};
   lib.append(r);
  });
 });
 if(!lib.children.length)lib.innerHTML=LIB.length?'<div id=empty>Nothing matches your search.</div>':'<div id=empty>No finished batches yet. Downloads show up here.</div>';
}

const idx=()=>queue.findIndex(x=>x.folder+'/'+x.fn===cur);
function mark(){document.querySelectorAll('.trk').forEach(r=>r.classList.toggle('cur',r.dataset.k===cur))}
function play(n){const x=queue[n];if(!x)return;cur=x.folder+'/'+x.fn;au.src=url(x.folder,x.fn);au.play();$('np').textContent=nm(x.fn);$('bar').classList.add('show');mark()}
function stop(){au.pause();au.removeAttribute('src');cur='';$('bar').classList.remove('show')}
au.onended=()=>{const i=idx();if(i>=0&&i+1<queue.length)play(i+1)};
au.onplay=()=>$('bar').classList.add('playing');au.onpause=()=>$('bar').classList.remove('playing');
$('pp').onclick=()=>au.paused?au.play():au.pause();
$('pv').onclick=()=>{const i=idx();if(i>0)play(i-1)};
$('nx').onclick=()=>{const i=idx();if(i>=0&&i+1<queue.length)play(i+1)};
au.ontimeupdate=()=>{$('sk').value=au.duration?au.currentTime/au.duration*1000:0};
$('sk').oninput=e=>{if(au.duration)au.currentTime=au.duration*e.target.value/1000};
lq.oninput=drawLib;ls.onchange=drawLib;

async function delSong(f,fn){
 if(!confirm('Delete "'+nm(fn)+'" from your Mac? This cannot be undone.'))return;
 if(cur===f+'/'+fn)stop();
 await post('/delete',{folder:f,file:fn});loadLib(true);
}
async function delFolder(f,n){
 if(!confirm('Delete all '+n+' songs in "'+f+'"? This cannot be undone.'))return;
 if(cur.startsWith(f+'/'))stop();
 await post('/deletefolder',{folder:f});loadLib(true);
}
async function share(f,fn){
 try{
  const file=new File([await (await fetch(url(f,fn))).blob()],fn,{type:'audio/mpeg'});
  if(navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file],title:nm(fn)});return}
 }catch(e){if(e.name==='AbortError')return}
 location.href=url(f,fn)+'?dl=1';
}

$('rt').onclick=async()=>{wasRunning=true;await post('/retry',{all:true});poll()};
$('ck').onclick=async()=>{
 $('cm').classList.add('show');$('cb').textContent='Checking... (can take up to a minute)';
 try{
  const r=await (await fetch('/check')).json();$('cb').innerHTML='';
  r.forEach(x=>{
   const d=document.createElement('div');d.className='chk '+(x.ok?'ok':'bad');
   d.innerHTML='<b></b><span></span><small></small>';
   d.querySelector('b').textContent=(x.ok?'\u2713 ':'\u2717 ')+x.name;
   d.querySelector('span').textContent=x.detail;
   d.querySelector('small').textContent=x.fix||'';
   $('cb').append(d);
  });
 }catch(e){$('cb').textContent='Could not run the check.'}
};
$('cm').onclick=e=>{if(e.target.id==='cm'||e.target.id==='cx')$('cm').classList.remove('show')};

poll();
