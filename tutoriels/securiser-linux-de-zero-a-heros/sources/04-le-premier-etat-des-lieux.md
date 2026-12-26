## TP : le premier état des lieux

Vous savez maintenant vous déplacer dans un système Linux, lire un fichier et y chercher un mot. C'est largement suffisant pour notre première vraie mission : faire l'**état des lieux** du serveur de la clinique.

Quand on reprend une maison, avant de changer les serrures, on fait le tour : combien de portes, combien de fenêtres, qui a les clés, quels appareils restent branchés. Un médecin fait la même chose avant de prescrire : il examine, il note, il établit un diagnostic. **On ne soigne pas ce qu'on n'a pas examiné.** En sécurité, cet examen s'appelle un **audit**, et c'est toujours la première étape.

Ce chapitre est un TP. Je vais d'abord vous donner la liste des questions auxquelles l'audit doit répondre, puis vous laisser chercher. Essayez vraiment de trouver les réponses par vous-même avant de lire la correction : vous avez déjà presque tous les outils, et pour ceux qui vous manquent, je vous donne une piste. Vous ne casserez rien, puisque nous ne faisons que **regarder** : aucune des commandes de ce chapitre ne modifie le serveur.

### Le cahier des charges

Voici les sept questions que pose tout audit de sécurité d'un serveur Linux. Notez vos réponses, dans le fichier `/root/notes.txt` que nous avons commencé au chapitre précédent ou sur une feuille de papier :

1. **Quel système ?** Quelle distribution, quelle version, quel noyau ? *Piste : le fichier `/etc/os-release` et la commande `uname -r`.*
2. **Qui peut se connecter ?** Quels comptes ont un vrai terminal ? Lesquels sont administrateurs ? *Piste : `/etc/passwd`, le groupe `sudo`, et la commande `getent group`.*
3. **Qu'est-ce qui écoute ?** Quels programmes attendent des connexions venant du réseau, et sur quels ports ? *Piste : la commande `ss -tlnp`.*
4. **Qu'est-ce qui tourne ?** Quels services sont démarrés ? *Piste : `systemctl list-units --type=service --state=running`.*
5. **Y a-t-il un pare-feu ?** *Piste : `ufw status` et `iptables -L -n`.*
6. **Comment entre-t-on en SSH ?** Root a-t-il le droit de se connecter ? Avec un mot de passe ? *Piste : la commande `sshd -T` affiche la configuration réellement appliquée par le serveur SSH.*
7. **Des fichiers trop ouverts ?** Des fichiers que tout le monde peut modifier là où ils ne devraient pas l'être ? *Piste : la commande `find`, avec l'option `-perm`.*

Et une huitième, bonus : **que voit l'attaquant ?** *Piste : `nmap`, depuis `PC-PIRATE`, avec l'option `-sV`.*

Allez-y, je vous attends. Et ne trichez pas !

### Correction

Vous avez fini ? Voyons ensemble ce qu'il fallait trouver. Toutes les commandes se tapent sur `SRV-TILLEULS`, sauf la dernière.

#### 1. Quel système ?

Le fichier `/etc/os-release` décrit la distribution installée, et `uname -r` donne la version du **noyau**, le cœur du système :

{{step:ch04-systeme}}

