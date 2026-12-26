## Survivre dans le terminal

Si vous n'avez jamais utilisé Linux, ce chapitre est fait pour vous. Si vous connaissez déjà `cd`, `ls`, les tubes et les redirections, vous pouvez le survoler… mais lisez quand même les encadrés : certains réflexes de base sont aussi des réflexes de sécurité.

Un serveur Linux n'a généralement **pas** d'interface graphique : pas de fenêtres, pas d'icônes, pas de souris. Tout se fait en tapant des commandes dans un **terminal**. Ça peut sembler austère au début, mais vous verrez vite que c'est bien plus rapide et bien plus précis que de cliquer partout. Et surtout, une commande, ça se recopie, ça se note dans une procédure, ça se rejoue à l'identique sur dix serveurs. Essayez donc de noter précisément une suite de quarante clics !

Toutes les commandes de ce chapitre se tapent sur `SRV-TILLEULS`. Double-cliquez dessus pour ouvrir son terminal.

### Où suis-je ?

Sous Linux, tous les fichiers sont rangés dans une seule et grande arborescence, qui part d'un dossier unique appelé la **racine** et noté `/` (une barre oblique, un *slash*). Il n'y a pas de `C:` ou de `D:` comme sous Windows : même un disque supplémentaire ou une clé USB apparaît quelque part sous `/`.

À tout moment, votre terminal se trouve « dans » un dossier, appelé le **dossier courant**. La commande `pwd` (*print working directory*, « affiche le dossier de travail ») vous dit lequel :

```console
root@srv-tilleuls:~# pwd
/root
```

Vous êtes dans `/root`, le dossier personnel de l'administrateur `root`. C'est ce que l'invite résumait par le petit `~` : le tilde désigne toujours **votre** dossier personnel.

Pour voir ce que contient un dossier, on utilise `ls` (*list*). Sans rien d'autre, `ls` liste le dossier courant ; on peut aussi lui donner le chemin d'un autre dossier. Regardons ce qu'il y a à la racine :

```console
root@srv-tilleuls:~# ls /
bin   dev  home  lib64	mnt  proc  run	 srv  tmp  usr
boot  etc  lib	 media	opt  root  sbin  sys  u01  var
```

Chacun de ces dossiers a un rôle précis, et cette organisation est la même sur presque tous les systèmes Linux. Voici ceux que nous allons fréquenter :

| Dossier | Ce qu'on y trouve | Pourquoi ça nous intéresse |
|---------|-------------------|----------------------------|
| `/etc` | la **configuration** de la machine et de ses services | c'est là que nous allons durcir presque tout |
| `/home` | les dossiers personnels des utilisateurs | chaque utilisateur y a son domaine |
| `/root` | le dossier personnel de `root` | à part, pour qu'il reste accessible même si `/home` pose problème |
| `/var/log` | les **journaux** de la machine | les traces de tout ce qui se passe |
| `/srv` | les données servies par la machine | ici, les dossiers des patients |
| `/tmp` | les fichiers temporaires, accessibles à tous | un lieu de passage, donc un lieu à surveiller |
| `/usr/bin`, `/usr/sbin` | les programmes | ce sont eux que l'on exécute |

::: info
`etc` vient du latin *et cetera* : à l'origine, on y rangeait « tout le reste ». Aujourd'hui, c'est le dossier le plus important de la machine pour un administrateur, et donc pour un attaquant. Retenez-le bien.
:::

### Se déplacer

On change de dossier avec `cd` (*change directory*), suivi du dossier où l'on veut aller. Allons voir les dossiers des patients :

```console
root@srv-tilleuls:~# cd /srv/dossiers
root@srv-tilleuls:/srv/dossiers# pwd
/srv/dossiers
```

Remarquez que l'invite a changé : elle affiche maintenant `/srv/dossiers` au lieu de `~`. Le terminal vous rappelle en permanence où vous êtes.

Il existe deux façons de désigner un fichier ou un dossier :

- un chemin **absolu** commence par `/` et part de la racine : `/srv/dossiers/patients.csv` désigne toujours le même fichier, où que vous soyez ;
- un chemin **relatif** ne commence pas par `/` et part du dossier courant : depuis `/srv`, le même fichier s'écrit `dossiers/patients.csv`.

Deux raccourcis complètent le tableau : `..` désigne le dossier **parent** (celui du dessus) et `.` le dossier courant lui-même. Enfin, `cd` tout seul vous ramène chez vous, dans `~`.

