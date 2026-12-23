# Partie 1 : Comprendre avant de protéger {.part}

::: part-intro
On ne protège bien que ce que l'on comprend. Dans cette première partie, nous allons découvrir ce que veut dire « sécuriser » un serveur et ce qui le menace vraiment, installer notre laboratoire, apprendre à survivre dans un terminal Linux, puis dresser un premier état des lieux de notre serveur, exactement comme le ferait un attaquant. Vous allez voir : le tableau n'est pas joli.
:::

## Pourquoi sécuriser un serveur ?

Imaginez que vous venez d'emménager dans une maison. Avant même de déballer les cartons, vous faites le tour : la porte d'entrée ferme-t-elle à clé ? Et la porte du garage ? Cette fenêtre du sous-sol, qui ne ferme plus depuis des années ? Qui possède un double des clés ? L'ancien propriétaire en a-t-il laissé un sous le paillasson ?

Sécuriser un serveur, c'est exactement la même démarche. Un serveur est une maison qui a beaucoup de portes et de fenêtres, que des inconnus essaient d'ouvrir **jour et nuit**, et dont l'ancien propriétaire a souvent laissé des doubles des clés un peu partout.

Dans ce premier chapitre, pas de configuration compliquée : nous allons comprendre ce que veut dire « être en sécurité », qui sont ces fameux inconnus, ce qu'ils cherchent, et quelle stratégie nous allons suivre tout au long du cours pour les en empêcher. Et pour finir, je vous montrerai à quel point il est facile, aujourd'hui, d'entrer dans le serveur de la clinique.

### C'est quoi, être « en sécurité » ?

On entend souvent dire qu'une machine est « sécurisée » ou « pas sécurisée », comme s'il s'agissait d'un interrupteur. En réalité, la sécurité informatique repose sur trois piliers, que les spécialistes désignent par trois lettres : **C**, **I** et **D**.

#### La confidentialité

Une information **confidentielle** n'est lue que par ceux qui ont le droit de la lire. Le dossier médical de Moka, le chat de Mme Bernard, doit pouvoir être consulté par le vétérinaire qui le soigne, mais pas par le premier venu sur Internet, ni même par le stagiaire de l'été dernier.

Quand des pirates récupèrent un fichier de clients et le revendent, c'est la confidentialité qui est atteinte.

#### L'intégrité

Une information **intègre** n'a pas été modifiée par quelqu'un qui n'en avait pas le droit. Imaginez qu'un petit plaisantin modifie le dossier de Pirouette, le chien de M. Lambert, pour remplacer « allergique à la pénicilline » par « aucune allergie »… Personne n'a rien volé, mais les conséquences pourraient être dramatiques.

L'intégrité concerne aussi le système lui-même : un programme remplacé par une version piégée, une règle de pare-feu supprimée en douce, un utilisateur ajouté discrètement à la liste des administrateurs.

#### La disponibilité

Une information **disponible** est accessible quand on en a besoin. Le meilleur coffre-fort du monde ne sert à rien si on ne peut plus l'ouvrir. Si le serveur de la clinique tombe en panne un lundi matin, les vétérinaires ne peuvent plus consulter les dossiers, et les propriétaires ne peuvent plus prendre rendez-vous : c'est la disponibilité qui est atteinte.

Un rançongiciel (un programme qui chiffre tous vos fichiers et réclame une rançon pour les déchiffrer) s'attaque précisément à la disponibilité. Mais une simple panne de disque dur sans sauvegarde aussi !

::: remember
La sécurité, c'est garantir trois choses : la **confidentialité** (seuls ceux qui en ont le droit lisent), l'**intégrité** (seuls ceux qui en ont le droit modifient) et la **disponibilité** (ceux qui en ont le droit peuvent accéder quand ils en ont besoin). On parle de la triade **CID** (en anglais, *CIA*, pour *Confidentiality, Integrity, Availability*, rien à voir avec les services secrets).
:::

