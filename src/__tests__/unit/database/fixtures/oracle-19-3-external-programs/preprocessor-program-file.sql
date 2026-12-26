set define off tab off
host mkdir -p /tmp/xtp2 && printf '1,un\n2,deux\n' > /tmp/xtp2/a.csv && printf '#!/bin/sh\n/bin/sed s/un/UN/ $1\n' > /tmp/xtp2/pre.sh && chmod +x /tmp/xtp2/pre.sh
create directory zd as '/tmp/xtp2';
create table zx (id number, nom varchar2(20)) organization external (type oracle_loader default directory zd access parameters (records delimited by newline logfile 'p.log' preprocessor zd:'pre.sh' fields terminated by ',') location ('a.csv')) reject limit 0;
select * from zx;
host sed 's/[0-9][0-9]:[0-9][0-9]:[0-9][0-9]/T/; s/$/$/' /tmp/xtp2/p.log
alter table zx access parameters (records delimited by newline nologfile preprocessor zd:'absent.sh' fields terminated by ',');
select * from zx;
host chmod -x /tmp/xtp2/pre.sh
alter table zx access parameters (records delimited by newline nologfile preprocessor zd:'pre.sh' fields terminated by ',');
select * from zx;
host printf '#!/bin/sh\necho panne >&2\nexit 3\n' > /tmp/xtp2/ko.sh && chmod +x /tmp/xtp2/ko.sh
alter table zx access parameters (records delimited by newline nologfile preprocessor zd:'ko.sh' fields terminated by ',');
select * from zx;
alter table zx access parameters (records delimited by newline nologfile preprocessor 'pre.sh' fields terminated by ',');
select * from zx;
create user zcu identified by "Zcu_12345";
grant create session, create table to zcu;
grant read, write on directory zd to zcu;
connect zcu/"Zcu_12345"
host chmod +x /tmp/xtp2/pre.sh
create table zx (id number, nom varchar2(20)) organization external (type oracle_loader default directory zd access parameters (records delimited by newline nologfile preprocessor zd:'pre.sh' fields terminated by ',') location ('a.csv')) reject limit 0;
select * from zx;
connect / as sysdba
grant execute on directory zd to zcu;
connect zcu/"Zcu_12345"
select * from zx;
connect / as sysdba
drop user zcu cascade;
drop table zx;
drop directory zd;
