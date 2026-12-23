## Les droits sur les fichiers

Depuis le chapitre 3, une petite ligne nous nargue :

```text
-rw-rw-rw- 1 root root 216 Dec 18 20:16 patients.csv
```

Il est temps de comprendre enfin ce que signifient ces `r`, ces `w` et ces tirets, et surtout de les corriger. Les droits sur les fichiers sont la serrure de chaque pièce de la maison : même si un intrus franchit la porte d'entrée avec le compte de Julien, il ne doit pas pouvoir entrer dans le bureau du directeur, ni ouvrir l'armoire à pharmacie.

Bonne nouvelle : le système de droits de Linux est l'un des plus simples qui soient. Il tient en neuf lettres, et une fois qu'on l'a compris, on le lit d'un coup d'œil. Toutes les commandes de ce chapitre se tapent sur `SRV-TILLEULS`.

### Trois questions, trois catégories de personnes

Pour chaque fichier, Linux répond à trois questions :

- peut-on le **lire** ? C'est le droit `r` (*read*) ;
- peut-on le **modifier** ? C'est le droit `w` (*write*) ;
- peut-on l'**exécuter**, comme un programme ? C'est le droit `x` (*execute*).

Et il pose ces trois questions pour trois catégories de personnes :

- le **propriétaire** du fichier (*user*, noté `u`) ;
- les membres du **groupe** du fichier (*group*, noté `g`) ;
- tous les **autres** (*others*, noté `o`).

Neuf réponses en tout, que `ls -l` écrit à la suite, juste après le caractère qui donne le type du fichier :

```text
 -    rw-    rw-    rw-
type  user   group  others
```

Un tiret signifie « non ». Notre fichier des patients se lit donc ainsi : c'est un fichier ordinaire (`-`) ; son propriétaire peut le lire et le modifier (`rw-`), les membres de son groupe aussi (`rw-`), **et tous les autres aussi** (`rw-`). Personne ne peut l'exécuter, ce qui est normal pour un fichier de données.

::: question
Mais « tous les autres », c'est qui, sur un serveur où il n'y a que quatre comptes ?
:::

C'est **tout le monde** qui n'est ni le propriétaire ni membre du groupe : Julien, le stagiaire, Léa… mais aussi les comptes système. Si un pirate exploite une faille du serveur web et obtient les droits du compte `www-data`, il fait partie des « autres ». Et il peut alors lire, modifier ou vider le fichier des patients. Les « autres », sur un serveur, c'est toujours trop de monde.

### Le propriétaire et le groupe

Chaque fichier appartient à **un** utilisateur et à **un** groupe : ce sont les deux colonnes `root root` de `ls -l`. Le propriétaire est en général celui qui a créé le fichier, et le groupe son groupe principal à ce moment-là.

Ce que nous voulons pour le fichier des patients est clair : seul le personnel soignant (le groupe `veto`, que nous avons rencontré au chapitre 5) doit pouvoir le lire et le modifier ; personne d'autre ne doit même pouvoir le lire. Première étape : rattacher le fichier au groupe `veto`, avec la commande `chgrp` (*change group*) :

```console
root@srv-tilleuls:~# cd /srv/dossiers
root@srv-tilleuls:/srv/dossiers# chgrp veto patients.csv
root@srv-tilleuls:/srv/dossiers# ls -l patients.csv
-rw-rw-rw- 1 root veto 216 Dec 23 18:59 patients.csv
```

La commande `chown` (*change owner*) change le propriétaire, et peut changer les deux d'un coup avec la syntaxe `propriétaire:groupe`. Par exemple, `chown camille:veto patients.csv` donnerait le fichier à Camille et au groupe `veto`. Seul `root` peut changer le propriétaire d'un fichier : sinon, n'importe qui pourrait « donner » à un autre un fichier compromettant.

### Changer les droits : chmod

Reste à corriger les droits eux-mêmes, avec la commande `chmod` (*change mode*). Elle accepte deux notations ; commençons par la plus lisible, la notation **symbolique**. On écrit **à qui** (`u`, `g`, `o`, ou `a` pour *all*, tout le monde), **quoi faire** (`+` ajouter, `-` retirer, `=` fixer exactement) et **quels droits** (`r`, `w`, `x`) :

```console
root@srv-tilleuls:/srv/dossiers# chmod o-rw patients.csv
root@srv-tilleuls:/srv/dossiers# ls -l patients.csv
-rw-rw---- 1 root veto 216 Dec 23 18:59 patients.csv
```