On ajoute souvent un quatrième pilier, la **traçabilité** : savoir après coup **qui** a fait **quoi**, et **quand**. Sans traces, impossible de comprendre une attaque, de prouver qu'elle a eu lieu, ni même de savoir si elle est terminée. Nous y consacrerons toute la dernière partie du cours.

::: question
Mais il suffit de tout bloquer, non ? Comme ça, personne n'entre !
:::

Excellente remarque… et excellent piège. Un serveur débranché, enfermé dans un coffre et coulé dans du béton est parfaitement confidentiel et parfaitement intègre. Il est aussi parfaitement inutile, puisque plus personne ne peut s'en servir : vous venez de sacrifier la disponibilité.

Toute la difficulté de la sécurité est là : **trouver l'équilibre** entre protéger et laisser travailler. Les vétérinaires doivent pouvoir consulter les dossiers depuis leur cabinet, les propriétaires doivent pouvoir prendre rendez-vous depuis chez eux, et vous devez pouvoir administrer le serveur. Notre travail consiste à ouvrir **exactement** ce qui est nécessaire, à **exactement** ceux qui en ont besoin, et rien de plus.

### Qui en veut à la clinique ?

Quand on demande au docteur Roussel si elle craint les pirates, elle hausse les épaules : « Qui irait s'intéresser à une petite clinique vétérinaire ? On n'a pas de secrets d'État, nous. »

C'est l'erreur la plus répandue en sécurité informatique. Elle repose sur une image fausse du pirate : un génie solitaire qui choisit soigneusement sa cible et passe des nuits à percer ses défenses. Ce pirate-là existe, mais il est rare, et il ne s'intéresse effectivement pas à la clinique des Tilleuls. Les vrais dangers sont ailleurs.

#### Les robots

La très grande majorité des attaques ne sont pas menées par des humains, mais par des **programmes automatiques**. Ces robots passent leurs journées à frapper à toutes les portes d'Internet, une par une, sans choisir : ils essaient toutes les adresses, l'une après l'autre, et sur chacune ils testent les portes les plus courantes avec les mots de passe les plus courants. `admin`/`admin`, `root`/`123456`, `root`/`password`…

Un serveur fraîchement branché sur Internet reçoit ses premières tentatives de connexion en **quelques minutes**, et en subit ensuite des milliers par jour. Ce n'est pas une exagération : nous le constaterons nous-mêmes en lisant les journaux du serveur dans la dernière partie.

Ces robots se moquent de savoir que vous êtes une clinique vétérinaire. Ce qu'ils veulent, c'est **une machine** : pour y installer un programme qui mine de la cryptomonnaie, pour s'en servir comme relais pour attaquer d'autres machines, pour y héberger des pages frauduleuses, ou tout simplement pour revendre l'accès à quelqu'un d'autre. Et s'ils tombent au passage sur 3 000 dossiers de patients avec les numéros de téléphone de leurs propriétaires, c'est un bonus.

#### Les opportunistes

Un cran au-dessus, on trouve des humains, mais qui ne choisissent pas davantage leur cible. Ils achètent ou récupèrent des listes de machines vulnérables (souvent trouvées par les robots), puis exploitent celles qui leur semblent rentables. Le rançongiciel est leur arme favorite : chiffrer les fichiers d'une PME et réclamer quelques milliers d'euros pour les rendre, c'est malheureusement très lucratif.

#### Ceux de l'intérieur

Enfin, et on l'oublie souvent, une bonne partie des incidents viennent de **l'intérieur** : un ancien employé dont le compte n'a jamais été supprimé, un stagiaire un peu trop curieux, un collègue qui a noté son mot de passe sur un post-it… ou vous-même, un vendredi soir, qui tapez une commande de trop sur le mauvais serveur.

Pas besoin d'être malveillant pour causer une catastrophe. La sécurité, c'est aussi se protéger contre les **erreurs**, à commencer par les siennes.

