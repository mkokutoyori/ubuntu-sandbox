set feedback off
select 1 a
, 2 b
, 3 c
, 4 d
, 5 e
from dual
.
prompt [list 7]
list 7
prompt [list 0]
list 0
prompt [list 2 9]
list 2 9
prompt [list x]
list x
prompt [list 2 x]
list 2 x
prompt [list 4 2]
list 4 2
prompt [list 1 2 3]
list 1 2 3
prompt [list last 2]
list last 2
prompt [list -1]
list -1
prompt [list 0 2]
list 0 2
prompt [list 2;]
list 2;
prompt [l 2 3]
l 2 3
prompt [list * last]
list * last
prompt [3]
3
prompt [list 2 *]
list 2 *
prompt [list * 2]
list * 2
prompt [7]
7
prompt [0]
0
prompt [list *;]
list *;
prompt [list last;]
list last;
exit