Nous avons affaire à un **Ubuntu 22.04 LTS**, surnommé *Jammy Jellyfish* (les versions d'Ubuntu portent toutes un nom d'animal précédé d'un adjectif de la même lettre, ne me demandez pas pourquoi). Le sigle **LTS** signifie *Long Term Support* : Canonical, l'entreprise qui édite Ubuntu, publie des correctifs de sécurité pour cette version pendant cinq ans, jusqu'en 2027. C'est une bonne nouvelle : notre système est encore suivi.

::: info
Connaître la version exacte du système n'est pas de la curiosité : c'est elle qui vous dira si une faille annoncée dans la presse vous concerne. Une version qui n'est plus maintenue (une Ubuntu 18.04 en 2026, par exemple) ne reçoit plus aucun correctif, et chaque faille découverte y reste ouverte pour toujours.
:::

#### 2. Qui peut se connecter ?

Un compte qui a pour « shell » (pour programme d'accueil) `/bin/bash` peut ouvrir un terminal sur la machine. Les comptes de service, eux, ont `/usr/sbin/nologin`, qui refuse poliment toute connexion. Cherchons donc les comptes qui ont `bash` :

{{step:ch04-comptes}}

Quatre comptes : `root`, Camille, Julien… et `stagiaire`. Un compte de stagiaire « été 2023 », toujours actif plus de trois ans après le départ du stagiaire ! C'est un grand classique : le compte oublié, dont plus personne ne se souvient, dont le mot de passe n'a jamais changé et que personne ne surveille. Pour un attaquant, c'est une aubaine.

Qui est administrateur ? Sous Ubuntu, les membres du groupe `sudo` peuvent exécuter n'importe quelle commande en tant que `root` (nous verrons comment au chapitre 8). La commande `getent group` affiche les membres d'un groupe :

{{step:ch04-sudo}}

Seule Camille est membre du groupe `sudo`. C'est raisonnable : la vétérinaire en chef administre son serveur. Mais retenez qu'un pirate qui devine **son** mot de passe devient, lui aussi, administrateur.

::: question
Et s'il y avait un autre compte avec l'`uid` 0, comme `root` ?
:::

Excellent réflexe ! Je vous ai dit au chapitre précédent que c'est l'`uid` 0, et non le nom `root`, qui donne tous les pouvoirs. Un pirate astucieux qui a pris le contrôle d'une machine crée parfois un deuxième compte à l'`uid` 0, au nom innocent (`sysadmin`, `backup`…), pour pouvoir revenir plus tard. Vérifions. La commande `awk` sait découper chaque ligne de `/etc/passwd` en colonnes séparées par des `:` ; on lui demande d'afficher celles dont la troisième colonne (l'`uid`) vaut 0 :

{{step:ch04-uid0}}

Ouf, `root` est seul. Gardez cette commande sous le coude : c'est l'une des premières à taper quand on soupçonne une intrusion.

#### 3. Qu'est-ce qui écoute ?

Un programme qui attend des connexions venant du réseau « écoute » sur un **port**, un numéro entre 1 et 65 535 qui permet de savoir à quel programme est destiné un paquet. C'est un peu comme le numéro d'appartement sur une adresse postale : l'adresse IP désigne l'immeuble, le port désigne la porte. La commande `ss` (*socket statistics*) les affiche ; les options `-tlnp` lui demandent les ports **T**CP, en **é**coute (*listening*), en **n**uméros plutôt qu'en noms, avec le **p**rogramme qui écoute :

{{step:ch04-ecoute}}

La colonne qui compte, c'est `Local Address:Port`. On y lit :

| Adresse locale | Programme | Ce que c'est | Ouvert à qui ? |
|----------------|-----------|--------------|----------------|
| `127.0.0.53%lo:53` | `systemd-resolve` | le petit résolveur DNS interne de la machine | à la machine elle-même seulement (`127.0.0.53`) |
| `0.0.0.0:80` | `nginx` | le serveur web | à **tout le monde** |
| `*:21` | `vsftpd` | un serveur FTP | à **tout le monde** |
| `0.0.0.0:22` et `[::]:22` | `sshd` | le serveur SSH | à **tout le monde**, en IPv4 et en IPv6 |

Pourquoi `nginx` apparaît-il trois fois sur la même ligne ? Parce qu'un serveur web est une petite équipe. Demandons qui en fait partie :

{{step:ch04-equipe-nginx}}

Un **maître** (`master process`), lancé par `root`, ouvre le port 80 : sous Linux, seul un programme privilégié peut ouvrir un port inférieur à 1024. Puis il embauche des **ouvriers** (`worker process`), un par processeur, qui répondent aux visiteurs. Et les ouvriers tournent sous le compte `www-data`, un compte sans aucun privilège. Un visiteur malveillant qui piégerait un ouvrier ne serait donc pas `root` : il ne pourrait que ce que peut `www-data`. Retenez cette idée, elle reviendra tout au long du livre : **un programme exposé doit tourner avec le moins de droits possible**.

L'adresse `0.0.0.0` signifie « toutes les adresses de la machine », et l'étoile dit la même chose pour l'IPv4 et l'IPv6 à la fois : ces trois services acceptent des connexions venant de n'importe où. Le résolveur DNS, lui, n'écoute que sur une adresse de bouclage, qu'aucune autre machine ne peut joindre : il ne pose aucun problème.

Le serveur web est indispensable (c'est le site de la clinique) et SSH aussi (c'est par là que vous administrez). Mais un serveur **FTP** ? Interrogée, Camille se souvient vaguement que « le laboratoire d'analyses envoyait des fichiers par là, avant ». Avant. Notez-le.

::: warning
FTP est un protocole de 1971, bien antérieur aux préoccupations de sécurité modernes : il transmet les mots de passe **en clair**, sans aucun chiffrement. N'importe qui capable d'observer le réseau peut les lire. Nous le démontrerons dans la partie 5, juste avant de l'éteindre.
:::

#### 4. Qu'est-ce qui tourne ?

Les programmes qui tournent en permanence en arrière-plan s'appellent des **services** (ou des *démons*, en jargon Unix). Sous Ubuntu, c'est **systemd** qui les démarre et les surveille, et la commande `systemctl` qui permet de lui parler :

{{step:ch04-services}}

On retrouve nos trois services réseau (`nginx`, `ssh` et `vsftpd`), plus quelques services système indispensables : `cron` (qui lance des tâches à heure fixe), `rsyslog` et `systemd-journald` (qui tiennent les journaux), `chrony` (qui garde l'horloge à l'heure), etc. Rien d'anormal, à part notre FTP. Nous apprendrons à distinguer l'utile de l'inutile au chapitre 20.

#### 5. Y a-t-il un pare-feu ?

Un **pare-feu** est un filtre qui décide, paquet par paquet, ce qui a le droit d'entrer ou de sortir. Ubuntu en fournit un, simple d'emploi, nommé **UFW**. Et sous UFW, il y a la vraie machinerie du noyau Linux, qu'on interroge avec `iptables` :

{{step:ch04-pare-feu}}

`Status: inactive` : UFW est éteint. Et les trois « chaînes » d'iptables, `INPUT` (ce qui entre), `FORWARD` (ce qui traverse) et `OUTPUT` (ce qui sort), sont vides, avec une politique `ACCEPT` : **tout passe**, dans tous les sens. Le serveur ne filtre absolument rien. Et comme le routeur de la clinique ne filtre rien non plus (nous l'avons vu au chapitre 2), il n'y a, entre Internet et nos trois services, strictement aucune barrière.

