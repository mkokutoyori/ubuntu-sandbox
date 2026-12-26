set lines 100 long 2000 longchunksize 200
create or replace procedure hsp is begin null; end; -- fin
/
select line,text from user_source where name='HSP';
select dbms_metadata.get_ddl('PROCEDURE','HSP') d from dual;
create or replace procedure hsp is
begin null;
end
/
select line,text from user_source where name='HSP';
select dbms_metadata.get_ddl('PROCEDURE','HSP') d from dual;
create or replace procedure hsp is
begin null;
end hsp;
/
select line,text from user_source where name='HSP';
alter procedure hsp compile;
drop procedure hsp;
create or replace package hsk is procedure q; end hsk;
/
create or replace package body hsk is procedure q is begin null; end q; end hsk;
/
select type,line,text from user_source where name='HSK' order by type,line;
exec hsk.q
alter package hsk compile body;
drop package hsk;
create or replace type hst as object (a number);
/
select line,text from user_source where name='HST';
drop type hst;
create or replace procedure hsp is begin execute immediate 'zork'; end;
/
exec hsp
drop procedure hsp;
