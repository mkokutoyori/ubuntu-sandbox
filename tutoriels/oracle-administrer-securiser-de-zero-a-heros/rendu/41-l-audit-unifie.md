# Partie 7 : Surveiller et réagir {.part}

::: part-intro
La réception a ses rideaux, les données ont leur coffre, le couloir a son verrou. Et pourtant, à la question toute simple d'Odile, « Qui a lu le numéro de Mme Dupin ? », vous n'avez pas su répondre.

Cette dernière partie y remédie. Nous allons installer des caméras, choisir ce qu'elles filment, mettre les bandes à l'abri, tenir la base à jour. Puis, une nuit, le téléphone sonnera.
:::

## L'audit unifié

Un hôtel n'a pas de caméra dans chaque chambre. D'abord parce que c'est interdit, ensuite parce que personne n'aurait le temps de regarder. Il en a une à l'entrée, une dans le parking, et une devant le coffre.

L'**audit** d'une base de données suit la même idée. Oracle peut noter qui fait quoi, quand, et depuis où. Encore faut-il lui dire quoi noter. Tout enregistrer revient à ne rien enregistrer : le jour venu, l'aiguille sera là, sous dix millions de brins de paille.

### Deux générations sous le même toit

Si vous cherchez « audit Oracle » sur le Web, vous tomberez sur deux façons de faire qui se mélangent. Autant les séparer tout de suite :

| | L'audit classique | L'audit **unifié** |
|---|---|---|
| Né | il y a très longtemps | avec la version 12c |
| On le règle avec | le paramètre `AUDIT_TRAIL` et `AUDIT SELECT ON …` | des **politiques**, `CREATE AUDIT POLICY` |
| On le lit dans | `DBA_AUDIT_TRAIL`, plus des fichiers | une seule vue, `UNIFIED_AUDIT_TRAIL` |
| Avenir | abandonné par Oracle | c'est lui |

Nous n'étudierons que le second. Voyons où en est notre base :

```sqlplus
SQL> SELECT value FROM v$option WHERE parameter = 'Unified Auditing';

VALUE
----------------------------------------------------------------
FALSE

SQL> SET LINESIZE 100
SQL> COLUMN policy_name FORMAT a20
SQL> COLUMN entity_name FORMAT a12
SQL> SELECT policy_name, enabled_option, entity_name, success, failure
  2  FROM audit_unified_enabled_policies ORDER BY 1;

POLICY_NAME          ENABLED_OPTION  ENTITY_NAME  SUC FAI
-------------------- --------------- ------------ --- ---
ORA_LOGON_FAILURES   BY USER         ALL USERS    NO  YES
ORA_SECURECONFIG     BY USER         ALL USERS    YES YES
```

La première réponse surprend. `FALSE` : l'audit unifié serait donc absent ? Non ! Cela veut dire que la base est en mode **mixte** : les deux systèmes cohabitent. C'est le réglage d'une base neuve. Avec `TRUE`, l'audit unifié serait seul, et l'ancien débranché. Dans les deux cas, tout ce que nous allons faire fonctionne.

Et la deuxième réponse est une bonne nouvelle : deux politiques sont **déjà actives**, sans que nous ayons rien demandé.

- `ORA_LOGON_FAILURES` note les connexions ratées. Voyez les deux dernières colonnes : `SUCCESS` à `NO`, `FAILURE` à `YES`.
- `ORA_SECURECONFIG` note une quarantaine d'actions sensibles.

```sqlplus
SQL> SELECT audit_option FROM audit_unified_policies
  2  WHERE policy_name = 'ORA_SECURECONFIG' AND audit_option LIKE '%USER%';

AUDIT_OPTION
--------------------------------------------------------------------------------
CREATE USER
DROP USER
BECOME USER
ALTER USER

SQL> SELECT COUNT(*) FROM audit_unified_policies WHERE policy_name = 'ORA_SECURECONFIG';

  COUNT(*)
----------
        49
```

Créer un compte, le modifier, donner un rôle : tout cela laissait donc une trace, depuis le premier chapitre.

### Lire la piste

Depuis votre poste, jouons au collègue qui a oublié son mot de passe, et qui essaie un peu au hasard :

