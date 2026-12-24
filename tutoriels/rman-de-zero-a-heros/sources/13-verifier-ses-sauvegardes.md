## Vérifier ses sauvegardes

Le chapitre précédent se terminait sur une règle : on n'efface jamais une sauvegarde avec `rm`, parce que RMAN ne le saurait pas. Mais vous n'êtes pas seul à toucher au serveur de sauvegarde. Un collègue qui range un répertoire, un disque qui vieillit, un script de nettoyage trop zélé, et une sauvegarde que RMAN croit intacte ne l'est plus. Vous ne le découvririez que le jour où vous en auriez besoin, c'est-à-dire le pire jour possible.

Une sauvegarde qu'on n'a jamais vérifiée n'est pas une sauvegarde : c'est un espoir. Ce chapitre vous apprend à remplacer l'espoir par des certitudes, en posant trois questions :

- **la sauvegarde est-elle encore là ?** C'est le rôle de `CROSSCHECK` ;
- **est-elle lisible, bloc par bloc ?** C'est le rôle de `VALIDATE` ;
- **le jour J, que prendrait RMAN, et cela suffirait-il ?** C'est le rôle de `RESTORE … VALIDATE` et de `RESTORE … PREVIEW`.

Pour chacune, nous irons aussi voir ce qu'en disent les vues du dictionnaire : c'est là que vos scripts de surveillance iront chercher la réponse, sans lancer RMAN.

### Le grand rangement

Pendant que vous lisiez le chapitre 12, Bernard, le bénévole qui s'occupe des serveurs du Refuge, a trouvé que le partage des sauvegardes était en désordre. Ces fichiers `c-…` au milieu des autres, ça faisait brouillon. Il les a rangés à part :

{{step:ch13-rangement}}

Plus aucun fichier `c-…` dans le partage. Bernard est content, et RMAN ne s'est aperçu de rien.

::: question
Et alors ? Le fichier est toujours sur le serveur, juste dans un autre répertoire.
:::

Pour vous, oui. Pour RMAN, une pièce de sauvegarde, c'est un **nom de fichier** noté dans le fichier de contrôle. Le jour de la restauration, RMAN ira à cette adresse et nulle part ailleurs ; peu lui importe que le fichier dorme un répertoire plus loin. Et ce fichier-là, c'est justement la sauvegarde automatique du fichier de contrôle et du SPFILE, celle dont on a besoin quand **tout** est perdu (nous la retrouverons dans la partie 3).

### CROSSCHECK : la sauvegarde est-elle encore là ?

`CROSSCHECK` (« vérification croisée ») prend chaque pièce que le fichier de contrôle connaît et va voir si le fichier est toujours à l'endroit noté, avec un en-tête de pièce RMAN valide. Il ne lit pas le reste du fichier : c'est un contrôle rapide, qu'on peut lancer souvent.

{{step:ch13-crosscheck}}

Pour chaque pièce, deux lignes : le verdict, puis le nom de la pièce avec sa clé (`RECID`). Huit pièces sont `AVAILABLE` (disponibles). Une seule est `EXPIRED` (expirée) : celle que Bernard a déplacée. Au passage, comptez les objets : 9, alors que `LIST BACKUP SUMMARY` affichait 8 jeux au chapitre précédent. Le jeu 71 a deux exemplaires depuis le chapitre 10, et chaque exemplaire est vérifié séparément.

Le mot est trompeur. **`EXPIRED` ne veut pas dire « périmée »**, ni « trop vieille » : ça, c'est `OBSOLETE`, le vocabulaire du chapitre 12. `EXPIRED` veut dire « introuvable ». Une sauvegarde d'hier peut être expirée, une sauvegarde d'il y a un an parfaitement disponible.

