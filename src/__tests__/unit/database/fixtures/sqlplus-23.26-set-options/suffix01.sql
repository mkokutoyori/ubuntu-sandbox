set feedback off
select 1 a from dual;
set suffix txt
save /tmp/n59s1 create
@/tmp/n59s1
get /tmp/n59s1
save /tmp/n59s2.sql create
@/tmp/n59s2.sql
set suffix ''
save /tmp/n59s3 create
@/tmp/n59s3
set suffix "a b"
save /tmp/n59s4 create
@/tmp/n59s4
set suffix sql
@/tmp/n59s1
start /tmp/n59s1.txt
host rm -f /tmp/n59s*
exit
