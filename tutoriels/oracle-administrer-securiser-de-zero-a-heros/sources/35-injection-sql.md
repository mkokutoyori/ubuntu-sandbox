## La phrase qui en cachait une autre : l'injection SQL

La réception a une demande toute simple : pouvoir retrouver un client en tapant le début de son nom. Un stagiaire de l'agence qui a écrit l'application web nous envoie une procédure. Elle compile, elle fonctionne, et elle est courte :

{{step:ch35-recherche}}

{{step:ch35-normal}}

Karim est ravi. Et pourtant, cette procédure vient d'ouvrir une porte derrière tous les remparts que nous avons bâtis depuis le chapitre 23. Voyons cela.

### Un client irlandais

Le lendemain, un monsieur O'Brien se présente à l'accueil. Karim tape son nom :

{{step:ch35-apostrophe}}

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

{{step:ch35-tout}}

La phrase collée est devenue `… LIKE 'x' OR '1' = '1' --%'`. Un nom égal à `x`, **ou** 1 égal à 1 : c'est toujours vrai, donc tous les clients sortent. Les deux tirets `--` ouvrent un commentaire, qui avale proprement la fin de la phrase d'origine.

On a vu tous les clients. C'est gênant, sans plus : Karim avait le droit de les voir. Continuons :

{{step:ch35-tables}}

`UNION` colle le résultat d'une deuxième requête sous celui de la première. L'attaquant vient d'obtenir la liste des tables de l'hôtel ! Il ne lui reste qu'à se servir :

{{step:ch35-factures}}

Relisez bien cet exemple, car tout le chapitre est là. Karim n'a **aucun droit** sur les factures : sa requête directe est refusée. Par la procédure, il les lit toutes. Rappelez-vous le guichetier du chapitre 29 : une procédure travaille avec les droits de son propriétaire, `HOTEL`, qui possède tout. L'attaquant n'a pas volé de clé. Il a soufflé une phrase à l'oreille du guichetier.

::: question
**Pourrait-il aussi effacer des données ? J'ai entendu parler de `; DROP TABLE clients`.**

Pas de cette façon-là. Oracle n'accepte qu'**une** instruction à la fois : un point-virgule au milieu donne `ORA-00933`. D'autres bases de données sont moins strictes. Mais ne soyez pas rassuré pour autant : si la procédure collait du texte dans un `UPDATE`, un `DELETE` ou un bloc PL/SQL, il pourrait modifier ce qu'il veut.
:::

### Les remparts ont-ils servi ?

Et les salaires ? Et les cartes bancaires ?

{{step:ch35-remparts}}

Bonne surprise. Pour les salaires, la règle VPD du chapitre 32 est posée **sur la table** : Oracle l'ajoute aussi à la requête injectée, et Karim n'obtient que son propre salaire : les autres noms sortent, avec un salaire vide. Pour les cartes, Data Redaction refuse net (`ORA-28094`) qu'une colonne masquée soit mélangée dans un `UNION` à une colonne qui n'a pas le même masque.

Voilà pourquoi on parle de **défense en profondeur**. Une faute dans une procédure n'a pas tout fait tomber, parce que d'autres murs se trouvaient derrière. Mais ils ne remplacent pas une procédure correcte : les factures, que personne n'avait protégées, sont parties.

### Le remède : ne jamais coller

Le remède tient en une phrase : **on ne colle pas une valeur dans du SQL, on la passe à côté**. C'est ce que l'on appelle une *variable liée* (*bind variable*). Oracle reçoit d'abord la phrase, avec un emplacement vide ; il l'analyse ; ensuite seulement, il reçoit la valeur. À ce moment-là, la phrase est figée. La valeur peut contenir des apostrophes, des tirets, un roman entier : elle reste une valeur.

En PL/SQL, c'est encore plus simple : dans une requête écrite directement (on dit *statique*), les variables sont **toujours** liées.

{{step:ch35-lie}}

Plus courte que l'originale, et invulnérable. Monsieur O'Brien ne provoque plus d'erreur : il n'est simplement pas encore client. Et les deux attaques cherchent, très sérieusement, un client dont le nom commencerait par `x' OR '1' = '1' --`.

::: remember
**La requête statique d'abord.** La plupart des procédures qui collent du texte n'en avaient aucun besoin. Et les variables liées sont aussi plus rapides : Oracle garde en mémoire une seule phrase au lieu d'une par client.
:::

### Et quand il faut vraiment du SQL dynamique ?

Il reste des cas où la phrase elle-même doit changer : trier sur une colonne choisie par l'utilisateur, par exemple. Or une variable liée remplace une **valeur**, jamais un nom de colonne ou de table. Il faut donc coller, mais en faisant contrôler le morceau par un videur. Nous l'avons croisé au chapitre 29 :

{{step:ch35-dynamique}}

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

{{step:ch35-chasse}}

Cherchez le `||` : c'est la colle. À chaque fois, posez-vous la question : d'où vient le morceau collé ? S'il vient, de près ou de loin, d'un utilisateur, il faut une variable liée ou un videur. Ici, les deux lignes trouvées passent par `DBMS_ASSERT`.

::: info
**L'injection n'est pas une maladie d'Oracle, ni de PL/SQL.**

La même faute se commet en Java, en PHP, en Python, partout où un programme colle du texte dans du SQL. Le remède est aussi le même partout : une requête préparée, avec des emplacements vides. Vous ne verrez pas ces programmes dans `DBA_SOURCE` ; demandez aux développeurs comment ils font. S'ils vous répondent « nous enlevons les apostrophes », ce n'est pas une bonne réponse.
:::

### À vous de jouer

L'agence envoie une seconde procédure. Celle-ci compte les séjours d'un client à partir de son numéro :

{{step:ch35-exo-faute}}

Aucune apostrophe dans la phrase, cette fois. Est-elle sûre ? Attaquez-la avec le compte de Karim, puis corrigez-la, et attaquez-la de nouveau.

::: question
**Correction**

{{step:ch35-exo}}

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