```console
user@pc-admin:~$ for essai in neige noel; do
  sqlplus -s -L karim/$essai@//192.168.60.10:1521/ORCL < /dev/null | grep --color=never ORA-
done
ORA-01017: invalid username/password; logon denied
ORA-01017: invalid username/password; logon denied
```

La vue `UNIFIED_AUDIT_TRAIL`, la **piste d'audit**, a une centaine de colonnes. Ne fuyez pas : six suffisent presque toujours.

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 60
SQL> COLUMN heure FORMAT a5
SQL> COLUMN dbusername FORMAT a10
SQL> COLUMN userhost FORMAT a10
SQL> COLUMN action_name FORMAT a12
SQL> COLUMN object_name FORMAT a16
SQL> COLUMN sql_text FORMAT a50 WORD_WRAPPED
SQL> COLUMN politiques FORMAT a34 WORD_WRAPPED
SQL> SELECT TO_CHAR(event_timestamp, 'HH24:MI') AS heure, dbusername, userhost, action_name, return_code
  2  FROM unified_audit_trail
  3  WHERE action_name = 'LOGON' AND return_code <> 0
  4  ORDER BY event_timestamp;

HEURE DBUSERNAME USERHOST   ACTION_NAME  RETURN_CODE
----- ---------- ---------- ------------ -----------
08:05 SYSTEM     pc-visiteu LOGON               1017
                 r

08:05 NADIA      srv-ora    LOGON               1045
08:05 TOM        srv-ora    LOGON              28000
08:05 SCOTT      srv-ora    LOGON               1017
08:05 KARIM      srv-ora    LOGON               1017
08:05 KARIM      srv-ora    LOGON               1017
08:05 KARIM      srv-ora    LOGON               1017
08:05 KARIM      srv-ora    LOGON              28000
08:05            srv-ora    LOGON               1017
08:05 SYSTEM     pc-visiteu LOGON               1017
                 r

08:05 SCOTT      pc-visiteu LOGON               1017
                 r

08:05 HOTEL      pc-visiteu LOGON               1017
                 r

08:05 KARIM      pc-visiteu LOGON               1017
                 r

08:05 TOM        pc-visiteu LOGON               1017
                 r

08:05 ODILE      pc-visiteu LOGON               1017
                 r

08:05 LUCIE      pc-visiteu LOGON               1017
                 r

08:05            srv-appli  LOGON               1017
08:05            srv-ora    LOGON               1017
08:05 KARIM      pc-admin   LOGON               1017
08:05 KARIM      pc-admin   LOGON               1017

20 rows selected.
```

Qui, quand, depuis quelle machine, quoi, et avec quel résultat. `RETURN_CODE` est un numéro d'erreur Oracle : `0` veut dire que tout s'est bien passé, et `1017` est notre vieille connaissance `ORA-01017`, « mauvais nom ou mauvais mot de passe ».

Les deux dernières lignes sont les nôtres : deux échecs coup sur coup, c'est Karim avant son café. Au-dessus, la caméra avait déjà filmé tout ce que nous avons raté exprès depuis le premier chapitre. Regardez ce que laisse un vrai curieux : depuis `pc-visiteur`, `SYSTEM`, `SCOTT`, `HOTEL`, `KARIM`, `TOM`, `ODILE`, `LUCIE`, un essai chacun, à la suite. Un étourdi se trompe de mot de passe ; un voleur se trompe de compte.

(Et vous avez bien fait de vous arrêter à deux : au troisième, le profil du chapitre 25 verrouillait son compte.)

### Votre première politique

Nous voulons savoir qui lit la table des clients. Une politique se crée, puis s'**active** : deux ordres, deux idées.

```sqlplus
SQL> CREATE AUDIT POLICY lecture_clients ACTIONS SELECT ON hotel.clients;

Audit policy created.

SQL> AUDIT POLICY lecture_clients;

Audit succeeded.
```

`CREATE AUDIT POLICY` écrit la consigne, `AUDIT POLICY` met la caméra en marche. Une politique créée mais jamais activée est une caméra dans son carton. C'est l'oubli le plus courant, pensez-y !

Provoquons maintenant quelques lectures :

```sqlplus
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SELECT nom FROM hotel.clients;
SELECT nom FROM hotel.clients
                      *
ERROR at line 1:
ORA-00942: table or view does not exist

SQL> SELECT nom FROM hotel.clients_reception WHERE nom LIKE 'A%';

NOM
--------------------
Anne Dupin