#### 6. Comment entre-t-on en SSH ?

La configuration du serveur SSH se trouve dans `/etc/ssh/sshd_config`. Mais ce fichier ne dit pas tout : beaucoup d'options n'y figurent pas et prennent alors leur valeur **par défaut**. Pour connaître la configuration réellement appliquée, on demande au serveur SSH lui-même, avec `sshd -T` (*test*), qui affiche toutes ses options, une par ligne, en minuscules. On filtre avec `grep -E`, qui accepte plusieurs mots séparés par `|` :

{{step:ch04-ssh}}

Les deux réponses sont mauvaises :

- `permitrootlogin yes` : `root` peut se connecter directement en SSH. Quiconque devine son mot de passe obtient d'un coup tous les pouvoirs ;
- `passwordauthentication yes` : on peut se connecter avec un simple **mot de passe**, que les robots peuvent essayer de deviner, des milliers de fois par jour.

Et nous savons déjà, depuis le chapitre 1, que le mot de passe de `root` est `tilleuls`… C'est notre problème le plus grave, et nous lui consacrerons toute la partie 3.

#### 7. Des fichiers trop ouverts ?

La commande `find` cherche des fichiers selon toutes sortes de critères. Avec `-type f`, elle ne garde que les fichiers ordinaires ; avec `-perm -o+w`, ceux que **tout le monde** (*others*) peut **modifier** (*write*). Cherchons dans les dossiers qui comptent, `/srv` (les données), `/etc` (la configuration) et `/home` (les utilisateurs) :

{{step:ch04-fichiers}}

Un seul fichier, mais pas n'importe lequel : le fichier des patients. N'importe quel utilisateur de la machine, le stagiaire compris, peut le modifier ou l'effacer. C'est ce que nous avions déjà repéré au chapitre précédent ; `find` nous confirme au moins qu'il est le seul dans ce cas.

