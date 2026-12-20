# Partie 2 : Les comptes et les droits {.part}

::: part-intro
Un serveur, c'est d'abord une affaire de personnes : qui a le droit d'entrer, avec quelle clé, et pour aller où. Dans cette partie, nous allons découvrir ce qu'est vraiment un utilisateur sous Linux, apprendre à gérer les mots de passe, comprendre les droits sur les fichiers (ces fameux `rwx`), et confier à `sudo` les pouvoirs d'administrateur. Nous finirons par un grand ménage dans les comptes de la clinique. Le laboratoire de départ de cette partie est `labs/00-clinique.json`.
:::

## Utilisateurs et groupes

Imaginez un grand immeuble de bureaux. À l'accueil, un registre liste toutes les personnes qui travaillent dans le bâtiment, avec pour chacune un badge numéroté, l'étage de son bureau et le service auquel elle appartient. Le badge ouvre certaines portes et pas d'autres ; le service donne accès à certaines salles communes. Et quelque part dans un coffre, on garde les codes secrets associés à chaque badge.

Un système Linux fonctionne exactement ainsi. Le registre s'appelle `/etc/passwd`, les badges sont des **numéros d'utilisateur**, les services sont des **groupes**, et le coffre s'appelle `/etc/shadow`. Dans ce chapitre, nous allons ouvrir le registre, comprendre chacune de ses colonnes, puis apprendre à ajouter, modifier, verrouiller et supprimer des comptes. Rien de très compliqué, mais c'est la base de tout le reste : impossible de parler de droits sans savoir **à qui** on les donne.

Toutes les commandes de ce chapitre se tapent sur `SRV-TILLEULS`, en `root`.

### Le registre des comptes : /etc/passwd

Chaque compte de la machine occupe une ligne du fichier `/etc/passwd`. Regardons les premières :

```console
root@srv-tilleuls:~# head -n 5 /etc/passwd
root:x:0:0:root:/root:/bin/bash
daemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin
bin:x:2:2:bin:/bin:/usr/sbin/nologin
sys:x:3:3:sys:/dev:/usr/sbin/nologin
sync:x:4:65534:sync:/bin:/bin/sync
```

Chaque ligne est découpée en **sept champs** séparés par des deux-points. Prenons celle de Camille, que nous avons déjà croisée :

```text
camille:x:1000:1001:Camille Roussel:/home/camille:/bin/bash
```

| Champ | Valeur | Signification |
|-------|--------|---------------|
| 1 | `camille` | le **nom** du compte, celui qu'on tape pour se connecter |
| 2 | `x` | autrefois le mot de passe ; aujourd'hui un `x` qui dit « allez voir dans `/etc/shadow` » |
| 3 | `1000` | l'**UID** (*user identifier*), le numéro du compte |
| 4 | `1001` | le **GID** (*group identifier*), le numéro de son groupe **principal** |
| 5 | `Camille Roussel` | un commentaire libre, souvent le nom complet (on l'appelle le champ GECOS, pour des raisons historiques sans intérêt) |
| 6 | `/home/camille` | son dossier personnel |
| 7 | `/bin/bash` | son **shell**, le programme lancé quand il se connecte |

::: question
Le fichier s'appelle `passwd` mais il ne contient pas de mot de passe ? Et tout le monde peut le lire ?
:::

Bien vu sur les deux points. Dans les premiers Unix, ce fichier contenait vraiment les mots de passe (chiffrés). Mais il doit être lisible par tous : quand vous tapez `ls -l`, c'est lui que `ls` consulte pour transformer un numéro d'utilisateur en nom. Or des mots de passe chiffrés lisibles par tous, c'est une invitation à les « casser » tranquillement chez soi. On a donc déplacé les mots de passe dans un autre fichier, `/etc/shadow` (« l'ombre »), que seul `root` peut lire, en laissant un `x` à leur place. Le nom `passwd`, lui, est resté, par habitude. Nous ouvrirons `/etc/shadow` au chapitre suivant.

### Les numéros, et seulement les numéros

Le système, lui, ne s'intéresse pas aux noms. En interne, **tout** est numéro : un fichier appartient à l'UID 1000, pas à « camille ». Le nom n'est qu'une étiquette pour les humains, que `/etc/passwd` permet de traduire.

Les UID sont rangés par tranches, sur Ubuntu :

| UID | Qui ? | Exemple |
|-----|-------|---------|
| `0` | l'administrateur, tout-puissant | `root` |
| `1` à `999` | les comptes **système**, utilisés par les services | `daemon`, `bin`, `www-data`, `ftp` |
| `1000` et plus | les comptes des **humains** | `camille`, `julien` |
| `65534` | `nobody`, le compte « personne », qui n'a droit à rien | `nobody` |

