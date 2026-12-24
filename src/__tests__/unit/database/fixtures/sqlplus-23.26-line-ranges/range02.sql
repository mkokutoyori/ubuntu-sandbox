set feedback off
select 1 a
, 2 b
, 3 c
, 4 d
, 5 e
from dual
.
prompt [del 7]
del 7
prompt [del 0]
del 0
prompt [del 2 9]
del 2 9
prompt [del x]
del x
prompt [del 2 x]
del 2 x
prompt [del 2 2]
del 2 2
prompt [list]
list
prompt [del 1 2 3]
del 1 2 3
prompt [list]
list
prompt [del last 2]
del last 2
prompt [del * *]
del * *
prompt [list *]
list *
prompt [del last last]
del last last
prompt [list]
list
prompt [del -1]
del -1
prompt [del 2 -1]
del 2 -1
prompt [del 1 0]
del 1 0
prompt [del 0 2]
del 0 2
select 1 a
, 2 b
, 3 c
, 4 d
, 5 e
from dual
.
del 2 3
list *
select 1 a
, 2 b
, 3 c
, 4 d
, 5 e
from dual
.
del last
list *
select 1 a
, 2 b
, 3 c
, 4 d
, 5 e
from dual
.
del 5 last
list *
select 1 a
, 2 b
, 3 c
, 4 d
, 5 e
from dual
.
1
del 3 *
del * last
list
select 1 a
, 2 b
, 3 c
, 4 d
, 5 e
from dual
.
del 1
list *
exit
