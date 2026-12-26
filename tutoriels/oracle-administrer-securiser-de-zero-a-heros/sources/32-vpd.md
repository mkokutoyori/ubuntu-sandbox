## Chacun sa fiche de paie : la base privée virtuelle

La table `EMPLOYES` contient les salaires. Voici ce que demande la direction :

- chaque employé peut consulter **sa** fiche, et seulement la sienne ;
- Odile, qui dirige l'hôtel, les voit toutes.

Avec des vues, il en faudrait une par personne. Et le jour où quelqu'un oublie d'en créer une et donne `SELECT` sur la table « en attendant »… Non. Ce qu'il nous faut, c'est une règle attachée **à la table elle-même**, qui s'applique à tout le monde, par n'importe quel chemin : SQL*Plus, l'application, Excel, une vue.

Oracle appelle cela **Virtual Private Database**, ou **VPD** : la base privée virtuelle. Chacun a l'impression d'avoir une table rien que pour lui.

### Le secrétaire discret

Imaginez les archives d'un médecin, tenues par un secrétaire. Vous demandez : « Je voudrais les dossiers. » Le secrétaire ne discute pas, ne refuse pas. Il ajoute simplement, pour lui-même : « … *qui sont les siens* », et vous rapporte votre dossier.

VPD fait exactement cela. À chaque requête sur la table, Oracle appelle une petite fonction que **vous** avez écrite. Elle répond par un morceau de condition, et Oracle l'ajoute au `WHERE`, en silence. Karim tape :

```sql
SELECT nom, salaire FROM hotel.employes;
```

et Oracle exécute :

```sql
SELECT nom, salaire FROM hotel.employes WHERE compte = 'KARIM';
```

### Préparer le terrain

Pour savoir quelle fiche appartient à qui, la table possède une colonne `COMPTE` : le nom du compte Oracle de chaque employé. Nadia est arrivée au chapitre 24, il faut noter le sien. Et cette fois, nous donnons le droit de lire la table à tous :

{{step:ch32-comptes}}

::: warning
À cet instant précis, tout le monde peut lire tous les salaires. Dans la vraie vie, on pose la règle **avant** de donner le droit. Ici, nous vivons dangereusement pendant deux minutes.
:::

### La fonction

{{step:ch32-fonction}}

Prenons-la calmement :

- la fonction reçoit deux paramètres, le propriétaire et le nom de la table. Oracle les fournit toujours, même si nous n'en faisons rien ;
- elle renvoie du **texte** : un morceau de `WHERE`, sans le mot `WHERE` ;
- si le rôle `DIRECTION` est actif dans la session, elle renvoie `NULL`, ce qui veut dire « aucune condition » : on voit tout ;
- sinon, elle renvoie `compte = SYS_CONTEXT('USERENV', 'SESSION_USER')`.

`SYS_CONTEXT` lit la carte d'identité de la session. `USERENV` contient ce qu'Oracle sait de vous : votre compte, votre machine, votre adresse. Personne ne peut le falsifier, et c'est tout l'intérêt.

### La politique

Reste à dire à Oracle : « pour cette table, appelle cette fonction ». Cela s'appelle une **politique** (*policy*) :

{{step:ch32-politique}}

Et maintenant, les trois mêmes requêtes, tapées par trois personnes :

{{step:ch32-essais}}

Une seule requête, trois réponses. Karim n'a reçu aucun message d'erreur, et ne sait même pas qu'il existe d'autres lignes. La règle le suit partout, y compris dans les calculs :

{{step:ch32-compter}}

Un seul employé, et un salaire moyen… qui est le sien. Avec une vue ou un écran d'application, on pense toujours à cacher la liste, et on oublie la moyenne. VPD n'oublie pas.

::: error
**Et si la fonction contient une erreur ?**

Oracle refuse la requête, avec `ORA-28113: policy predicate has error`. C'est désagréable, mais c'est le bon choix : dans le doute, une serrure doit rester fermée. Testez donc toujours vos fonctions avec un `SELECT hotel.ma_fiche('HOTEL', 'EMPLOYES') FROM dual;`, qui montre le texte produit.
:::

### Cacher une colonne plutôt qu'une ligne

La réception se plaint : elle utilisait la table pour savoir qui travaille dans quel service, et elle n'y trouve plus personne. C'est vrai, nous avons été un peu brutaux. Seul le **salaire** est secret, pas l'existence de Lucie.

On peut demander à la politique de ne s'intéresser qu'à une colonne :

{{step:ch32-colonne}}

Tout le monde est là, mais les salaires des autres sont vides. Deux paramètres ont suffi :