::: warning
Dans les scripts et les procédures, préférez toujours les chemins **absolus**. Une commande destructrice tapée avec un chemin relatif dans le mauvais dossier courant peut faire des ravages : `rm -r dossiers` n'efface pas la même chose selon que vous êtes dans `/srv` ou dans `/home/camille`.
:::

### Regarder de plus près : ls -l

Le `ls` tout simple ne donne que des noms. Avec l'option `-l` (*long*), il affiche une ligne détaillée par fichier, et avec `-a` (*all*), il montre aussi les fichiers **cachés**, ceux dont le nom commence par un point. On peut regrouper les deux options en `-la` :

```console
root@srv-tilleuls:/srv/dossiers# ls -la
total 12
drwxr-xr-x 2 root root 4096 Dec 23 14:00 .
drwxr-xr-x 4 root root 4096 Dec 23 14:00 ..
-rw-rw-rw- 1 root root  216 Dec 23 14:00 patients.csv
```

Cette ligne `-rw-rw-rw- 1 root root 216 … patients.csv` est l'une des plus importantes de tout ce cours, et nous lui consacrerons un chapitre entier (le chapitre 7). Pour l'instant, retenez simplement qu'elle se lit ainsi :

| Morceau | Exemple | Signification |
|---------|---------|---------------|
| type et droits | `-rw-rw-rw-` | le `-` initial dit que c'est un fichier ordinaire (un `d` indiquerait un dossier) ; le reste, ce sont les **droits** |
| liens | `1` | le nombre de noms qui désignent ce fichier (peu importe ici) |
| propriétaire | `root` | l'utilisateur à qui appartient le fichier |
| groupe | `root` | le groupe d'utilisateurs auquel il est rattaché |
| taille | `216` | la taille en octets |
| date | `Dec 18 20:16` | la date de la dernière modification |
| nom | `patients.csv` | le nom du fichier |

Les lignes `.` et `..` représentent le dossier lui-même et son parent, dont nous parlions plus haut.

::: question
Et ces `rw-rw-rw-`, ça veut dire quoi ?
:::

Patience, c'est l'objet du chapitre 7. Mais je peux vous dire dès maintenant que ces trois `rw` signifient « tout le monde peut lire et modifier ce fichier ». Pour un fichier de patients, c'est une catastrophe. Notez-le dans un coin : c'est notre premier problème de sécurité, et nous allons en trouver beaucoup d'autres.

### Lire un fichier

La commande la plus simple pour afficher un fichier est `cat` (de *concatenate*, « mettre bout à bout », car elle sait aussi coller plusieurs fichiers à la suite). Affichons le fichier qui contient le nom de la machine :

```console
root@srv-tilleuls:/srv/dossiers# cat /etc/hostname
srv-tilleuls
```

Pour un gros fichier, `cat` déverse tout d'un coup, ce qui n'est pas très pratique. Deux commandes permettent de n'en voir qu'un morceau : `head` affiche le **début** d'un fichier, et `tail` sa **fin**. L'option `-n` indique combien de lignes on veut :

```console
root@srv-tilleuls:/srv/dossiers# head -n 3 patients.csv
id;animal;espece;proprietaire;telephone;dernier_soin
1;Moka;chat;Louise Bernard;06 12 34 56 78;vaccin rage
2;Pirouette;chien;Hugo Lambert;06 98 76 54 32;detartrage
```

`tail` est particulièrement utile pour les journaux, puisque les événements les plus récents sont toujours écrits à la fin :

```console
root@srv-tilleuls:/srv/dossiers# tail -n 3 /var/log/auth.log
Dec 23 14:00:05 srv-tilleuls sshd[78]: pam_unix(sshd:session): session closed for user root
Dec 23 14:00:05 srv-tilleuls systemd-logind[64]: Session 2 logged out. Waiting for processes to exit.
Dec 23 14:00:05 srv-tilleuls systemd-logind[64]: Removed session 2.
```

C'est le journal des connexions du serveur, `/var/log/auth.log`. Nous apprendrons à le lire en détail dans la partie 7 ; pour l'instant, remarquez simplement que chaque ligne commence par une date, le nom de la machine et le programme qui a écrit.

::: info
Sur un vrai serveur, vous utiliserez aussi `less` pour parcourir un long fichier page par page (flèches pour se déplacer, `/` pour chercher un mot, `q` pour quitter), et `tail -f` pour regarder un journal se remplir en direct (`Ctrl+C` pour arrêter). Ce sont des commandes **interactives**, qui attendent vos touches : je ne les utiliserai donc pas dans les exemples du livre, mais n'hésitez pas à les essayer dans le laboratoire.
:::

