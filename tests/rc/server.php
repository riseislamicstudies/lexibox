<?php
if(PHP_SAPI!=='cli')exit;
foreach(['core','merge','billing','migrate','ai'] as $file)require 'server/lib/'.$file.'.php';
function check($ok){if(!$ok)throw new Exception('Failed assertion');}
$cfgdb=getenv('LEXIBOX_TEST_MYSQL')?array_combine(['db_dsn','db_user','db_pass'],explode('|',getenv('LEXIBOX_TEST_MYSQL'))):['db_dsn'=>'sqlite::memory:'];
$db=lx_pdo($cfgdb);check(count(lx_migrate($db))===6);check(!lx_migrate($db));
$db->exec("INSERT INTO users(email,pass_hash,created_at) VALUES('local@example.org','unused','today')");
$u=['id'=>1];$key='n:'.str_repeat('a',64);
$note=['marks'=>[['s'=>1,'b'=>0,'a'=>1,'end'=>4,'quote'=>'cat','note'=>'گربه']]];
$a=lx_sync_extra($db,$u,['items'=>[['key'=>$key,'value'=>$note,'revision'=>0]]]);check($a['items'][0]['revision']===1);
$b=lx_sync_extra($db,$u,['items'=>[['key'=>$key,'value'=>['marks'=>[]],'revision'=>0]]]);check($b['items'][0]['conflict']&&$b['items'][0]['value']===$note);
check(!lx_extra_valid($key,['marks'=>[['s'=>-1,'b'=>0]]]));
$cfg=['prices'=>['pro'=>['quarter'=>30000],'max'=>['month'=>50000]]];check(lx_price($cfg,'pro','quarter')['price']===30000);check(!lx_price($cfg,'max','month'));
try{lx_ai($db,$cfg,$u,[]);check(false);}catch(ApiError $e){check($e->status===503);}
$cfg['ai']=['key'=>'test-only','model'=>'none','endpoint'=>'https://example.invalid','monthly'=>['max'=>1]];
check(lx_price($cfg,'max','month')['price']===50000);lx_set_plan($db,1,'max',30);
try{lx_ai($db,$cfg,$u,['word'=>'study','task'=>'card']);check(false);}catch(ApiError $e){check($e->status===400);}
$db->prepare('UPDATE users SET ai_month=?,ai_used=1')->execute([gmdate('Y-m')]);
try{lx_ai($db,$cfg,$u,['word'=>'study','task'=>'card','consent'=>true]);check(false);}catch(ApiError $e){check($e->status===429);}
echo "PASS: migrations x2, annotations CAS, plan availability, AI disabled, consent & quota\n";