::: info
Il existe un mot pour désigner l'ensemble des moyens par lesquels un attaquant peut tenter d'entrer : la **surface d'attaque**. Chaque service qui écoute sur le réseau, chaque compte utilisateur, chaque programme installé, chaque fichier lisible par tous agrandit cette surface. Une grande partie de notre travail consistera à la **réduire**.
:::

### La stratégie du château fort

Vous avez déjà visité un château fort ? Les bâtisseurs du Moyen Âge avaient parfaitement compris un principe que nous allons appliquer tout au long de ce cours. Un château ne repose jamais sur **une seule** défense : il y a des douves, puis un pont-levis, puis une première muraille, puis une seconde, puis le donjon. Et dans le donjon, le trésor est encore enfermé dans une salle dont seul le seigneur possède la clé.

Pourquoi tant de couches ? Parce que chacune finit par céder un jour. Les douves gèlent en hiver, une échelle passe la première muraille, un garde s'endort. Mais l'assaillant qui a franchi une défense tombe aussitôt sur la suivante, et pendant ce temps, on a eu le temps de le voir venir.

En sécurité informatique, on appelle cela la **défense en profondeur**. Voici les couches que nous allons empiler autour du serveur de la clinique, partie après partie :

| Couche | Le château | Le serveur de la clinique | Partie |
|--------|------------|----------------------------|--------|
| 1 | les douves | le pare-feu du routeur Cisco, qui filtre ce qui vient d'Internet | 4 |
| 2 | la muraille | le pare-feu du serveur lui-même | 4 |
| 3 | le pont-levis gardé | SSH, la seule porte d'entrée, avec des clés au lieu des mots de passe | 3 |
| 4 | les gardes | les comptes, les mots de passe, `sudo` | 2 |
| 5 | les salles fermées à clé | les droits sur les fichiers | 2 |
| 6 | les murs sans brèche | les services inutiles éteints, les mises à jour, le noyau réglé | 5 |
| 7 | les messages codés | le chiffrement des échanges | 6 |
| 8 | les sentinelles et le registre | les journaux, l'audit, les sauvegardes | 7 |

::: remember
Aucune protection n'est infaillible. On ne compte donc jamais sur une seule : on les **empile**, pour que la chute de l'une soit rattrapée par la suivante. C'est la **défense en profondeur**.
:::

### Le principe du moindre privilège

Un dernier principe, avant de passer à la pratique. Il est si important qu'il reviendra dans presque tous les chapitres, sous des formes différentes.

À la clinique, la secrétaire de l'accueil a besoin de consulter le planning des rendez-vous. Elle n'a pas besoin de modifier les ordonnances, ni de supprimer des comptes sur le serveur. L'assistant vétérinaire a besoin de lire les dossiers des patients, pas d'installer des logiciels. Et le serveur web, qui affiche le site de la clinique, a besoin de lire les pages du site, certainement pas le fichier des mots de passe.

C'est le **principe du moindre privilège** : chaque personne, chaque programme, chaque machine ne doit disposer que des droits **strictement nécessaires** à son travail. Pas un de plus.

::: question
Mais si je fais confiance à mes collègues ? Ce n'est pas un peu vexant pour eux ?
:::

Ce n'est pas une question de confiance ! Si le compte de l'assistant ne peut pas supprimer de fichiers système, alors un pirate qui a volé le mot de passe de l'assistant ne le pourra pas non plus. Et si l'assistant lui-même se trompe de commande un jour de fatigue, les dégâts resteront limités. Le moindre privilège protège d'abord… ceux à qui on l'applique.

### La sécurité est un processus

Une dernière idée, et après je vous laisse enfin toucher au clavier. Bruce Schneier, l'un des cryptographes les plus connus au monde, a résumé la chose en une phrase : « La sécurité n'est pas un produit, c'est un processus. »

