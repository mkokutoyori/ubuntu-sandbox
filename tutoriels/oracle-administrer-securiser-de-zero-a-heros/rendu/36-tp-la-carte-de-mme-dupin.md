## TP : la carte bancaire de Mme Dupin

Lundi, 9 h 12. Le téléphone sonne. C'est la banque de Mme Dupin, une cliente fidèle, suite 301. Samedi, sa carte a servi à acheter trois téléphones à l'autre bout du monde. La banque a comparé les derniers commerçants chez qui elle l'avait utilisée, et l'Hôtel des Trois Sapins est sur la liste.

Odile raccroche, un peu pâle, et vous regarde : « Dites-moi que ça ne vient pas de chez nous. »

Vous venez de passer cinq chapitres à protéger ces numéros. Vues, VPD, masquage, chiffrement, injection : tout est en place. Vous pourriez répondre « non » tout de suite. Mais un bon administrateur ne répond pas « je pense que non ». Il répond « j'ai vérifié, et voici comment ».

### Avant de commencer

Il y a un détail que l'on vient de vous signaler à la machine à café : ce matin, à la première heure, l'agence web est passée « préparer le mailing de février ». Pour vous mettre dans la même situation, lancez ce que l'agence a lancé. Promis, vous pouvez le faire sans trop le lire, vous aurez tout le temps de l'éplucher ensuite :

```console
oracle@srv-ora:~$ sqlplus -s / as sysdba <<'FIN'
ALTER USER hotel QUOTA 10M ON users;
CREATE TABLE hotel.mailing TABLESPACE users AS
  SELECT nom, courriel, carte AS reference FROM hotel.clients;
GRANT SELECT ON hotel.mailing TO PUBLIC;
ALTER SYSTEM CHECKPOINT;
FIN
User altered.

Table created.

Grant succeeded.

System altered.
oracle@srv-ora:~$ expdp \"/ as sysdba\" tables=hotel.mailing dumpfile=mailing.dmp nologfile=y > /dev/null 2>&1
oracle@srv-ora:~$ echo "Mailing de fevrier pret. Bonne journee !"
Mailing de fevrier pret. Bonne journee !
```

### Le sujet

La carte de Mme Dupin porte le numéro `4970-1012-3456-7890`. À vous de jouer :

1. Vérifiez que les portes **officielles** sont fermées : que voient Karim, Lucie et l'application dans la table des clients ?
2. Cherchez toutes les **copies** du numéro : dans la base, puis sur le disque du serveur.
3. Pour chaque copie, dites qui pouvait la lire.
4. Faites-les disparaître. Vraiment.
5. L'agence a tout de même besoin de sa liste pour le mailing. Donnez-lui ce qu'il lui faut, et rien de plus.
6. Prouvez que c'est fini, et empêchez que cela recommence.

Prenez une bonne heure. Un indice, si vous bloquez : une copie ne porte pas forcément le même nom que l'original.

### Correction

#### 1. Les portes officielles

On ne suppose pas, on essaie, avec chaque compte :

```sqlplus
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SELECT carte FROM hotel.clients WHERE nom = 'Anne Dupin';
SELECT carte FROM hotel.clients WHERE nom = 'Anne Dupin'
                        *
ERROR at line 1:
ORA-00942: table or view does not exist

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> SELECT carte FROM hotel.clients WHERE nom = 'Anne Dupin';

CARTE
-------------------
****-****-****-7890

SQL> CONNECT appli/"Traineau-Rapide-1224"
Connected.
SQL> SELECT carte FROM hotel.clients WHERE nom = 'Anne Dupin';

CARTE
-------------------
****-****-****-7890

SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SELECT carte FROM hotel.clients_reception WHERE nom = 'Anne Dupin';

CARTE
-------------------
****-****-****-7890
```

Un masque pour l'application, un masque pour la réception. Pour Karim, la table elle-même n'existe pas : il passe par sa vue. De ce côté, le travail des chapitres 31 et 33 tient bon.

#### 2. Les copies

Première idée, chercher les colonnes qui s'appellent « carte » :

```sqlplus
SQL> SET LINESIZE 100
SQL> COLUMN owner FORMAT a8
SQL> COLUMN table_name FORMAT a20
SQL> COLUMN column_name FORMAT a12
SQL> SELECT owner, table_name, column_name FROM dba_tab_columns
  2  WHERE column_name LIKE '%CARTE%';

OWNER    TABLE_NAME           COLUMN_NAME
-------- -------------------- ------------
HOTEL    CLIENTS              CARTE
HOTEL    CLIENTS_RECEPTION    CARTE
```

