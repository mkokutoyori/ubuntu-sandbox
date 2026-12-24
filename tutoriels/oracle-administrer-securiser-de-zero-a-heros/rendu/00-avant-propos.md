# Avant-propos {.frontmatter}

Lundi matin, premier jour. On vous fait visiter les bureaux, on vous montre la machine à café, puis on vous conduit devant une porte sans fenêtre. Derrière, un serveur ronronne. « C'est la base Oracle, vous dit-on. Toute l'activité est dedans. Celui qui s'en occupait est parti. Voilà le mot de passe. Bon courage ! »

Il y a deux façons de vivre la suite.

La première, c'est de ne toucher à rien, de croiser les doigts, et de découvrir un matin que le disque est plein, que la moitié du personnel peut lire les salaires, et que l'ancien stagiaire a toujours les pleins pouvoirs sur la base.

La seconde, c'est de vous asseoir devant ce serveur et de savoir **quoi regarder, dans quel ordre, et quoi faire**. De comprendre ce que la machine vous répond. De repérer ce qui va casser avant que ça casse. Et de pouvoir dire à votre direction, sans rougir : « Nos données sont en ordre, et elles sont protégées. »

**Ce cours a un seul objectif : vous amener à cette seconde façon.**

### À qui s'adresse ce cours ?

À vous, si une base Oracle vient de vous tomber dans les bras, ou si cela pourrait arriver. Étudiant, développeur à qui l'on a confié « la base », administrateur système, curieux : peu importe. Comme son nom l'indique, ce cours part de **zéro**.

Voici ce que je suppose que vous savez déjà :

- ce qu'est une table, une ligne, une colonne, et à quoi ressemble une requête `SELECT` toute simple ;
- vous déplacer dans un terminal Linux : `cd`, `ls`, `cat`, ce genre de choses.

Et c'est tout. Vous n'avez jamais vu une base Oracle de près ? Parfait, c'est exactement pour vous que j'écris.

::: question
Administrer *et* sécuriser ? Ce ne sont pas deux métiers différents ?
:::

Dans les très grandes entreprises, si. Partout ailleurs, c'est la même personne qui fait les deux, et c'est tant mieux, car les deux sujets n'en font qu'un. On ne peut pas protéger ce qu'on ne comprend pas : comment surveiller les connexions si l'on ignore ce qu'est une session ? Et on ne peut pas administrer sérieusement une base ouverte à tous les vents. Nous apprendrons donc d'abord à **tenir** la base, puis à la **verrouiller**.

### Ce que vous saurez faire à la fin

- démarrer, arrêter, régler et surveiller une base Oracle ;
- gérer la place, les connexions, les blocages, les tâches automatiques et les lenteurs ;
- créer des comptes qui ont exactement les droits qu'il leur faut, et pas un de plus ;
- masquer, filtrer et chiffrer les données sensibles ;
- fermer les portes du réseau ;
- savoir qui a fait quoi, quand, et en garder la preuve ;
- mener l'enquête le jour où quelque chose s'est mal passé.

::: info
Il manque un sujet dans cette liste : la sauvegarde. Ce n'est pas un oubli ! C'est un si gros morceau qu'il a son propre cours, *RMAN, de zéro à héros*, dans la même collection. Les deux se lisent dans l'ordre que vous voulez.
:::

### Un laboratoire dans votre navigateur

On n'apprend pas à administrer une base en lisant. On apprend en tapant, en se trompant, et en réparant. Encore faut-il avoir une base sur laquelle on a le droit de se tromper !

Tout ce cours se pratique dans **Ubuntu Sandbox**, un simulateur de réseau et de machines qui fonctionne entièrement dans votre navigateur. Vous y trouverez des serveurs Linux reliés par un réseau simulé et, sur l'un d'eux, une base Oracle 19c. Vous pourrez y supprimer des comptes, saturer des disques et jouer les pirates sans aucun scrupule : un clic, et le laboratoire repart de zéro.

