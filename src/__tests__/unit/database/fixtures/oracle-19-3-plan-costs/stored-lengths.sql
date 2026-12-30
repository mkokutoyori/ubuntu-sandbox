set define off tab off
create user zru identified by "Zru_pass1" quota unlimited on users;
grant create session, create table to zru;
connect zru/Zru_pass1
create table a (t timestamp, u timestamp(0), v timestamp with time zone, w number, i interval day to second, y interval year to month, l timestamp with local time zone);
insert into a select systimestamp, systimestamp, systimestamp, 110*level, interval '1' day, interval '1' month, systimestamp from dual connect by level<=20;
commit;
exec dbms_stats.gather_table_stats(user,'A')
select column_name, avg_col_len from user_tab_columns order by 1;
select vsize(t), vsize(u), vsize(v), vsize(w), vsize(i), vsize(y), vsize(l) from a where rownum<3;
connect / as sysdba
drop user zru cascade;
