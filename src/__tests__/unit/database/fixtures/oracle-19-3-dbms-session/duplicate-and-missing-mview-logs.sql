set define off
create user zmu identified by "Zmu_pass1" quota unlimited on users;
create table zmu.emp (id number primary key, dept varchar2(10), sal number);
create materialized view log on zmu.emp;
create materialized view log on zmu.emp;
drop materialized view log on zmu.emp;
drop materialized view log on zmu.emp;
create table zmu.nopk (id number, dept varchar2(10));
create materialized view log on zmu.nopk;
create materialized view log on zmu.nopk with rowid;
drop materialized view log on zmu.nopk;
drop materialized view log on zmu.nopk;
drop materialized view log on zmu.nope;
drop user zmu cascade;