La table, et la vue de la réception. Rien d'autre. Beaucoup d'enquêtes s'arrêtent ici, et concluent que tout va bien. Mais un nom de colonne est une étiquette, et rien n'oblige à coller la bonne étiquette sur une boîte.

Alors, cherchons non pas le nom, mais **le numéro lui-même**, dans tous les fichiers du serveur :

```console
root@srv-ora:~# grep -rl '4970-1012-3456-7890' /home /tmp /u01 2>/dev/null
/home/oracle/scripts/hotel_donnees.sql
/u01/app/oracle/oradata/ORCL/users01.dbf
/u01/app/oracle/admin/ORCL/dpdump/mailing.dmp
```

Voilà. Trois fichiers. Et remarquez celui qui n'est **pas** dans la liste : `hotel01.dbf`, le fichier des clients. Il est chiffré depuis le chapitre 34, et `grep` n'y voit que du bruit. La vraie table est bien gardée ; ce sont ses copies qui traînent.

| Fichier | Ce que c'est |
|---------|--------------|
| `hotel_donnees.sql` | le script qui a créé l'hôtel, le premier jour. Personne n'y pensait plus |
| `mailing.dmp` | un export Data Pump, donc un carton non chiffré (chapitre 20) |
| `users01.dbf` | le fichier du tablespace `USERS` : il y a donc une **table** quelque part |

#### 3. Qui pouvait lire ?

Demandons à `USERS` ce qu'il contient, puis interrogeons la suspecte :

```sqlplus
SQL> SET LINESIZE 100
SQL> COLUMN owner FORMAT a8
SQL> COLUMN segment_name FORMAT a14
SQL> COLUMN grantee FORMAT a10
SQL> COLUMN privilege FORMAT a10
SQL> SELECT owner, segment_name, segment_type FROM dba_segments
  2  WHERE tablespace_name = 'USERS' AND owner = 'HOTEL';

OWNER    SEGMENT_NAME   SEGMENT_TYPE
-------- -------------- ------------------
HOTEL    MAILING        TABLE

SQL> SELECT TO_CHAR(created, 'DD/MM/YYYY HH24:MI') AS creee
  2  FROM dba_objects WHERE owner = 'HOTEL' AND object_name = 'MAILING';

CREEE
----------------
28/12/2026 08:05

SQL> SELECT grantee, privilege FROM dba_tab_privs WHERE table_name = 'MAILING';

GRANTEE    PRIVILEGE
---------- ----------
PUBLIC     SELECT
```

Une table `MAILING`, créée ce matin, dans un tablespace non chiffré, lisible par… `PUBLIC`. C'est-à-dire par tout le monde. Un coup d'œil avec le compte de Karim :

```sqlplus
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SELECT * FROM hotel.mailing WHERE nom = 'Anne Dupin';

NOM                  COURRIEL                     REFERENCE
-------------------- ---------------------------- -------------------
Anne Dupin           a.dupin@exemple.fr           4970-1012-3456-7890
```

En clair, sous le nom innocent de `REFERENCE`.

::: question
**Mais nous avions mis un masque sur la colonne `CARTE` ! Pourquoi la copie n'est-elle pas masquée ?**

Parce que l'agence s'est connectée `/ as sysdba`. `SYS` n'est jamais masqué (chapitre 33), et la copie a donc été faite à partir des vrais numéros. Ensuite, la nouvelle table est une autre table : aucune politique ne la protège, aucun chiffrement ne la suit. **Une protection s'attache à un endroit, pas à une donnée.** Copiez la donnée ailleurs, et elle repart toute nue.
:::

Est-ce la coupable ? Regardez sa date de naissance : **ce matin**. La carte a été utilisée **samedi**. `MAILING` est une faute grave, mais elle ne peut pas être à l'origine de cette fraude-là. Même chose pour `mailing.dmp`, son export.

`hotel_donnees.sql`, en revanche, est là depuis l'ouverture. Ses droits, `-rw-r--r--`, disent que tout compte du serveur qui atteint le dossier peut le lire. Lui *aurait pu* fuir. Avons-nous la preuve qu'il a fui ? Non, et il faut le dire honnêtement : nous ne savons pas *qui a lu quoi*. C'est justement l'objet de la partie 7.

#### 4. Faire disparaître. Vraiment

On supprime la table. Trop facile ? Regardez bien :

