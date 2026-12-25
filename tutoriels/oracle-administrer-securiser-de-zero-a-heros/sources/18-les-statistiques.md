## Les statistiques de l'optimiseur

Au chapitre précédent, l'optimiseur annonçait « environ douze lignes » **avant** d'avoir cherché. Voyance ? Non : il tient des fiches. Combien de lignes dans la table, combien de valeurs différentes dans chaque colonne, la plus petite, la plus grande. On les appelle les **statistiques**.

Quand les fiches sont justes, l'optimiseur est brillant. Quand elles sont fausses, il prend de très mauvaises décisions, avec une parfaite assurance. Comme nous tous.

### Une table que personne n'a comptée

Mme Sapin nous confie les dossiers clients : soixante mille dossiers, dont trente en litige.

{{step:ch18-table}}

Que sait Oracle de cette table ?

{{step:ch18-vide}}

Rien. Pas de nombre de lignes, pas de date d'analyse. Que fait alors l'optimiseur ?

{{step:ch18-sondage}}

Lisez la note, tout en bas : `dynamic statistics used`. Faute de fiche, Oracle a fait un petit **sondage** : il a lu un échantillon avant de décider. Et il est tombé juste, trente lignes, par l'index. Bravo ! Seulement, un sondage coûte du temps, il faut le refaire pour chaque nouvelle requête, et rien ne garantit qu'il vise toujours aussi bien.

### Compter pour de bon

Le paquet `DBMS_STATS` établit les fiches. Pour bien voir ce qui se passe, commençons par une collecte volontairement sommaire :

{{step:ch18-collecte}}

Cette fois, Oracle connaît la table (60 000 lignes) et chaque colonne. La colonne `ETAT` a **deux** valeurs différentes. Et maintenant, le même plan que tout à l'heure :

{{step:ch18-trompe}}

Aïe ! C'est pire qu'avant. Lecture complète, et 30 000 lignes attendues. Il n'y en a que trente !

::: question
Il a compté la table entière et il se trompe d'un facteur mille ?
:::

Il a fait une division : 60 000 lignes, deux états, donc 30 000 lignes par état. Sans autre information, il suppose que les valeurs sont **réparties également**. Autant déduire de « l'hôtel accueille des chats et des humains » que la moitié des clients a des moustaches.

### L'histogramme

Le remède est de lui donner la répartition réelle, valeur par valeur. C'est un **histogramme** :

{{step:ch18-histogramme}}

`FREQUENCY`, avec deux barres : une pour `CLOS`, l'autre pour `LITIGE`. Dans le paramètre `method_opt`, `SIZE` donne le nombre maximum de barres ; `SIZE 1`, tout à l'heure, signifiait « pas d'histogramme ».

{{step:ch18-juste}}

Trente lignes, et l'index est de retour.

::: info
D'ordinaire, on ne règle rien de tout cela. Par défaut (`FOR ALL COLUMNS SIZE AUTO`), Oracle regarde quelles colonnes apparaissent dans vos `WHERE` et construit un histogramme là où la répartition est inégale. Il lui faut donc avoir déjà vu passer des requêtes : une base toute neuve se trompe plus qu'une base qui a vécu.
:::

### Des fiches qui vieillissent

La table continue de vivre. Dix mille dossiers arrivent d'un coup :

{{step:ch18-perimees}}