| Statut | Ce que ça veut dire | Qui le décide |
|---|---|---|
| `AVAILABLE` | le fichier est là où RMAN l'a noté | `CROSSCHECK` |
| `EXPIRED` | le fichier n'y est plus | `CROSSCHECK` |
| `OBSOLETE` | le fichier ne sert plus à la politique de conservation | la politique, lue par `REPORT OBSOLETE` |

RMAN ne restaure jamais à partir d'une pièce expirée : pour lui, elle n'existe plus. On peut d'ailleurs lister les sauvegardes dans cet état :

{{step:ch13-expirees}}

La colonne `S` (*status*) vaut `X` : c'est la lettre d'une sauvegarde expirée, là où une sauvegarde disponible porte `A`.

### Ce que dit le fichier de contrôle

`LIST` lit le fichier de contrôle. Vos scripts de surveillance, eux, passeront plutôt par SQL : la vue **`V$BACKUP_PIECE`** montre une ligne par pièce, avec la même lettre dans sa colonne `STATUS`. Comptons :

{{step:ch13-vue-statuts}}

Trois lettres :

- `A` (*available*) : la pièce est disponible ;
- `X` (*expired*) : `CROSSCHECK` ne l'a pas trouvée ;
- `D` (*deleted*) : la pièce a été supprimée par RMAN.

::: question
Des pièces supprimées ? Mais pourquoi les garder ?
:::

Ce sont les pièces effacées par `DELETE OBSOLETE` au chapitre 12. Les fichiers ont bien disparu du disque, mais leurs lignes restent dans le fichier de contrôle, marquées `D`, jusqu'à ce qu'Oracle ait besoin de la place pour d'autres. C'est utile pour l'historique, mais pensez-y en écrivant vos requêtes : sans filtre sur `STATUS`, vous compteriez des sauvegardes qui n'existent plus. La requête qu'un script de surveillance lancera chaque matin ressemble plutôt à ceci :

{{step:ch13-vue-pieces}}

Les huit pièces disponibles, et la ligne qui doit déclencher une alerte : la pièce 103, en `X`.

### Remettre de l'ordre

Bernard, à qui vous avez expliqué la situation, remet le fichier à sa place :

{{step:ch13-retour}}

Il suffit de relancer la vérification : une pièce expirée que `CROSSCHECK` retrouve redevient disponible.

{{step:ch13-crosscheck-retour}}

{{step:ch13-vue-retour}}

Tout est revenu à `A`. Retenez la leçon : **`CROSSCHECK` ne supprime rien.** Il ne fait que noter ce qu'il voit, et il change d'avis quand le fichier revient. C'est volontaire : un partage NFS démonté pendant la vérification, et toutes les pièces passeraient `EXPIRED` d'un coup ; il serait dommage de les effacer pour si peu.

Quand le fichier est vraiment perdu, en revanche, on fait le ménage dans le fichier de contrôle avec `DELETE EXPIRED`. Elle retire les lignes des pièces expirées (et efface le fichier s'il est réapparu entre-temps). Nous l'utiliserons dans l'exercice de fin de chapitre.

::: warning
`CROSSCHECK` vérifie que la pièce est là et que son en-tête est celui d'une pièce RMAN. Il ne lit pas les blocs qu'elle contient. Une pièce présente mais abîmée à l'intérieur reste `AVAILABLE`. Pour la démasquer, il faut un autre outil.
:::

### VALIDATE : lire chaque bloc

L'autre outil, c'est **`VALIDATE`**. Il lit réellement les fichiers, bloc par bloc, et vérifie chacun : que son en-tête et sa somme de contrôle sont cohérents, qu'il n'a pas été coupé en deux par une écriture interrompue. Il n'écrit rien : c'est une lecture d'inspection.

On peut l'appliquer aux fichiers de la base elle-même. Commençons par un seul tablespace :

{{step:ch13-validate-refuge}}

La première partie ressemble à une sauvegarde : RMAN alloue un canal et nomme les fichiers qu'il lit. La seconde est un rapport, `List of Datafiles`, avec une ligne par fichier :

| Colonne | Ce qu'elle compte |
|---|---|
| `Status` | `OK`, ou `FAILED` si un bloc est corrompu |
| `Marked Corrupt` | les blocs qu'Oracle avait déjà marqués corrompus |
| `Empty Blocks` | les blocs jamais utilisés |
| `Blocks Examined` | tous les blocs du fichier |
| `High SCN` | le plus grand SCN trouvé dans le fichier |

Puis le détail des blocs lus, par type : `Data` pour les blocs de tables, `Index` pour les blocs d'index, `Other` pour le reste (en-tête du fichier, cartes d'espace libre…). Pour chaque type, `Blocks Failing` compte les blocs en erreur, et `Blocks Processed` les blocs lus.

