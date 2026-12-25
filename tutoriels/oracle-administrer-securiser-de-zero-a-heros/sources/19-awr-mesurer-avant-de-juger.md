## AWR : mesurer avant de juger

Lundi matin, téléphone. « Vendredi, l'application était lente. » Vous regardez la base : tout va bien. Vendredi est passé, et la base a tourné la page.

Un mécanicien connaît cette scène par cœur : la voiture fait un bruit bizarre partout, sauf au garage. Il lui faudrait une boîte noire, comme dans les avions. Bonne nouvelle, Oracle en a une.

### Des compteurs qui ne s'arrêtent jamais

Depuis son démarrage, l'instance compte tout : blocs lus, ordres exécutés, secondes d'attente. Prenons-en un, le nombre de blocs consultés en mémoire :

{{step:ch19-cumul}}

::: question
Un chiffre tout nu. C'est beaucoup ?
:::

Impossible à dire ! C'est le total **depuis le démarrage**. Demander à une voiture son kilométrage ne vous apprend pas à quelle vitesse elle roulait vendredi à 16 heures. Pour une vitesse, il faut deux relevés du compteur, et l'heure de chacun.

Voilà toute l'idée d'**AWR** (*Automatic Workload Repository*, « le dépôt automatique de la charge ») : Oracle photographie ses propres compteurs à intervalles réguliers et range les photos dans le tablespace `SYSAUX`. Une photo s'appelle un **instantané** (*snapshot*).

### Avant d'ouvrir la boîte : la licence

{{step:ch19-reglages}}

::: error
AWR est installé partout, rempli partout, et **payant**. Il fait partie du *Diagnostics Pack*, une option facturée en plus de l'Enterprise Edition. Oracle ne vous empêchera pas de le consulter : il notera simplement que vous l'avez fait, et l'auditeur saura où regarder. Vérifiez votre contrat **avant** d'interroger une vue dont le nom commence par `DBA_HIST_` ou de produire un rapport AWR.
:::

Le paramètre `control_management_pack_access` déclare ce que vous avez le droit d'utiliser. Sans licence, on le met à `NONE`. Il existe alors un ancêtre gratuit, **Statspack**, livré avec Oracle dans `$ORACLE_HOME/rdbms/admin` (le script d'installation s'appelle `spcreate.sql`). Moins bavard, mais le principe est le même : deux photos, une soustraction.

Dans notre laboratoire, l'hôtel a tous les droits. Lisons la fin de la réponse. Les durées s'écrivent `+jours heures:minutes:secondes` : une photo **toutes les heures**, gardée **huit jours**.

Pour la plainte de vendredi, nous avons donc jusqu'à samedi prochain.

### Encadrer un moment

Attendre une heure n'est pas nécessaire : on peut déclencher une photo soi-même, juste avant et juste après ce qu'on veut mesurer. Première photo :

{{step:ch19-photo-un}}

Puis l'événement. Nous jouons le rôle d'une application de statistiques un peu insistante, qui pose cent fois la même question sur la table des séjours :

{{step:ch19-charge}}

Deuxième photo, et vérification :

{{step:ch19-photo-deux}}

Deux photos, deux numéros qui se suivent. La plus récente est en tête.

### La soustraction

Reprenons notre compteur de blocs, tel que chaque photo l'a enregistré :

{{step:ch19-difference}}

