set define off tab off
host mkdir -p /tmp/xtp3 && printf 'x,un\n2,deux\n' > /tmp/xtp3/a.csv
host cd /tmp/xtp3; printf '#!/bin/sh\necho panne >&2\n' > ko.sh; printf '#!/bin/sh\n/bin/cat $1\n' > cat.sh;  chmod +x *.sh
create directory zd as '/tmp/xtp3';
create directory ze as '/tmp/xtp3';
create table zy (id number, nom varchar2(20)) organization external (type oracle_loader default directory zd access parameters (records delimited by newline logfile 'k.log' badfile 'k.bad' preprocessor zd:'ko.sh' fields terminated by ',') location ('a.csv')) reject limit unlimited;
select * from zy;
host sed 's/[0-9][0-9]:[0-9][0-9]:[0-9][0-9]/T/; s/$/$/' /tmp/xtp3/k.log | tail -12
alter table zy access parameters (records delimited by newline logfile 'l.log' badfile 'l.bad' preprocessor zd:'cat.sh' fields terminated by ',');
select * from zy;
host sed 's/[0-9][0-9]:[0-9][0-9]:[0-9][0-9]/T/; s/$/$/' /tmp/xtp3/l.log | tail -4
host cat /tmp/xtp3/l.bad
alter table zy access parameters (records delimited by newline nologfile nobadfile preprocessor ze:'cat.sh' fields terminated by ',');
create user zcu identified by "Zcu_12345";
grant create session, create table to zcu;
grant read, write on directory zd to zcu;
grant select on zy to zcu;
connect zcu/"Zcu_12345"
select * from sys.zy;
connect / as sysdba
grant read on directory ze to zcu;
connect zcu/"Zcu_12345"
select * from sys.zy;
connect / as sysdba
drop user zcu cascade;
drop table zy;
drop directory zd;
drop directory ze;