SQL> CONNECT lucie/"Renne-Rouge-26"
Connected.
SQL> SELECT carte FROM hotel.clients WHERE nom LIKE 'A%';

CARTE
-------------------
****-****-****-7890

SQL> CONNECT / AS SYSDBA
Connected.
SQL> SELECT carte FROM hotel.clients WHERE nom LIKE 'A%';

CARTE
-------------------
4970-1012-3456-7890
```

Et regardons la bande :

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 60
SQL> COLUMN heure FORMAT a5
SQL> COLUMN dbusername FORMAT a10
SQL> COLUMN userhost FORMAT a10
SQL> COLUMN action_name FORMAT a12
SQL> COLUMN object_name FORMAT a16
SQL> COLUMN sql_text FORMAT a50 WORD_WRAPPED
SQL> COLUMN politiques FORMAT a34 WORD_WRAPPED
SQL> SELECT TO_CHAR(event_timestamp, 'HH24:MI') AS heure, dbusername, object_name, return_code, sql_text
  2  FROM unified_audit_trail
  3  WHERE unified_audit_policies LIKE '%LECTURE_CLIENTS%'
  4  ORDER BY event_timestamp;

HEURE DBUSERNAME OBJECT_NAME      RETURN_CODE SQL_TEXT
----- ---------- ---------------- ----------- --------------------------------------------------
08:05 KARIM      CLIENTS                 2004 SELECT nom FROM hotel.clients
08:05 KARIM      CLIENTS                    0 SELECT nom FROM hotel.clients_reception WHERE nom
                                              LIKE 'A%'

08:05 LUCIE      CLIENTS                    0 SELECT carte FROM hotel.clients WHERE nom LIKE
                                              'A%'

08:05 SYS        CLIENTS                    0 SELECT carte FROM hotel.clients WHERE nom LIKE
                                              'A%'
```

Quatre lignes, et chacune a quelque chose à raconter.

- **Karim, première ligne.** Il a été refusé, et c'est noté quand même. Il a reçu `ORA-00942`, « cette table n'existe pas », un message volontairement flou. La piste, elle, porte le code `2004` : *violation de sécurité*. À Karim, Oracle ment un peu ; à vous, il dit la vérité.
- **Karim, deuxième ligne.** Il est passé par la vue de la réception, et la politique posée sur la *table* l'a vu. Pas moyen de se cacher derrière une vue.
- **Lucie.** Lecture autorisée. L'audit n'empêche rien, il note.
- **`SYS`.** Vous. Eh oui. Personne n'est au-dessus de la caméra.

::: question
**Est-ce que la piste contient le résultat ? Le numéro de carte ?**

Non, seulement le texte de la requête. Et heureusement : une piste pleine de numéros de carte serait elle-même un trésor à voler. Mais méfiance, si quelqu'un écrit `WHERE carte = '4970-…'`, le numéro est *dans* le texte. Il est donc aussi dans la piste.
:::

### Moins de bruit

Notre application lit les clients à chaque réservation. Des milliers de fois par jour. Ces lignes-là n'apprennent rien à personne et noient les autres. Excluons-la :

```sqlplus
SQL> AUDIT POLICY lecture_clients EXCEPT appli;
AUDIT POLICY lecture_clients EXCEPT appli
*
ERROR at line 1:
ORA-46350: Audit policy LECTURE_CLIENTS already applied with the BY clause.

SQL> NOAUDIT POLICY lecture_clients;

Noaudit succeeded.

SQL> AUDIT POLICY lecture_clients EXCEPT appli;

Audit succeeded.

SQL> COLUMN policy_name FORMAT a18
SQL> COLUMN entity_name FORMAT a12
SQL> SELECT policy_name, enabled_option, entity_name FROM audit_unified_enabled_policies
  2  WHERE policy_name = 'LECTURE_CLIENTS';

POLICY_NAME        ENABLED_OPTION  ENTITY_NAME
------------------ --------------- ------------
LECTURE_CLIENTS    EXCEPT USER     APPLI
```

::: error
**ORA-46350: Audit policy … already applied with the BY clause.** Une politique active « pour tout le monde » ne peut pas devenir « pour tout le monde sauf ». On la coupe d'abord avec `NOAUDIT POLICY`, puis on la rallume avec `EXCEPT`. Pendant ces deux secondes, rien n'est noté : évitez de le faire à l'heure de pointe.
:::

