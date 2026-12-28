## Un petit morceau illisible : les blocs corrompus

Jusqu'ici, nos pannes avaient une politesse : elles se voyaient. Un fichier disparaît, Oracle crie, on restaure. Celle d'aujourd'hui est mal élevée. Tous les fichiers sont là, à la bonne taille, avec les bons droits. La base démarre. Les adoptions s'enregistrent. Et pendant ce temps, quelque part au milieu d'un fichier, huit kilo-octets ne veulent plus rien dire.

C'est un livre dont une page a pris l'eau. Il tient sa place sur l'étagère, sa couverture est impeccable, et personne ne le sait avant d'arriver à cette page-là.

### Une page parmi six mille

Rappelez-vous le chapitre 3 : Oracle ne lit jamais un fichier de données ligne par ligne, il le lit **par blocs** de 8 Ko. Le fichier `refuge01.dbf` en contient 6400. Et l'on peut demander à Oracle dans quel bloc habite une ligne :

{{step:ch21-adresse}}

`ROWID` est l'adresse exacte d'une ligne : le fichier, le bloc, la place dans le bloc. Le paquet `DBMS_ROWID` sait la décortiquer. Voici les onze premiers blocs de la table : environ deux cents dons dans chacun, un peu plus dans le premier, où les noms sont courts, soit une vingtaine de blocs pour les 3309 dons.

::: question
Comment un bloc peut-il s'abîmer tout seul ? Bernard y est pour quelque chose ?
:::

Pour une fois, non. Un secteur de disque qui vieillit, un câble fatigué, un contrôleur qui se trompe, une coupure de courant pendant une écriture : le matériel suffit. C'est rare, mais une base qui vit dix ans a le temps de rencontrer des choses rares.

Nous n'allons pas attendre dix ans. La commande Linux `dd` sait écrire à un endroit précis d'un fichier. Demandons-lui de remplir le bloc 205 avec n'importe quoi :

{{step:ch21-abimer}}

`bs=8192` : on compte par blocs de 8 Ko. `seek=205` : on avance de 205 blocs avant d'écrire. `count=1` : on n'en écrit qu'un seul. Et `conv=notrunc` demande à `dd` de ne pas couper le fichier après l'écriture.

::: warning
Ne faites **jamais** cela ailleurs que dans un laboratoire. `dd` ne pose aucune question, et une faute de frappe dans `of=` suffit à détruire le mauvais fichier.
:::

### Le silence

La base est ouverte. Vérifions les dégâts :

{{step:ch21-silence}}

::: question
Tout va bien ? `dd` n'a pas marché ?
:::

Il a très bien marché. Mais Oracle avait déjà lu ces blocs : ils sont dans le **buffer cache**, en mémoire, et tant qu'ils y restent, il n'a aucune raison de retourner sur le disque. La page est mouillée, mais il en avait une photocopie.

C'est ce qui rend cette panne sournoise. Elle peut dormir des heures ou des mois. Elle se réveille le jour où le bloc est relu, par exemple après un redémarrage :

{{step:ch21-redemarrage}}

La base s'ouvre sans la moindre remarque : au démarrage, Oracle vérifie l'en-tête de chaque fichier, pas ses 6400 blocs. Puis le trésorier demande le total des dons :

{{step:ch21-01578}}

Voici `ORA-01578`, la grande erreur de ce chapitre. Elle est d'une précision admirable : fichier 5, bloc 205.

::: question
Comment Oracle sait-il que ces octets sont faux ? Il n'a pas l'original pour comparer !
:::

Chaque bloc porte une **somme de contrôle**, calculée au moment de l'écriture. À la lecture, Oracle refait le calcul. Si les deux ne correspondent pas, le bloc a changé depuis, et ce n'est pas Oracle qui l'a changé. C'est le réglage `DB_BLOCK_CHECKSUM`, actif par défaut (`TYPICAL`).

### Mesurer l'étendue des dégâts

Un seul bloc est perdu. Le reste de la table fonctionne donc encore :

{{step:ch21-le-reste}}

Trois requêtes, trois résultats :

- compter les dons fonctionne : Oracle les compte dans l'**index** de la clé primaire, sans ouvrir la table ;
- le don 9004 fonctionne : il habite un autre bloc ;
- le don 2100 échoue : lui, il habite le bloc 205.

::: remember
Un bloc corrompu ne rend pas la base inutilisable, ni même la table. Il rend inutilisables les requêtes qui **passent par lui**.
:::

Oracle a noté l'incident. D'abord dans une vue, qui est un peu le registre des pages abîmées :

{{step:ch21-vue}}

`FILE#` et `BLOCK#` disent où, `BLOCKS` combien de blocs sont touchés à partir de celui-là, et `CORRUPTION_TYPE` de quelle manière : `CORRUPT` pour un contenu qui n'a pas de sens.

::: warning
Cette vue ne contient que les blocs qu'Oracle ou RMAN ont **essayé de lire**. Une vue vide veut dire « rien trouvé », pas « rien d'abîmé ».
:::