Faites l'addition : les blocs vides, plus les blocs de données, d'index et les autres, donnent exactement `Blocks Examined`. Tout le fichier a été lu, et aucun bloc n'est en erreur.

`VALIDATE DATABASE` fait la même chose pour tous les fichiers de données, puis pour le fichier de contrôle et le SPFILE :

{{step:ch13-validate-base}}

Sept fichiers `OK`, le fichier de contrôle et le SPFILE aussi. Si un bloc avait été trouvé corrompu, `VALIDATE` l'aurait noté dans une vue que tout DBA connaît :

{{step:ch13-corruption}}

**`V$DATABASE_BLOCK_CORRUPTION`** liste les blocs corrompus trouvés par la dernière vérification : le numéro de fichier, le numéro du premier bloc, le nombre de blocs et le type de corruption. Vide, c'est la bonne nouvelle du jour. Pleine, c'est la liste de travail de la réparation bloc par bloc que nous verrons dans la partie 3.

::: info
Deux vues voisines notent les corruptions rencontrées **pendant une sauvegarde** : `V$BACKUP_CORRUPTION` pour les jeux de sauvegarde, `V$COPY_CORRUPTION` pour les copies image. Par défaut, une sauvegarde s'arrête au premier bloc corrompu. On peut l'autoriser à en franchir quelques-uns, avec `SET MAXCORRUPT` dans un bloc `RUN` ; ces deux vues gardent alors la trace de ceux qu'elle a croisés.
:::

`VALIDATE` contrôle les blocs **physiquement** : un bloc illisible, une somme de contrôle fausse. Un bloc peut être physiquement intact et pourtant incohérent, par exemple une ligne d'index qui pointe vers une ligne de table qui n'existe pas. Pour aller jusque-là, on ajoute `CHECK LOGICAL`. Et pour vérifier tout ce qu'une vraie sauvegarde lirait, sans rien écrire, on peut aussi l'écrire comme une sauvegarde :

{{step:ch13-validate-logique}}

`BACKUP VALIDATE` lit tout ce que lirait `BACKUP DATABASE`, mais ne produit aucune pièce : regardez, il n'y a pas de ligne `piece handle=`. C'est la façon habituelle de vérifier une base avant une opération délicate.

### Une sauvegarde abîmée

Vérifier la base, c'est bien. Mais ce qui nous inquiète, c'est la **sauvegarde**. Un disque qui vieillit ne fait pas disparaître les fichiers : il en abîme des morceaux. Simulons cette panne-là sur la pièce du dernier niveau 0. Retrouvons d'abord son nom :

{{step:ch13-piece}}

Le jeu 98 tient en une seule pièce. Sur `srv-sauv`, écrasons un kilo-octet de zéros au milieu de cette pièce, à 100 Ko du début, sans toucher au reste (`conv=notrunc` empêche `dd` de couper le fichier) :

{{step:ch13-abimer}}

Même nom, même taille, même propriétaire : `ls` ne voit aucune différence. Et `CROSSCHECK` ?

{{step:ch13-crosscheck-abime}}