Beaucoup de gens s'arrêtent là, assez contents. Relisez pourtant notre phrase : *on ne note rien de ce que fait `APPLI`*. Mettez-vous à la place d'un voleur (chapitre 23). Quel compte allez-vous chercher à emprunter ?

### Une caméra intelligente

L'application a une habitude : elle vient toujours de `SRV-APPLI`, à l'adresse `192.168.60.20`. Si son mot de passe est volé, le voleur, lui, viendra d'ailleurs. Une politique peut porter une **condition** :

```sqlplus
SQL> CREATE AUDIT POLICY appli_ailleurs ACTIONS ALL
  2    WHEN 'SYS_CONTEXT(''USERENV'', ''IP_ADDRESS'') IS NULL
  3       OR SYS_CONTEXT(''USERENV'', ''IP_ADDRESS'') <> ''192.168.60.20'''
  4    EVALUATE PER SESSION;

Audit policy created.

SQL> AUDIT POLICY appli_ailleurs BY appli;

Audit succeeded.
```

Lisons cela calmement :

- `ACTIONS ALL` : tout ce que fait la session ;
- `WHEN '…'` : seulement si l'adresse n'est pas celle de `SRV-APPLI`. Une connexion faite sur le serveur lui-même n'a pas d'adresse, d'où le `IS NULL`. Les apostrophes sont doublées parce que la condition est elle-même entre apostrophes ;
- `EVALUATE PER SESSION` : on vérifie une fois, à la connexion. L'adresse ne changera pas en route. Il existe aussi `PER STATEMENT`, à chaque ordre, plus coûteux.

Essayons. D'abord l'application, chez elle :

```sqlplus
user@srv-appli:~$ sqlplus appli/"Traineau-Rapide-1224"@//192.168.60.10:1521/ORCL
Last Successful login time: Mon Dec 28 2026 08:05:25 +00:00

Connected to:
Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production
Version 19.3.0.0.0

SQL> SELECT COUNT(*) FROM hotel.clients;

  COUNT(*)
----------
         7
```

Puis le même compte et le même mot de passe, mais utilisés depuis le serveur de la base :

```sqlplus
SQL> CONNECT appli/"Traineau-Rapide-1224"
Connected.
SQL> SELECT nom FROM hotel.clients WHERE nom LIKE 'A%';

NOM
--------------------
Anne Dupin
```

La caméra a-t-elle fait la différence ?

```sqlplus
SQL> SET LINESIZE 100 PAGESIZE 60
SQL> COLUMN heure FORMAT a5
SQL> COLUMN dbusername FORMAT a10
SQL> COLUMN userhost FORMAT a10
SQL> COLUMN action_name FORMAT a12
SQL> COLUMN object_name FORMAT a16
SQL> COLUMN sql_text FORMAT a50 WORD_WRAPPED
SQL> COLUMN politiques FORMAT a34 WORD_WRAPPED
SQL> SELECT TO_CHAR(event_timestamp, 'HH24:MI') AS heure, userhost, action_name, sql_text
  2  FROM unified_audit_trail
  3  WHERE dbusername = 'APPLI'
  4    AND object_name = 'CLIENTS'
  5  ORDER BY event_timestamp;

HEURE USERHOST   ACTION_NAME  SQL_TEXT
----- ---------- ------------ --------------------------------------------------
08:05 srv-ora    SELECT       SELECT nom FROM hotel.clients WHERE nom LIKE 'A%'
```

La lecture normale n'y est pas. Celle qui n'avait rien à faire là, si. Voilà une ligne qui mérite qu'on se lève de sa chaise.

### Et l'administrateur ?

Vous avez tous les droits. C'est précisément pourquoi vos gestes doivent laisser une trace : le jour où l'on vous volera votre session, ou celui où l'on vous accusera à tort, vous serez heureux qu'elle existe.