### Chercher dans un fichier : grep

Lire un fichier ligne par ligne, c'est bien. Trouver directement les lignes qui nous intéressent, c'est mieux. C'est le travail de `grep`, qui affiche les lignes d'un fichier contenant un mot donné. Cherchons le compte de Julien, l'assistant vétérinaire, dans la liste des comptes de la machine, `/etc/passwd` :

```console
root@srv-tilleuls:/srv/dossiers# grep julien /etc/passwd
julien:x:1001:1002:Julien Mercier:/home/julien:/bin/bash
```

`grep` sait faire bien plus : `-i` ignore les majuscules et minuscules, `-v` affiche au contraire les lignes qui ne contiennent **pas** le mot, `-c` se contente de compter les lignes trouvées, et `-r` cherche dans tous les fichiers d'un dossier. Nous nous en servirons sans arrêt, en particulier pour fouiller les journaux.

::: remember
`grep` est votre meilleur ami. Un fichier de configuration de 500 lignes ? `grep` le mot qui vous intéresse. Un journal de 100 000 lignes ? `grep` le nom de l'utilisateur suspect.
:::

### Les tubes et les redirections

Voici sans doute l'idée la plus puissante de Linux : chaque commande lit du texte et écrit du texte, et l'on peut **brancher** la sortie d'une commande sur l'entrée de la suivante, avec le caractère `|` (une barre verticale, qu'on appelle un **tube**, ou *pipe* en anglais).

Par exemple, `grep` peut lire la sortie de `cat` au lieu de lire un fichier, et `wc -l` (*word count*, ici en comptant les lignes) peut compter ce que `grep` a trouvé. Combien de comptes de la machine ont le droit d'ouvrir un vrai terminal (ceux dont la ligne se termine par `bash`) ?

```console
root@srv-tilleuls:/srv/dossiers# cat /etc/passwd | grep bash | wc -l
4
```

Quatre comptes : `root` et nos trois membres du personnel. On peut enchaîner autant de commandes qu'on veut, comme des tuyaux mis bout à bout. Chacune fait une seule chose, et le fait bien ; c'est en les combinant qu'on obtient des choses puissantes.

On peut aussi envoyer la sortie d'une commande **dans un fichier**, plutôt qu'à l'écran. C'est une **redirection** :

- `>` écrit dans un fichier, en **remplaçant** son contenu s'il existait déjà ;
- `>>` écrit à la **fin** du fichier, sans effacer ce qu'il contenait.

```console
root@srv-tilleuls:/srv/dossiers# cd
root@srv-tilleuls:~# echo "Audit du serveur de la clinique" > notes.txt
root@srv-tilleuls:~# echo "Probleme 1 : patients.csv modifiable par tous" >> notes.txt
root@srv-tilleuls:~# cat notes.txt
Audit du serveur de la clinique
Probleme 1 : patients.csv modifiable par tous
```

::: warning
Attention à la différence entre `>` et `>>` : un simple caractère d'écart, et votre fichier de configuration de 200 lignes est remplacé par une seule. Avant de modifier un fichier important, faites-en **toujours** une copie de sauvegarde. Nous allons voir comment tout de suite.
:::

### Créer, copier, déplacer, supprimer

Voici les commandes de base pour manipuler les fichiers. Elles sont simples, mais certaines ne pardonnent pas :

| Commande | Effet | Exemple |
|----------|-------|---------|
| `mkdir` | crée un dossier | `mkdir /root/notes` |
| `cp` | copie un fichier | `cp fichier copie` |
| `mv` | déplace ou renomme un fichier | `mv ancien nouveau` |
| `rm` | supprime un fichier | `rm fichier` |
| `rm -r` | supprime un dossier et **tout** son contenu | `rm -r dossier` |

Prenons tout de suite la bonne habitude : avant de toucher à un fichier de configuration, on le **copie**. Faisons-le avec le fichier de configuration du serveur SSH, que nous modifierons beaucoup dans la partie 3 :

```console
root@srv-tilleuls:~# cp -p /etc/ssh/sshd_config /etc/ssh/sshd_config.orig
root@srv-tilleuls:~# ls -l /etc/ssh/sshd_config*
-rw-r--r-- 1 root root 3239 Dec 23 14:00 /etc/ssh/sshd_config
-rw-r--r-- 1 root root 3239 Dec 23 14:00 /etc/ssh/sshd_config.orig

/etc/ssh/sshd_config.d:
total 0
```

L'option `-p` de `cp` conserve les droits, le propriétaire et la date du fichier d'origine : la copie est identique en tout point. Si nous cassons quelque chose plus tard, il suffira de remettre la copie en place avec `cp -p`.

::: error
Il n'y a **pas de corbeille** dans un terminal Linux. Un fichier supprimé avec `rm` est perdu, définitivement, sans confirmation. Et `rm -r` sur le mauvais dossier, en `root`, peut détruire le système entier. Relisez **toujours** une commande `rm` avant d'appuyer sur Entrée.
:::

### Modifier un fichier de configuration

Pour modifier un fichier sur un vrai serveur, vous utiliserez un **éditeur de texte** en mode terminal. Le plus simple pour débuter s'appelle `nano` : tapez `nano /etc/fichier`, modifiez le texte avec les flèches et le clavier, puis `Ctrl+O` et Entrée pour enregistrer, et `Ctrl+X` pour quitter. Les plus courageux apprendront `vim`, plus déroutant au début mais redoutablement efficace (`:wq` pour enregistrer et quitter, et le jour où vous serez coincé dedans : `Échap`, puis `:q!`).

Dans ce livre, pour que vous puissiez reproduire chaque exemple **à l'identique**, je modifierai les fichiers avec deux commandes non interactives.

La première est `sed -i`, qui remplace un texte par un autre directement dans le fichier. Sa syntaxe `s/ancien/nouveau/` se lit « substitue *ancien* par *nouveau* » :

```console
root@srv-tilleuls:~# sed -i 's/Probleme 1/PROBLEME 1/' notes.txt
root@srv-tilleuls:~# cat notes.txt
Audit du serveur de la clinique
PROBLEME 1 : patients.csv modifiable par tous
```

La seconde est `tee`, qui écrit dans un fichier ce qu'on lui donne. Associée à la construction `<<'EOF'` … `EOF` (qu'on appelle un *here document*), elle permet d'écrire un fichier entier d'un coup, ligne par ligne, jusqu'à la ligne `EOF` :

