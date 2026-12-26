// Local recovery points and opt-in Pro sync. No books or dictionary files leave the device.
(function () {
  'use strict';
  function start() {
    const {state,Store,L,toast,sync,refresh,renderSettings} = window.LX;
    const el = (parent,tag,text,cls) => {
      const n = document.createElement(tag);
      if (text) n.textContent = text;
      if (cls) n.className = cls;
      parent.appendChild(n); return n;
    };
    const panel = document.getElementById('account-panel');
    const account = document.getElementById('acc-in');
    const errors = el(account,'div'); errors.setAttribute('role','status');
    errors.style.overflowWrap='anywhere';
    const options = el(account,'div');
    const box = document.createElement('div'); box.className='panel'; panel.after(box);
    el(box,'h2','Local recovery');
    el(box,'p','Up to five snapshots of cards and settings, saved here after changes. Clearing app data removes them. Keep a downloaded backup too.','hint');
    const status = el(box,'p','','hint'), list = el(box,'div');
    const key='localSnapshots1';
    let timer, generation=0, chain=Promise.resolve();
    function failed(e) {
      status.textContent='Local backup failed: '+e.message;
      toast(status.textContent,6000,true);
    }
    async function restore(data) {
      if (state.session || sync.status==='syncing') throw new Error('Finish reviewing or syncing first.');
      const backup=L.parseBackup(JSON.stringify(data));
      if (backup.skipped) throw new Error('Damaged snapshot; nothing restored.');
      if (!confirm('Restore settings and missing cards? Different versions of existing cards will be added as separate copies. No current cards are deleted. Restored cards will sync if signed in.')) return;
      await capture(true);
      const existing = new Map((await Store.getEntries()).map(e=>[e.id,e]));
      const add=[];
      for (const e of backup.entries) {
        const current=existing.get(e.id);
        if (current && JSON.stringify(current)===JSON.stringify(e)) continue;
        if (current) e.id=L.newEntry({word:e.word}).id;
        e.updated=new Date().toISOString(); add.push(e);
      }
      if (add.length) await Store.putEntries(add);
      state.entries=await Store.getEntries(); refresh();
      await Store.setKV('settings',backup.settings);
      state.settings=backup.settings; refresh(); if (renderSettings) renderSettings();
      toast('Settings restored. Cards added: '+add.length);
    }
    function show(rows) {
      status.textContent=rows.length?'Saved on this device':'No snapshots yet.';
      list.textContent='';
      for (const data of rows) {
        const row=el(list,'div','','btn-row');
        el(row,'span',new Date(data.exportedAt).toLocaleString()+' · '+data.entries.length+' cards','hint');
        const btn=el(row,'button','Restore','small'); btn.type='button';
        btn.onclick=()=>restore(data).catch(e=>toast(e.message,6000,true));
      }
    }
    function capture(force) {
      const g=generation;
      const task=chain.then(async ()=>{
        if (Store.isVolatile()) { status.textContent='Storage unavailable. Download a backup instead.'; return; }
        const rows=await Store.getKV(key)||[], last=rows[0];
        const entries=await Store.getEntries();
        if (g!==generation) return;
        const data=L.toBackup(entries,state.settings);
        if ((!last && !entries.length && !force) || (last && JSON.stringify([last.entries,last.settings])===JSON.stringify([entries,data.settings]))) return show(rows);
        if (!force && last && Date.now()-Date.parse(last.exportedAt)<3600000 && rows.length>1) rows.shift();
        rows.unshift(data); rows.splice(5);
        await Store.setKV(key,rows); if (g===generation) show(rows);
      });
      chain=task.catch(()=>{}); return task;
    }
    function later() { clearTimeout(timer); timer=setTimeout(()=>capture(false).catch(failed),1500); }
    Store.onCards=later;
    Store.onWipe=()=>{ generation++; clearTimeout(timer); show([]); };
    capture(false).catch(failed);
    const oldApply=sync.onApplied;
    sync.onApplied=async function () { later(); if (oldApply) await oldApply(); };
    document.addEventListener('visibilitychange',()=>{ if (document.hidden) capture(false).catch(failed); });

    function scope() {
      const a=sync.account(); return a?'extras:'+JSON.stringify([a.server,a.email]):null;
    }
    let pref={}, epoch=0, active=null;
    const check=(key,label)=>{
      const p=el(options,'p'), l=el(p,'label'), input=el(l,'input'); input.type='checkbox';
      el(l,'span',' '+label);
      input.onchange=async ()=>{
        const name=scope(); if (!name || active!==name) return;
        epoch++; pref[key]=input.checked;
        try { await Store.setKV(name,pref); sync.schedule(0); }
        catch (e) { input.checked=pref[key]=false; toast(e.message,6000,true); }
      };
      return input;
    };
    const settings=check('settings','Sync study settings (Pro)');
    const books=check('books','Sync reading positions (Pro)');
    const notes=check('notes','Sync bookmarks, notes & highlighted excerpts (Pro)');
    el(options,'p','Optional per device. No book files sent. Turning off stops exchange but does not erase server copies.','hint');
    function render() {
      errors.textContent='';
      if (sync.errors?.length) {
        el(errors,'b','Not synced — fix these items and retry:');
        for (const x of sync.errors) el(errors,'p',x.kind+' '+x.id+' · '+x.error,'hint');
      }
      const name=scope(); if (active===name) return;
      active=name; epoch++; pref={}; settings.checked=books.checked=notes.checked=false;
      if (name) Store.getKV(name).then(p=>{ if (active===name) {
        pref=p||{}; settings.checked=!!pref.settings; books.checked=!!pref.books; notes.checked=!!pref.notes;
      }}).catch(e=>toast(e.message,5000,true));
    }
    const oldStatus=sync.onStatus;
    sync.onStatus=function (...args) { if (oldStatus) oldStatus(...args); render(); };
    render();
    function study() {
      const {intervals,scheduler,retention,sessionLimit,contextOnFront}=state.settings;
      return {intervals,scheduler,retention,sessionLimit,contextOnFront};
    }
    function position(b) { return {s:b.pos.s,b:b.pos.b,a:b.pos.a||0,progress:b.progress||0}; }
    const str=JSON.stringify;
    let applying=false;
    Store.onKV=k=>{
      if (k==='settings') later();
      if (!applying && ((k==='settings' && pref.settings) || (k==='books' && (pref.books||pref.notes)))) sync.schedule();
    };
    sync.extra=async function () {
      const g=epoch, name=scope();
      if (!name || (!pref.books && !pref.settings && !pref.notes)) return;
      const rows=[], meta=await Store.getKV(name+':versions')||{};
      if (pref.settings) rows.push({key:'settings',read:study});
      if (pref.books||pref.notes) {
        if (!window.crypto || !crypto.subtle) throw new Error('Reading sync requires HTTPS.');
        for (const b of state.books) {
          if (!b.sig || !b.pos) continue;
          const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(b.sig));
          const id=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
          if(pref.books)rows.push({key:'b:'+id,b,read:()=>position(b)});
          if(pref.notes)rows.push({key:'n:'+id,b,read:()=>({marks:b.annotations||[]})});
        }
      }
      const current=()=>g===epoch && name===scope();
      for (let i=0;i<rows.length;i+=24) {
        if (!current()) return;
        const batch=rows.slice(i,i+24);
        const items=batch.map(r=>{
          const prev=meta[r.key]; r.sent=str(r.read());
          if (prev && prev.local===r.sent) return {key:r.key};
          return {key:r.key,revision:prev?prev.rev:0,value:r.read()};
        });
        const result=await sync.request('sync-extra',{items});
        if (!current()) return;
        if (!Array.isArray(result.items) || result.items.length!==batch.length) throw new Error('Missing progress or settings response.');
        let saveBooks=false;
        for (let j=0;j<batch.length;j++) {
          const row=batch[j], {key,b}=row, data=result.items[j];
          if (!data || data.key!==key || !Number.isSafeInteger(data.revision)) throw new Error('Invalid sync metadata.');
          if (!current()) return;
          if (str(row.read())!==row.sent || (b && !state.books.includes(b))) { sync.schedule(); continue; }
          const v=data.value;
          if (!v) { delete meta[key]; sync.schedule(); continue; }
          if (str(v)!==row.sent) {
            let useRemote=true;
            if (data.conflict || (b && state.bookId===b.id)) {
              const label=key.startsWith('n:')?'annotations: '+b.title:b?'“'+b.title+'” ('+Math.round(v.progress*100)+'% on server, '+Math.round(b.progress*100)+'% here)':'study settings';
              useRemote=confirm('Different '+label+'. OK: use server version. Cancel: keep this device’s version and send it on next sync.');
            }
            if (!useRemote) {
              meta[key]={rev:data.revision,local:str(v)}; sync.schedule(); continue;
            }
            if(key.startsWith('n:')) {
              if(!Array.isArray(v.marks)) throw Error('Invalid annotations');
              b.annotations=v.marks; saveBooks=true;
              if(state.bookId===b.id){window.ReadingPlus?.paint(); window.dispatchEvent(new Event('lx:page'));}
            } else if (b) {
              if (!Number.isSafeInteger(v.s) || !Number.isSafeInteger(v.b) || v.s<0 || v.b<0 || !(v.progress>=0 && v.progress<=1)) throw new Error('Invalid reading position.');
              b.pos={s:v.s,b:v.b,a:v.a||0}; b.progress=Number(v.progress); saveBooks=true;
              if (state.bookId===b.id && state.doc) window.LX.Reader.load(state.doc,b.pos);
            } else {
              const {intervals,scheduler,retention,sessionLimit,contextOnFront}=v;
              const next=L.normalizeSettings({...state.settings,intervals,scheduler,retention,sessionLimit,contextOnFront});
              applying=true;
              try { await Store.setKV('settings',next); } finally { applying=false; }
              state.settings=next; refresh(); if (renderSettings) renderSettings();
            }
          }
          meta[key]={rev:data.revision,local:str(row.read())};
        }
        if (!current()) return;
        if (saveBooks) {
          applying=true;
          try { await Store.setKV('books',state.books); } finally { applying=false; }
        }
        await Store.setKV(name+':versions',meta);
      }
    };
  }
  if (window.LX) start(); else window.addEventListener('lx:ready',start,{once:true});
})();
