// Reading tools: all indexing is local; annotations belong to the library record.
(() => {
'use strict';
const $ = id => document.getElementById(id);
const tr = (en, fa) => document.documentElement.lang === 'fa' ? fa : en;
const num = n => n.toLocaleString(tr('en','fa'));
const normalize = w => w.normalize('NFC').replace(/[’‘]/g,"'").replace(/\u00ad/g,'').toLowerCase();
const words = text => text.matchAll(/\p{L}[\p{M}\p{L}\u00ad]*(?:[’'\u200c-]\p{L}[\p{M}\p{L}\u00ad]*)*/gu);
const names = () => [tr('Learned','آموخته'),tr('Learning','در حال یادگیری'),tr('Due','نیازمند مرور'),tr('New','جدید')];
function status(entries,L) {
  const map = new Map(), today = L.todayStr();
  for (const e of entries) {
    const k = normalize(e.word.trim());
    map.set(k,Math.max(map.get(k)||0,e.learned ? 0 : L.isDue(e,today) ? 2 : 1));
  }
  return k => map.get(k) ?? 3;
}
async function analyze(doc, entries, L, cancel = () => false) {
  const vocabulary = new Map(), classify = status(entries,L), counts=[0,0,0,0];
  let total=0, known=0, long=0, latin=0, sentences=0, last=performance.now();
  for (const [s,section] of doc.sections.entries()) {
    for (const [b,block] of section.blocks.entries()) {
      const text=Docs.textOf(block.h||'');
      sentences+=Math.max(1,(text.match(/[.!?؟]+(?=\s|$)/g)||[]).length);
      for (const m of words(text)) {
        const key=normalize(m[0]);
        let row=vocabulary.get(key);
        if (!row) {
          row={word:m[0],key,count:0,status:classify(key),s,b,a:m.index};
          vocabulary.set(key,row); counts[row.status]++;
        }
        row.count++; total++; if (!row.status) known++;
        if (/^[a-z'-]+$/.test(key)) { latin++; if (key.length>=7) long++; }
        if (!(total%2048) && performance.now()-last>25) {
          await new Promise(r=>setTimeout(r,0)); if(cancel())return; last=performance.now();
        }
      }
    }
  }
  // A coarse reading-complexity indicator, not a validated language test.
  const score=total/Math.max(1,sentences)+65*long/Math.max(1,latin);
  const level=total>=100 && latin>=0.9*total ? ['A1','A2','B1','B2','C1','C2'][[10,16,23,31,42,Infinity].findIndex(v=>score<v)] : '—';
  return {total,counts,known,level,rows:[...vocabulary.values()].sort((a,b)=>b.count-a.count)};
}
function node(tag,text,cls) {
  const n=document.createElement(tag); if(text!=null)n.textContent=text;
  if(cls)n.className=cls; return n;
}
function btn(text,fn,cls='small') {
  const n=node('button',text,cls); n.type='button'; n.dataset.noi18n='';
  n.onclick=async()=>{try {await fn();} catch(e){LX.toast(e.message,4500,true);}};return n;
}
function init() {
  if (window.ReadingPlus) return;
  const {Reader:R,Store,state:S,L,toast}=LX, r=R._state;
  const book=()=>S.books.find(b=>b.id===S.bookId)||r.doc;
  const marks=()=>book()?.annotations||[];
  const flow=$('rd-flow'), css=!!(window.CSS?.highlights&&window.Highlight);
  const dialog=node('dialog');dialog.id='rp-dialog';dialog.dataset.noi18n='';dialog.setAttribute('aria-labelledby','rp-title');document.body.append(dialog);
  const head=node('header',null,'rp-row'), title=node('h3'), content=node('div'); title.id='rp-title';
  const dismiss=btn('×',()=>dialog.close(),'rp-close');head.append(title,dismiss);dialog.append(head,content);
  function show(label) {
    R.closeDrawer();title.textContent=label;content.replaceChildren();
    if(!dialog.open)dialog.showModal();dialog.scrollTop=0;
  }
  let colors=false, generation=0;
  const keys=['rp-known','rp-learning','rp-due','rp-new','rp-mark'];
  function paint() {
    const groups=keys.map(()=>[]);
    if(css)keys.forEach(k=>CSS.highlights.delete(k));
    if(!r.doc)return;
    const saved=marks().filter(x=>x.s===r.sec&&!x.pin);
    if(!css) {
      for(const n of flow.querySelectorAll('span[data-rp]'))n.replaceWith(...n.childNodes);
      flow.normalize();
    }
    if(!colors&&!saved.length)return;
    const classify=status(S.entries,L);
    for(const [b,block] of Array.from(flow.children).entries()) {
      const intervals=saved.filter(x=>x.b===b).map(x=>[x.a,x.end,4]);
      if(colors)for(const m of words(block.textContent))intervals.push([m.index,m.index+m[0].length,classify(normalize(m[0]))]);
      if(!intervals.length)continue;
      intervals.sort((a,b)=>a[0]-b[0]);
      const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT), nodes=[];
      while(walker.nextNode())nodes.push(walker.currentNode);
      let offset=0, start=0;
      for(const n of nodes){
        const end=offset+n.length, spans=[];
        while(start<intervals.length&&intervals[start][1]<=offset)start++;
        for(let j=start;j<intervals.length&&intervals[j][0]<end;j++){
          const [a,z,k]=intervals[j], left=Math.max(0,a-offset),right=Math.min(n.length,z-offset);
          if(right<=left)continue;
          if(css){const range=document.createRange();range.setStart(n,left);range.setEnd(n,right);groups[k].push(range);}
          else spans.push([left,right,k]);
        }
        if(spans.length) {
          const pieces=document.createDocumentFragment();let a=0;
          for(const z of [...new Set([...spans.flatMap(x=>x.slice(0,2)),n.length])].sort((x,y)=>x-y)) {
            if(a===z)continue;
            const k=Math.max(-1,...spans.filter(x=>x[0]<=a&&x[1]>=z).map(x=>x[2]));
            const text=n.data.slice(a,z);if(k<0)pieces.append(text);else {const e=node('span',text,keys[k]);e.dataset.rp='';pieces.append(e);}a=z;
          }
          n.replaceWith(pieces);
        }
        offset=end;
      }
    }
    if(css)groups.forEach((ranges,i)=>{if(!ranges.length)return;const h=new Highlight();for(const range of ranges)h.add(range);h.priority=i===4?-1:-2;CSS.highlights.set(keys[i],h);});
  }
  const onPage=m=>m.s===r.sec&&R.pageOf(m.b,m.a)===r.page;
  const pin=btn('',()=>{
    const old=marks().find(m=>m.pin&&onPage(m));
    if(old)return update(old);
    const pos=R.getPos(),quote=flow.children[pos.b]?.textContent.slice(pos.a||0,(pos.a||0)+100);
    return update(null,{...pos,pin:true,quote});
  },'rp-pin');
  function refresh(){
    if(!r.doc)return;
    const active=marks().some(m=>m.pin&&onPage(m));
    pin.textContent=active?'★':'☆';pin.setAttribute('aria-pressed',String(active));
    pin.title=active?tr('Remove bookmark','حذف نشانک'):tr('Bookmark page','نشان‌گذاری صفحه');pin.setAttribute('aria-label',pin.title);
    annotate.hidden=!r.word;
  }
  async function update(old,next){
    const target=book(), list=marks();
    target.annotations=list.filter(m=>m!==old);
    if(next)target.annotations.push(next);
    try{if(S.bookId)await Store.setKV('books',S.books);}
    catch(e){target.annotations=list;throw e;}
    paint();refresh();
    if(!S.bookId)toast(tr('Demo marks last until closing.','نشان‌های نمونه فقط تا بستن کتاب می‌مانند.'));
  }
  function editor(hit,old){
    show(tr('Highlight & note','برجسته‌سازی و یادداشت'));
    const p=hit?.pos, quote=node('blockquote'), input=node('textarea');input.rows=4;input.maxLength=4000;input.dir=quote.dir='auto';
    input.placeholder=tr('Optional note','یادداشت اختیاری');input.value=old?.note||'';
    let current=old;
    function select(sentence){
      const a=sentence?p.startSentence:p.a,end=sentence?p.endSentence:p.end;
      current={s:p.s,b:p.b,a,end,quote:flow.children[p.b].textContent.slice(a,end)};quote.textContent=current.quote;
    }
    if(old)quote.textContent=old.quote;
    else {select(true);content.append(btn(tr('Word','واژه'),()=>select(false)),btn(tr('Sentence','جمله'),()=>select(true)));}
    const save=btn(tr('Save','ذخیره'),async()=>{
      const same=old||marks().find(m=>!m.pin&&m.s===current.s&&m.b===current.b&&m.a===current.a&&m.end===current.end);
      if(!old&&same?.note&&!confirm(tr('Replace this note?','یادداشت قبلی جایگزین شود؟')))return;
      await update(same,{...current,note:input.value.trim()});
      if(old)listMarks();else{dialog.close();R.hideSheet();}
    },'primary');
    content.append(quote,input,save);
  }
  function listMarks(){
    show(tr('Bookmarks & notes','نشانک‌ها و یادداشت‌ها'));
    content.append(node('p',tr('Tap ☆ to bookmark a page. Tap a word, then Highlight to save a word or sentence. Local marks are removed with the book. Sync is optional.','برای نشان‌گذاری صفحه ☆ را بزنید. روی واژه بزنید و «برجسته‌سازی» را برای ثبت واژه یا جمله انتخاب کنید. همگام‌سازی اختیاری است. با حذف کتاب، نشان‌های محلی پاک می‌شوند.'),'hint'));
    for(const m of marks().slice().sort((a,b)=>a.s-b.s||a.b-b.b||a.a-b.a)){
      const section=r.doc.sections[m.s], box=node('div',null,'rp-item');
      const go=btn((m.pin?'★ ':'✎ ')+(section?.title||r.doc.title)+' · '+(m.quote||''),()=>{dialog.close();R.jump(m);},'rp-go');go.dir='auto';box.append(go);
      if(m.note){const note=node('p',m.note);note.dir='auto';box.append(note);}
      box.append(btn(tr('Edit','ویرایش'),()=>editor(null,m)),btn(tr('Delete','حذف'),async()=>{
        if(confirm(tr('Delete this mark?','این نشان حذف شود؟'))){await update(m);listMarks();}
      },'small danger'));content.append(box);
    }
  }
  const annotate=btn('',()=>{if(r.word)editor(r.word);},'small');annotate.id='rp-annotate';$('sheet-grip').append(annotate);
  const menu=btn('',listMarks,'small');menu.id='rp-marks';document.querySelector('.rd-foot').append(menu,pin);
  async function report(){
    const doc=r.doc, id=++generation;
    show(tr('Book analysis','تحلیل کتاب'));
    const loading=node('p',tr('Counting words…','شمارش واژه‌ها…'));content.append(loading);
    const cancel=()=>!dialog.open||id!==generation||doc!==r.doc||!loading.isConnected;
    const data=await analyze(doc,S.entries,L,cancel);if(cancel())return;
    const {total,known,counts,level,rows}=data;
    const info=node('div',null,'rp-grid');loading.remove();
    const tile=(value,name,cls)=>{const n=node('div',null,cls);n.append(node('b',value),node('small',name));info.append(n);};
    tile(num(total),tr('Total words','کل واژه‌ها'));tile(num(rows.length),tr('Unique','یکتا'));
    tile(num(rows.length-counts[0]),tr('To learn','نیازمند یادگیری'));
    tile(num(Math.round(known*1000/(total||1))/10)+'%',tr('Learned coverage','پوشش آموخته‌ها'));
    tile(level,tr('Est. level','سطح تقریبی'));tile(num(Math.ceil(total/180)),tr('Minutes ≈','دقیقه تقریبی'));
    names().forEach((name,k)=>tile(num(counts[k]),name,keys[k]));
    const toggle=node('input');toggle.type='checkbox';toggle.checked=colors;
    toggle.onchange=async()=>{colors=toggle.checked;paint();try{await Store.setKV('readingColors',colors);}catch(e){toast(e.message);}};
    const label=node('label',null,'check');label.append(toggle,tr('Color words while reading','رنگ‌بندی واژه‌ها هنگام مطالعه'));
    const detail=node('details');detail.append(node('summary',tr('How estimates work','روش محاسبه')),
      node('p',tr('Exact spellings, ignoring case. Due takes priority over learning and learned. Coverage counts repeated learned words. New means no card. Level uses sentence length and long words for English texts of 100+ words; not a CEFR test.', 'املای یکسان بدون توجه به بزرگی حروف؛ اولویت با مرور و سپس یادگیری است. پوشش با احتساب تکرار واژه‌های آموخته‌شده است. جدید یعنی بدون کارت. سطح برای متن انگلیسی حداقل ۱۰۰ واژه‌ای با طول جمله و واژه تخمین زده می‌شود و آزمون CEFR نیست.'),'hint'));
    const h=node('h4',tr('Frequent new words','واژه‌های جدید پرتکرار')),list=node('div'),more=btn(tr('More','بیشتر'),render);
    content.append(node('p',doc.title,'hint'),info,label,detail,h,list,more);
    const fresh=rows.filter(w=>w.status===3);let i=0;
    if(fresh.length)list.before(btn(tr('Export top 100 · TSV','خروجی ۱۰۰ واژهٔ اول · TSV'),()=>LX.download('top-words.txt',fresh.slice(0,100).map(x=>x.word+'\t'+x.count).join('\n'),'text/tab-separated-values')));
    if(fresh.length){
      const batch=node('div',null,'rp-row');list.before(batch);
      for(const limit of [50,100]){
        if(limit===100&&fresh.length<=50)continue;
        const button=btn(tr('Build deck · ','ساخت دسته · ')+num(Math.min(limit,fresh.length)),async()=>{
          if(!S.dict)throw Error(tr('Load an MDX dictionary first.','اول یک دیکشنری MDX بارگذاری کنید.'));
          const dict=S.dict,target=book(),cards=[];
          batch.querySelectorAll('button').forEach(x=>x.disabled=true);
          try {
            for(const row of fresh.slice(0,limit)){
              if(!dialog.open||doc!==r.doc||id!==generation)return;
              const indexes=dict.lookup(row.word);if(!indexes.length)continue;
              const html=await dict.entryHtml(indexes[0]);
              const definition=Render.textOf(Render.build([html],{styled:false,has:()=>false}).node).trim().slice(0,1200);
              if(!definition||definition.startsWith('@@@LINK='))continue;
              const text=Docs.textOf(doc.sections[row.s].blocks[row.b].h),bounds=R._internals.sentenceBounds(text,row.a,row.a+row.word.length);
              cards.push(L.newEntry({word:row.word,definition,context:text.slice(...bounds).slice(0,1200),deck:doc.title,source:doc.title,bookTitle:doc.title,bookSig:target.sig,bookPos:{s:row.s,b:row.b,a:row.a}}));
            }
            const classify=status(await Store.getEntries(),L), unique=cards.filter(e=>classify(normalize(e.word))===3);
            if(!unique.length)throw Error(tr('No exact dictionary matches.','تطابق دقیقی در فرهنگ پیدا نشد.'));
            if(!dialog.open||doc!==r.doc||id!==generation)return;
            if(!confirm(tr('Save cards using the first exact dictionary entry? Count: ','کارت با اولین تعریف مطابق در فرهنگ ساخته شود؟ تعداد: ')+num(unique.length)+'\n'+unique.slice(0,6).map(x=>x.word).join(', ')))return;
            await Store.putEntries(unique);S.entries=await Store.getEntries();LX.refresh();paint();await report();
          }finally{batch.querySelectorAll('button').forEach(x=>x.disabled=false)}
        });batch.append(button);
      }
    }
    if(!fresh.length)list.append(node('p',tr('No new words','واژهٔ جدیدی نیست.')));
    function render(){
      for(const row of fresh.slice(i,i+25)){
        const line=node('div',null,'rp-row');
        function open(card){
          dialog.close();R.jump(row);
          const text=flow.children[row.b].textContent, end=row.a+row.word.length;
          const [a,z]=R._internals.sentenceBounds(text,row.a,end);S.context=text.slice(a,z).trim();
          if((card||!S.dict)&&LX.openCardDialog)LX.openCardDialog({word:row.word});
          else {$('q').value=row.word;LX.lookup(row.word,S.context);}
        }
        line.append(btn(row.word,()=>open(false),'rp-go'),node('b','× '+num(row.count)),btn(tr('+ Card','+ کارت'),()=>open(true)));list.append(line);
      }
      i+=25;more.hidden=i>=fresh.length;
    }
    render();
  }
  const analysis=btn('',report,'chip');analysis.id='rp-analysis';$('rd-tools').prepend(analysis);
  const hint=node('p',null,'hint');hint.dataset.noi18n='';$('od-file').after(hint);
  function labels(){
    hint.textContent=tr('PDF: selectable text only. Scanned pages are skipped.','PDF: فقط متن قابل انتخاب؛ صفحات اسکن‌شده رد می‌شوند.');
    analysis.textContent=tr('Analyze','تحلیل کتاب');menu.textContent=tr('Notes','یادداشت‌ها');
    annotate.textContent=tr('Highlight','برجسته‌سازی');dismiss.setAttribute('aria-label',tr('Close','بستن'));refresh();
  }
  new MutationObserver(labels).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  window.addEventListener('lx:section',paint);window.addEventListener('lx:page',refresh);
  window.addEventListener('lx:word',()=>{annotate.hidden=false;});
  $('card-dialog').addEventListener('close',paint);
  new MutationObserver(()=>{if(document.body.classList.contains('reading')&&!wasReading)paint();wasReading=document.body.classList.contains('reading');}).observe(document.body,{attributes:true,attributeFilter:['class']});
  let wasReading=document.body.classList.contains('reading');
  window.ReadingPlus={report,listMarks,paint,analyze:doc=>analyze(doc,S.entries,L)};
  annotate.hidden=true;labels();paint();
  Store.getKV('readingColors').then(value=>{if(value===true){colors=true;paint();}}).catch(()=>{});
}
if(window.LX)init();else window.addEventListener('lx:ready',init,{once:true});
})();
