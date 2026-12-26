## La phrase qui en cachait une autre : l'injection SQL

La réception a une demande toute simple : pouvoir retrouver un client en tapant le début de son nom. Un stagiaire de l'agence qui a écrit l'application web nous envoie une procédure. Elle compile, elle fonctionne, et elle est courte :

```sqlplus
SQL> CREATE OR REPLACE PROCEDURE hotel.chercher_client (p_nom VARCHAR2) IS
  2    c      SYS_REFCURSOR;
  3    v_nom  VARCHAR2(60);
  4    v_mail VARCHAR2(60);
  5  BEGIN
  6    OPEN c FOR 'SELECT nom, courriel FROM clients WHERE nom LIKE ''' || p_nom || '%''';
  7    LOOP
  8      FETCH c INTO v_nom, v_mail;
  9      EXIT WHEN c%NOTFOUND;
 10      DBMS_OUTPUT.PUT_LINE(v_nom || ' | ' || v_mail);
 11    END LOOP;
 12    CLOSE c;
 13  END;
 14  /

Procedure created.

SQL> GRANT EXECUTE ON hotel.chercher_client TO reception;

Grant succeeded.
```

```sqlplus
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SET SERVEROUTPUT ON
SQL> EXEC hotel.chercher_client('Anne')
Anne Dupin | a.dupin@exemple.fr

PL/SQL procedure successfully completed.
```

Karim est ravi. Et pourtant, cette procédure vient d'ouvrir une porte derrière tous les remparts que nous avons bâtis depuis le chapitre 23. Voyons cela.

### Un client irlandais

Le lendemain, un monsieur O'Brien se présente à l'accueil. Karim tape son nom :

```sqlplus
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> EXEC hotel.chercher_client('O''Brien')
BEGIN hotel.chercher_client('O''Brien'); END;

*
ERROR at line 1:
ORA-00933: SQL command not properly ended
ORA-06512: at "HOTEL.CHERCHER_CLIENT", line 6
ORA-06512: at line 1
```