```sqlplus
SQL> CREATE AUDIT POLICY gestes_sys ACTIONS ALL ONLY TOPLEVEL;

Audit policy created.

SQL> AUDIT POLICY gestes_sys BY sys;

Audit succeeded.

SQL> AUDIT POLICY ora_account_mgmt;

Audit succeeded.

SQL> CONNECT / AS SYSDBA
Connected.
SQL> ALTER USER karim ACCOUNT LOCK;

User altered.

SQL> ALTER USER karim ACCOUNT UNLOCK;

User altered.

SQL> SET LINESIZE 100 PAGESIZE 60
SQL> COLUMN heure FORMAT a5
SQL> COLUMN dbusername FORMAT a10
SQL> COLUMN userhost FORMAT a10
SQL> COLUMN action_name FORMAT a12
SQL> COLUMN object_name FORMAT a16
SQL> COLUMN sql_text FORMAT a50 WORD_WRAPPED
SQL> COLUMN politiques FORMAT a34 WORD_WRAPPED
SQL> SELECT TO_CHAR(event_timestamp, 'HH24:MI') AS heure, sql_text, unified_audit_policies AS politiques
  2  FROM unified_audit_trail
  3  WHERE action_name = 'ALTER USER' AND sql_text LIKE '%karim%'
  4  ORDER BY event_timestamp;

HEURE SQL_TEXT                                           POLITIQUES
----- -------------------------------------------------- ----------------------------------
08:05 ALTER USER karim IDENTIFIED BY *                   ORA_SECURECONFIG
08:05 ALTER USER karim IDENTIFIED BY *                   ORA_SECURECONFIG
08:05 ALTER USER karim IDENTIFIED BY *                   ORA_SECURECONFIG
08:05 ALTER USER karim IDENTIFIED BY *                   ORA_SECURECONFIG
08:05 ALTER USER karim PROFILE personnel                 ORA_SECURECONFIG
08:05 ALTER USER karim ACCOUNT UNLOCK                    ORA_SECURECONFIG
08:05 ALTER USER karim ACCOUNT LOCK                      ORA_SECURECONFIG,
                                                         ORA_ACCOUNT_MGMT, GESTES_SYS

08:05 ALTER USER karim ACCOUNT UNLOCK                    ORA_SECURECONFIG,
                                                         ORA_ACCOUNT_MGMT, GESTES_SYS

8 rows selected.
```

Les deux derniers gestes viennent d'avoir lieu. Les autres datent des chapitres où nous avons créé puis réglé le compte de Karim : `ORA_SECURECONFIG` était déjà là, toute seule.

`ONLY TOPLEVEL` ne garde que ce que vous tapez, et pas les centaines d'ordres qu'Oracle lance dans votre dos. Quant à `ORA_ACCOUNT_MGMT`, elle était fournie avec la base, toute prête mais éteinte. Une seule action peut réveiller plusieurs politiques : elle ne donne pourtant qu'**une** ligne, qui les cite toutes.

::: info
**Pourquoi se reconnecter au milieu ?** Une politique posée sur un objet, comme `LECTURE_CLIENTS`, agit immédiatement. Une politique qui vise des actions ou des privilèges ne prend effet qu'à la **prochaine connexion**. Si votre politique « ne marche pas », déconnectez-vous avant de chercher plus loin.
:::

### Peut-on effacer la bande ?

C'est la première chose que tenterait un intrus. Mettons-y toute la puissance de `SYS` :

```sqlplus
SQL> DELETE FROM unified_audit_trail;
DELETE FROM unified_audit_trail
            *
ERROR at line 1:
ORA-01732: data manipulation operation not legal on this view

SQL> TRUNCATE TABLE audsys.aud$unified;
TRUNCATE TABLE audsys.aud$unified
                      *
ERROR at line 1:
ORA-46385: DML and DDL operations are not allowed on table
"AUDSYS"."AUD$UNIFIED".

SQL> DROP TABLE audsys.aud$unified;
DROP TABLE audsys.aud$unified
                  *
ERROR at line 1:
ORA-46385: DML and DDL operations are not allowed on table
"AUDSYS"."AUD$UNIFIED".

SQL> DROP AUDIT POLICY lecture_clients;
DROP AUDIT POLICY lecture_clients
*
ERROR at line 1:
ORA-46361: Audit policy cannot be dropped as it is currently enabled.
```

Quatre refus. Même l'administrateur ne peut pas retoucher une ligne de la piste.

::: warning
Ne vous endormez pas pour autant. `SYS` peut encore **couper** l'audit avec `NOAUDIT`, ou le purger avec l'outil officiel que nous verrons au chapitre 43. Ces deux gestes laissent eux-mêmes une trace. Mais celui qui est maître du serveur peut toujours emporter les disques. La seule bande vraiment sûre est celle qui n'est plus dans la pièce : ce sera aussi le chapitre 43.
:::