Autrement dit, il n'existe pas de logiciel miracle que l'on installe une fois pour toutes et qui rend le serveur « sécurisé ». De nouvelles failles sont découvertes chaque semaine, de nouveaux employés arrivent et repartent, de nouveaux services sont installés. La sécurité, c'est une habitude : **vérifier, corriger, surveiller, recommencer**. C'est aussi pour cela que ce cours vous apprend à **comprendre** ce que vous faites, plutôt que de vous donner une liste de commandes à recopier : une liste se périme, la compréhension, beaucoup moins.

### Un avant-goût : entrer dans la clinique

Assez de théorie. Je vous ai promis de vous montrer à quel point il est facile, aujourd'hui, d'entrer dans le serveur de la clinique. Ne cherchez pas à comprendre les commandes qui suivent : nous les étudierons en détail dans les prochains chapitres. Contentez-vous d'observer ce que voit un attaquant.

Nous sommes sur `PC-PIRATE`, une machine branchée « sur Internet », de l'autre côté du routeur de la clinique. Première étape de toute attaque : la **reconnaissance**. On demande à un outil nommé `nmap` de frapper à toutes les portes courantes du serveur de la clinique et de nous dire lesquelles sont ouvertes :

```console
root@pc-pirate:~# nmap 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-22 22:45 UTC
Nmap scan report for 192.168.20.10
Host is up (0.000024s latency).
Not shown: 997 closed tcp ports (reset)
PORT   STATE SERVICE
21/tcp open  ftp
22/tcp open  ssh
80/tcp open  http

Nmap done: 1 IP address (1 host up) scanned in 0.05 seconds
```

En une fraction de seconde, nous savons que le serveur ouvre trois portes au monde entier : la porte `21` (FTP, un vieux service de transfert de fichiers), la porte `22` (SSH, pour l'administrer à distance) et la porte `80` (HTTP, son site web). Chacune est une invitation.

Deuxième étape : essayer d'entrer par la porte `22`, avec le compte de l'administrateur, `root`, et un mot de passe au hasard. Au hasard ? Pas tout à fait : les robots commencent toujours par le nom de la machine, de l'entreprise ou de la ville. Essayons `tilleuls`. On demande, au passage, d'afficher les trois premières lignes du fichier des patients :

```console
root@pc-pirate:~# sshpass -p tilleuls ssh -o StrictHostKeyChecking=no -t root@192.168.20.10 "hostname; head -n 3 /srv/dossiers/patients.csv"
srv-tilleuls
id;animal;espece;proprietaire;telephone;dernier_soin
1;Moka;chat;Louise Bernard;06 12 34 56 78;vaccin rage
2;Pirouette;chien;Hugo Lambert;06 98 76 54 32;detartrage
Connection to 192.168.20.10 closed.
```

Et voilà. Pas de génie, pas d'écran vert, pas de musique inquiétante : **une seule commande**, et l'attaquant lit le nom des animaux, le nom de leurs propriétaires et leurs numéros de téléphone. Il est administrateur de la machine : il peut tout lire, tout modifier, tout effacer.

Un robot aurait trouvé ce mot de passe en quelques minutes. Il ne nous reste plus qu'à fermer toutes ces portes, une par une. C'est l'objet de ce cours.

::: summary
- La sécurité repose sur trois piliers : la **confidentialité**, l'**intégrité** et la **disponibilité** (la triade CID), auxquels on ajoute la **traçabilité**.
- Sécuriser, ce n'est pas tout bloquer : c'est ouvrir exactement ce qui est nécessaire, à exactement ceux qui en ont besoin.
- La plupart des attaques sont menées par des **robots** qui ne choisissent pas leur cible : personne n'est « trop petit pour intéresser les pirates ».
- On empile plusieurs protections indépendantes : c'est la **défense en profondeur**.
- Chacun ne reçoit que les droits strictement nécessaires : c'est le **principe du moindre privilège**.
- La sécurité est un **processus**, pas un produit : vérifier, corriger, surveiller, recommencer.
:::
