set feedback off
.
prompt [after dot]
select 1 a
.
.
prompt [after two dots]
list
set sqlblanklines on
select 2 b



from dual

;
list
select 3 c from dual

/
select 4 d
  
  .
list
select 5 e
	
from dual;
list
exit