```console
root@srv-tilleuls:~# tee /root/a-faire.txt <<'EOF'
1. Proteger le fichier des patients
2. Interdire root en SSH
3. Changer tous les mots de passe
EOF
1. Proteger le fichier des patients
2. Interdire root en SSH
3. Changer tous les mots de passe
```

Bien sûr, si vous préférez, rien ne vous empêche d'ouvrir les fichiers avec `nano` et de faire les mêmes modifications à la main : le résultat sera identique.

::: info
Pourquoi `tee` plutôt qu'une simple redirection `>` ? Parce que `tee` fonctionne aussi derrière `sudo`, ce que nous verrons au chapitre 8. En prime, il affiche à l'écran ce qu'il écrit dans le fichier, ce qui permet de vérifier d'un coup d'œil.
:::

### Obtenir de l'aide

Personne ne connaît par cœur toutes les options de toutes les commandes. Pas même les administrateurs les plus chevronnés. La plupart des commandes affichent un résumé de leur mode d'emploi avec l'option `--help` :

```console
root@srv-tilleuls:~# ls --help | head -n 4
Usage: ls [OPTION]... [FILE]...
List information about the FILEs (the current directory by default).
Sort entries alphabetically if none of -cftuvSUX nor --sort is specified.
```

Pour une documentation complète, il existe le **manuel**, qu'on consulte avec `man` suivi du nom de la commande (`man ls`, par exemple). C'est une commande interactive, comme `less` : on s'y déplace avec les flèches et on en sort avec `q`.

Et quand on ne connaît pas le nom de la commande ? `apropos` cherche un mot dans le résumé de toutes les pages du manuel. Son compagnon `whatis` fait l'inverse : il donne le résumé d'un nom que vous connaissez déjà.

```console
root@srv-tilleuls:~# apropos "copy files"
cp (1)               - copy files and directories
install (1)          - copy files and set attributes
root@srv-tilleuls:~# whatis passwd
passwd (1)           - change user password
passwd (1ssl)        - OpenSSL application commands
passwd (5)           - the password file
```

Le nombre entre parenthèses est la **section** du manuel. Les trois plus utiles : `1` pour les commandes de tous les jours, `5` pour les fichiers de configuration, `8` pour les commandes d'administration. Voyez comme `passwd` apparaît plusieurs fois : c'est à la fois une commande et un fichier. `man passwd` ouvre la première, `man 5 passwd` le second. Nous aurons besoin des deux.

