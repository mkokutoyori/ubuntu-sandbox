set define off tab off null ~
host mkdir -p /tmp/xtp5 && printf '1,un\nx,deux\n\n4,"qu,atre",5\n5\n,\n7,abcdefghijklmnop\n 8 , huit \n' > /tmp/xtp5/a.csv && printf '1|un\n2|"d|x"\n' > /tmp/xtp5/b.csv && printf '1\tun\n2\tdeux\n' > /tmp/xtp5/t.tsv && printf '1\001un\n' > /tmp/xtp5/h.txt
create directory zd as '/tmp/xtp5';
create table zb (id number, nom varchar2(10)) organization external (type oracle_bigdata default directory zd location ('a.csv')) reject limit unlimited;
prompt ## default
select rownum, id, nom, length(nom) from zb;
alter table zb access parameters (com.oracle.bigdata.fileformat=textfile);
prompt ## textfile a
select rownum, id, nom, length(nom) from zb;
alter table zb location ('h.txt');
prompt ## textfile ctrl-a
select rownum, id, nom, length(nom) from zb;
alter table zb access parameters (com.oracle.bigdata.fileformat=csv) location ('a.csv');
prompt ## csv
select rownum, id, nom, length(nom) from zb;
alter table zb access parameters (com.oracle.bigdata.fileformat=csv com.oracle.bigdata.csv.rowformat.fields.terminator='|') location ('b.csv');
prompt ## csv pipe same line
select rownum, id, nom, length(nom) from zb;
alter table zb access parameters (
com.oracle.bigdata.fileformat=csv
com.oracle.bigdata.csv.rowformat.fields.terminator='|'
) location ('b.csv');
prompt ## csv pipe
select rownum, id, nom, length(nom) from zb;
alter table zb access parameters (
com.oracle.bigdata.fileformat=textfile
com.oracle.bigdata.csv.rowformat.fields.terminator='|'
) location ('b.csv');
prompt ## textfile pipe
select rownum, id, nom, length(nom) from zb;
alter table zb access parameters (
com.oracle.bigdata.csv.skip.header=1
) location ('a.csv');
prompt ## skip
select rownum, id, nom, length(nom) from zb;
alter table zb access parameters (
com.oracle.bigdata.zorg=1
) location ('a.csv');
prompt ## unknown
select rownum, id, nom, length(nom) from zb;
drop table zb;
drop directory zd;
