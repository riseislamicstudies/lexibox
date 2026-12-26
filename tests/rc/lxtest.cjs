const assert=require('node:assert/strict'), cp=require('node:child_process');
const S=require(process.cwd()+'/js/store'),L=require(process.cwd()+'/js/leitner'),Sync=require(process.cwd()+'/js/sync');
const args=[__dirname+'/lxtest.php'];const php=process.env.PHP||'php';process.env.LX_TEST_DB=require('node:path').join(require('os').tmpdir(),'lexibox-'+require('crypto').randomUUID()+'.db');
process.on('exit',()=>require('fs').rmSync(process.env.LX_TEST_DB,{force:true}));cp.execFileSync(php,[...args,'init']);
function run(obj,mode='sync'){return JSON.parse(cp.execFileSync(php,[...args,mode],{input:JSON.stringify(obj)}));}
const cfg={email:'a',server:'https://test.invalid',token:'local-mock'};
let block,broken=false;
const sync=Sync.create({Store:S,Leitner:L,fetch:async(u,o)=>{
 const r=run(JSON.parse(o.body));if(block){let fn=block;block=null;await fn()};return {ok:true,json:async()=>broken?{}:r};
}});
const card=id=>({...L.newEntry({word:'cat'}),id});
(async()=>{
 await S.setKV('sync',cfg);await sync.load();
 await S.putEntries([card('a'),{...card('b'),updated:'bad'}]);
 await assert.rejects(sync.syncNow());assert.equal(sync.errors[0].id,'b');assert.equal(S.changes.snapshot().ids.length,1);assert.equal(run({}).entries.length,1);
 await S.putEntry(card('b'));broken=true;await assert.rejects(sync.syncNow());assert.equal(S.changes.snapshot().ids.length,1);broken=false;
 await sync.syncNow();assert.equal(S.changes.snapshot().ids.length,0);
 await S.putEntry(card('z'));block=()=>S.deleteEntry('z');await sync.syncNow();assert.equal(S.changes.snapshot().tombs.length,1);await sync.syncNow();assert.equal(run({}).deleted[0].id,'z');
 await S.putEntry(card('q'));block=()=>S.putEntry({...card('q'),word:'new',updated:'2031-01-01T00:00:00.000Z'});let first=sync.syncNow();assert.equal(first,sync.syncNow());await first;await sync.syncNow();assert.equal(run({}).entries.find(e=>e.id==='q').word,'new');
 const item={key:'b:'+'f'.repeat(64),value:{s:1,b:2,progress:0.2},revision:0};assert.equal(run({items:[item]},'extra').items[0].revision,1);assert.equal(run({items:[item]},'extra').items[0].conflict,true);
 let page=run({protocol:2,entries:Array.from({length:540},(_,i)=>card('n'+i))});assert(page.more);let after=run({cursor:page.cursor});assert.equal(after.more,false);assert.equal(run({}).entries.length,499);
 console.log('PASS: partial errors, missing ack, retry, in-flight delete/edit, coalescing, extras CAS, 500-row paging');
})();