Les comptes système existent pour appliquer le **principe du moindre privilège** aux programmes eux-mêmes. Le serveur web, par exemple, ne sert pas les pages en `root` : ses processus de travail utilisent le compte `www-data`, qui ne peut rien faire d'autre. Si un pirate trouve une faille dans le site, il héritera des droits de `www-data`, pas de ceux de `root`. Le serveur FTP a de même son compte `ftp`, créé par le paquet `vsftpd` au moment de son installation (d'où son commentaire, `ftp daemon`, et son numéro, le premier libre au-dessus de 100). Regardez leur shell :

```console
root@srv-tilleuls:~# grep -E '^(ftp|www-data):' /etc/passwd
www-data:x:33:33:www-data:/var/www:/usr/sbin/nologin
ftp:x:101:102:ftp daemon,,,:/srv/ftp:/usr/sbin/nologin
```

`/usr/sbin/nologin` est un faux shell, qui affiche « This account is currently not available. » et s'arrête aussitôt. Personne ne peut ouvrir de session avec ce compte, même en connaissant un mot de passe : c'est exactement ce qu'on veut pour un compte qui ne sert qu'à un programme.

::: remember
Sous Linux, ce sont les **numéros** (UID et GID) qui comptent, pas les noms. Et l'UID 0 donne tous les droits, quel que soit le nom du compte.
:::

### Les groupes

Un **groupe** rassemble plusieurs comptes, pour leur donner des droits en commun. À la clinique, le groupe `veto` réunit tout le personnel soignant : on pourra ainsi donner au groupe entier l'accès aux dossiers des patients, plutôt que de l'accorder personne par personne.

