set define off tab off
host mkdir -p /tmp/xtp1 && printf '1,un\n2,deux\n' > /tmp/xtp1/a.csv && printf '3,trois\n' > /tmp/xtp1/b.csv
host cd /tmp/xtp1; printf '#!/bin/sh\nexit 3\n' > muet.sh; printf '#!/bin/sh\necho 9,neuf\necho bruit >&2\n' > bruit.sh; printf 'echo 8,huit\n' > nu.sh; printf '#!/bin/zorg\n' > sansinterp.sh; printf '#!/bin/sh\necho 7,sept\nexit 2\n' > sortie2.sh; printf '#!/bin/sh\necho "1,$#:$0:$1"\necho "2,$(/bin/pwd | /bin/sed s:^.*dbhome_1:HOME:)"\necho "3,$(/usr/bin/id -un)"\necho "4,PATH=$PATH"\necho "5,HOME=$HOME"\n' > env.sh; chmod +x *.sh
create directory zd as '/tmp/xtp1';
create directory ze as '/tmp/xtp1';
create table zx (id number, nom varchar2(60)) organization external (type oracle_loader default directory zd access parameters (records delimited by newline nologfile nobadfile preprocessor zd:'muet.sh' fields terminated by ',') location ('a.csv')) reject limit 0;
prompt ## muet
select * from zx;
alter table zx access parameters (records delimited by newline nologfile preprocessor zd:'bruit.sh' fields terminated by ',');
prompt ## bruit
select * from zx;
alter table zx access parameters (records delimited by newline nologfile preprocessor zd:'nu.sh' fields terminated by ',');
prompt ## nu
select * from zx;
alter table zx access parameters (records delimited by newline nologfile preprocessor zd:'sansinterp.sh' fields terminated by ',');
prompt ## sansinterp
select * from zx;
alter table zx access parameters (records delimited by newline logfile 's.log' preprocessor zd:'sortie2.sh' fields terminated by ',');
prompt ## sortie2
select * from zx;
host sed 's/[0-9][0-9]:[0-9][0-9]:[0-9][0-9]/T/; s/$/$/' /tmp/xtp1/s.log | tail -8
alter table zx access parameters (records delimited by newline nologfile preprocessor zd:'env.sh' fields terminated by ',') location ('a.csv');
prompt ## env
select * from zx;
alter table zx location ('a.csv', 'b.csv');
prompt ## two files
select * from zx;
alter table zx access parameters (records delimited by newline logfile 'q.log' preprocessor zd:'env.sh' fields terminated by ',') location ('absent.csv');
prompt ## absent data file
select * from zx;
alter table zx access parameters (records delimited by newline nologfile preprocessor zz:'env.sh' fields terminated by ',') location ('a.csv');
prompt ## absent directory
select * from zx;
alter table zx access parameters (records delimited by newline nologfile preprocessor zd:'/bin/cat' fields terminated by ',') location ('a.csv');
prompt ## path
select * from zx;
alter table zx access parameters (records delimited by newline nologfile preprocessor fields terminated by ',') location ('a.csv');
select * from zx;
alter table zx access parameters (records delimited by newline nologfile preprocessor zd:env fields terminated by ',') location ('a.csv');
select * from zx;
create user zcu identified by "Zcu_12345";
grant create session, create table to zcu;
grant read, write on directory zd to zcu;
grant read on directory ze to zcu;
grant select on zx to zcu;
grant execute on directory ze to zcu;
alter table zx access parameters (records delimited by newline nologfile preprocessor ze:'env.sh' fields terminated by ',') location ('a.csv');
connect zcu/"Zcu_12345"
select id from sys.zx;
connect / as sysdba
revoke execute on directory ze from zcu;
connect zcu/"Zcu_12345"
select id from sys.zx;
connect / as sysdba
select grantee, table_name, privilege from dba_tab_privs where grantee = 'ZCU' order by 2, 3;
drop user zcu cascade;
drop table zx;
drop directory zd;
drop directory ze;