Un numéro de bloc ne parle à personne. Pour savoir **à qui** il appartient, on croise avec `DBA_EXTENTS`, qui sait quel objet occupe quels blocs :

{{step:ch21-qui}}

La table des dons du Refuge. Gardez cette requête : c'est la première chose que l'on vous demandera, un jour, au téléphone. Si la réponse avait été un **index**, l'affaire aurait été plus simple encore, car un index se reconstruit à partir de sa table, avec `ALTER INDEX … REBUILD ONLINE`.

L'incident est aussi raconté dans le journal d'alerte :

{{step:ch21-alerte}}

### RMAN refuse de sauvegarder

Et si nous n'avions rien remarqué ? Si personne ne lisait ce vieux don ? La sauvegarde de cette nuit s'en serait chargée :

{{step:ch21-backup}}

`ORA-19566: exceeded limit of 0 corrupt blocks`. RMAN lit **tous** les blocs utilisés, vérifie leur somme de contrôle, et abandonne le jeu de sauvegarde au premier mauvais. Regardez bien : l'autre jeu, lui, a été fait (`continuing other job steps`). Il vous manque donc le nôtre, celui qui contient `refuge01.dbf`, et avec lui tous les fichiers qui voyageaient dans le même jeu.

::: question
C'est embêtant, non ? À cause d'un bloc, plus de sauvegarde du tout !
:::

C'est au contraire l'un de ses plus grands services. Un `cp` aurait copié la page mouillée sans rien dire, nuit après nuit, jusqu'à ce que la dernière bonne sauvegarde soit supprimée par la politique de rétention. RMAN préfère vous réveiller.

::: info
On peut lui demander de fermer les yeux avec `SET MAXCORRUPT FOR DATAFILE 5 TO 1;` dans un bloc `RUN`. C'est une solution d'attente, pour avoir **quelque chose** avant de réparer. La sauvegarde contient alors le bloc abîmé.
:::

### Réparer un seul bloc

Avec ce que vous savez depuis le chapitre 17, vous pourriez déjà vous en sortir : mettre le fichier hors ligne, le restaurer, le récupérer, le remettre en ligne. Mais pour 8 Ko, vous rendriez indisponibles les animaux, les adoptants et les adoptions. On ne rachète pas le livre pour une page.

RMAN sait remplacer **une page** :

{{step:ch21-reparer}}

La base est restée ouverte, le fichier est resté en ligne. RMAN a :

1. extrait de la sauvegarde la bonne version du bloc 205, et d'aucun autre ;
2. relu les journaux pour lui rejouer ce qui lui était arrivé depuis ;
3. remis le bloc à sa place.

Le trésorier a son total, et le registre s'est vidé :

{{step:ch21-repare}}

::: remember
`RECOVER DATAFILE n BLOCK m` répare un bloc **sans arrêter la base ni le fichier**. Il faut une sauvegarde d'avant l'accident, tous les journaux depuis, et le mode `ARCHIVELOG`.
:::

### Chercher avant de trébucher

Attendre que le trésorier tombe sur le bloc n'est pas une méthode. Abîmons-en deux autres, dont un dans une zone encore vide du fichier :

{{step:ch21-deux-autres}}

Vous connaissez déjà la commande qui lit tout sans rien écrire. Au chapitre 13, elle vérifiait que la base était *sauvegardable*. Elle devient ici un détecteur :

{{step:ch21-validate}}

Le statut du fichier 5 est passé à `FAILED`. Dans le détail, la colonne `Blocks Failing` les compte, et RMAN donne le nom d'un fichier de trace où se trouvent les numéros. Mais la vue est plus pratique :

{{step:ch21-vue-deux}}

Le bloc 5000 n'appartient à personne : aucune requête ne l'aurait jamais lu, et `DBA_EXTENTS` n'en saurait rien. `VALIDATE` l'a vu quand même, parce qu'il lit tout.

Faut-il les réparer un par un ? Non. Puisque la vue contient la liste, autant la donner à RMAN :

{{step:ch21-liste}}

{{step:ch21-vue-vide}}

`RECOVER CORRUPTION LIST` : « répare tout ce qui est dans `V$DATABASE_BLOCK_CORRUPTION` ». Le duo `VALIDATE DATABASE` puis `RECOVER CORRUPTION LIST` tient en deux lignes. Ajoutez le premier, une fois par semaine, aux scripts du chapitre 14 : il vous évitera bien des surprises.

### Demander conseil

Un dernier outil. Vous l'avez peut-être croisé dans une vieille documentation : le **Data Recovery Advisor**, un conseiller intégré à RMAN. On abîme un bloc des animaux, et l'on relit la table :

{{step:ch21-animaux-abimer}}

{{step:ch21-animaux}}

{{step:ch21-list-failure}}

`LIST FAILURE` donne la liste des pannes ouvertes, avec leur priorité. `DETAIL` descend jusqu'au bloc et nomme l'objet touché. On lui demande ensuite ce qu'il ferait à notre place :

{{step:ch21-advise}}

