set lines 170 pages 100
create table system.zi (a number(5)) organization index;
create table system.zi (a number(5)) organization index tablespace users;
create table system.zi organization index as select 1 a from dual;
create table system.zi (a primary key) organization index as select 1 a from dual;
drop table system.zi purge;
create table system.zi (a number(5), b number, primary key (a)) organization index;
drop table system.zi purge;
create table system.zi (a number(5), b number, primary key (a)) organization index pctused 5;
create table system.zi (a number(5)) organization zorg;