`o-rw` : on retire (`-`) aux autres (`o`) la lecture et l'écriture (`rw`). Le fichier est maintenant en `rw-rw----` : lecture et écriture pour `root` et pour le groupe `veto`, rien pour les autres.

Vérifions que la serrure fonctionne. Julien est membre de `veto` : il doit pouvoir lire le fichier. Léa aussi. Mais le compte `nobody`, qui représente ici « n'importe qui d'autre », ne doit plus rien voir :

```console
root@srv-tilleuls:/srv/dossiers# sudo -u julien head -n 2 /srv/dossiers/patients.csv
id;animal;espece;proprietaire;telephone;dernier_soin
1;Moka;chat;Louise Bernard;06 12 34 56 78;vaccin rage
root@srv-tilleuls:/srv/dossiers# sudo -u nobody head -n 2 /srv/dossiers/patients.csv
head: cannot open '/srv/dossiers/patients.csv' for reading: Permission denied
```

Julien lit les deux premières lignes sans problème ; `nobody` reçoit un `Permission denied`. C'est exactement ce que nous voulions. Le premier problème de notre audit est corrigé !

::: info
La commande `sudo -u nobody` permet à `root` d'exécuter une commande **sous l'identité** d'un autre compte. C'est très pratique pour vérifier des droits sans avoir à se connecter avec chaque compte. Nous reverrons `sudo` en détail au chapitre suivant.
:::

### La notation octale

La seconde notation de `chmod` est plus compacte, et c'est celle que vous croiserez le plus souvent dans les documentations et les forums. Elle repose sur une idée simple : chaque droit vaut un nombre.

| Droit | Valeur |
|-------|--------|
| `r` | 4 |
| `w` | 2 |
| `x` | 1 |
| aucun | 0 |

Pour chaque catégorie, on **additionne** les valeurs des droits accordés, ce qui donne un chiffre entre 0 et 7. Trois catégories, trois chiffres :

| Droits | Calcul | Chiffre |
|--------|--------|---------|
| `rwx` | 4 + 2 + 1 | 7 |
| `rw-` | 4 + 2 | 6 |
| `r-x` | 4 + 1 | 5 |
| `r--` | 4 | 4 |
| `---` | 0 | 0 |

Ainsi `rw-rw----` s'écrit `660`, et l'ancien `rw-rw-rw-` s'écrivait `666`. La commande `stat` affiche directement les droits sous cette forme, avec l'option `-c` qui permet de choisir ce qu'on affiche (`%a` pour les droits en octal, `%U` et `%G` pour le propriétaire et le groupe, `%n` pour le nom) :

```console
root@srv-tilleuls:/srv/dossiers# stat -c '%a %U %G %n' /srv/dossiers/patients.csv /etc/passwd /etc/shadow
660 root veto /srv/dossiers/patients.csv
644 root root /etc/passwd
640 root shadow /etc/shadow
```

Voici les combinaisons les plus courantes, que vous finirez par reconnaître d'instinct :

| Octal | Symbolique | Usage typique |
|-------|------------|---------------|
| `644` | `rw-r--r--` | fichier ordinaire lisible par tous (une page web, un fichier de configuration non secret) |
| `640` | `rw-r-----` | fichier lisible par un groupe seulement (un journal, une configuration sensible) |
| `600` | `rw-------` | fichier **privé** : seul le propriétaire y touche (une clé secrète) |
| `755` | `rwxr-xr-x` | programme ou dossier accessible à tous |
| `750` | `rwxr-x---` | dossier réservé à un groupe |
| `700` | `rwx------` | dossier privé |

::: remember
`chmod 600` pour un secret, `640` pour un fichier réservé à un groupe, `644` pour un fichier public. Et **jamais** de `777` (« tout pour tout le monde ») : c'est la réponse que donnent les forums à quelqu'un qui a un problème de droits, et c'est presque toujours la pire.
:::

### Et pour les dossiers ?

Les mêmes lettres existent pour les dossiers, mais elles changent un peu de sens :

| Droit | Sur un fichier | Sur un dossier |
|-------|----------------|----------------|
| `r` | lire son contenu | **lister** les noms qu'il contient (`ls`) |
| `w` | modifier son contenu | **créer, renommer ou supprimer** des fichiers dedans |
| `x` | l'exécuter | **traverser** le dossier, y entrer avec `cd`, atteindre ce qu'il contient |

Attention à la ligne du `w` : le droit de supprimer un fichier ne dépend **pas** des droits du fichier, mais de ceux du **dossier** qui le contient ! Un utilisateur qui a le droit `w` sur un dossier peut y supprimer n'importe quel fichier, même un fichier qui ne lui appartient pas et qu'il ne peut pas lire.