`AVAILABLE`. L'en-tête de la pièce est intact, `CROSSCHECK` est satisfait. C'est exactement le piège annoncé plus haut. `VALIDATE`, lui, accepte aussi un jeu de sauvegarde : il lit alors toutes les pièces du jeu, et contrôle chaque bloc qu'elles contiennent.

{{step:ch13-validate-abime}}

Cette fois, RMAN s'arrête. Lisez la pile d'erreurs **de bas en haut**, comme toujours :

- `ORA-19501` : une erreur de lecture sur le fichier de la pièce ;
- `ORA-19870` : l'erreur pendant la restauration de cette pièce (pour vérifier un jeu, RMAN fait une vraie restauration, simplement sans rien écrire) ;
- `RMAN-03002` : la commande `validate` a échoué.

::: question
Et si je n'avais pas vérifié ? Le jour J, RMAN aurait planté ?
:::

Pas forcément, et c'est encore plus sournois. Quand une pièce est illisible pendant une restauration, RMAN **bascule** (*restore failover*) : il cherche un autre exemplaire de la même pièce (d'où l'intérêt des doubles du chapitre 10), puis une sauvegarde **plus ancienne** des mêmes fichiers. La restauration réussit, mais elle part de plus loin, et il faudra appliquer beaucoup plus de journaux archivés pour revenir à l'instant voulu… à condition de les avoir encore. Si la politique de conservation a déjà effacé les sauvegardes plus anciennes, il n'y a plus rien vers quoi basculer.

Une pièce abîmée ne se répare pas. On la supprime, et on refait la sauvegarde :

{{step:ch13-jeter}}

{{step:ch13-nouveau-dimanche}}

Le fichier 6 est encore sauté par l'optimisation : sa sauvegarde du bilan, dans le jeu 93, est toujours là et intacte.

### Le jour J, à blanc

Reste la question qui compte vraiment : si la base disparaissait maintenant, RMAN saurait-il la remettre debout ? Plutôt que de vérifier les sauvegardes une à une, on peut lui demander de **jouer la restauration à blanc** :

{{step:ch13-restore-validate}}

`RESTORE … VALIDATE` choisit les sauvegardes exactement comme le ferait une vraie restauration, puis les lit entièrement, sans rien écrire. RMAN a pris deux jeux : le bilan pour le fichier 6, le nouveau dimanche pour les autres. Tout se lit. C'est la seule vérification qui réponde vraiment à la question « puis-je restaurer ? » : faites-la régulièrement, et toujours avant de compter sur une sauvegarde.

Et pour savoir **ce que** RMAN prendrait, sans rien lire du tout, il y a `PREVIEW` :

{{step:ch13-preview}}

`PREVIEW` n'ouvre aucun fichier : il consulte le fichier de contrôle et dresse la liste de courses de la restauration. On y voit les deux jeux de sauvegarde. Viendraient ensuite les journaux archivés à rejouer, mais il n'y en a pas : `archived logs generated after SCN … not found in repository`. Rien n'a été archivé depuis la sauvegarde de dimanche ; ce qui a changé depuis se trouve encore dans les journaux en ligne. Les trois dernières lignes parlent de SCN, et nous les comprendrons pleinement dans la partie 3 :

- `Media recovery start SCN` : le SCN à partir duquel il faudra rejouer les journaux. C'est le plus petit SCN de point de reprise parmi les fichiers à récupérer. Le fichier 6 ne compte pas : en lecture seule depuis le chapitre 9, il sera déjà à jour une fois restauré ;
- `recovery will be done up to SCN` : le SCN que la récupération pourra atteindre avec ce qui est disponible ;
- `Recovery must be done beyond SCN … to clear datafile fuzziness` : le SCN qu'il faudra au moins dépasser. Une sauvegarde faite base ouverte n'est pas nette (souvenez-vous du chapitre 8) ; avant ce SCN, les fichiers restaurés seraient encore incohérents.