Oracle compte discrètement les changements dans `DBA_TAB_MODIFICATIONS`. (`FLUSH_DATABASE_MONITORING_INFO` le force à publier son compteur tout de suite, au lieu d'attendre.) Et comme plus de dix pour cent des lignes ont bougé, la colonne `STALE_STATS` passe à `YES` : la fiche est **périmée**.

On la refait :

{{step:ch18-rafraichir}}

::: remember
Vous n'avez pas à le faire tous les jours : c'est la tâche `auto optimizer stats collection` du chapitre 15. Chaque nuit, elle s'occupe des tables sans statistiques et des tables périmées. Votre rôle est d'intervenir **juste après un gros chargement**, sans attendre la nuit.
:::

### Combien de temps cela prend-il ?

Compter soixante mille lignes est une affaire de secondes. Compter deux milliards de lignes, beaucoup moins. Faut-il tout lire ?

Laissez Oracle décider. Par défaut, le paramètre `estimate_percent` vaut `AUTO_SAMPLE_SIZE`, et le résultat est à la fois rapide et très proche de la vérité. Vous croiserez de vieux scripts qui imposent `estimate_percent => 10`, « pour aller plus vite ». C'était un bon conseil il y a vingt ans. Aujourd'hui, on y perd en précision, et l'on n'y gagne même plus de temps.

::: question
Et si la nouvelle fiche donne de plus mauvais plans que l'ancienne ?
:::

Cela arrive. Une requête rapide depuis des mois devient lente un matin, sans que personne n'ait rien changé… sauf la collecte de la nuit. Oracle garde donc les anciennes fiches pendant trente et un jours, et sait les remettre en place :

```
SQL> EXEC DBMS_STATS.RESTORE_TABLE_STATS('HOTEL', 'DOSSIERS', SYSTIMESTAMP - 1)
```

« Rends-moi la fiche de `DOSSIERS` telle qu'elle était hier, à la même heure. » C'est un pansement, pas un traitement : il vous rend une matinée tranquille pour comprendre ce qui a changé dans les données. Retenez surtout le réflexe. Devant une requête subitement lente, regardez `LAST_ANALYZED` avant de regarder le code.

### Interdire d'y toucher

Certaines tables sont pleines le jour et vides la nuit. La collecte nocturne noterait consciencieusement « zéro ligne », et la journée du lendemain serait un enfer. On collecte donc une bonne fois, en pleine journée, et on **verrouille** la fiche :

{{step:ch18-verrouiller}}

`ORA-20005` : la collecte est refusée, exactement ce que l'on voulait.

### L'estimation face à la réalité

Un plan annonce des lignes. La table, elle, les contient. Rien ne vous empêche de comparer :

{{step:ch18-verite}}

Trente. Avec l'histogramme, l'optimiseur disait la même chose ; sans lui, il en promettait trente mille. Cet écart-là est la question à poser devant **tout** plan surprenant : combien de lignes croyait-il trouver, et combien y en a-t-il ?

Sur une requête à dix tables, compter à la main devient pénible. Oracle peut noter lui-même, pendant l'exécution, ce qu'il trouve à chaque étape. On ajoute une petite consigne dans la requête, puis on demande le rapport :

```
SQL> SELECT /*+ GATHER_PLAN_STATISTICS */ COUNT(*) FROM hotel.dossiers WHERE etat = 'LITIGE';
SQL> SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY_CURSOR(format => 'ALLSTATS LAST'));
```

Le commentaire `/*+ … */` est une **directive** (*hint*), une consigne glissée à l'optimiseur. Le rapport ajoute au plan deux colonnes précieuses : `E-Rows`, le nombre de lignes **estimé**, et `A-Rows`, le nombre **réel** (*actual*).

::: info
Notre laboratoire ne connaît pas encore `DISPLAY_CURSOR`. Gardez ces deux lignes pour une vraie base : c'est l'outil que vous utiliserez le plus souvent.
:::

::: remember
Quand un plan est mauvais, cherchez la première ligne où `E-Rows` et `A-Rows` diffèrent beaucoup. C'est là que l'optimiseur a perdu le fil, et presque toujours, c'est une histoire de statistiques.
:::

### À vous de jouer

Dressez la liste des tables de `HOTEL` dont les statistiques manquent ou sont périmées, puis remettez-les toutes à jour en **une seule** commande. (Indice : `GATHER_SCHEMA_STATS` accepte un paramètre `options`.)

#### Correction

{{step:ch18-exo}}

`GATHER AUTO` ne traite que ce qui en a besoin. Sur une grosse base, c'est la différence entre trois minutes et trois heures.

### En résumé

- L'optimiseur décide d'après des **statistiques**, établies par `DBMS_STATS`.
- Sans statistiques, il fait un sondage. Avec de mauvaises, il se trompe avec aplomb.
- Il suppose les valeurs également réparties, sauf si un **histogramme** lui dit le contraire.
- Au-delà de dix pour cent de changements, la fiche est `STALE`. La nuit, Oracle s'en occupe ; après un gros chargement, c'est à vous.
- `E-Rows` contre `A-Rows` : l'écart désigne le coupable.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| l'âge et l'état des statistiques | `DBA_TAB_STATISTICS` |
| la fiche de chaque colonne | `DBA_TAB_COL_STATISTICS` |
| ce qui a changé depuis | `DBA_TAB_MODIFICATIONS` |
| l'estimation face au réel | `DBMS_XPLAN.DISPLAY_CURSOR(format => 'ALLSTATS LAST')` |