```sqlplus
SQL> SET LINESIZE 100
SQL> COLUMN original_name FORMAT a14
SQL> COLUMN object_name FORMAT a32
SQL> DROP TABLE hotel.mailing;

Table dropped.

SQL> SELECT object_name, original_name, can_undrop FROM dba_recyclebin
  2  WHERE owner = 'HOTEL';

OBJECT_NAME                      ORIGINAL_NAME  CAN
-------------------------------- -------------- ---
BIN$w5S1UCVaEuvSeIjEw0W44s==$0   MAILING        YES

SQL> FLASHBACK TABLE hotel.mailing TO BEFORE DROP;

Flashback complete.

SQL> SELECT COUNT(*) FROM hotel.mailing;

  COUNT(*)
----------
         7

SQL> DROP TABLE hotel.mailing PURGE;

Table dropped.

SQL> SELECT COUNT(*) FROM dba_recyclebin WHERE owner = 'HOTEL';

  COUNT(*)
----------
         0
```

Après le premier `DROP TABLE`, la table était simplement passée à la **corbeille**, sous un nom bizarre en `BIN$…`. `FLASHBACK TABLE … TO BEFORE DROP` la ramène en une ligne, avec ses sept clients. C'est merveilleux quand on s'est trompé ; c'est catastrophique quand on croit avoir détruit un secret. Pour détruire, on ajoute `PURGE`.

::: warning
Même `PURGE` ne fait que **rendre la place**. Sur un vrai serveur, les anciens blocs restent dans le fichier jusqu'à ce que d'autres données les recouvrent, et `strings` peut encore les y trouver.

Le remède est de faire réécrire le fichier. Le chiffrement en ligne du chapitre 34 fait exactement cela : il écrit un nouveau fichier chiffré, puis efface l'ancien.
:::

Autant faire d'une pierre deux coups, donc, et chiffrer `USERS` :

```sqlplus
SQL> ALTER TABLESPACE users ENCRYPTION ONLINE USING 'AES256' ENCRYPT;

Tablespace altered.

SQL> ALTER USER hotel QUOTA 0 ON users;

User altered.

SQL> ALTER SYSTEM SET encrypt_new_tablespaces = ALWAYS;

System altered.

SQL> SELECT tablespace_name, encrypted FROM dba_tablespaces;

TABLESPACE_NAME                ENC
------------------------------ ---
SYSTEM                         NO
SYSAUX                         NO
UNDOTBS1                       NO
TEMP                           NO
USERS                          YES
HOTEL_DATA                     YES

6 rows selected.
```

`HOTEL` n'a plus de place dans `USERS` : il ne pourra plus y créer de table. Et `ENCRYPT_NEW_TABLESPACES = ALWAYS` règle la question pour l'avenir : tout nouveau tablespace naîtra chiffré, même si celui qui le crée n'y pense pas.

Restent les fichiers. `rm` retire un nom du dossier, mais laisse le contenu sur le disque. `shred` écrit d'abord n'importe quoi par-dessus, puis supprime :

```console
oracle@srv-ora:~$ ls -l /home/oracle/scripts/hotel_donnees.sql /u01/app/oracle/admin/ORCL/dpdump/mailing.dmp
-rw-r--r-- 1 oracle oinstall 2319 Dec 28 08:05 /home/oracle/scripts/hotel_donnees.sql
-rw-rw---- 1 oracle oinstall 1909 Dec 28 08:05 /u01/app/oracle/admin/ORCL/dpdump/mailing.dmp
oracle@srv-ora:~$ shred -u /home/oracle/scripts/hotel_donnees.sql /u01/app/oracle/admin/ORCL/dpdump/mailing.dmp
oracle@srv-ora:~$ ls /home/oracle/scripts /u01/app/oracle/admin/ORCL/dpdump
/home/oracle/scripts:
hotel_comptes.sql  hotel_schema.sql

/u01/app/oracle/admin/ORCL/dpdump:
clients2.dmp
```

::: info
**`shred` n'est pas magique.** Sur un disque SSD, sur une baie de stockage ou sur un système qui garde des versions, l'ancienne copie peut survivre ailleurs. Et il y a les sauvegardes ! Une sauvegarde faite avant aujourd'hui contient peut-être ces fichiers. Voilà une raison de plus de chiffrer les sauvegardes, et de ne pas les garder éternellement.
:::

#### 5. La liste du mailing