Les groupes sont décrits dans `/etc/group`, avec quatre champs : le nom, un `x` (le mot de passe de groupe, que personne n'utilise), le GID, et la liste des **membres** :

```console
root@srv-tilleuls:~# grep -E '^(sudo|veto|camille|julien):' /etc/group
sudo:x:27:camille
veto:x:1000:camille,julien,stagiaire
camille:x:1001:
julien:x:1002:
```

Remarquez au passage que le groupe `camille` porte le numéro 1001, et non 1000 comme l'UID de Camille : le groupe `veto` a été créé avant elle et occupait déjà le 1000. `useradd` prend alors le premier numéro libre. Rien de grave, mais c'est la preuve qu'UID et GID sont deux compteurs indépendants.

Chaque compte a :

- un groupe **principal**, celui du quatrième champ de `/etc/passwd`. Sous Ubuntu, quand on crée le compte `camille`, on crée en même temps un groupe `camille` dont elle est seule membre : c'est ce groupe qui sera propriétaire des fichiers qu'elle crée ;
- des groupes **secondaires**, ceux où son nom apparaît dans le quatrième champ de `/etc/group`. Camille est ainsi membre de `sudo` et de `veto`.

La commande `id` résume tout cela pour un compte donné, et `groups` se contente de lister ses groupes :

```console
root@srv-tilleuls:~# id julien
uid=1001(julien) gid=1002(julien) groups=1002(julien),1000(veto)
root@srv-tilleuls:~# groups camille
camille : camille sudo veto
```

Julien est membre de son propre groupe `julien` et du groupe `veto`, mais pas de `sudo` : il ne peut pas administrer la machine.

### Créer un compte

Bonne nouvelle : la clinique recrute ! Léa Dubois, une nouvelle assistante vétérinaire, commence lundi. Il lui faut un compte sur le serveur.

La commande de base pour créer un compte s'appelle `useradd`. Elle accepte de nombreuses options ; voici celles dont nous avons besoin :

| Option | Rôle |
|--------|------|
| `-m` | crée le dossier personnel (sans elle, `useradd` ne le crée pas !) |
| `-s /bin/bash` | choisit le shell (par défaut, Ubuntu donne un vieux `/bin/sh` peu pratique) |
| `-c "Léa Dubois"` | remplit le champ commentaire |
| `-G veto` | ajoute le compte à des groupes secondaires, séparés par des virgules |

```console
root@srv-tilleuls:~# useradd -m -s /bin/bash -c "Léa Dubois" -G veto lea
root@srv-tilleuls:~# id lea
uid=1003(lea) gid=1004(lea) groups=1004(lea),1000(veto)
```

`useradd` ne dit rien quand tout se passe bien (c'est la tradition Unix : pas de nouvelles, bonnes nouvelles). Mais `id` nous confirme que le compte existe, avec l'UID libre suivant, son groupe principal `lea` et le groupe `veto`.

Le dossier personnel n'est pas vide : `useradd -m` y a copié les fichiers du **squelette**, le dossier `/etc/skel`, qui contient les réglages de départ de tout nouvel utilisateur :

```console
root@srv-tilleuls:~# ls -la /home/lea
total 20
drwxr-x--- 2 lea  lea  4096 Dec 20 13:18 .
drwxr-xr-x 7 root root 4096 Dec 20 13:18 ..
-rw-r--r-- 1 lea  lea   220 Dec 20 13:18 .bash_logout
-rw-r--r-- 1 lea  lea  3771 Dec 20 13:18 .bashrc
-rw-r--r-- 1 lea  lea   807 Dec 20 13:18 .profile
```

Ce sont des fichiers cachés (leur nom commence par un point) : `.bashrc` et `.profile` règlent le terminal, `.bash_logout` est lu à la déconnexion. Remarquez que le dossier appartient bien à `lea` et à son groupe `lea`, et regardez ses droits : `drwxr-x---`. Nous apprendrons à lire ces lettres au chapitre 7 ; retenez pour l'instant que les autres utilisateurs n'ont **pas** le droit d'entrer dans le dossier de Léa. C'est un réglage de sécurité d'Ubuntu (depuis la version 21.04), fixé par la ligne `HOME_MODE 0750` du fichier `/etc/login.defs`, qui règle le comportement de `useradd`.

::: info
Ubuntu propose aussi la commande `adduser`, plus conviviale : elle pose des questions (nom complet, mot de passe…) et règle tout toute seule. C'est très pratique au quotidien, mais comme elle est interactive, je m'en tiendrai à `useradd` dans les exemples du livre.
:::

### Donner un mot de passe

Pour l'instant, le compte de Léa n'a **aucun** mot de passe valide : il est verrouillé, personne ne peut s'y connecter. La commande classique pour définir un mot de passe est `passwd lea`, qui demande de taper le mot de passe deux fois, sans l'afficher. Comme elle est interactive, je vais utiliser ici sa cousine `chpasswd`, qui lit des lignes `utilisateur:motdepasse` :

```console
root@srv-tilleuls:~# echo 'lea:Bienvenue2024' | chpasswd
root@srv-tilleuls:~# passwd -S lea
lea P 12/20/2026 0 99999 7 -1
```

La commande `passwd -S` (*status*) affiche l'état du mot de passe : `P` (*password*) signifie qu'un mot de passe utilisable est défini ; un compte sans mot de passe afficherait `L` (*locked*, verrouillé) ou `NP` (*no password*).

::: warning
Taper un mot de passe en clair dans une commande, comme je viens de le faire avec `echo`, est une **mauvaise habitude** sur un vrai serveur : la commande reste dans l'historique du shell (souvenez-vous de `history`), et d'autres utilisateurs peuvent l'apercevoir pendant qu'elle s'exécute. Dans la vraie vie, utilisez `passwd`, qui ne montre jamais rien. Nous verrons au prochain chapitre ce qu'est un bon mot de passe ; celui de Léa, provisoire, devra de toute façon être changé à sa première connexion.
:::

### Modifier un compte

Léa doit aussi pouvoir lire les comptes rendus du laboratoire d'analyses, réservés au groupe `labo`. Créons ce groupe avec `groupadd`, puis ajoutons-y Léa avec `usermod` :

```console
root@srv-tilleuls:~# groupadd labo
root@srv-tilleuls:~# usermod -aG labo lea
root@srv-tilleuls:~# id lea
uid=1003(lea) gid=1004(lea) groups=1004(lea),1000(veto),1005(labo)
```

Léa est maintenant membre de `veto` **et** de `labo`.

::: error
L'option `-a` (*append*, « ajouter ») est **indispensable** ! `usermod -G labo lea`, sans le `-a`, ne se contente pas d'ajouter le groupe `labo` : il **remplace** la liste des groupes secondaires de Léa par `labo` tout seul, et elle perd donc le groupe `veto`. Faites cette erreur sur le compte de l'administrateur, et il perd son appartenance au groupe `sudo`… et donc ses pouvoirs. Retenez : `usermod -aG`, toujours.
:::

`usermod` sait modifier tous les champs de `/etc/passwd` : `-c` pour le commentaire, `-s` pour le shell, `-d` pour le dossier personnel, `-l` pour renommer le compte, etc.

### Verrouiller un compte

Un employé part en congé maternité pour six mois ? Un compte est soupçonné d'avoir été piraté ? Inutile de le supprimer : on le **verrouille**. Il y a deux façons complémentaires de le faire, et dans le doute, on fait les deux.

La première, `usermod -L` (*lock*), rend le mot de passe inutilisable, en ajoutant un `!` devant sa version chiffrée dans `/etc/shadow`. La seconde, `chage -E 0`, fait **expirer** le compte à la date « 0 », c'est-à-dire le 1er janvier 1970 : le compte est alors refusé quel que soit le moyen de connexion, y compris les clés SSH que nous verrons dans la partie 3, que le simple verrouillage du mot de passe n'arrête pas.

Exerçons-nous sur le compte de Léa (elle ne commence que lundi, après tout) :

```console
root@srv-tilleuls:~# usermod -L lea
root@srv-tilleuls:~# chage -E 0 lea
root@srv-tilleuls:~# passwd -S lea
lea L 12/20/2026 0 99999 7 -1
```

`passwd -S` affiche maintenant `L` : le mot de passe est verrouillé. Vérifions depuis votre poste que Léa ne peut plus se connecter en SSH :

```console
root@pc-admin:~# sshpass -p Bienvenue2024 ssh -o StrictHostKeyChecking=no lea@srv-tilleuls whoami
Warning: Permanently added 'srv-tilleuls' (ED25519) to the list of known hosts.
Permission denied, please try again.
```

`Permission denied` : la porte est fermée, même avec le bon mot de passe. Déverrouillons le compte pour lundi, avec les opérations inverses : `usermod -U` (*unlock*) et `chage -E -1` (« jamais d'expiration ») :

```console
root@srv-tilleuls:~# usermod -U lea
root@srv-tilleuls:~# chage -E -1 lea
root@srv-tilleuls:~# passwd -S lea
lea P 12/20/2026 0 99999 7 -1
```

::: info
Quand un salarié quitte l'entreprise pour de bon, le bon réflexe est de **verrouiller** son compte le jour même, puis de le **supprimer** quelques semaines plus tard, une fois qu'on a récupéré ce qui devait l'être dans ses fichiers. C'est exactement ce que nous ferons au chapitre 9 avec le compte du stagiaire.
:::

### Supprimer un compte

La commande `userdel` supprime un compte. Avec l'option `-r`, elle supprime aussi son dossier personnel et sa boîte aux lettres. Nous l'utiliserons au chapitre 9, sur le compte du stagiaire, après avoir vérifié qu'il ne possède rien d'important ailleurs sur le disque : `userdel -r` n'efface que le dossier personnel, pas les fichiers que le compte a pu laisser dans `/srv` ou `/tmp`. Ces fichiers resteraient alors la propriété d'un **numéro** qui n'a plus de nom… et qui pourrait être réattribué au prochain compte créé ! Nous verrons comment éviter ce piège.

### Qui est connecté ?

Pour finir, trois commandes qui permettent de savoir qui utilise la machine, et qui l'a utilisée. Elles sont précieuses pour repérer une activité anormale :

- `who` liste les sessions ouvertes en ce moment ;
- `w` fait de même, en ajoutant ce que chacun est en train de faire ;
- `last` affiche l'historique des connexions, de la plus récente à la plus ancienne.

```console
root@srv-tilleuls:~# who
root     tty1         2026-12-20 13:17
root@srv-tilleuls:~# last
root     pts/0        203.0.113.66     Sun Dec 20 13:18 - 13:18  (00:00)
root     tty1                          Sun Dec 20 13:17   still logged in
reboot   system boot  5.15.0-130-gener Sun Dec 20 13:17   still running

wtmp begins Sun Dec 20 13:17:56 2026
```

`who` ne montre qu'une session : celle de `root`, sur `tty1`, la console de la machine (le clavier et l'écran branchés dessus). `last`, lui, se souvient de tout ce qui s'est passé depuis le démarrage, du plus récent au plus ancien : la session de console, toujours ouverte (`still logged in`), le démarrage de la machine (`reboot system boot`)… et, sur `pts/0`, une connexion de `root` depuis `203.0.113.66`. Cette adresse, vous la connaissez : c'est celle de `PC-PIRATE`. C'est l'intrusion du chapitre 1, et elle a laissé sa trace. Remarquez enfin que la tentative ratée de Léa n'apparaît pas : `last` ne retient que les connexions **réussies**. Nous apprendrons à mener l'enquête sur les échecs dans la dernière partie du cours.

::: summary
- Chaque compte est une ligne de `/etc/passwd`, en sept champs : nom, `x`, UID, GID, commentaire, dossier personnel, shell.
- Le système ne connaît que les **numéros** : UID 0 pour `root`, 1 à 999 pour les comptes système, 1000 et plus pour les humains.
- Les comptes système ont le shell `/usr/sbin/nologin` : personne ne peut s'en servir pour ouvrir une session.
- Les groupes (`/etc/group`) donnent des droits en commun ; chaque compte a un groupe principal et des groupes secondaires. `id` résume le tout.
- `useradd -m -s /bin/bash -c "Nom" -G groupes login` crée un compte, `chpasswd` ou `passwd` lui donne un mot de passe.
- `usermod -aG groupe login` ajoute un groupe : **toujours** avec `-a`, sinon les autres groupes sont perdus.
- `usermod -L` verrouille le mot de passe et `chage -E 0` fait expirer le compte ; `usermod -U` et `chage -E -1` font l'inverse.
- `who`, `w` et `last` disent qui est connecté et qui l'a été.
:::
