## Le journal de bord et ses archives

Au chapitre précédent, nous avons croisé un processus discret, LGWR, et des fichiers au nom un peu mystérieux : `redo01.log`, `redo02.log`, `redo03.log`. Je vous avais promis d'y revenir. Nous y voilà, et ce n'est pas un détail : sans eux, aucune restauration « à la minute près » n'est possible. C'est même la notion la plus importante de toute la première partie.

À la fin de ce chapitre, la base du Refuge aura changé de mode de fonctionnement. Elle conservera désormais tout son historique, et c'est ce qui rendra possibles toutes les restaurations de la partie 3.

### Le problème de la sauvegarde d'hier

Imaginons que vous sauvegardiez la base du Refuge chaque soir à 22 h. Un mercredi à 16 h, le disque qui porte les fichiers de données rend l'âme. Vous restaurez la sauvegarde de mardi soir… et la base revient dans l'état où elle était mardi à 22 h.

Et toute la journée de mercredi ? Les adoptions enregistrées le matin, le chien arrivé à midi, les dons de l'après-midi ? **Perdus.** Une sauvegarde est une photo : elle fige un instant, et tout ce qui se passe après n'y figure pas.

Pour ne rien perdre, il faudrait pouvoir **rejouer** tout ce qui s'est passé entre la photo de mardi soir et la panne de mercredi. Il faudrait donc qu'Oracle ait noté quelque part, au fil de l'eau, chaque modification qu'il a faite. Bonne nouvelle : c'est exactement ce qu'il fait.

### Le journal de bord d'Oracle

Chaque fois qu'une transaction modifie une donnée, Oracle écrit d'abord une petite note qui décrit la modification : « dans tel bloc de tel fichier, telle valeur est devenue telle autre ». Cette note s'appelle une **entrée de redo** (*redo record*), parce qu'elle permet de **refaire** (*redo*) la modification si besoin.

Ces notes sont écrites dans les **fichiers de journalisation** (*online redo log files*), que l'on appelle plus simplement les **journaux** ou les **redo logs**. C'est le travail de LGWR, le *Log Writer*.

Prenons une image. Un capitaine de navire tient un journal de bord : à chaque changement de cap, il note l'heure, le cap et la vitesse. Si la carte du navire tombe à l'eau, il lui suffit de reprendre une vieille carte et de rejouer les notes du journal pour retrouver la position exacte du bateau. Les redo logs, c'est le journal de bord de la base ; la sauvegarde, c'est la vieille carte.

::: info
Pourquoi écrire une note plutôt que d'écrire directement la donnée dans le fichier de données ? Parce que c'est beaucoup plus rapide. Une note de redo est petite et s'écrit **à la suite** des précédentes, alors qu'un bloc de données peut se trouver n'importe où sur le disque. Quand vous validez une transaction (`COMMIT`), Oracle attend seulement que LGWR ait écrit la note : le bloc modifié, lui, sera écrit plus tard par DBW0, quand ça l'arrangera. Si la machine s'arrête entre les deux, rien n'est perdu : au redémarrage, SMON relit le journal et refait les modifications qui manquaient.
:::

#### Les groupes de journaux

Regardons à quoi ressemble le journal de bord du Refuge. La vue `V$LOG` décrit les **groupes** de journaux :

```sqlplus
SQL> SELECT group#, sequence#, members, bytes/1024/1024 AS mo, status, archived FROM v$log ORDER BY group#;

    GROUP#  SEQUENCE#    MEMBERS         MO STATUS           ARC
---------- ---------- ---------- ---------- ---------------- ---
         1          1          1         50 CURRENT          NO
         2          0          1         50 UNUSED           YES
         3          0          1         50 UNUSED           YES
```

La base possède trois groupes, numérotés de 1 à 3. Un seul est marqué `CURRENT` : c'est celui dans lequel LGWR écrit en ce moment. Les autres attendent leur tour. La colonne `SEQUENCE#` donne le **numéro de séquence** de chaque groupe : chaque fois qu'un groupe est (ré)utilisé, il reçoit un nouveau numéro, toujours plus grand que le précédent. C'est grâce à ce numéro qu'Oracle sait dans quel ordre rejouer les notes.

La colonne `MEMBERS` indique combien de fichiers composent chaque groupe. Ici, un seul. Ces fichiers, vous les connaissez déjà : ce sont les `redo01.log`, `redo02.log` et `redo03.log` que la vue `V$LOGFILE` nous a montrés au chapitre précédent. La colonne `MO` donne leur taille en mégaoctets, et la colonne `ARCHIVED`… gardons-la pour un peu plus tard.

