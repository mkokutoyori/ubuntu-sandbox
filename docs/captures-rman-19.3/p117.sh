A=/opt/oracle/arch/1_29_1252768993.dbf; F=/opt/oracle/oradata/ORCL/t15.dbf
mv $A /tmp/a29; cp $F /tmp/t15.keep
printf 'validate archivelog all;\nvalidate archivelog sequence 29;\nvalidate recovery files;\nvalidate skip inaccessible archivelog all;\n' | rman target /
mv /tmp/a29 $A
echo =====CORRUPT
dd if=/dev/urandom of=$F bs=8192 seek=100 count=2 conv=notrunc 2>/dev/null
printf "validate datafile 10;\nvalidate corruption list;\nvalidate datafile 10 block 100;\nvalidate datafile 10 block 99 to 101 plus archivelog;\n" | rman target /
cp /tmp/t15.keep $F
printf "validate corruption list;\nvalidate corruption list;\n" | rman target /