- `sec_relevant_cols` nomme la colonne sensible. Seul, il a un effet étrange : la politique ne se réveille que si la requête cite `SALAIRE`, et alors ce sont les **lignes** qui disparaissent ;
- `sec_relevant_cols_opt => DBMS_RLS.ALL_ROWS` demande de garder toutes les lignes, et de vider la colonne.

::: warning
Le salaire des autres vaut `NULL`, pas zéro. `AVG(salaire)` ignore donc les autres employés, et un programme qui additionne sans y penser donnera un total faux sans prévenir. Quand une colonne est filtrée, les utilisateurs doivent le savoir.
:::

### Un badge pour la session

Notre règle est simple : « le compte doit être le mien ». Mais souvent, il faut une information qu'Oracle ne connaît pas : le service de l'employé, son agence, son pays. On pourrait la chercher dans une table à chaque requête, mais ce serait lent.

Il vaut mieux la chercher **une fois**, à la connexion, et l'écrire sur un badge que la session garde sur elle. Ce badge s'appelle un **contexte d'application** :

{{step:ch32-contexte}}

Trois morceaux :

1. `CREATE CONTEXT` crée le badge, et nomme la **seule** procédure autorisée à écrire dessus ;
2. la procédure cherche le service de l'employé et l'inscrit ;
3. le déclencheur (*trigger*) `AFTER LOGON` appelle la procédure à chaque connexion.

{{step:ch32-contexte-essai}}

Nadia porte le bon badge. Et quand elle essaie de le réécrire à la main pour se nommer directrice, Oracle refuse. C'est le mot `USING` qui fait toute la sécurité : sans la bonne procédure, pas de stylo.

Une fonction de politique peut alors répondre `service = SYS_CONTEXT('HOTEL_CTX', 'SERVICE')` : chacun voit les fiches de son service.

::: error
**Un déclencheur `AFTER LOGON` qui échoue empêche de se connecter !**

Tout le monde, sauf ceux qui ont le privilège `ADMINISTER DATABASE TRIGGER`. C'est pourquoi notre procédure attrape l'erreur `NO_DATA_FOUND` : `HOTEL` ou `SYSTEM` n'ont pas de fiche d'employé, et ils doivent pouvoir entrer quand même. Gardez toujours une session `SYSDBA` ouverte pendant que vous testez un tel déclencheur.
:::

### Voir les politiques en place

{{step:ch32-vues}}

La politique ne concerne que `SELECT` (`SEL` vaut `YES`, les autres `NO`).

### Ceux qui échappent à la règle

{{step:ch32-exempt}}

Connecté en `SYSDBA`, vous voyez les cinq salaires : **`SYS` n'est jamais filtré**. Il existe aussi un privilège, `EXEMPT ACCESS POLICY`, qui dispense de toutes les politiques. La deuxième requête cherche à qui il a été donné : à personne, et c'est la bonne réponse. Mettez cette requête dans votre ronde du lundi.

::: question
**Alors VPD ne protège pas la base contre son administrateur ?**

Non. Rien de ce que nous ferons dans cette partie n'arrête quelqu'un qui possède `SYSDBA`. Il existe une option payante, *Database Vault*, faite pour cela. Mais d'abord, il y a une réponse gratuite : très peu de comptes `SYSDBA`, tous nominatifs (chapitre 28), et tous **surveillés** (partie 7).
:::

### À vous de jouer

Odile trouve que l'annuaire en dit encore trop : la réception n'a pas à savoir qui travaille à la direction. Ajoutez une **deuxième** politique, qui cache les lignes du service `DIRECTION` à tous ceux qui n'en ont pas le rôle.

::: question
**Correction**

{{step:ch32-exo}}

Une table peut porter plusieurs politiques, et leurs conditions **s'additionnent** : une ligne n'apparaît que si elle les satisfait toutes. Karim ne voit plus Odile, et il ne voit toujours que son propre salaire. Ajouter une politique ne peut que restreindre, jamais élargir.
:::

### En résumé

- VPD ajoute une condition invisible à chaque requête sur une table. La règle est attachée à la table : aucun chemin ne la contourne.
- Une fonction renvoie le texte de la condition ; `DBMS_RLS.ADD_POLICY` l'accroche à la table.
- `sec_relevant_cols` et `ALL_ROWS` vident une colonne au lieu de cacher des lignes.
- Un contexte d'application est un badge posé à la connexion, que seule une procédure peut écrire.
- `SYS` et les titulaires de `EXEMPT ACCESS POLICY` ne sont pas filtrés.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les politiques en place | `DBA_POLICIES` |
| les colonnes sensibles | `DBA_SEC_RELEVANT_COLS` |
| les contextes et leur procédure | `DBA_CONTEXT` |
| le contenu de votre badge | `SESSION_CONTEXT` |
| qui échappe aux politiques | `DBA_SYS_PRIVS`, privilège `EXEMPT ACCESS POLICY` |