Profitons-en pour chercher une autre catégorie de fichiers sensibles : les programmes **SUID**. Ce sont des programmes qui, quand un utilisateur ordinaire les lance, s'exécutent avec les droits de leur **propriétaire**, souvent `root`. C'est indispensable pour quelques outils (la commande `passwd`, par exemple, doit pouvoir écrire dans `/etc/shadow` pour changer votre mot de passe), mais c'est aussi l'un des moyens favoris des pirates pour passer de simple utilisateur à `root`. L'option `-perm -4000` les trouve ; `2>/dev/null` fait taire les messages d'erreur des dossiers que `find` ne peut pas lire :

{{step:ch04-suid}}

Ce sont les programmes SUID standards d'Ubuntu : `sudo`, `su`, `passwd`, `mount`… Rien d'anormal ici. Notez quand même cette liste quelque part : si un jour un nouveau nom y apparaît, il faudra se demander très sérieusement qui l'a mis là. Nous apprendrons à lire ces droits au chapitre 7.

#### 8. Bonus : ce que voit l'attaquant

Passons sur `PC-PIRATE`. Au chapitre 1, `nmap` nous avait montré les portes ouvertes. Avec l'option `-sV` (*service version*), il va plus loin : il se connecte à chaque porte et lit ce que le service répond, pour deviner **quel logiciel**, dans **quelle version**, se cache derrière :

{{step:ch04-nmap-version}}

En quelques millisecondes, l'attaquant connaît le nom et la version exacte de chacun de nos trois logiciels, et même le système d'exploitation (`Ubuntu`, `Linux`). Il n'a plus qu'à chercher, dans les bases publiques de vulnérabilités, si l'une de ces versions a une faille connue. C'est pourquoi les mises à jour (chapitre 21) sont si importantes : la version d'un logiciel, tout le monde peut la lire.

### Le bilan

Récapitulons nos trouvailles. C'est notre feuille de route pour la suite du cours :

| Problème | Gravité | Chapitre où on le corrige |
|----------|---------|---------------------------|
| `root` peut se connecter en SSH, avec le mot de passe `tilleuls` | critique | 6 et 12 |
| connexion SSH par simple mot de passe, sans limite d'essais | élevée | 11, 12 et 13 |
| aucun pare-feu, ni sur le serveur ni sur le routeur | élevée | 15 à 19 |
| le fichier des patients est modifiable par tous | élevée | 7 |
| un compte de stagiaire oublié, avec un mot de passe faible | élevée | 9 |
| un serveur FTP inutile, qui transmet les mots de passe en clair | moyenne | 20 |
| le site web n'est pas chiffré (HTTP au lieu de HTTPS) | moyenne | 25 |
| les versions des logiciels sont visibles de tous | faible | 21 |

::: remember
Un audit se fait **avant** de toucher à quoi que ce soit, et il se **note**. Sans liste écrite, on corrige au petit bonheur, on oublie la moitié des problèmes, et on est incapable de prouver, après coup, ce qui a été fait.
:::

Huit problèmes, dont un critique. Le serveur de la clinique est une passoire, mais une passoire **diagnostiquée** : nous savons exactement par où commencer. Dans la partie suivante, nous allons nous occuper des comptes et des droits, en commençant par comprendre ce qu'est vraiment un utilisateur sous Linux.

::: summary
- Un audit de sécurité commence toujours par **regarder**, sans rien modifier, et par **noter** ce qu'on trouve.
- `/etc/os-release` et `uname -r` donnent la version du système, qui dit si les correctifs sont encore publiés (LTS : cinq ans).
- Les comptes dont le shell est `/bin/bash` peuvent se connecter ; on vérifie qu'aucun autre compte que `root` n'a l'`uid` 0 avec `awk -F: '$3 == 0'`.
- `ss -tlnp` liste les ports en écoute ; `0.0.0.0` veut dire « ouvert à tout le monde ».
- `systemctl list-units --type=service --state=running` liste les services démarrés ; `ufw status` et `iptables -L -n` montrent le pare-feu.
- `sshd -T` donne la configuration SSH réellement appliquée, valeurs par défaut comprises.
- `find -perm -o+w` trouve les fichiers modifiables par tous, `find -perm -4000` les programmes SUID.
- `nmap -sV` montre à l'attaquant le nom et la version de chaque logiciel exposé.
:::
