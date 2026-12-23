## TP : une journée ordinaire au Refuge

Ordinaire… pour vous, désormais. Voici le dernier TP du cours. Il réunit tout : les sauvegardes, les vues, le Flashback, la base de secours. Trois missions dans la même journée, et je ne vous dirai pas quel outil employer.

Les règles sont celles du chapitre 22 : on lit l'énoncé, on pose le livre, on cherche, et on ne regarde la solution qu'ensuite. Ressortez votre tableau des cinq questions. Et **enregistrez** votre laboratoire avant de commencer.

### Première mission : le bilan de santé

*Difficulté : moyenne. Temps accordé : 20 minutes.*

La mairie veut renouveler la subvention du Refuge, à une condition : que quelqu'un certifie que les données sont bien protégées. Ce quelqu'un, c'est vous.

Pendant que vous cherchiez un stylo, Bernard a voulu « faire un peu de place » dans les réglages. Tapez ceci sans essayer de comprendre :

{{step:ch27-a-coulisses}}

Votre mission : remplir ce certificat, une preuve par ligne, puis corriger ce qui doit l'être.

| | Question | Oui / non | Preuve |
|---|---|---|---|
| 1 | La base est-elle dans le bon rôle, archivée, avec le Flashback ? | | |
| 2 | Les sauvegardes récentes ont-elles réussi ? | | |
| 3 | Aucun fichier perdu, aucun bloc corrompu ? | | |
| 4 | Les sauvegardes sont-elles **restaurables** ? | | |
| 5 | Les réglages de RMAN sont-ils corrects ? | | |
| 6 | Les sauvegardes automatiques sont-elles programmées ? | | |
| 7 | La base de secours est-elle à jour ? | | |

::: info
**Indice.** Trois réponses sur sept sont « non ». Deux sont l'œuvre de Bernard.
:::

#### Une solution

**1.** Tout tient dans une vue :

{{step:ch27-a-roles}}

**2.** Les travaux des quatre dernières heures :

{{step:ch27-a-travaux}}

Que des `COMPLETED`.

**3.** Deux vues, qu'on aime voir vides :

{{step:ch27-a-fichiers}}

**4.** Une sauvegarde réussie n'est pas forcément une sauvegarde lisible (chapitre 13). On les fait relire en entier, sans rien restaurer :

{{step:ch27-a-valider}}

**5.** Les réglages :

{{step:ch27-a-reglages}}

Lisez ligne à ligne. `CONFIGURE CONTROLFILE AUTOBACKUP OFF` ! Sans cette sauvegarde automatique, un incendie nous laisserait des pièces, et aucun moyen simple de les relire. Première trouvaille.

**6.** Le planificateur :

{{step:ch27-a-cron}}

Trois lignes, alors qu'il y en avait quatre. La sauvegarde des journaux, toutes les heures, a disparu. Rien n'aurait signalé son absence : **un travail qui n'est pas lancé n'échoue jamais.** Deuxième trouvaille, et la plus dangereuse. Le RPO était d'une heure, il venait de passer à une journée.

**7.** La base de secours :

{{step:ch27-a-secours}}

Pour celle-ci, Bernard n'y est pour rien. À la fin du chapitre précédent, la primaire a frappé à la porte de `srv-secours` pendant qu'elle redémarrait. Elle a noté l'erreur, et elle n'est pas encore revenue. Elle ignore donc tout de l'état d'en face : `UNKNOWN`.

Trois corrections, donc. Le réglage :

{{step:ch27-a-corriger-rman}}

Le planificateur :

{{step:ch27-a-corriger-cron}}

Et la destination, que l'on réveille :

{{step:ch27-a-corriger-secours}}

Vous pouvez signer.

::: remember
Un contrôle se fait sur des **preuves**, jamais sur des souvenirs. « Je l'avais configuré » n'est pas une preuve.
:::

### Deuxième mission : la table disparue

*Difficulté : élevée. Temps accordé : 30 minutes.*

La matinée passe, un don arrive :

{{step:ch27-b-don}}

Puis Bernard se trompe de fenêtre :

{{step:ch27-b-panne}}

Personne ne s'en aperçoit tout de suite, et le Refuge continue de travailler :

{{step:ch27-b-vie}}

Vingt minutes plus tard, votre téléphone sonne :

— La liste des adoptions ne s'affiche plus. Ah, et la mairie passe dans une heure. Surtout, **ne perdez aucun don** !

**Chronomètre !**

::: info
**Indice 1.** Regardez bien le mot `PURGE`. Quel outil du chapitre 24 vous interdit-il ?

**Indice 2.** Ramener toute la base une demi-heure en arrière rendrait les adoptions, mais effacerait le don de l'Atelier du Pont. Sauf si… ce n'est pas *cette* base que l'on ramène en arrière.
:::

#### Une solution

Le constat, d'abord :

{{step:ch27-b-constat}}

La table n'est plus là, et la corbeille non plus : `PURGE` l'a contournée. Il nous reste trois chemins :

| Le chemin | Son défaut |
|---|---|
| `FLASHBACK DATABASE` sur `srv-ora` | on perd les dons reçus depuis |
| `DUPLICATE … UNTIL TIME` vers un autre serveur (chapitre 25) | ça marche, mais il faut recopier toute la base |
| … | |

