// Run from web root: node test-merge.cjs (requires PHP CLI)
const assert=require('node:assert/strict'), L=require(process.cwd()+'/js/leitner.js');
const entry=(...ids)=>({id:'word',history:ids.map(id=>({id,d:'2026-12-25',ok:id==='C'})),reps:ids.length,lapses:ids.filter(id=>id!=='C').length});
const cases=[[entry('A'),entry('B'),2,2],[entry('A'),entry('A'),1,1],[entry('A','B'),entry('A','C'),3,2],[{...entry(),reps:9,lapses:5},entry('C'),9,5],[entry('B'),entry('A'),2,2]];
for(const [a,b,reps,lapses] of cases){
 const m=L.mergeEntry(a,b);
 const php=JSON.parse(require('node:child_process').execFileSync(process.env.PHP||'php',['-r',`require 'server/lib/merge.php'; echo json_encode(lx_merge_entry(...json_decode(stream_get_contents(STDIN),true)));`],{input:JSON.stringify([a,b])}));
 assert.equal(m.reps,reps);assert.equal(m.lapses,lapses);assert.deepEqual(php,m);assert.deepEqual(L.mergeEntry(m,b),m);
}
console.log('5 merge scenarios passed in JS and PHP');