Pour écrire à des clients, il faut un nom et une adresse. Pas une carte bancaire. Et il n'est pas nécessaire de *copier* quoi que ce soit, puisqu'une vue suffit :

```sqlplus
SQL> CREATE VIEW hotel.mailing AS SELECT nom, courriel FROM hotel.clients;

View created.

SQL> GRANT SELECT ON hotel.mailing TO reception;

Grant succeeded.

SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SELECT * FROM hotel.mailing WHERE nom = 'Anne Dupin';

NOM                  COURRIEL
-------------------- ----------------------------
Anne Dupin           a.dupin@exemple.fr
```

Si un client change d'adresse demain, la vue sera juste. La copie, elle, était déjà périmée.

#### 6. La preuve

On relance exactement la recherche du début. Même commande, même numéro :

```console
root@srv-ora:~# grep -rl '4970-1012-3456-7890' /home /tmp /u01 2>/dev/null || echo "Plus aucune trace"
Plus aucune trace
```

Et du côté de la base, plus rien pour `PUBLIC`, et toutes les tables de l'hôtel au même endroit :

```sqlplus
SQL> SELECT COUNT(*) FROM dba_tab_privs
  2  WHERE owner = 'HOTEL' AND grantee = 'PUBLIC';

  COUNT(*)
----------
         0

SQL> SELECT tablespace_name FROM dba_segments WHERE owner = 'HOTEL'
  2  GROUP BY tablespace_name;

TABLESPACE_NAME
------------------------------
HOTEL_DATA
```

Vous pouvez retourner voir Odile.

### La réponse à Odile

Écrivez-la vraiment, c'est la partie la plus difficile du TP. Un bon compte rendu d'incident tient en une page et répond à quatre questions, sans jargon :

- **Que s'est-il passé ?** Un ancien fichier d'installation, contenant les numéros de carte, est resté sur le serveur depuis l'ouverture. Et ce matin, une copie de la liste des clients a été rendue lisible par tous les comptes de la base.
- **Est-ce de là que vient la fraude ?** De la copie de ce matin, non : elle est née après. De l'ancien fichier, c'est possible. Nous ne pouvons ni le prouver, ni l'exclure, car les lectures n'étaient pas enregistrées.
- **Qu'avons-nous fait ?** Les copies sont détruites, le reste est chiffré, la preuve est jointe.
- **Qu'allons-nous changer ?** L'agence n'aura plus de compte `SYSDBA`. Et les lectures de cette table seront enregistrées.

::: warning
En Europe, une fuite de données personnelles doit en principe être signalée à l'autorité de protection des données (la CNIL, en France) dans les **72 heures** après sa découverte. Ce n'est pas à l'administrateur d'en décider, mais c'est souvent lui qui s'en aperçoit le premier. N'attendez pas d'avoir tout compris pour prévenir votre direction.
:::

### Pour aller plus loin

- Reprenez la recherche sur le disque pour les autres clients. Une boucle sur les six numéros ferait un joli petit script de contrôle.
- Et si l'agence avait stocké les numéros sans les tirets ? Votre recherche les aurait-elle trouvés ?
- La vraie question, la voici : pourquoi l'hôtel **garde-t-il** ces numéros ? Les prestataires de paiement savent les conserver à votre place et vous rendre un simple jeton. Le secret le mieux protégé est celui que l'on n'a pas.

::: remember
**Protéger la table ne suffit pas : il faut suivre la donnée.** Copies « provisoires », exports, scripts, corbeille, sauvegardes : c'est là que les secrets s'échappent. Et cherchez toujours par le contenu, jamais seulement par le nom.
:::

### En résumé

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les colonnes d'après leur nom | `DBA_TAB_COLUMNS` |
| ce que contient un tablespace | `DBA_SEGMENTS` |
| quand un objet est né | `DBA_OBJECTS`, colonne `CREATED` |
| ce qui est ouvert à tous | `DBA_TAB_PRIVS`, bénéficiaire `PUBLIC` |
| les tables à la corbeille | `DBA_RECYCLEBIN` |
| les tablespaces chiffrés ou non | `DBA_TABLESPACES`, colonne `ENCRYPTED` |

Cette partie est terminée, et les données sont à l'abri *dans* la base. Mais souvenez-vous de `PC-VISITEUR`, l'ordinateur du hall. Il ne connaît aucun mot de passe, et pourtant il peut toujours frapper à la porte de notre serveur, et même écouter ce qui passe dans le couloir. La partie 6 s'occupe du couloir.