::: remember
`CROSSCHECK` regarde si la sauvegarde est là. `VALIDATE` la lit. `RESTORE … VALIDATE` lit ce qu'une restauration prendrait. `RESTORE … PREVIEW` dit ce qu'elle prendrait, sans rien lire.
:::

### Exercice

Une mauvaise manipulation a effacé un journal archivé sur `srv-ora`. Voici ce qui s'est passé :

{{step:ch13-ex-effacer}}

La séquence 16 n'est plus sur le disque. À vous :

1. faites constater à RMAN la disparition du journal, puis listez les journaux expirés ;
2. vérifiez ce que dit la vue `V$ARCHIVED_LOG` des séquences 14 à 16 ;
3. retirez le journal perdu du fichier de contrôle ;
4. la séquence 16 est-elle perdue pour de bon ? Que prendrait RMAN pour restaurer la base à partir du bilan 2026 ?

#### Correction

`CROSSCHECK` s'applique aussi aux journaux archivés :

{{step:ch13-ex-crosscheck}}

Le message diffère un peu, `validation failed for archived log`, mais le verdict est le même : le journal passe `EXPIRED`.

{{step:ch13-ex-liste}}

Dans la vue des journaux archivés :

{{step:ch13-ex-vue}}

`V$ARCHIVED_LOG` utilise les mêmes lettres que `V$BACKUP_PIECE` : la séquence 16 est en `X`. Les séquences plus anciennes sont en `D`, avec `DELETED` à `YES` : ce sont celles que nous avons effacées au chapitre 8, chaque fois après les avoir sauvegardées.

Le ménage dans le fichier de contrôle :

{{step:ch13-ex-supprimer}}

Le journal est-il perdu ? Pas du tout : il a été sauvegardé avec le bilan du chapitre 12, dans le jeu 94.

{{step:ch13-ex-sauvegarde}}

Et `PREVIEW` le sait. Demandons-lui ce qu'il prendrait pour repartir du bilan, avec `FROM TAG` :

{{step:ch13-ex-preview}}

Pour la séquence 16, RMAN prendrait maintenant le jeu 94 : il restaurera le journal depuis la sauvegarde, avant de le rejouer. C'est toute la différence entre un fichier perdu et une information perdue : tant qu'une sauvegarde le contient, rien n'est perdu.

::: summary
- **`CROSSCHECK`** vérifie que chaque sauvegarde est à l'endroit noté, avec un en-tête valide. Introuvable, elle passe **`EXPIRED`** (lettre `X`) ; retrouvée, elle redevient **`AVAILABLE`** (`A`). `EXPIRED` veut dire introuvable, pas périmée.
- **`LIST EXPIRED`** liste les sauvegardes expirées, **`DELETE EXPIRED`** retire leurs lignes du fichier de contrôle.
- **`V$BACKUP_PIECE`** et **`V$ARCHIVED_LOG`** montrent le même statut par une lettre : `A` disponible, `X` expiré, `D` supprimé. Filtrez toujours sur `STATUS`.
- **`VALIDATE`** lit les fichiers bloc par bloc, sans rien écrire : `VALIDATE DATABASE`, `VALIDATE TABLESPACE`, `VALIDATE BACKUPSET`. `CHECK LOGICAL` ajoute le contrôle logique, **`BACKUP VALIDATE`** lit tout ce que lirait une sauvegarde.
- Les blocs corrompus trouvés vont dans **`V$DATABASE_BLOCK_CORRUPTION`** ; ceux qu'une sauvegarde a croisés dans **`V$BACKUP_CORRUPTION`** et **`V$COPY_CORRUPTION`**.
- **`RESTORE … VALIDATE`** joue la restauration à blanc ; **`RESTORE … PREVIEW`** dit quelles sauvegardes et quels journaux elle prendrait.
- Une pièce abîmée ne se répare pas : on la supprime, et on refait la sauvegarde.
:::