### Que quelqu'un d'autre regarde

Faire surveiller l'administrateur par l'administrateur, c'est demander au renard de compter les poules. Oracle fournit deux rôles pour séparer les tâches :

- `AUDIT_VIEWER` lit la piste ;
- `AUDIT_ADMIN` crée et active les politiques.

Donnons le premier à Odile :

```sqlplus
SQL> GRANT audit_viewer TO odile;

Grant succeeded.

SQL> CONNECT odile/"trois sapins dans la brume"
Connected.
SQL> COLUMN dbusername FORMAT a10
SQL> SELECT dbusername, COUNT(*) FROM unified_audit_trail
  2  WHERE object_name = 'CLIENTS' AND action_name = 'SELECT'
  3  GROUP BY dbusername ORDER BY 1;

DBUSERNAME   COUNT(*)
---------- ----------
APPLI               1
KARIM               2
LUCIE               1
SYS                 1

SQL> DELETE FROM unified_audit_trail;
DELETE FROM unified_audit_trail
            *
ERROR at line 1:
ORA-01031: insufficient privileges

SQL> NOAUDIT POLICY lecture_clients;
NOAUDIT POLICY lecture_clients
*
ERROR at line 1:
ORA-01031: insufficient privileges
```

Elle voit tout, ne touche à rien. Un quart d'heure par semaine lui suffira. Et cela change beaucoup de choses, simplement parce que tout le monde sait qu'elle regarde.

### À vous de jouer

Au chapitre 36, la fuite est passée par un export Data Pump. Écrivez une politique qui note chaque export, puis faites-en un pour la vérifier. Indice : Data Pump est un *composant*, et la clause s'écrit `ACTIONS COMPONENT = DATAPUMP …`.

::: question
**Correction**

```sqlplus
SQL> CREATE AUDIT POLICY exports_datapump ACTIONS COMPONENT = DATAPUMP EXPORT;

Audit policy created.

SQL> AUDIT POLICY exports_datapump;

Audit succeeded.
```

Un petit export plus tard :

```console
oracle@srv-ora:~$ expdp \"/ as sysdba\" tables=hotel.factures dumpfile=curieux.dmp nologfile=y \
  encryption_password="Edelweiss-26" > /dev/null 2>&1
oracle@srv-ora:~$ sqlplus -s / as sysdba <<'FIN'
SET LINESIZE 100
COLUMN dbusername FORMAT a10
COLUMN action_name FORMAT a12
COLUMN dp_text_parameters1 FORMAT a50
SELECT dbusername, action_name, dp_text_parameters1
FROM unified_audit_trail WHERE audit_type = 'Datapump';
FIN
DBUSERNAME ACTION_NAME  DP_TEXT_PARAMETERS1
---------- ------------ --------------------------------------------------
SYS        EXPORT       JOB_TYPE=TABLE;DUMPER DIRECTORY=DATA_PUMP_DIR
oracle@srv-ora:~$ rm /u01/app/oracle/admin/ORCL/dpdump/curieux.dmp
```

Le type de travail et le dossier de sortie sont notés. Si cette caméra avait existé un lundi matin, notre TP aurait duré cinq minutes.
:::

::: remember
**Une politique se crée, s'active, puis se vérifie.** Visez ce qui compte (la table sensible, les gestes d'administration, les comptes utilisés au mauvais endroit), écartez le bruit avec prudence, et confiez la lecture à quelqu'un d'autre.
:::

### En résumé

| Vous cherchez… | Regardez… |
|----------------|-----------|
| la piste elle-même | `UNIFIED_AUDIT_TRAIL` |
| les politiques qui existent, et leur contenu | `AUDIT_UNIFIED_POLICIES` |
| celles qui sont **allumées**, et pour qui | `AUDIT_UNIFIED_ENABLED_POLICIES` |
| le mode, mixte ou pur | `V$OPTION`, ligne `Unified Auditing` |
| le numéro d'erreur d'une action | `RETURN_CODE` dans la piste |

Notre caméra filme toutes les lectures de la table des clients. Même celle de Karim qui cherche seulement un prénom. Peut-on lui demander de ne se réveiller que si l'on regarde la colonne `CARTE` ? Oui, et c'est le chapitre suivant.