Regardons le dossier des patients :

```console
root@srv-tilleuls:/srv/dossiers# ls -ld /srv/dossiers
drwxr-xr-x 2 root root 4096 Dec 23 18:59 /srv/dossiers
```

Le dossier est en `rwxr-xr-x` (`755`) et appartient à `root` : tout le monde peut le lister et le traverser, mais seul `root` peut y créer ou y supprimer des fichiers. C'est mieux que rien, mais on peut faire beaucoup mieux : il n'y a aucune raison que les « autres » puissent même voir quels fichiers ce dossier contient. Donnons-le au groupe `veto` et fermons-le aux autres. Profitons-en pour permettre aux soignants d'y créer des fichiers :

```console
root@srv-tilleuls:/srv/dossiers# chgrp veto /srv/dossiers
root@srv-tilleuls:/srv/dossiers# chmod 750 /srv/dossiers
root@srv-tilleuls:/srv/dossiers# ls -ld /srv/dossiers
drwxr-x--- 2 root veto 4096 Dec 23 18:59 /srv/dossiers
root@srv-tilleuls:/srv/dossiers# sudo -u nobody ls /srv/dossiers
ls: cannot open directory '/srv/dossiers': Permission denied
```

### Les droits par défaut : umask

Quand un programme crée un nouveau fichier, quels droits reçoit-il ? C'est le **masque de création**, ou **umask**, qui en décide. Le principe est un peu tordu : un fichier est d'abord créé avec les droits `666` (`rw-rw-rw-`), et un dossier avec `777`, puis le système **retire** les droits indiqués par le masque.

```console
root@srv-tilleuls:/srv/dossiers# umask
0022
root@srv-tilleuls:/srv/dossiers# touch /tmp/essai.txt
root@srv-tilleuls:/srv/dossiers# mkdir /tmp/essai.d
root@srv-tilleuls:/srv/dossiers# ls -ld /tmp/essai.txt /tmp/essai.d
drwxr-xr-x 2 root root 4096 Dec 23 18:59 /tmp/essai.d
-rw-r--r-- 1 root root    0 Dec 23 18:59 /tmp/essai.txt
```

