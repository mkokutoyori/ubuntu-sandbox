set define off tab off null ~
host mkdir -p /tmp/xtp6 && printf "1;'un;x';a\n2;NUL;b\n" > /tmp/xtp6/a.csv && printf '1,01-JAN-20,2020-01-02\n2,x,y\n3,2020-01-02 10:11:12,2020-01-02 10:11:12.5\n4,2020-01-02,2020-01-02T10:11:12\n5,2020/01/02,\\N\n' > /tmp/xtp6/d.csv && printf '9,neuf\r\n8,huit' > /tmp/xtp6/e.csv
create directory zd as '/tmp/xtp6';
create table zb (id number, nom varchar2(10), c varchar2(3)) organization external (type oracle_bigdata default directory zd access parameters (
com.oracle.bigdata.fileformat=csv
com.oracle.bigdata.csv.rowformat.separatorcharacter=';'
com.oracle.bigdata.csv.rowformat.quotecharacter="'"
) location ('a.csv')) reject limit unlimited;
prompt ## separator
select rownum, id, nom, c from zb;
alter table zb access parameters (
com.oracle.bigdata.fileformat=csv
com.oracle.bigdata.csv.rowformat.fields.terminator=';'
com.oracle.bigdata.csv.rowformat.nulldefinedas='NUL'
);
prompt ## nulldefinedas
select rownum, id, nom, c from zb;
alter table zb access parameters (
  com.oracle.bigdata.fileformat : textfile
  com.oracle.bigdata.csv.rowformat.fields.terminator  = '\;'
);
prompt ## spaces
select rownum, id, nom, c from zb;
alter table zb access parameters (
com.oracle.bigdata.fileformat=textfile
com.oracle.bigdata.csv.rowformat.fields.terminator=";"
com.oracle.bigdata.csv.rowformat.quotecharacter="'"
);
prompt ## textfile with a quote character
select rownum, id, nom, c from zb;
alter table zb access parameters (
com.oracle.bigdata.csv.rowformat.fields.terminator=';;'
);
prompt ## two characters
select rownum, id, nom, c from zb;
alter table zb access parameters (fields terminated by '|');
prompt ## loader words
select rownum, id, nom, c from zb;
alter table zb access parameters (
COM.ORACLE.BIGDATA.FILEFORMAT=CSV
);
prompt ## upper
select rownum, id, nom, c from zb;
alter table zb access parameters (
com.oracle.bigdata.fileformat=parquet
);
prompt ## parquet
select rownum, id, nom, c from zb;
alter table zb access parameters (
com.oracle.bigdata.fileformat=orc
);
prompt ## orc
select rownum, id, nom, c from zb;
alter table zb access parameters (
com.oracle.bigdata.fileformat=avro
);
prompt ## avro
select rownum, id, nom, c from zb;
alter table zb access parameters (
com.oracle.bigdata.fileformat=
);
prompt ## empty
select rownum, id, nom, c from zb;
alter table zb access parameters (com.oracle.bigdata.fileformat);
prompt ## no value
select rownum, id, nom, c from zb;
alter table zb default directory zd access parameters (com.oracle.bigdata.fileformat=csv) location ('e.csv');
prompt ## crlf
select rownum, id, dump(nom), c from zb;
create table zd2 (id number, d date, t timestamp) organization external (type oracle_bigdata default directory zd location ('d.csv'));
prompt ## dates
select id, to_char(d, 'YYYY-MM-DD HH24:MI:SS') d, t from zd2;
alter table zd2 location ('d.csv', 'a.csv');
prompt ## two files
select id, to_char(d, 'YYYY-MM-DD HH24:MI:SS') d, t from zd2;
set long 2000
select dbms_metadata.get_ddl('TABLE','ZD2') from dual;
select type_name, access_type, access_parameters from user_external_tables where table_name in ('ZB', 'ZD2') order by table_name;
drop table zb;
drop table zd2;
drop directory zd;