La fonction `LAG` va chercher la valeur de la ligne précédente. La colonne `COMPTEUR` est le kilométrage, la colonne `PENDANT` est la distance parcourue **entre les deux photos**. (La première ligne n'a pas de précédente, sa case est vide.)

Une lecture d'un bloc en mémoire n'est rien. Plusieurs dizaines de milliers pour quelques secondes, dans un hôtel de huit chambres, c'est une piste.

### Qui a lu tout cela ?

Le nombre dit *combien*. Reste à savoir *qui*. AWR garde aussi, pour chaque période, les ordres SQL les plus gourmands :

{{step:ch19-coupables}}

Prenons les colonnes une par une :

- `SQL_ID` : la plaque d'immatriculation de l'ordre. Treize caractères, calculés d'après son texte. Le même texte donne le même numéro sur toutes les bases du monde ;
- `FOIS` : le nombre d'exécutions pendant la période ;
- `BLOCS` : le nombre de blocs consultés pendant la période.

Notre coupable a bien été appelé cent fois. Vous remarquerez que son texte est en majuscules : l'ordre vient d'un bloc PL/SQL, et PL/SQL réécrit ses ordres avant de les envoyer.

::: question
Pourquoi le nom des colonnes finit-il par `_DELTA` ?
:::

Parce qu'Oracle a déjà fait la soustraction pour nous. Il existe aussi des colonnes en `_TOTAL`, qui sont le kilométrage.

### Et tout de suite, maintenant ?

AWR regarde le passé. Pour ce qui se passe en ce moment, la vue `V$SQL` montre les ordres encore présents en mémoire. Elle ne demande aucune option payante. Cherchons notre plaque :

{{step:ch19-vsql}}

Le chiffre qui compte est `PAR_FOIS` : des centaines de blocs à chaque appel, pour rendre **une seule** ligne. Faites la division dans votre tête, comme un médecin qui prend le pouls : beaucoup de travail pour peu de résultat, c'est un ordre à examiner. Et pour l'examiner, vous savez faire : le plan d'exécution, chapitre 17.

::: remember
Deux profils sont suspects. L'ordre **lourd**, qui lit énormément à chaque fois. Et l'ordre **bavard**, tout petit mais lancé des milliers de fois. Le premier se voit de loin. Le second passe souvent inaperçu, et c'est lui qui coûte le plus cher. Triez toujours par le total, puis regardez la moyenne.
:::

### Le rapport complet

Sur une vraie base, on ne fait pas ces soustractions à la main. Un script livré avec Oracle les fait toutes et les met en page :

```
SQL> @?/rdbms/admin/awrrpt.sql
```

(Le `?` est un raccourci de SQL\*Plus pour `$ORACLE_HOME`.) Il demande le format, `html` ou `text`, le numéro de la première photo, celui de la seconde, puis un nom de fichier. Comptez une quarantaine de pages.

::: info
Notre laboratoire ne produit pas ce fichier : il range les photos et leurs chiffres, pas la mise en page. Gardez cette section pour le jour où vous serez devant un vrai serveur.
:::

Personne ne lit quarante pages. On regarde trois endroits, dans cet ordre :

| Rubrique | La question qu'on lui pose |
|----------|----------------------------|
| `Elapsed` et `DB Time`, tout en haut | la base était-elle vraiment chargée ? |
| `Top 10 Foreground Events by Total Wait Time` | qu'attendait-elle ? |
| `SQL ordered by Gets` et `SQL ordered by Elapsed Time` | à cause de quels ordres ? |

Le **DB Time** est le temps total passé par la base à travailler pour les utilisateurs, toutes sessions additionnées. Exemple : la période dure 60 minutes. Avec 6 minutes de DB Time, la base s'est tourné les pouces, et la lenteur vient d'ailleurs : du réseau, ou de l'application. Avec 300 minutes, il y avait en moyenne cinq sessions en plein effort en permanence. Là, on continue la lecture.

Dans les événements, `DB CPU` en tête signifie que la base calcule. `db file sequential read` signifie qu'elle attend le disque, bloc par bloc, le plus souvent à travers un index. `enq: TX - row lock contention`, vous l'avez déjà rencontré : quelqu'un a laissé sa clé dans la serrure (chapitre 13).

### Garder plus longtemps

Huit jours, c'est court. Impossible de comparer avec le mois dernier. Les deux durées se règlent, **en minutes** :

{{step:ch19-garder}}

`43200` minutes font trente jours, avec une photo toutes les demi-heures.

::: warning
Tout cela se range dans `SYSAUX`, le tablespace du chapitre 9. Quatre fois plus de jours et deux fois plus de photos, c'est environ huit fois plus de place. Surveillez-le pendant les premières semaines.
:::

### À vous de jouer

La période que nous venons de mesurer nous plaît : disons qu'elle représente une journée normale. Demandez à Oracle de la garder **pour toujours**, sous le nom `journee_normale`, même après la date de purge. Le mot à chercher est *baseline*, « ligne de référence ».

#### Correction

{{step:ch19-exo-reference}}

`CREATE_BASELINE` prend le numéro de la première photo, celui de la dernière et un nom. Ces photos-là ne seront plus effacées. Et le jour où quelqu'un dira « c'est plus lent qu'avant », vous aurez enfin un « avant » à lui montrer.

### En résumé

- Les compteurs d'Oracle sont des cumuls depuis le démarrage. Seule la **différence** entre deux relevés a un sens.
- AWR prend une photo par heure et la garde huit jours ; `MODIFY_SNAPSHOT_SETTINGS` change les deux.
- `CREATE_SNAPSHOT` encadre un moment précis.
- AWR est soumis à licence (*Diagnostics Pack*). `V$SQL` et Statspack ne le sont pas.
- Dans un rapport : d'abord le DB Time, puis les attentes, puis les ordres SQL.

| Vous cherchez… | Regardez… |
|----------------|-----------|
| les photos disponibles | `DBA_HIST_SNAPSHOT` |
| les réglages d'AWR | `DBA_HIST_WR_CONTROL` |
| les ordres gourmands d'une période | `DBA_HIST_SQLSTAT`, `DBA_HIST_SQLTEXT` |
| les ordres encore en mémoire | `V$SQL` |
| un compteur, maintenant | `V$SYSSTAT` |
