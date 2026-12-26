<?php
return ['title'=>'سهمیهٔ ماهانهٔ دستیار زبان','run'=>function(PDO $pdo,string $driver):void{
    lx_add_column($pdo,'users','ai_month',"VARCHAR(7) NOT NULL DEFAULT ''");
    lx_add_column($pdo,'users','ai_used','INTEGER NOT NULL DEFAULT 0');
}];