::: warning
Sur un vrai serveur de production, chaque groupe compte au moins **deux membres**, posés sur deux disques différents : Oracle écrit la même note dans les deux, et si l'un des disques meurt, l'autre a tout. On dit que les journaux sont **multiplexés**. Notre lab se contente d'un membre par groupe pour rester lisible, mais retenez le principe : perdre le groupe courant, c'est perdre les dernières transactions.
:::

#### Un journal qui tourne en rond

Un groupe de journaux a une taille fixe. Quand LGWR l'a rempli, il passe au groupe suivant : c'est un **basculement de journal** (*log switch*). Arrivé au dernier groupe, il revient au premier, et ainsi de suite. Les groupes sont donc utilisés **en boucle**, un peu comme les pages d'un carnet que l'on effacerait pour les réécrire une fois arrivé au bout.

Inutile d'attendre qu'un groupe soit plein pour voir le phénomène : on peut demander un basculement à la main.

```sqlplus
SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.

SQL> SELECT group#, sequence#, status FROM v$log ORDER BY group#;

    GROUP#  SEQUENCE# STATUS
---------- ---------- ----------------
         1          1 ACTIVE
         2          2 CURRENT
         3          0 UNUSED
```

Le groupe qui était `CURRENT` est passé `ACTIVE` (ses notes ne sont pas encore toutes appliquées dans les fichiers de données), et le groupe suivant est devenu `CURRENT`, avec un numéro de séquence augmenté de un. Le troisième groupe, lui, est toujours `UNUSED` : il n'a encore jamais servi, et son numéro de séquence vaut 0.