### Qui suis-je ?

Dernière notion de ce chapitre, et non la moindre en sécurité : **qui** êtes-vous en ce moment ? Linux est un système **multi-utilisateur** : plusieurs personnes peuvent être connectées en même temps, chacune avec ses propres droits. La commande `whoami` répond à la question, et `id` donne les détails :

```console
root@srv-tilleuls:~# whoami
root
root@srv-tilleuls:~# id
uid=0(root) gid=0(root) groups=0(root)
```

Vous êtes `root`, dont le numéro d'utilisateur (`uid`, pour *user identifier*) est `0`. Ce numéro zéro est magique : c'est lui, et non le nom `root`, qui donne **tous les droits** sur la machine. Un compte qui a l'`uid` 0, quel que soit son nom, est tout-puissant. Retenez bien ça, nous en reparlerons.

Pour devenir un autre utilisateur, `root` peut utiliser `su` (*switch user*). Devenons Camille, la vétérinaire, avec `su - camille` (le `-` demande d'ouvrir une vraie session, comme si Camille venait de se connecter) :

```console
root@srv-tilleuls:~# su - camille
To run a command as administrator (user "root"), use "sudo <command>".
See "man sudo_root" for details.
camille@srv-tilleuls:~$ whoami
camille
camille@srv-tilleuls:~$ cat /etc/shadow
cat: /etc/shadow: Permission denied
camille@srv-tilleuls:~$ exit
logout
```

L'invite a changé : `camille@srv-tilleuls:~$`. Le `$` final nous rappelle que nous ne sommes plus administrateur. Et en effet, Camille ne peut pas lire le fichier des mots de passe chiffrés de la machine, `/etc/shadow` : le système lui répond `Permission denied`, « permission refusée ». C'est la sécurité de base de Linux qui fonctionne : chacun chez soi.

On revient à l'utilisateur précédent avec `exit` : le terminal répond `logout` (« déconnexion »), la session de Camille est fermée et l'invite redevient celle de `root`. Notez que dans le laboratoire, chaque exemple du livre précise sous quel utilisateur il est tapé : il suffit de regarder l'invite.

::: remember
Avant de taper une commande, regardez **toujours** l'invite : sur quelle machine êtes-vous, et sous quel utilisateur ? La moitié des catastrophes en administration viennent d'une commande tapée sur le mauvais serveur, ou en `root` alors qu'elle aurait dû l'être en simple utilisateur.
:::

### Deux astuces qui sauvent des vies

Pour finir, deux touches qui vous feront gagner un temps fou :

- **Tab** (la touche de tabulation) **complète** automatiquement les noms de commandes et de fichiers. Tapez `cat /etc/hostn` puis Tab : le terminal complète en `/etc/hostname`. S'il y a plusieurs possibilités, un second appui sur Tab les affiche toutes. Utilisez-la tout le temps : elle évite les fautes de frappe, et une faute de frappe dans un nom de fichier de configuration, c'est un service qui ne démarre plus ;
- les **flèches haut et bas** font défiler les commandes déjà tapées. Inutile de retaper une longue commande pour corriger un caractère. La commande `history` affiche d'ailleurs tout l'historique… ce qui, vous le devinez, intéresse beaucoup un attaquant qui vient d'entrer sur une machine : il y trouve parfois des mots de passe tapés par erreur en clair.

::: summary
- Sous Linux, tout part de la racine `/`. Les dossiers clés pour la sécurité sont `/etc` (configuration), `/home` (utilisateurs), `/var/log` (journaux) et `/tmp` (temporaires).
- `pwd` dit où l'on est, `ls -la` liste en détail (fichiers cachés compris), `cd` déplace ; un chemin absolu commence par `/`.
- `cat`, `head` et `tail` affichent un fichier, `grep` y cherche un mot ; le tube `|` branche une commande sur la suivante, `>` et `>>` redirigent vers un fichier.
- On copie **toujours** un fichier de configuration (`cp -p`) avant de le modifier. Il n'y a pas de corbeille : `rm` est définitif.
- Dans ce livre, les fichiers sont modifiés avec `sed -i` et `tee` ; `nano` ou `vim` font la même chose à la main.
- `--help` et `man` documentent les commandes ; `whoami` et `id` disent qui l'on est ; l'`uid` 0 donne tous les droits.
- On regarde **toujours** l'invite avant de taper une commande.
:::
