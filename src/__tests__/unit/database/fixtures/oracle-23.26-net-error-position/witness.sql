set feedback on
connect system/oracle@localhost:1521/FREEPDB1
select from dual;
select 1 frm dual;
select * from nosuch_t80;
select nosuch_c from dual;
select 1 from dual where;
select (1 from dual;
insert into nosuch_t80 values (1);
select 1, from dual;
update dual set dummy = ;
create table t80 (n number);
insert into t80 values ('x');
select n from t80 group by;
select count(*) from t80 where n = 'a' and;
drop table t80 purge;
exit
