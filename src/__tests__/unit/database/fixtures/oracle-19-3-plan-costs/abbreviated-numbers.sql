set define off tab off lines 150 pages 0 feedback off
create user zru identified by "Zru_pass1" quota unlimited on users;
grant create session, create table to zru;
connect zru/Zru_pass1
create table a (x varchar2(20), n number);
insert into a values ('abcdef', 1);
commit;
exec dbms_stats.gather_table_stats(user,'A')
exec dbms_stats.set_table_stats(user,'A',numrows=>1462,numblks=>5,avgrlen=>10)
explain plan for select x from a;
select plan_table_output from table(dbms_xplan.display(format=>'BASIC ROWS BYTES')) where plan_table_output like '%TABLE ACCESS%';
exec dbms_stats.set_table_stats(user,'A',numrows=>1463,numblks=>5,avgrlen=>10)
explain plan for select x from a;
select plan_table_output from table(dbms_xplan.display(format=>'BASIC ROWS BYTES')) where plan_table_output like '%TABLE ACCESS%';
exec dbms_stats.set_table_stats(user,'A',numrows=>14628,numblks=>5,avgrlen=>10)
explain plan for select x from a;
select plan_table_output from table(dbms_xplan.display(format=>'BASIC ROWS BYTES')) where plan_table_output like '%TABLE ACCESS%';
exec dbms_stats.set_table_stats(user,'A',numrows=>99999,numblks=>5,avgrlen=>10)
explain plan for select x from a;
select plan_table_output from table(dbms_xplan.display(format=>'BASIC ROWS BYTES')) where plan_table_output like '%TABLE ACCESS%';
exec dbms_stats.set_table_stats(user,'A',numrows=>100000,numblks=>5,avgrlen=>10)
explain plan for select x from a;
select plan_table_output from table(dbms_xplan.display(format=>'BASIC ROWS BYTES')) where plan_table_output like '%TABLE ACCESS%';
exec dbms_stats.set_table_stats(user,'A',numrows=>1462857,numblks=>5,avgrlen=>10)
explain plan for select x from a;
select plan_table_output from table(dbms_xplan.display(format=>'BASIC ROWS BYTES')) where plan_table_output like '%TABLE ACCESS%';
exec dbms_stats.set_table_stats(user,'A',numrows=>1462858,numblks=>5,avgrlen=>10)
explain plan for select x from a;
select plan_table_output from table(dbms_xplan.display(format=>'BASIC ROWS BYTES')) where plan_table_output like '%TABLE ACCESS%';
exec dbms_stats.set_table_stats(user,'A',numrows=>9999999,numblks=>5,avgrlen=>10)
explain plan for select x from a;
select plan_table_output from table(dbms_xplan.display(format=>'BASIC ROWS BYTES')) where plan_table_output like '%TABLE ACCESS%';
exec dbms_stats.set_table_stats(user,'A',numrows=>10000000,numblks=>5,avgrlen=>10)
explain plan for select x from a;
select plan_table_output from table(dbms_xplan.display(format=>'BASIC ROWS BYTES')) where plan_table_output like '%TABLE ACCESS%';
exec dbms_stats.set_table_stats(user,'A',numrows=>99999999,numblks=>5,avgrlen=>10)
explain plan for select x from a;
select plan_table_output from table(dbms_xplan.display(format=>'BASIC ROWS BYTES')) where plan_table_output like '%TABLE ACCESS%';
exec dbms_stats.set_table_stats(user,'A',numrows=>100000000,numblks=>5,avgrlen=>10)
explain plan for select x from a;
select plan_table_output from table(dbms_xplan.display(format=>'BASIC ROWS BYTES')) where plan_table_output like '%TABLE ACCESS%';
exec dbms_stats.set_table_stats(user,'A',numrows=>1533916891,numblks=>5,avgrlen=>10)
explain plan for select x from a;
select plan_table_output from table(dbms_xplan.display(format=>'BASIC ROWS BYTES')) where plan_table_output like '%TABLE ACCESS%';
exec dbms_stats.set_table_stats(user,'A',numrows=>10000000000,numblks=>5,avgrlen=>10)
explain plan for select x from a;
select plan_table_output from table(dbms_xplan.display(format=>'BASIC ROWS BYTES')) where plan_table_output like '%TABLE ACCESS%';
variable b varchar2(5)
explain plan for select x from a where n = :b;
select plan_table_output from table(dbms_xplan.display(format=>'BASIC PREDICATE')) where plan_table_output not like 'Plan hash%';
connect / as sysdba
drop user zru cascade;