Le troisième, le voici. Nous avons une **seconde base**, complète, sur laquelle personne ne travaille, et dont le Flashback est activé : vous l'avez fait vous-même, à la fin du chapitre 26. Rien ne nous interdit de ramener **la base de secours** une demi-heure en arrière !

{{step:ch27-b-reculer}}

Six adoptions. `srv-secours` est arrêtée à un instant où Bernard n'avait encore rien cassé, pendant que `srv-ora` continue sa vie dans le présent.

Il ne reste qu'à rapporter la table d'une base à l'autre. Un **lien de base de données** (*database link*) permet justement de lire une table à distance, en ajoutant `@` et le nom du lien :

{{step:ch27-b-rapporter}}

Six adoptions **et** 3319 dons. Rien n'est perdu.

::: warning
`CREATE TABLE … AS SELECT` recopie les lignes, pas les contraintes. La clé primaire et les deux clés étrangères sont à recréer, d'où les trois `ALTER TABLE`. Oubliez-les, et tout semblera marcher… jusqu'au jour où deux adoptions porteront le même numéro.
:::

La base de secours est restée dans le passé. Il suffit de relancer l'application, et elle rejoue toute seule la demi-heure qui lui manque :

{{step:ch27-b-avancer}}

Depuis `srv-ora`, on vérifie qu'elle a bien rattrapé le présent :

{{step:ch27-b-verifier}}

::: remember
Une base de secours **seule** ne protège pas d'une erreur. Une base de secours **avec le Flashback** devient une machine à remonter le temps, que l'on utilise sans arrêter personne.
:::

### Troisième mission : le grand noir

*Difficulté : élevée. Temps accordé : 15 minutes.*

La mairie est repartie ravie. L'après-midi, Inès lance un gros calcul sur `srv-secours`, et pour être tranquille, elle suspend l'application :

{{step:ch27-c-ines}}

Elle oublie de la relancer. Deux dons arrivent dans la demi-heure :

{{step:ch27-c-dons}}

Et puis il y a un orage. Tapez, sous l'utilisateur `root` :

{{step:ch27-c-panne}}

Le téléphone sonne. Ce n'est pas Bernard, c'est la présidente : « Plus rien ne répond. Combien de temps, et combien de dons perdus ? »

**Chronomètre !** Et répondez à ses **deux** questions, avec une preuve pour la seconde.

::: info
**Indice.** Recevoir un journal et l'appliquer sont deux choses différentes. Laquelle des deux Inès a-t-elle arrêtée ?
:::

#### Une solution

On regarde d'abord dans quel état est `srv-ora` :

{{step:ch27-c-constat}}

L'instance est morte, et ses fichiers de contrôle ont disparu, avec tout le reste. On pourrait restaurer, vous savez le faire. Mais nous avons mieux. Avant de basculer, combien allons-nous perdre ? La base de secours connaît la réponse :

{{step:ch27-c-retard}}

Prenez le temps de lire ces deux lignes, elles ne disent pas la même chose :

- `apply lag` : une demi-heure de journaux n'a pas été **rejouée**. C'est l'oubli d'Inès ;
- `transport lag` : zéro. Tout a été **reçu**.

Ce qui est reçu est sauvé. `FAILOVER` rejoue tous les journaux arrivés avant de prendre le rôle :

{{step:ch27-c-prendre}}

3321 dons, 34 935,50 €. Les deux derniers, l'école et la chorale, sont là. Vous pouvez répondre à la présidente : « deux minutes, et zéro ».

::: warning
Il existe une commande voisine, `ALTER DATABASE ACTIVATE PHYSICAL STANDBY DATABASE`. Elle prend le rôle **sans** rejouer ce qui attend : les deux dons seraient perdus. On la garde pour le cas où `FAILOVER` échoue.
:::

Et le réflexe de toujours, puisque `srv-secours` porte maintenant tout sur ses épaules :

{{step:ch27-c-sauver}}

Il resterait à y recopier vos scripts et votre `crontab`, à réparer `srv-ora`, puis à en faire la nouvelle base de secours. Ses fichiers n'existent plus : pas de Flashback possible cette fois, il faudra un `DUPLICATE … FOR STANDBY`, dans l'autre sens. Vous avez tout ce qu'il faut. Je vous laisse les clés.

### Votre barème

| Mission | Vous avez… | Points |
|---|---|---|
| 1 | trouvé les trois anomalies | 3 |
| 1 | relu les sauvegardes avec `VALIDATE` | 1 |
| 2 | retrouvé les six adoptions | 3 |
| 2 | sans perdre un seul don | 3 |
| 2 | pensé aux contraintes | 2 |
| 3 | basculé sur `srv-secours` | 3 |
| 3 | prouvé la perte **avant** de basculer | 3 |
| 3 | relancé une sauvegarde après coup | 2 |

Moins de 10 : refaites le TP demain, à tête reposée. Entre 10 et 16 : je vous confierais ma base. Plus de 16 : c'est vous qui auriez dû écrire ce livre.

::: summary
- Un bilan se remplit avec des **preuves**, et il cherche aussi ce qui **n'a pas été lancé**.
- Une base de secours avec Flashback permet de retrouver une table effacée **sans arrêter la production**.
- `transport lag` mesure ce que l'on **perdrait**, `apply lag` mesure le temps qu'il faudrait pour **rattraper**.
- **`FAILOVER`** applique tout ce qui a été reçu, **`ACTIVATE`** l'abandonne.
- Après chaque sauvetage : vérifier, puis **sauvegarder**.
:::