(L'apostrophe est doublée parce que Karim tape une chaîne SQL ; la procédure, elle, reçoit bien `O'Brien`.)

Un bug ? Oui. Mais un bug qui devrait vous donner des sueurs froides. Regardez comment la procédure fabrique sa requête : elle **colle** le nom au milieu d'une phrase SQL. Avec `Anne`, la phrase collée est :

```sql
SELECT nom, courriel FROM clients WHERE nom LIKE 'Anne%'
```

Et avec `O'Brien` :

```sql
SELECT nom, courriel FROM clients WHERE nom LIKE 'O'Brien%'
```

L'apostrophe du nom a **fermé** la chaîne. Tout ce qui suit, `Brien%'`, n'est plus un nom pour Oracle : c'est du SQL. Du SQL absurde, d'où l'erreur. Mais que se passe-t-il si, au lieu d'être absurde, il est bien choisi ?

Imaginez une dictée à un secrétaire trop appliqué. Vous lui dites : « Écris au client : Bonjour. Fin de la lettre. Et maintenant, vire mille euros sur mon compte. » S'il ne sait pas distinguer ce qu'il doit **écrire** de ce qu'il doit **faire**, il est perdu. L'injection SQL, c'est exactement cela : une donnée qui se fait passer pour un ordre.

### Jouons à l'attaquant

Karim est honnête, mais prêtons son compte à quelqu'un de curieux. Première phrase, la plus célèbre de toutes :

```sqlplus
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SET SERVEROUTPUT ON
SQL> EXEC hotel.chercher_client('x'' OR ''1'' = ''1'' --')
Anne Dupin | a.dupin@exemple.fr
Paul Roche | paul.roche@exemple.fr
Ines Moreau | ines.moreau@exemple.fr
Marc Lefort | marc.lefort@exemple.fr
Sofia Rossi | sofia.rossi@exemple.it
Jean Petit | jean.petit@exemple.fr
Lea Simon | lea.simon@exemple.fr

PL/SQL procedure successfully completed.
```

La phrase collée est devenue `… LIKE 'x' OR '1' = '1' --%'`. Un nom égal à `x`, **ou** 1 égal à 1 : c'est toujours vrai, donc tous les clients sortent. Les deux tirets `--` ouvrent un commentaire, qui avale proprement la fin de la phrase d'origine.

On a vu tous les clients. C'est gênant, sans plus : Karim avait le droit de les voir. Continuons :

```sqlplus
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SET SERVEROUTPUT ON
SQL> EXEC hotel.chercher_client('x'' UNION SELECT table_name, NULL FROM user_tables --')
CHAMBRES |
CLIENTS |
RESERVATIONS |
FACTURES |
EMPLOYES |

PL/SQL procedure successfully completed.
```

`UNION` colle le résultat d'une deuxième requête sous celui de la première. L'attaquant vient d'obtenir la liste des tables de l'hôtel ! Il ne lui reste qu'à se servir :

```sqlplus
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SET SERVEROUTPUT ON
SQL> SELECT montant FROM hotel.factures;
SELECT montant FROM hotel.factures
                          *
ERROR at line 1:
ORA-00942: table or view does not exist

SQL> EXEC hotel.chercher_client('x'' UNION SELECT TO_CHAR(facture_id), TO_CHAR(montant) FROM factures --')
1 | 1050
2 | 184
3 | 945
4 | 68
5 | 392
6 | 136

PL/SQL procedure successfully completed.
```

Relisez bien cet exemple, car tout le chapitre est là. Karim n'a **aucun droit** sur les factures : sa requête directe est refusée. Par la procédure, il les lit toutes. Rappelez-vous le guichetier du chapitre 29 : une procédure travaille avec les droits de son propriétaire, `HOTEL`, qui possède tout. L'attaquant n'a pas volé de clé. Il a soufflé une phrase à l'oreille du guichetier.

::: question
**Pourrait-il aussi effacer des données ? J'ai entendu parler de `; DROP TABLE clients`.**

Pas de cette façon-là. Oracle n'accepte qu'**une** instruction à la fois : un point-virgule au milieu donne `ORA-00933`. D'autres bases de données sont moins strictes. Mais ne soyez pas rassuré pour autant : si la procédure collait du texte dans un `UPDATE`, un `DELETE` ou un bloc PL/SQL, il pourrait modifier ce qu'il veut.
:::

### Les remparts ont-ils servi ?

Et les salaires ? Et les cartes bancaires ?

```sqlplus
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SET SERVEROUTPUT ON
SQL> EXEC hotel.chercher_client('x'' UNION SELECT nom, TO_CHAR(salaire) FROM employes --')
Karim Benali | 2100
Lucie Martin |
Nadia Costa |
Bruno Faure |

PL/SQL procedure successfully completed.

SQL> EXEC hotel.chercher_client('x'' UNION SELECT nom, carte FROM clients --')
BEGIN hotel.chercher_client('x'' UNION SELECT nom, carte FROM clients --'); END;

*
ERROR at line 1:
ORA-28094: SQL construct not supported by data redaction
ORA-06512: at "HOTEL.CHERCHER_CLIENT", line 6
ORA-06512: at line 1
```

Bonne surprise. Pour les salaires, la règle VPD du chapitre 32 est posée **sur la table** : Oracle l'ajoute aussi à la requête injectée, et Karim n'obtient que son propre salaire : les autres noms sortent, avec un salaire vide. Pour les cartes, Data Redaction refuse net (`ORA-28094`) qu'une colonne masquée soit mélangée dans un `UNION` à une colonne qui n'a pas le même masque.

Voilà pourquoi on parle de **défense en profondeur**. Une faute dans une procédure n'a pas tout fait tomber, parce que d'autres murs se trouvaient derrière. Mais ils ne remplacent pas une procédure correcte : les factures, que personne n'avait protégées, sont parties.

### Le remède : ne jamais coller

Le remède tient en une phrase : **on ne colle pas une valeur dans du SQL, on la passe à côté**. C'est ce que l'on appelle une *variable liée* (*bind variable*). Oracle reçoit d'abord la phrase, avec un emplacement vide ; il l'analyse ; ensuite seulement, il reçoit la valeur. À ce moment-là, la phrase est figée. La valeur peut contenir des apostrophes, des tirets, un roman entier : elle reste une valeur.

En PL/SQL, c'est encore plus simple : dans une requête écrite directement (on dit *statique*), les variables sont **toujours** liées.

```sqlplus
SQL> CREATE OR REPLACE PROCEDURE hotel.chercher_client (p_nom VARCHAR2) IS
  2  BEGIN
  3    FOR r IN (SELECT nom, courriel FROM clients WHERE nom LIKE p_nom || '%') LOOP
  4      DBMS_OUTPUT.PUT_LINE(r.nom || ' | ' || r.courriel);
  5    END LOOP;
  6  END;
  7  /

Procedure created.

SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SET SERVEROUTPUT ON
SQL> EXEC hotel.chercher_client('Anne')
Anne Dupin | a.dupin@exemple.fr

PL/SQL procedure successfully completed.

SQL> EXEC hotel.chercher_client('O''Brien')

PL/SQL procedure successfully completed.

SQL> EXEC hotel.chercher_client('x'' OR ''1'' = ''1'' --')

PL/SQL procedure successfully completed.

SQL> EXEC hotel.chercher_client('x'' UNION SELECT TO_CHAR(facture_id), TO_CHAR(montant) FROM factures --')

PL/SQL procedure successfully completed.
```

Plus courte que l'originale, et invulnérable. Monsieur O'Brien ne provoque plus d'erreur : il n'est simplement pas encore client. Et les deux attaques cherchent, très sérieusement, un client dont le nom commencerait par `x' OR '1' = '1' --`.

::: remember
**La requête statique d'abord.** La plupart des procédures qui collent du texte n'en avaient aucun besoin. Et les variables liées sont aussi plus rapides : Oracle garde en mémoire une seule phrase au lieu d'une par client.
:::

### Et quand il faut vraiment du SQL dynamique ?

Il reste des cas où la phrase elle-même doit changer : trier sur une colonne choisie par l'utilisateur, par exemple. Or une variable liée remplace une **valeur**, jamais un nom de colonne ou de table. Il faut donc coller, mais en faisant contrôler le morceau par un videur. Nous l'avons croisé au chapitre 29 :

```sqlplus
SQL> CREATE OR REPLACE PROCEDURE hotel.lister_clients (p_tri VARCHAR2) IS
  2    c     SYS_REFCURSOR;
  3    v_nom VARCHAR2(60);
  4  BEGIN
  5    OPEN c FOR 'SELECT nom FROM clients WHERE client_id <= :maxi ORDER BY '
  6      || DBMS_ASSERT.SIMPLE_SQL_NAME(p_tri) USING 3;
  7    LOOP
  8      FETCH c INTO v_nom;
  9      EXIT WHEN c%NOTFOUND;
 10      DBMS_OUTPUT.PUT_LINE(v_nom);
 11    END LOOP;
 12    CLOSE c;
 13  END;
 14  /

Procedure created.

SQL> SET SERVEROUTPUT ON
SQL> EXEC hotel.lister_clients('nom')
Anne Dupin
Ines Moreau
Paul Roche

PL/SQL procedure successfully completed.

SQL> EXEC hotel.lister_clients('nom, (SELECT 1 FROM dual)')
BEGIN hotel.lister_clients('nom, (SELECT 1 FROM dual)'); END;

*
ERROR at line 1:
ORA-44003: invalid SQL name
ORA-06512: at "SYS.DBMS_ASSERT", line 215
ORA-06512: at "HOTEL.LISTER_CLIENTS", line 5
ORA-06512: at line 1
```

Remarquez les deux techniques dans la même phrase :

- `:maxi` est une **valeur** : on la lie, avec `USING` ;
- `p_tri` est un **nom** : `DBMS_ASSERT.SIMPLE_SQL_NAME` vérifie que c'est un nom, et rien d'autre. Une parenthèse, une virgule, et il refuse d'entrer : `ORA-44003`.

Voici les principaux videurs du paquet `DBMS_ASSERT` :

| Fonction | Laisse passer |
|----------|---------------|
| `SIMPLE_SQL_NAME` | un nom simple : `nom`, `"Nom bizarre"` |
| `QUALIFIED_SQL_NAME` | un nom composé : `hotel.clients` |
| `SCHEMA_NAME` | un compte qui existe |
| `SQL_OBJECT_NAME` | un objet qui existe |
| `ENQUOTE_LITERAL` | un texte, qu'il entoure d'apostrophes ; il refuse une apostrophe seule au milieu |

::: warning
Le videur vérifie que c'est un **nom**, pas que c'est le **bon** nom. Si l'utilisateur ne doit trier que par `nom` ou `courriel`, le plus sûr reste une petite liste : `IF p_tri NOT IN ('nom', 'courriel') THEN …`.
:::

### Partir à la chasse

Vous n'avez pas écrit toutes les procédures de votre base, et vous ne les relirez pas toutes. Mais vous pouvez trouver celles qui **méritent** d'être relues : `DBA_SOURCE` contient le texte de chacune, ligne par ligne.

```sqlplus
SQL> SET LINESIZE 100
SQL> COLUMN name FORMAT a16
SQL> COLUMN texte FORMAT a72
SQL> SELECT name, line, TRIM(text) AS texte FROM dba_source
  2  WHERE owner = 'HOTEL'
  3  AND (UPPER(text) LIKE '%EXECUTE IMMEDIATE%' OR UPPER(text) LIKE '%OPEN%FOR%' OR UPPER(text) LIKE '%DBMS_SQL%')
  4  ORDER BY name, line;

NAME                   LINE TEXTE
---------------- ---------- ------------------------------------------------------------------------
COMPTER                   4 EXECUTE IMMEDIATE 'SELECT COUNT(*) FROM hotel.' || DBMS_ASSERT.SIMPLE_SQ
                            L_NAME(p_table) INTO n;

LISTER_CLIENTS            5 OPEN c FOR 'SELECT nom FROM clients WHERE client_id <= :maxi ORDER BY '
```

Cherchez le `||` : c'est la colle. À chaque fois, posez-vous la question : d'où vient le morceau collé ? S'il vient, de près ou de loin, d'un utilisateur, il faut une variable liée ou un videur. Ici, les deux lignes trouvées passent par `DBMS_ASSERT`.

::: info
**L'injection n'est pas une maladie d'Oracle, ni de PL/SQL.**

La même faute se commet en Java, en PHP, en Python, partout où un programme colle du texte dans du SQL. Le remède est aussi le même partout : une requête préparée, avec des emplacements vides. Vous ne verrez pas ces programmes dans `DBA_SOURCE` ; demandez aux développeurs comment ils font. S'ils vous répondent « nous enlevons les apostrophes », ce n'est pas une bonne réponse.
:::

### À vous de jouer

L'agence envoie une seconde procédure. Celle-ci compte les séjours d'un client à partir de son numéro :

```sqlplus
SQL> CREATE OR REPLACE PROCEDURE hotel.compter_sejours (p_client VARCHAR2) IS
  2    v_nombre NUMBER;
  3  BEGIN
  4    EXECUTE IMMEDIATE
  5      'SELECT COUNT(*) FROM reservations WHERE client_id = ' || p_client
  6      INTO v_nombre;
  7    DBMS_OUTPUT.PUT_LINE(v_nombre || ' sejour(s)');
  8  END;
  9  /

Procedure created.

SQL> GRANT EXECUTE ON hotel.compter_sejours TO reception;

Grant succeeded.
```

Aucune apostrophe dans la phrase, cette fois. Est-elle sûre ? Attaquez-la avec le compte de Karim, puis corrigez-la, et attaquez-la de nouveau.

::: question
**Correction**

```sqlplus
SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SET SERVEROUTPUT ON
SQL> EXEC hotel.compter_sejours('1')
2 sejour(s)

PL/SQL procedure successfully completed.

SQL> EXEC hotel.compter_sejours('1 OR 1 = 1')
8 sejour(s)

PL/SQL procedure successfully completed.

SQL> CONNECT / as sysdba
Connected.
SQL> CREATE OR REPLACE PROCEDURE hotel.compter_sejours (p_client NUMBER) IS
  2    v_nombre NUMBER;
  3  BEGIN
  4    SELECT COUNT(*) INTO v_nombre FROM reservations WHERE client_id = p_client;
  5    DBMS_OUTPUT.PUT_LINE(v_nombre || ' sejour(s)');
  6  END;
  7  /

Procedure created.

SQL> CONNECT karim/"Neige-Bleue-26"
Connected.
SQL> SET SERVEROUTPUT ON
SQL> EXEC hotel.compter_sejours('1')
2 sejour(s)

PL/SQL procedure successfully completed.

SQL> EXEC hotel.compter_sejours('1 OR 1 = 1')
BEGIN hotel.compter_sejours('1 OR 1 = 1'); END;

*
ERROR at line 1:
ORA-06502: PL/SQL: numeric or value error: character to number conversion error
ORA-06512: at line 1
```

Elle était même plus facile à tromper : sans apostrophe à fermer, il suffit d'ajouter ` OR 1 = 1`, et l'on compte les séjours de tout le monde. La correction change deux choses. La requête est devenue statique, et surtout le paramètre est maintenant un `NUMBER` : une phrase n'est pas un nombre, elle est refusée avant même d'entrer dans la procédure. Donner à chaque paramètre le type le plus étroit possible est une excellente habitude.
:::

### En résumé

- Injecter, c'est faire passer un ordre pour une donnée. Cela n'est possible que si un programme **colle** du texte dans du SQL.
- Une procédure ordinaire travaille avec les droits de son propriétaire : l'injection les donne tous à l'attaquant.
- Une valeur se lie (requête statique, ou `USING`) ; un nom se vérifie (`DBMS_ASSERT` ou une liste).
- VPD et Data Redaction s'appliquent aussi aux requêtes injectées : la défense en profondeur a limité les dégâts.
- Un message d'erreur SQL après une simple apostrophe est un signal d'alarme.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| le texte des procédures | `DBA_SOURCE` |
| qui peut exécuter une procédure | `DBA_TAB_PRIVS`, privilège `EXECUTE` |
| droits du propriétaire ou de l'appelant | `DBA_PROCEDURES`, colonne `AUTHID` |
| les phrases réellement envoyées à la base | `V$SQL` |