Toutes les commandes de ce cours ont été tapées dans ce laboratoire, et **toutes les sorties que vous lirez ont été produites par le simulateur**, dans l'ordre où vous allez les taper. Si vous suivez pas à pas, vous devez obtenir la même chose, aux dates, heures et numéros près.

::: info
Le simulateur reproduit le comportement d'Oracle 19c aussi fidèlement que possible : mêmes commandes, mêmes messages, mêmes erreurs. Mais un simulateur reste un simulateur. Quand un détail diffère de ce que vous verriez sur un vrai serveur, je vous le signalerai.
:::

### Comment lire ce cours

Le cours est découpé en sept parties, qu'il vaut mieux lire dans l'ordre :

1. **Faire connaissance.** Ce qu'est une base Oracle, comment lui parler, comment la démarrer et l'arrêter.
2. **Administrer au quotidien.** Les paramètres, la place, les connexions, les blocages, les tâches automatiques.
3. **Veiller à la santé de la base.** Les index, les statistiques, la mesure des performances, les exports.
4. **Qui a le droit de quoi ?** Les comptes, les mots de passe, les privilèges, les rôles.
5. **Protéger les données elles-mêmes.** Filtrer les lignes, masquer les colonnes, chiffrer les fichiers.
6. **Fermer les portes du réseau.** Le listener, le chiffrement des échanges, le système autour de la base.
7. **Surveiller et réagir.** L'audit, les correctifs, et une enquête pour finir.

Chaque chapitre se termine par un petit résumé, et chaque partie par un **TP** : un exercice plus long, que je vous encourage vivement à faire *avant* de lire la correction.

Tout au long du cours, vous croiserez ces encadrés :

::: info
Une information complémentaire, un détail intéressant, une précision.
:::

::: warning
Attention, piège ! Lisez bien ces encadrés : ils vous éviteront des nuits blanches.
:::

::: question
Une question que vous êtes sans doute en train de vous poser.
:::

::: error
Un message d'erreur que vous risquez de rencontrer, et ce qu'il veut dire.
:::

::: remember
Une chose à retenir absolument. Si vous ne deviez garder qu'une phrase du chapitre, ce serait celle-là.
:::

Les commandes sont présentées dans des cadres comme celui-ci, avec l'**invite**, c'est-à-dire le début de ligne que le terminal affiche avant ce que vous tapez :

```console
oracle@srv-ora:~$ hostname
srv-ora
```

L'invite vous dit **où** taper la commande :

| Invite | Où êtes-vous ? |
|--------|----------------|
| `root@srv-ora:~#` | dans le terminal de `srv-ora`, en tant qu'administrateur de la machine (`root`) |
| `oracle@srv-ora:~$` | dans le terminal de `srv-ora`, en tant qu'utilisateur `oracle` |
| `user@pc-admin:~$` | dans le terminal de votre poste de travail, `pc-admin` |
| `SQL>` | dans SQL*Plus, l'outil qui sert à parler à la base |

Vous ne tapez évidemment que ce qui suit l'invite ; le reste, c'est ce que la machine vous répond.

### Le fil rouge : l'Hôtel des Trois Sapins

Pour ne pas travailler sur des tables `TEST1` et `TEST2`, nous allons nous occuper d'un petit hôtel de montagne, **l'Hôtel des Trois Sapins**. Huit chambres, une cuisine réputée pour sa tarte aux myrtilles, et une base Oracle qui contient tout : les chambres, les clients et leur numéro de carte bancaire, les réservations, les factures, les employés et leur salaire.

Vous y croiserez :

- **Odile Sapin**, la directrice, qui vous a embauché et qui veut dormir tranquille ;
- **Karim**, à la réception, qui enregistre les arrivées ;
- **Lucie**, à la comptabilité, qui suit les factures et les salaires ;
- **Tom**, le stagiaire de l'été dernier. Il est parti en août. Son compte, lui, est toujours là.

Votre mission, dans les mots d'Odile : « Je veux une base qui marche, et je veux que chacun ne voie que ce qui le regarde. »

Au travail !
