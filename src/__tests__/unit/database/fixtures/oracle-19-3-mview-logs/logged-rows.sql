set define off tab off lines 200 pages 100 long 4000
create user zml identified by "Zml#2026x" quota unlimited on users;
grant create session, create table, create materialized view, create procedure to zml;
connect zml/"Zml#2026x"
set lines 200 pages 100 long 4000
column change_vector$$ format a24
create table w (c1 number primary key, c2 number, c3 number, c4 number, c5 number, c6 number, c7 number, c8 number, c9 number);
create materialized view log on w;
insert into w values (1,1,1,1,1,1,1,1,1);
update w set c9=2;
update w set c7=2, c8=3;
update w set c2=c2;
delete from w;
rollback;
select count(*) from mlog$_w;
insert into w values (1,1,1,1,1,1,1,1,1);
update w set c9=2;
update w set c7=2, c8=3;
update w set c2=c2;
update w set c1=c1;
merge into w using (select 1 k from dual) s on (w.c1=s.k) when matched then update set c3=9 when not matched then insert (c1) values (5);
truncate table w;
select c1, dmltype$$, old_new$$, change_vector$$, nvl2(xid$$,'xid','no') x from mlog$_w;
create table p (id number primary key, a number, b number, c number);
create materialized view log on p with primary key, rowid, sequence (a, b) including new values;
desc mlog$_p
insert into p values (1,2,3,4);
update p set a=9;
update p set c=9;
update p set id=2;
update p set id=2, a=1;
delete from p;
select id, a, b, nvl2(m_row$$,'row','no') r, sequence$$-(select min(sequence$$) from mlog$_p) s, dmltype$$, old_new$$, change_vector$$ from mlog$_p order by sequence$$;
create table nopk (x number);
create materialized view log on nopk;
create materialized view log on nopk with sequence;
desc mlog$_nopk
create materialized view log on nopk with rowid (zz);
create materialized view log on nopk with rowid (x, x);
create materialized view log on nopk with rowid;
desc mlog$_nopk
insert into nopk values (1);
update nopk set x=2;
delete from nopk;
select dmltype$$, old_new$$, change_vector$$, nvl2(m_row$$,'row','no') r from mlog$_nopk;
create table q (id number primary key, x number);
create materialized view log on q with primary key (id);
create materialized view log on q with primary key (x) commit scn;
desc mlog$_q
insert into q values (1,2);
commit;
select id, x, dmltype$$, old_new$$, change_vector$$, nvl2(xid$$,'xid','no') x from mlog$_q;
select object_name, object_type from user_objects where object_name like '%_Q' or object_name like '%_NOPK' order by 1;
alter table w rename to w2;
alter table w drop column c9;
alter table q rename column x to y;
desc mlog$_q
create index i1 on mlog$_q(x);
grant select on mlog$_q to system;
select comments from user_tab_comments where table_name in ('MLOG$_Q','RUPD$_P');
select pct_free, pct_used, ini_trans from user_tables where table_name='MLOG$_Q';
select dbms_metadata.get_ddl('MATERIALIZED_VIEW_LOG','MLOG$_Q') from dual;
drop materialized view log on q;
drop materialized view log on q;
drop materialized view log on nosuch;
create materialized view log on nosuch;
create materialized view log on mlog$_p;
insert into mlog$_p(id) values (99);
select count(*) from mlog$_p where id=99;
connect / as sysdba
drop user zml cascade;
