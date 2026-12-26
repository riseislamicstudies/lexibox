<?php
require 'server/lib/migrate.php'; require 'server/lib/merge.php'; require 'server/lib/core.php';
$db=lx_pdo(['db_dsn'=>'sqlite:'.getenv('LX_TEST_DB')]);$u=['id'=>1];
if (($argv[1]??'')==='init') {lx_migrate($db);$db->exec("INSERT INTO users(email,pass_hash,created_at) VALUES ('a@example.org','x','x')");exit;}
$in=json_decode(stream_get_contents(STDIN),true);
try { $r=($argv[1]??'')==='extra' ? lx_sync_extra($db,$u,$in) : lx_sync($db,[],$u,$in); echo json_encode($r); } catch(ApiError $e) { echo json_encode(['status'=>$e->status,'error'=>$e->getMessage()]); }