Il distingue les **actions manuelles**, celles qui demandent des mains (aucune ici ; pour un fichier disparu, il aurait suggéré de vérifier que personne ne l'avait déplacé), et les **réparations automatiques**. Il a même écrit un script. On demande toujours à le lire, avec `PREVIEW`, **avant** de l'exécuter :

{{step:ch21-repair}}

Rien de magique : au milieu de cette sortie, `recover datafile 5 block 147;` est exactement la commande que vous auriez tapée.

::: info
`NOPROMPT` évite la question « Do you really want to execute the above repair? ». L'ordre compte : `LIST`, puis `ADVISE`, puis `REPAIR`, dans la même session.
:::

À chaque `LIST FAILURE`, le conseiller retourne voir sur place si les pannes qu'il connaît existent encore :

{{step:ch21-list-apres}}

Plus rien. Et il tient son propre carnet, dans une famille de vues dont le nom commence par `V$IR_` (pour *Intelligent Repair*) :

{{step:ch21-ir}}

`V$IR_FAILURE` garde toutes les pannes diagnostiquées, y compris celles qui sont refermées (`CLOSED`), là où `LIST FAILURE` ne montre que les pannes ouvertes. Une ligne dont `PARENT_ID` vaut 0 est la panne elle-même ; les lignes qui portent son numéro en sont le détail. `V$IR_REPAIR` garde les réparations **proposées** : deux ici, puisque nous avons lancé `ADVISE FAILURE` deux fois.

::: warning
Ne vous fiez pas à la colonne `STATUS` de `V$IR_REPAIR`. Sur une vraie base 19c, elle reste à `NOT RUN` même après une réparation réussie. C'est `V$IR_FAILURE`, avec son `CLOSED`, qui dit si le problème est réglé.
:::

::: question
Mais alors, pourquoi avoir appris tout le reste ? Il suffisait de lui demander depuis le début !
:::

Pour deux raisons. La première : ce conseiller propose, il ne réfléchit pas. Il ne sait pas que `cp` du jumeau survivant vaut mieux qu'une restauration, ni que Bernard a simplement déplacé le fichier. La seconde : Oracle l'a déclaré **obsolète** à partir de la version 19c. Les quatre commandes `LIST`, `ADVISE`, `REPAIR` et `CHANGE FAILURE` fonctionnent encore, mais elles sont condamnées. Utilisez-les pour apprendre et pour vérifier votre raisonnement, pas pour vous en passer.

### Exercice

Cette fois, le disque n'a pas écrit n'importe quoi : il a écrit des **zéros**. Lancez ceci et ne regardez pas trop les numéros :

{{step:ch21-ex-accident}}

1. Sans interroger une seule table du Refuge, trouvez combien de blocs sont abîmés, et où.
2. À quel objet appartiennent-ils ? Qu'est-ce qui ne marche plus ?
3. Réparez en **une** commande, base ouverte.
4. Prouvez que c'est réparé, et protégez-vous.

#### Correction

**Trouver.** Toujours le même détecteur, limité ici au fichier suspect, puis la vue :

{{step:ch21-ex-validate}}

{{step:ch21-ex-vue}}

`ALL ZERO` : le bloc ne contient que des zéros. Un bloc Oracle, même vide, n'est jamais tout à zéro une fois formaté.

**À qui ?** La requête que vous aviez gardée :

{{step:ch21-ex-qui}}

La table des adoptions : toute requête qui la parcourt échouera avec `ORA-01578`. Les animaux, les adoptants et les dons, eux, vont bien.

**Réparer** :

{{step:ch21-ex-reparer}}

**Prouver**, avec le détecteur, pas avec une requête : une requête ne lit que ce dont elle a besoin. Puis sauvegarder :

{{step:ch21-ex-preuve}}

{{step:ch21-ex-sauvegarde}}

Vous savez maintenant réparer une base entière, un fichier, une erreur humaine, un fichier de contrôle, et jusqu'à une page unique. Il est temps de vérifier que tout cela tient ensemble. Au prochain chapitre, plus d'explications : une panne, un chronomètre, et vous.

::: summary
- Un **bloc corrompu** est une page de 8 Ko illisible dans un fichier présent. Oracle le découvre en le **relisant** : `ORA-01578`, avec le fichier et le bloc.
- **`V$DATABASE_BLOCK_CORRUPTION`** liste les blocs abîmés **déjà rencontrés**. Croisée avec **`DBA_EXTENTS`**, elle dit quel objet est touché.
- `BACKUP` lit et vérifie chaque bloc, et refuse de continuer (`ORA-19566`). Un `cp` ne verrait rien.
- **`VALIDATE DATABASE`** cherche les blocs abîmés sans rien écrire. À programmer régulièrement.
- **`RECOVER DATAFILE n BLOCK m`** répare un bloc ; **`RECOVER CORRUPTION LIST`** répare tous ceux de la vue. La base reste ouverte, le fichier en ligne, et il n'y a **aucune** perte.
- Un index abîmé peut simplement être reconstruit.
- `LIST FAILURE`, `ADVISE FAILURE`, `REPAIR FAILURE` : le Data Recovery Advisor, instructif mais **obsolète** depuis la version 19c.
:::
