// 由手册 HTML 模板抽取的通用书壳；改 UI 时请同步维护。
export const CSS = String.raw`
:root{
  --bg:#f8fafc; --surface:#ffffff; --surface-2:#f1f5f9; --ink:#1e293b; --muted:#64748b;
  --border:#e2e8f0; --border-strong:#cbd5e1; --primary:#2563eb; --primary-soft:#eff6ff;
  --accent:#0f766e; --warn:#b45309; --warn-bg:#fffbeb; --warn-border:#f59e0b;
  --danger:#b91c1c; --danger-bg:#fef2f2; --code-bg:#0f172a; --code-ink:#e2e8f0;
  --scroll-thumb:#cbd5e1;
  --shadow:0 1px 2px rgba(15,23,42,.04),0 8px 24px rgba(15,23,42,.06);
  --sidebar-w:292px; --toc-w:232px; --content-w:1600px;
}
html[data-theme="dark"]{
  --bg:#0b1120; --surface:#0f172a; --surface-2:#111827; --ink:#e5e7eb; --muted:#94a3b8;
  --border:#1f2937; --border-strong:#334155; --primary:#60a5fa; --primary-soft:#172554;
  --accent:#2dd4bf; --warn:#fbbf24; --warn-bg:#2a2113; --warn-border:#d97706;
  --danger:#f87171; --danger-bg:#2a1215; --code-bg:#020617; --code-ink:#e2e8f0;
  --scroll-thumb:#475569;
  --shadow:0 1px 2px rgba(0,0,0,.3),0 8px 24px rgba(0,0,0,.25);
}
*{box-sizing:border-box}
*{scrollbar-width:thin;scrollbar-color:var(--scroll-thumb) transparent}
*::-webkit-scrollbar{width:10px;height:10px}
*::-webkit-scrollbar-track{background:transparent}
*::-webkit-scrollbar-thumb{background:var(--scroll-thumb);border-radius:999px;border:2px solid transparent;background-clip:content-box}
*::-webkit-scrollbar-thumb:hover{background:var(--border-strong);background-clip:content-box}
html{scroll-behavior:smooth;color-scheme:light}
html[data-theme="dark"]{color-scheme:dark}
body{
  margin:0;background:var(--bg);color:var(--ink);
  font:15px/1.85 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif;
  -webkit-font-smoothing:antialiased;
}
a{color:var(--primary);text-decoration:none}
a:hover{text-decoration:underline}
button,input,select{font:inherit;color:inherit}
.topbar{
  position:fixed;z-index:40;top:0;left:0;right:0;height:58px;display:flex;align-items:center;gap:14px;
  padding:0 18px;background:var(--surface);
  border-bottom:1px solid var(--border);
}
.brand{display:flex;align-items:center;gap:10px;font-weight:750;white-space:nowrap}
.brand-mark{
  width:30px;height:30px;border-radius:9px;background:linear-gradient(135deg,var(--primary),var(--accent));
  color:#fff;display:grid;place-items:center;font-size:12px;letter-spacing:.5px;box-shadow:var(--shadow);
}
.brand-mark svg{width:18px;height:18px}
.brand small{display:block;color:var(--muted);font-size:11px;font-weight:500;line-height:1.2}
.breadcrumb{display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden;white-space:nowrap;color:var(--muted);font-size:13px}
.breadcrumb b{color:var(--ink);font-weight:650}
.breadcrumb .sep{opacity:.45}
.breadcrumb .crumb{overflow:hidden;text-overflow:ellipsis}
.topbar .spacer{flex:1}
.book-select,.version-badge,.icon-btn{
  height:34px;border:1px solid var(--border);border-radius:9px;background:var(--surface);padding:0 10px;
}
.book-select{max-width:240px}
.version-select{max-width:190px;color:var(--warn);background:var(--warn-bg);border-color:var(--warn-border);font-weight:700}
.version-badge{
  display:inline-flex;align-items:center;gap:6px;color:var(--warn);background:var(--warn-bg);
  border-color:var(--warn-border);font-size:12px;font-weight:650;padding:0 10px;
}
.version-badge::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--warn)}
.icon-btn{width:36px;cursor:pointer;display:grid;place-items:center}
.icon-btn:hover{background:var(--surface-2)}
.icon-btn svg{width:18px;height:18px}
.menu-btn{display:none}
.layout{display:flex;padding-top:58px;min-height:100vh}
.sidebar{
  position:sticky;top:58px;flex:0 0 var(--sidebar-w);width:var(--sidebar-w);height:calc(100vh - 58px);
  overflow:auto;background:var(--surface-2);border-right:1px solid var(--border);padding:0 12px 40px;
}
.sidebar-search{position:sticky;top:0;z-index:2;background:var(--surface-2);padding:14px 4px 12px}
.search-icon{position:absolute;left:14px;top:11px;width:16px;height:16px;color:var(--muted);pointer-events:none}
.search-icon svg{width:16px;height:16px}
.sidebar-search input{
  width:100%;height:36px;border:1px solid var(--border);border-radius:9px;background:var(--surface);
  padding:0 12px 0 36px;outline:none;
}
.sidebar-search input:focus{border-color:var(--primary);box-shadow:0 0 0 3px var(--primary-soft)}
.search-results{display:none;margin:0 4px 12px;border:1px solid var(--border);border-radius:10px;background:var(--surface);overflow:auto;max-height:52vh}
.search-results a{display:block;padding:8px 10px;border-bottom:1px solid var(--border);color:var(--ink);font-size:12.5px;line-height:1.45}
.search-results a:last-child{border-bottom:0}
.search-results a:hover{background:var(--primary-soft);text-decoration:none}
.search-results b{display:block;font-size:12.5px;color:var(--primary)}
.search-results .snippet{display:block;color:var(--muted);font-size:11.5px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nav-part{margin:10px 4px 18px}
.nav-part-title{
  font-size:13px;font-weight:800;letter-spacing:0;color:var(--ink);
  padding:6px 8px 6px 10px;border-left:3px solid var(--primary);margin-left:2px;
}
.nav-chapter{margin:2px 0 8px}
.nav-chapter-title{
  font-size:12.5px;font-weight:650;color:var(--muted);padding:4px 8px 4px 12px;
  margin:5px 0 2px 2px;
}
.nav-link{
  display:flex;align-items:center;gap:8px;padding:6px 9px;border-radius:8px;color:var(--ink);
  font-size:13.5px;line-height:1.4;margin:1px 0;
}
.nav-chapter .nav-link{padding-left:22px}
.nav-part > .nav-link{padding-left:12px}
.nav-link:hover{background:var(--surface);text-decoration:none}
.nav-link.active{background:var(--primary-soft);color:var(--primary);font-weight:650}
.nav-link .no{color:var(--muted);font-size:11.5px;min-width:34px;font-variant-numeric:tabular-nums}
.nav-link.active .no{color:var(--primary)}
.badge{
  display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:999px;
  font-size:10.5px;font-weight:700;white-space:nowrap;
}
.badge-warn{background:var(--warn-bg);color:var(--warn);border:1px solid var(--warn-border)}
.main{flex:1;min-width:0}
.content{max-width:var(--content-w);width:100%;margin:0 auto;padding:34px 42px 90px}
.cover{
  border:1px solid var(--border);border-radius:18px;padding:34px 34px 28px;margin-bottom:38px;
  background:
    radial-gradient(900px 260px at 0% 0%,color-mix(in srgb,var(--primary) 12%,transparent),transparent),
    radial-gradient(700px 260px at 100% 100%,color-mix(in srgb,var(--accent) 12%,transparent),transparent),
    var(--surface);
  box-shadow:var(--shadow);
}
.cover-kicker{font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--primary)}
.cover h1{font-size:30px;line-height:1.35;margin:12px 0 12px;letter-spacing:-.02em;text-wrap:balance}
.cover-sub{color:var(--muted);margin:0 0 24px;max-width:650px}
.cover-meta{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:18px}
.cover-meta span{
  border:1px solid var(--border);border-radius:999px;padding:4px 10px;font-size:12.5px;color:var(--muted);
  background:var(--surface);
}
.cover-stats{display:flex;flex-wrap:wrap;gap:22px;border-top:1px solid var(--border);padding-top:18px}
.cover-stats b{display:block;font-size:22px;line-height:1.2}
.cover-stats small{color:var(--muted);font-size:12px}
.cover-note{margin-top:16px;color:var(--warn);font-size:12.5px}
.doc-section{padding-top:10px;margin-top:34px;border-top:1px dashed var(--border);scroll-margin-top:80px}
.doc-section[hidden],.cover[hidden]{display:none}
.doc-section:first-of-type{border-top:0;margin-top:0}
.section-meta{
  display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;color:var(--muted);
  font-size:12px;font-weight:650;letter-spacing:.02em;
}
.section-meta .chapter{color:var(--accent)}
.doc-section h1{font-size:29px;line-height:1.35;margin:.1em 0 .7em;letter-spacing:-.02em}
.doc-section h2{font-size:21px;line-height:1.45;margin:1.8em 0 .65em;padding-bottom:.3em;border-bottom:1px solid var(--border)}
.doc-section h3{font-size:16.5px;line-height:1.5;margin:1.45em 0 .5em}
.doc-section h4{font-size:15px;margin:1.2em 0 .4em}
.doc-section p{margin:.65em 0}
.doc-section ul,.doc-section ol{padding-left:1.65em;margin:.6em 0}
.doc-section li{margin:.22em 0}
.anchor{opacity:0;margin-left:6px;font-weight:400;color:var(--muted)}
h1:hover .anchor,h2:hover .anchor,h3:hover .anchor{opacity:1}
.table-wrap{overflow:auto;border:1px solid var(--border);border-radius:12px;margin:1em 0;background:var(--surface)}
table{width:100%;border-collapse:collapse;font-size:13.5px;line-height:1.65}
th,td{padding:8px 11px;border-bottom:1px solid var(--border);vertical-align:top;text-align:left}
th{background:var(--surface-2);font-weight:700;white-space:nowrap}
tr:last-child td{border-bottom:0}
tbody tr:hover{background:color-mix(in srgb,var(--primary) 4%,transparent)}
code{
  font-family:"Cascadia Code",Consolas,"SFMono-Regular",monospace;font-size:.9em;
  background:var(--primary-soft);color:color-mix(in srgb,var(--primary) 80%,var(--ink));
  padding:.12em .36em;border-radius:5px;border:1px solid color-mix(in srgb,var(--primary) 16%,transparent);
}
.code-block{
  background:var(--code-bg);color:var(--code-ink);border-radius:12px;padding:15px 18px;overflow:auto;
  margin:1em 0;box-shadow:inset 0 0 0 1px rgba(255,255,255,.06);
}
.code-block code{background:transparent;border:0;color:inherit;padding:0;font-size:13px;line-height:1.65}
blockquote{
  margin:1em 0;padding:.6em 1em;border-left:3px solid var(--border-strong);
  background:var(--surface-2);color:var(--muted);border-radius:0 10px 10px 0;
}
.callout{border:1px solid var(--border);border-radius:12px;margin:1.1em 0;overflow:hidden;background:var(--surface)}
.callout-title{padding:9px 14px;font-size:13px;font-weight:750;border-bottom:1px solid var(--border)}
.callout-body{padding:10px 14px}
.callout-body p{white-space:pre-wrap}
.callout.warning{border-color:var(--warn-border);background:var(--warn-bg)}
.callout.warning .callout-title{background:color-mix(in srgb,var(--warn-border) 16%,transparent);color:var(--warn)}
.callout.placeholder{border-color:var(--danger);background:var(--danger-bg)}
.callout.placeholder .callout-title{background:color-mix(in srgb,var(--danger) 12%,transparent);color:var(--danger)}
.diagram{margin:1.2em 0;text-align:center}
.diagram img{max-width:100%;height:auto;border:1px solid var(--border);border-radius:12px;background:#fff;padding:8px}
.diagram figcaption{color:var(--muted);font-size:12px;margin-top:6px}
.doc-section img{max-width:100%;height:auto;border:1px solid var(--border);border-radius:12px;box-shadow:var(--shadow)}
.doc-section img.missing-image{border-color:var(--danger);background:var(--danger-bg)}
.doc-section em{color:var(--muted)}
.mermaid{background:transparent;text-align:center;overflow:auto}
.mermaid svg{max-width:100%;height:auto}
hr{border:0;border-top:1px solid var(--border);margin:2em 0}
.page-toc{
  position:sticky;top:58px;flex:0 0 var(--toc-w);width:var(--toc-w);height:calc(100vh - 58px);
  overflow:auto;padding:26px 16px 40px 0;
}
.page-toc-title{font-size:11px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin:0 0 10px 8px}
.page-toc a{display:block;padding:4px 8px;border-left:2px solid var(--border);color:var(--muted);font-size:12.5px;line-height:1.45}
.page-toc a:hover{color:var(--primary);text-decoration:none;border-left-color:var(--primary)}
.page-toc a.depth-3{padding-left:20px}
.page-toc a.active{color:var(--primary);border-left-color:var(--primary);font-weight:650}
.float-actions{position:fixed;right:24px;bottom:24px;display:flex;flex-direction:column;gap:8px;z-index:30}
.float-btn{
  width:40px;height:40px;border-radius:50%;border:1px solid var(--border);
  background:var(--surface);color:var(--ink);box-shadow:var(--shadow);display:grid;place-items:center;
  cursor:pointer;transition:background .15s ease,transform .15s ease;
}
.float-btn:hover{background:var(--surface-2);transform:translateY(-1px)}
.float-btn:disabled{opacity:.35;cursor:not-allowed;transform:none}
.float-btn svg{width:18px;height:18px}
.sidebar-mask{display:none}
.footer{color:var(--muted);font-size:12px;border-top:1px solid var(--border);margin-top:50px;padding-top:18px}
.hidden{display:none!important}
.library{max-width:980px;margin:0 auto;padding:60px 28px 90px}
.library h1{font-size:34px;margin:0 0 8px;letter-spacing:-.02em}
.library p{color:var(--muted)}
.book-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px;margin-top:28px}
.book-card{
  display:block;border:1px solid var(--border);border-radius:16px;padding:22px;background:var(--surface);
  box-shadow:var(--shadow);color:var(--ink);
}
.book-card:hover{text-decoration:none;border-color:var(--primary);transform:translateY(-1px)}
.book-card h2{font-size:19px;margin:8px 0 8px}
.book-card .kicker{font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--primary)}
.book-card .meta{color:var(--muted);font-size:12.5px;margin-top:12px}
.book-card .stats{display:flex;gap:16px;margin-top:16px;padding-top:14px;border-top:1px solid var(--border)}
.book-card .stats b{display:block;font-size:18px}
.book-card .stats small{color:var(--muted);font-size:11px}
@media (max-width:1240px){.page-toc{display:none}}
@media (max-width:980px){
  .menu-btn{display:grid}
  .breadcrumb{display:none}
  .sidebar{position:fixed;left:0;top:58px;bottom:0;height:auto;z-index:35;transform:translateX(-100%);transition:transform .2s ease}
  .sidebar.open{transform:none}
  .sidebar-mask{display:block;position:fixed;inset:58px 0 0 0;background:rgba(15,23,42,.35);z-index:30}
  .content{padding:26px 20px 70px}
  .cover{padding:24px 20px}
  .cover h1{font-size:28px}
}
@media print{
  .topbar,.sidebar,.page-toc,.sidebar-mask,.menu-btn,.backtop{display:none!important}
  .layout{padding-top:0}
  .content{max-width:none;padding:0}
  .cover{break-after:page;box-shadow:none}
  .doc-section{break-before:page;border-top:0}
  .doc-section:first-of-type{break-before:auto}
  a{color:inherit;text-decoration:none}
  .callout,.table-wrap,.code-block{break-inside:avoid}
}
@page{size:A4;margin:18mm}
`;
export const UI_JS = String.raw`
(function(){
  const root=document.documentElement;
  const ICONS=window.__ICONS__||{};
  const urlTheme=new URLSearchParams(location.search).get('theme');
  if(urlTheme){root.dataset.theme=urlTheme;localStorage.setItem('asw-manual-theme',urlTheme);}
  const saved=localStorage.getItem('asw-manual-theme');
  if(saved) root.dataset.theme=saved;
  const themeBtn=document.getElementById('theme-toggle');
  if(themeBtn){
    themeBtn.addEventListener('click',()=>{
      const next=root.dataset.theme==='dark'?'light':'dark';
      root.dataset.theme=next;
      localStorage.setItem('asw-manual-theme',next);
      themeBtn.innerHTML=next==='dark'?(ICONS.sun||''):(ICONS.moon||'');
    });
    themeBtn.innerHTML=root.dataset.theme==='dark'?(ICONS.sun||''):(ICONS.moon||'');
  }

  const menu=document.getElementById('menu-btn');
  const sidebar=document.querySelector('.sidebar');
  const mask=document.querySelector('.sidebar-mask');
  const closeMenu=()=>{sidebar?.classList.remove('open');if(mask)mask.style.display='none';};
  if(menu&&sidebar){
    menu.addEventListener('click',()=>{
      const open=sidebar.classList.toggle('open');
      if(mask)mask.style.display=open?'block':'none';
    });
  }
  mask?.addEventListener('click',closeMenu);
  document.querySelectorAll('.nav-link').forEach(a=>a.addEventListener('click',closeMenu));

  const search=document.getElementById('nav-search');
  const searchResults=document.getElementById('search-results');
  const SEARCH=window.__SEARCH__||[];
  const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  function filterNav(q){
    document.querySelectorAll('.nav-link').forEach(a=>{
      const hit=!q||(a.dataset.text||'').toLowerCase().includes(q);
      a.classList.toggle('hidden',!hit);
    });
    document.querySelectorAll('.nav-chapter').forEach(ch=>{
      ch.classList.toggle('hidden',!ch.querySelector('.nav-link:not(.hidden)'));
    });
    document.querySelectorAll('.nav-part').forEach(p=>{
      p.classList.toggle('hidden',!p.querySelector('.nav-link:not(.hidden)'));
    });
  }
  if(search){
    search.addEventListener('input',()=>{
      const raw=search.value.trim();
      const q=raw.toLowerCase();
      filterNav(q);
      if(!searchResults)return;
      if(q.length<2){searchResults.style.display='none';searchResults.innerHTML='';return;}
      const hits=SEARCH.filter(s=>(s.title+' '+s.chapter+' '+s.text).toLowerCase().includes(q)).slice(0,20);
      searchResults.innerHTML=hits.map(s=>{
        const t=s.text.toLowerCase();
        const i=t.indexOf(q);
        const snippet=i>=0?s.text.slice(Math.max(0,i-36),i+70):s.text.slice(0,90);
        return '<a href="#'+s.id+'"><b>'+esc(s.number+' '+s.title)+'</b><span class="snippet">'+esc(snippet)+'</span></a>';
      }).join('')||'<a><b>没有匹配</b><span class="snippet">换个关键词试试</span></a>';
      searchResults.style.display='block';
    });
  }

  const cover=document.getElementById('cover');
  const sections=[...document.querySelectorAll('.doc-section')];
  const pages=new Map([['cover',cover],...sections.map(s=>[s.id,s])]);
  const sequence=['cover',...sections.map(s=>s.id)];
  const links=new Map([...document.querySelectorAll('.nav-link')].map(a=>[a.dataset.section||a.getAttribute('href').slice(1),a]));
  const toc=document.getElementById('page-toc');
  const HEADINGS=window.__HEADINGS__||{};
  const SECTION_META=window.__SECTIONS__||{};
  const breadcrumb=document.getElementById('breadcrumb');
  let current='';
  let activeId='cover';
  function renderToc(id){
    if(!toc||current===id)return;
    current=id;
    const hs=HEADINGS[id]||[];
    toc.innerHTML=hs.map(h=>'<a class="depth-'+h.depth+'" href="#'+h.id+'">'+h.text+'</a>').join('');
  }
  function showPage(id, push){
    if(!pages.has(id))id='cover';
    activeId=id;
    pages.forEach((el,key)=>{el.hidden=key!==id;});
    links.forEach(a=>a.classList.remove('active'));
    const a=links.get(id);
    if(a){a.classList.add('active');a.scrollIntoView({block:'nearest'});}
    renderToc(id);
    setBreadcrumb(id);
    updateNav(id);
    renderMermaid(id);
    window.scrollTo({top:0,behavior:'auto'});
    if(push!==false)history.replaceState(null,'','#'+id);
  }
  function setBreadcrumb(id){
    if(!breadcrumb)return;
    if(id==='cover'){
      const title=document.querySelector('#cover h1')?.textContent||'封面';
      breadcrumb.innerHTML='<b>'+esc(title)+'</b>';
      return;
    }
    const m=SECTION_META[id];
    if(!m){breadcrumb.innerHTML='';return;}
    const bits=[];
    if(m.part)bits.push('<span class="crumb">'+esc(m.part)+'</span>');
    if(m.chapterNumber)bits.push('<span class="crumb">'+esc(m.chapterNumber+' '+m.chapter)+'</span>');
    bits.push('<b class="crumb">'+esc(m.number+' '+m.title)+'</b>');
    breadcrumb.innerHTML=bits.join('<span class="sep">/</span>');
  }
  function renderMermaid(id){
    if(!window.mermaid)return;
    const host=document.getElementById(id);
    if(!host)return;
    const nodes=[...host.querySelectorAll('pre.mermaid:not([data-processed])')];
    if(!nodes.length)return;
    try{
      mermaid.run({nodes,suppressErrors:true});
    }catch(e){
      console.warn('mermaid render failed',e);
    }
  }
  const prevBtn=document.getElementById('prev-section');
  const nextBtn=document.getElementById('next-section');
  function labelOf(id){
    if(id==='cover')return '封面';
    const m=SECTION_META[id];
    return m?(m.number+' '+m.title):'';
  }
  function updateNav(id){
    const i=sequence.indexOf(id);
    if(prevBtn){
      prevBtn.disabled=i<=0;
      prevBtn.title=i>0?('上一节：'+labelOf(sequence[i-1])):'上一节';
    }
    if(nextBtn){
      nextBtn.disabled=i<0||i>=sequence.length-1;
      nextBtn.title=i>=0&&i<sequence.length-1?('下一节：'+labelOf(sequence[i+1])):'下一节';
    }
  }
  document.querySelectorAll('.nav-link').forEach(a=>{
    a.addEventListener('click',e=>{
      e.preventDefault();
      showPage(a.dataset.section||a.getAttribute('href').slice(1));
    });
  });
  toc?.addEventListener('click',e=>{
    const a=e.target.closest('a[href^="#"]');
    if(!a)return;
    e.preventDefault();
    const el=document.getElementById(a.getAttribute('href').slice(1));
    if(el)el.scrollIntoView({block:'start',behavior:'smooth'});
  });
  searchResults?.addEventListener('click',e=>{
    const a=e.target.closest('a[href^="#"]');
    if(!a)return;
    e.preventDefault();
    showPage(a.getAttribute('href').slice(1));
    searchResults.style.display='none';
  });
  prevBtn?.addEventListener('click',()=>{
    const i=sequence.indexOf(activeId);
    if(i>0)showPage(sequence[i-1]);
  });
  nextBtn?.addEventListener('click',()=>{
    const i=sequence.indexOf(activeId);
    if(i>=0&&i<sequence.length-1)showPage(sequence[i+1]);
  });
  window.addEventListener('hashchange',()=>showPage(location.hash.slice(1)||'cover',false));
  const deepTarget=new URLSearchParams(location.search).get('section')||location.hash.slice(1)||'cover';
  showPage(deepTarget,false);

  document.getElementById('print-btn')?.addEventListener('click',()=>window.print());
  document.getElementById('backtop')?.addEventListener('click',()=>window.scrollTo({top:0,behavior:'smooth'}));
})();
`;
export const ICON = {
  menu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>`,
  print: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 8V4h10v4"/><path d="M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><path d="M7 14h10v6H7z"/></svg>`,
  moon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5 8.5 8.5 0 1 0 20.5 14.5Z"/></svg>`,
  sun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>`,
  prev: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 15 6-6 6 6"/></svg>`,
  next: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`,
  top: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>`,
  logo: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="5" r="2.2"/><circle cx="5" cy="18" r="2.2"/><circle cx="19" cy="18" r="2.2"/><path d="M12 7.2v5.3M7 16.2l3.6-2.7M17 16.2l-3.6-2.7"/></svg>`,
};