::: info
`ACTIVE` ne dure pas : dès que DBW0 a écrit dans les fichiers de données les blocs que ces notes décrivent (on appelle cela un **point de contrôle**, ou *checkpoint*, et c'est CKPT qui le déclenche), le groupe passe `INACTIVE`. Ses notes ne sont alors plus indispensables pour réparer la base après un arrêt brutal, et LGWR pourra le réutiliser le moment venu.
:::

Vous voyez le problème ? Quand LGWR reviendra au premier groupe, il **écrasera** les notes qu'il contenait. Le journal de bord ne garde que les dernières heures, au mieux les derniers jours. Pour rejouer la journée de mercredi à partir de la sauvegarde de mardi, c'est trop court.

### Le mode ARCHIVELOG

La solution est simple : avant d'écraser un groupe, il suffit d'en faire une **copie**. Cette copie s'appelle un **journal archivé** (*archived redo log*), et c'est un autre processus, ARCn (l'*Archiver*), qui s'en charge.

Une base peut fonctionner dans deux modes :

- en mode **NOARCHIVELOG**, les groupes sont écrasés sans copie. C'est le mode par défaut à la création d'une base ;
- en mode **ARCHIVELOG**, chaque groupe rempli est copié avant d'être réutilisé. Rien n'est jamais perdu, tant que l'on conserve les copies.

::: remember
En NOARCHIVELOG, on ne peut restaurer la base que **dans l'état exact de la dernière sauvegarde**, et cette sauvegarde doit avoir été faite base arrêtée. En ARCHIVELOG, on peut la restaurer **à n'importe quel instant** couvert par les journaux archivés, et on peut la sauvegarder pendant qu'elle tourne. Toute la suite de ce livre suppose le mode ARCHIVELOG.
:::

#### Dans quel mode est la base du Refuge ?

La commande SQL*Plus `ARCHIVE LOG LIST` répond à la question :

```sqlplus
SQL> ARCHIVE LOG LIST
Database log mode              No Archive Mode
Automatic archival             Disabled
Archive destination            /u01/app/oracle/archivelog
Oldest online log sequence     1
Current log sequence           2
```

Le verdict est sans appel : `No Archive Mode`. La base du Refuge écrase son journal de bord en boucle depuis le premier jour. Si son disque lâchait ce soir, vous ne pourriez récupérer que ce que contenait la dernière sauvegarde à froid… et nous n'en avons encore fait aucune. La présidente du refuge n'apprécierait pas.

::: question
**Pourquoi Oracle ne passe-t-il pas en ARCHIVELOG par défaut, si c'est si important ?**

Parce que les journaux archivés **prennent de la place**, beaucoup de place sur une base très active, et qu'il faut s'en occuper : les sauvegarder, puis les supprimer quand ils ne servent plus. Une base de test que l'on recrée chaque semaine n'en a pas besoin. Une base de production, si. C'est à l'administrateur de faire ce choix, et de prévoir le disque qui va avec.
:::

#### Changer de mode

Le mode se change base **montée mais pas ouverte** (vous vous souvenez des trois étapes du démarrage du chapitre 3 ?). Il faut donc arrêter proprement la base, la redémarrer jusqu'à l'étape MOUNT, changer le mode, puis l'ouvrir :

```sqlplus
SQL> SHUTDOWN IMMEDIATE
Database closed.
Database dismounted.
ORACLE instance shut down.
SQL> STARTUP MOUNT
ORACLE instance started.

Total System Global Area  536868920 bytes
Fixed Size                  8898616 bytes
Variable Size             205520896 bytes
Database Buffers          314572800 bytes
Redo Buffers                7876608 bytes
Database mounted.
SQL> ALTER DATABASE ARCHIVELOG;

Database altered.

SQL> ALTER DATABASE OPEN;

Database altered.
```

Reprenons ces quatre commandes une par une :

1. `SHUTDOWN IMMEDIATE` arrête la base proprement : les transactions en cours sont annulées, les fichiers sont refermés en bon état ;
2. `STARTUP MOUNT` recrée l'instance et lit le fichier de contrôle, mais n'ouvre pas les fichiers de données ;
3. `ALTER DATABASE ARCHIVELOG` note le nouveau mode dans le fichier de contrôle ;
4. `ALTER DATABASE OPEN` ouvre la base aux utilisateurs.

::: warning
Pendant ces quelques secondes, la base est **fermée** : plus personne ne peut enregistrer d'adoption. Sur un vrai serveur, ce changement se planifie, se prévient, et se fait une fois pour toutes.
:::

Vérifions le résultat :

```sqlplus
SQL> ARCHIVE LOG LIST
Database log mode              Archive Mode
Automatic archival             Enabled
Archive destination            /u01/app/oracle/archivelog
Oldest online log sequence     1
Next log sequence to archive   2
Current log sequence           2
```

La base est passée en `Archive Mode`, l'archivage automatique est actif (`Enabled`) et une ligne est apparue : `Next log sequence to archive`, le prochain numéro de séquence qu'ARCn copiera. La ligne `Archive destination` indique **où** les copies seront rangées : ici, le répertoire `/u01/app/oracle/archivelog`. Ce n'est pas un hasard : la personne qui a installé la base a renseigné le paramètre `LOG_ARCHIVE_DEST_1`, que vous pouvez consulter avec `SHOW PARAMETER log_archive_dest_1`.

::: info
Et si personne n'avait renseigné de destination ? Oracle ne range pas pour autant les archives n'importe où. Si la base dispose d'une **zone de récupération rapide** (*Fast Recovery Area*, paramètre `DB_RECOVERY_FILE_DEST`), il les y place, dans un sous-répertoire par jour, et `ARCHIVE LOG LIST` affiche alors `USE_DB_RECOVERY_FILE_DEST`. Sinon, il se rabat sur le répertoire `dbs` de l'installation d'Oracle. Nous reparlerons longuement de la zone de récupération rapide dans la partie 2 : c'est là que RMAN aime ranger ses sauvegardes.
:::

### Les journaux archivés

Provoquons un basculement, et regardons ce qu'ARCn a produit :

```sqlplus
SQL> ALTER SYSTEM SWITCH LOGFILE;

System altered.

SQL> COLUMN name FORMAT a50
SQL> SELECT sequence#, name FROM v$archived_log;

 SEQUENCE# NAME
---------- --------------------------------------------------
         2 /u01/app/oracle/archivelog/1_2_1252283503.dbf

SQL> SELECT group#, sequence#, status, archived FROM v$log ORDER BY group#;

    GROUP#  SEQUENCE# STATUS           ARC
---------- ---------- ---------------- ---
         1          1 INACTIVE         YES
         2          2 ACTIVE           YES
         3          3 CURRENT          NO
```

La vue `V$ARCHIVED_LOG` liste les journaux archivés que la base connaît : leur numéro de séquence, et le nom du fichier. Notre premier journal archivé porte le numéro de séquence du groupe qui était `CURRENT` avant le basculement.

Et souvenez-vous de la colonne `ARCHIVED` de `V$LOG`, que nous avions laissée de côté : elle vaut maintenant `YES` pour le groupe qui vient d'être copié. C'est elle que LGWR consulte avant de réutiliser un groupe : `YES`, la voie est libre ; `NO`, il doit attendre qu'ARCn ait fini sa copie. C'est aussi pourquoi les groupes encore `UNUSED` affichaient `YES` dès le début : ils n'ont rien à copier. Le groupe 1, rempli avant le passage en ARCHIVELOG, affiche lui aussi `YES` : Oracle sait qu'il n'a pas à le copier, puisque ses notes datent d'une époque où l'on n'archivait pas.

::: info
Sur un vrai serveur, ARCn travaille **en arrière-plan** : juste après un basculement, il n'est pas rare de voir le groupe qui vient d'être rempli encore marqué `ARCHIVED = NO` pendant quelques secondes, le temps que la copie se termine. Notre simulateur, lui, fait la copie instantanément.
:::

Le nom du fichier n'est pas choisi au hasard : il suit le modèle du paramètre `LOG_ARCHIVE_FORMAT`.

```sqlplus
SQL> SHOW PARAMETER log_archive_format

NAME                                 TYPE        VALUE
------------------------------------ ----------- ------------------------------
log_archive_format                   string      %t_%s_%r.dbf
```

Dans ce modèle, `%t` est remplacé par le numéro du *thread* (toujours 1 pour une base à une seule instance), `%s` par le numéro de séquence et `%r` par l'**identifiant de *resetlogs***, un grand nombre tiré de la date à laquelle la base a été créée. Il change chaque fois que l'on « remet les compteurs à zéro » au terme de certaines restaurations ; nous y reviendrons dans la partie 3. Grâce à ces trois valeurs, deux journaux archivés ne peuvent jamais porter le même nom. Le fichier existe bien sur le disque, et il appartient à `oracle`, qui seul peut l'écrire :

```console
oracle@srv-ora:~$ ls -l /u01/app/oracle/archivelog
total 548
-rw-r----- 1 oracle oinstall 559104 Dec 21 17:08 1_2_1252283503.dbf
```

::: question
**Puis-je choisir un autre modèle de nom ?**

Oui, en modifiant `LOG_ARCHIVE_FORMAT`. Mais Oracle impose que le modèle contienne `%s`, `%t` et `%r` : s'il en manque un, la base refuse de démarrer avec l'erreur `ORA-19905`. Il existe aussi des variantes en majuscules, `%S` et `%T`, qui complètent les numéros avec des zéros (`0000000042` au lieu de `42`), pratique pour que `ls` trie les fichiers dans le bon ordre. Le paramètre est **statique** : la modification se fait avec `SCOPE=SPFILE` et ne s'applique qu'au prochain démarrage.
:::

::: info
Un journal archivé contient tout ce que LGWR a écrit dans le groupe avant le basculement. Sa taille reflète donc l'activité de la base : sur une base de production très sollicitée, les journaux archivés peuvent représenter des dizaines de gigaoctets par jour.
:::

### Et si le disque des archives se remplit ?

C'est **la** panne classique d'une base en ARCHIVELOG. Si ARCn ne peut plus écrire ses copies (disque plein), il ne peut plus libérer les groupes de journaux. LGWR finit par revenir à un groupe qui n'a pas été archivé… et il **s'arrête**, puisqu'il n'a pas le droit de l'écraser. Toute la base se fige : plus aucune transaction ne peut être validée, et les utilisateurs voient leurs sessions bloquées. Le journal d'alerte affiche alors l'erreur `ORA-00257`.

Nous verrons dans la partie 2 comment RMAN évite cette situation : en sauvegardant les journaux archivés, puis en supprimant ceux qui sont en lieu sûr. Pour l'instant, retenez simplement qu'**une base en ARCHIVELOG doit être surveillée**.

::: summary
- Chaque modification est d'abord notée dans les **redo logs** par LGWR : c'est le journal de bord de la base.
- Les redo logs sont organisés en **groupes**, utilisés en boucle ; chaque utilisation reçoit un **numéro de séquence**.
- En **NOARCHIVELOG**, les groupes sont écrasés : on ne peut restaurer que l'état de la dernière sauvegarde à froid.
- En **ARCHIVELOG**, ARCn copie chaque groupe rempli dans un **journal archivé** : on peut sauvegarder la base ouverte et la restaurer à n'importe quel instant.
- Le changement de mode se fait base **montée** : `SHUTDOWN IMMEDIATE`, `STARTUP MOUNT`, `ALTER DATABASE ARCHIVELOG`, `ALTER DATABASE OPEN`.
- `ARCHIVE LOG LIST` donne le mode et la destination ; `V$ARCHIVED_LOG` liste les journaux archivés.
- Un disque d'archives plein **fige la base** : il se surveille.
:::