Le masque de `root` est `022` : on retire `2` (l'écriture) au groupe et aux autres. Un nouveau fichier reçoit donc `644` (`666` moins `022`) et un nouveau dossier `755`. Voilà pourquoi `notes.txt`, que nous avons créé au chapitre 3, est lisible par tout le monde.

Sur un serveur qui contient des données sensibles, on durcit souvent ce masque à `027` (rien pour les autres) : les nouveaux fichiers naissent alors en `640` et les dossiers en `750`. Le réglage global se trouve dans le fichier `/etc/login.defs`, à la ligne `UMASK` ; nous le modifierons lors du TP de fin de partie.

### Les droits spéciaux

Pour être complet, il existe trois droits « spéciaux », qui s'ajoutent aux neuf autres. Ils apparaissent à la place du `x` dans l'affichage de `ls -l`, et valent un quatrième chiffre, placé **devant** les trois autres en octal.

#### Le SUID (4000)

Nous l'avons croisé au chapitre 4. Un programme SUID s'exécute avec les droits de son **propriétaire**, et non avec ceux de la personne qui le lance. C'est grâce à lui que `passwd` peut écrire dans `/etc/shadow` quand Julien change son propre mot de passe :

```console
root@srv-tilleuls:/srv/dossiers# stat -c '%A %a %U %n' /usr/bin/passwd
-rwsr-xr-x 4755 root /usr/bin/passwd
```

Le `s` à la place du `x` du propriétaire signale le SUID, et `stat` le confirme en octal : `4755`, soit `755` précédé du `4` du SUID. Le programme appartient à `root` : tant qu'il s'exécute, il a les droits de `root`. C'est pour cela qu'un programme SUID `root` doit être écrit avec un soin extrême, et qu'un programme SUID **inconnu** sur un serveur doit vous faire bondir de votre chaise.

#### Le SGID (2000)

Sur un dossier, le SGID est bien pratique : tout fichier créé dans le dossier hérite du **groupe du dossier**, au lieu du groupe principal de son créateur. Pour notre dossier des patients, c'est exactement ce qu'il nous faut : si Julien y crée un fichier, il appartiendra au groupe `veto`, et ses collègues pourront le lire.

#### Le sticky bit (1000)

Le sticky bit (« bit collant ») se met sur des dossiers partagés comme `/tmp`, où tout le monde a le droit d'écrire. Il ajoute une règle : dans ce dossier, on ne peut supprimer **que ses propres fichiers**. Sans lui, n'importe qui pourrait effacer les fichiers temporaires des autres.

```console
root@srv-tilleuls:/srv/dossiers# ls -ld /tmp
drwxrwxrwt 3 root root 4096 Dec 23 18:59 /tmp
```

Le `t` final, à la place du `x` des autres, signale le sticky bit : `/tmp` est en `1777`.

### Quand trois catégories ne suffisent pas : les ACL

Un propriétaire, un groupe, les autres : c'est simple, et c'est parfois trop simple. Camille tient un planning des gardes dans un fichier privé, en `600`. Elle voudrait que le stagiaire puisse le **lire**, lui et personne d'autre. Le donner au groupe `veto` le montrerait à toute l'équipe ; le rendre lisible par les « autres », nous savons maintenant ce que cela vaut ; et créer un groupe pour deux personnes, puis un autre pour le prochain fichier, on n'en finirait plus.

Pour ces cas-là, Linux propose les **ACL** (*Access Control Lists*, « listes de contrôle d'accès ») : une petite liste d'invités, accrochée au fichier en plus de ses neuf droits. On l'écrit avec `setfacl`, et on la lit avec `getfacl` :

```console
root@srv-tilleuls:/srv/dossiers# echo "samedi : Julien, dimanche : Camille" > /srv/planning.txt
root@srv-tilleuls:/srv/dossiers# chown camille:camille /srv/planning.txt
root@srv-tilleuls:/srv/dossiers# chmod 600 /srv/planning.txt
root@srv-tilleuls:/srv/dossiers# sudo -u stagiaire cat /srv/planning.txt
cat: /srv/planning.txt: Permission denied
root@srv-tilleuls:/srv/dossiers# setfacl -m u:stagiaire:r /srv/planning.txt
root@srv-tilleuls:/srv/dossiers# sudo -u stagiaire cat /srv/planning.txt
samedi : Julien, dimanche : Camille
root@srv-tilleuls:/srv/dossiers# getfacl /srv/planning.txt
getfacl: Removing leading '/' from absolute path names
# file: srv/planning.txt
# owner: camille
# group: camille
user::rw-
user:stagiaire:r--
group::---
mask::r--
other::---
root@srv-tilleuls:/srv/dossiers# ls -l /srv/planning.txt
-rw-r-----+ 1 camille camille 36 Dec 23 18:59 /srv/planning.txt
```

`-m` veut dire « modifier », et `u:stagiaire:r` se lit : pour l'utilisateur (`u`) `stagiaire`, le droit de lecture (`r`). On écrirait `g:compta:rw` pour un groupe. Dans la réponse de `getfacl`, on reconnaît nos trois catégories habituelles (`user::`, `group::`, `other::`, sans nom entre les deux points), plus une ligne pour notre invité. Quant au petit `+` à la fin des droits, dans `ls -l`, il prévient : « attention, ce fichier a une liste, mes neuf lettres ne disent pas tout ».

Neuf lettres qui, d'ailleurs, mentent un peu : `ls` affiche maintenant `r--` pour le groupe, alors que `getfacl` écrit `group::---`. Le groupe n'a pourtant rien gagné ! Ce que `ls` montre à cet endroit, c'est la ligne `mask::`.

::: question
Et d'où sort-elle, cette ligne `mask::` ? Personne ne l'a demandée !
:::

C'est un **plafond**. Aucun invité, ni aucun groupe, ne peut recevoir plus que ce que dit le masque, quoi qu'il y ait d'écrit sur sa ligne. Le piège, c'est que dès qu'un fichier porte une ACL, le `chmod` du groupe ne règle plus le groupe : il règle ce plafond. Regardez ce qui arrive quand Camille, par prudence, remet son fichier en `600` :

```console
root@srv-tilleuls:/srv/dossiers# chmod 600 /srv/planning.txt
root@srv-tilleuls:/srv/dossiers# getfacl -c -p /srv/planning.txt
user::rw-
user:stagiaire:r--		#effective:---
group::---
mask::---
other::---
root@srv-tilleuls:/srv/dossiers# sudo -u stagiaire cat /srv/planning.txt
cat: /srv/planning.txt: Permission denied
```

La ligne du stagiaire est toujours là, mais `getfacl` ajoute à côté `#effective:---` : en pratique, il n'a plus rien. C'est une bonne nouvelle pour la sécurité, puisqu'un `chmod` sévère coupe aussi les invités ; c'est une belle énigme pour celui qui ne connaît pas le masque !

Sur un dossier, on peut aussi poser une liste **par défaut**, avec l'option `-d` : elle ne donne aucun droit sur le dossier lui-même, mais tous les fichiers qui y seront créés ensuite en hériteront. Enfin, `setfacl -x u:stagiaire` raye un invité de la liste, et `setfacl -b` la supprime entièrement :

```console
root@srv-tilleuls:/srv/dossiers# setfacl -b /srv/planning.txt
root@srv-tilleuls:/srv/dossiers# ls -l /srv/planning.txt
-rw------- 1 camille camille 36 Dec 23 18:59 /srv/planning.txt
root@srv-tilleuls:/srv/dossiers# rm /srv/planning.txt
```

::: warning
Une ACL se voit mal : `stat -c %a` et votre mémoire l'ignorent, seul le `+` la trahit. Un intrus peut s'en servir pour se garder une porte ouverte sur un fichier qui a l'air bien fermé. Pour passer une arborescence en revue, `getfacl -R -s -p /srv` ne montre que les fichiers qui portent une liste. Si la commande ne répond rien, il n'y en a aucun.
:::

### Le dossier des patients, version finale

Mettons tout cela en pratique. Nous voulons pour `/srv/dossiers` : propriétaire `root`, groupe `veto`, droits complets pour le groupe, rien pour les autres, et le SGID pour que les nouveaux fichiers restent au groupe `veto`. En octal : `2770`. Quant au fichier des patients, `660`.

```console
root@srv-tilleuls:/srv/dossiers# chmod 2770 /srv/dossiers
root@srv-tilleuls:/srv/dossiers# chmod 660 /srv/dossiers/patients.csv
root@srv-tilleuls:/srv/dossiers# ls -ld /srv/dossiers
drwxrws--- 2 root veto 4096 Dec 23 18:59 /srv/dossiers
root@srv-tilleuls:/srv/dossiers# ls -l /srv/dossiers
total 4
-rw-rw---- 1 root veto 216 Dec 23 18:59 patients.csv
```

Vérifions avec Julien : il crée un fichier dans le dossier, et ce fichier appartient bien au groupe `veto` grâce au SGID :

```console
julien@srv-tilleuls:~$ touch /srv/dossiers/consultation-moka.txt
julien@srv-tilleuls:~$ ls -l /srv/dossiers/consultation-moka.txt
-rw-rw-r-- 1 julien veto 0 Dec 23 18:59 /srv/dossiers/consultation-moka.txt
```

::: warning
Remarquez que le fichier de Julien est en `rw-rw-r--`, et non en `rw-r--r--` comme ceux que crée `root`. Sur Ubuntu, un utilisateur dont le groupe principal porte son propre nom (c'est le cas de `julien`) reçoit à la connexion un umask de `002` au lieu de `022` : le groupe garde le droit d'écrire. Dans un dossier partagé, c'est exactement ce qu'on veut, puisque Camille pourra compléter la fiche de Julien. En revanche, ce `002` laisse toujours aux « autres » le droit de **lire**. Ce n'est pas grave ici, puisque les autres ne peuvent de toute façon pas **traverser** le dossier (pas de `x` pour eux sur `/srv/dossiers`) : un dossier fermé protège tout ce qu'il contient. C'est une bonne illustration de la défense en profondeur… et une bonne raison de durcir aussi l'umask.
:::

::: summary
- Chaque fichier a un **propriétaire** et un **groupe** (`chown`, `chgrp`), et neuf droits : `r`, `w`, `x` pour le propriétaire (`u`), le groupe (`g`) et les autres (`o`).
- `chmod` change les droits, en notation symbolique (`o-rw`, `g+w`) ou **octale** (`r` = 4, `w` = 2, `x` = 1 : `640`, `600`, `755`).
- Sur un dossier, `r` permet de lister, `w` de créer et **supprimer**, `x` de traverser. Un dossier fermé protège tout son contenu.
- L'**umask** retire des droits aux fichiers nouvellement créés : `022` donne `644`, `027` donne `640`.
- Le **SUID** (`4000`) fait tourner un programme avec les droits de son propriétaire, le **SGID** (`2000`) sur un dossier fait hériter son groupe, le **sticky bit** (`1000`) protège les fichiers de chacun dans un dossier partagé.
- Une **ACL** ajoute des invités nommés à un fichier (`setfacl -m u:nom:r`, `getfacl`) ; le `+` de `ls -l` la signale, et son **masque** plafonne tous les invités.
- On vérifie un droit sous une autre identité avec `sudo -u compte commande`.
:::
