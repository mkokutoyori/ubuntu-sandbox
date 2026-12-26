## Une clôture autour de chaque programme

Au chapitre précédent, `systemd` a construit une cage autour des **services**. Mais tout n'est pas un service. Il y a les commandes que l'on tape, celles que `sudo` prête à quelqu'un, les scripts que `cron` réveille… Aucun d'eux ne passe par une *unité*. Qui les surveille ?

Le noyau. Et vous allez découvrir qu'il le fait déjà, depuis le premier jour, sans que personne ne vous l'ait dit.

### Deux façons de dire non

Jusqu'ici, la question posée à chaque ouverture de fichier était : **qui** demande ? Camille, Julien, `root`. Les droits `rwx` du chapitre 7 ne connaissent que des **personnes**. Et ils ont un gros défaut : `root` a toujours raison.

**AppArmor** pose une seconde question, juste après : **quel programme** demande ? Chaque programme peut avoir son **profil**, une liste de ce qu'il a le droit de toucher. Tout ce qui n'est pas dans la liste est refusé. Même à `root`.

Imaginez la personne chargée du ménage, qui possède le passe de tout l'immeuble. Les droits classiques regardent son badge : il ouvre tout, elle passe. AppArmor regarde ce qu'elle est venue faire : « le ménage ? alors les couloirs et le placard à balais. Pas le coffre. » Avec le même badge.

<figure><img src="figures/cloture.svg" alt="Une demande passe d'abord par les droits du fichier, puis par le profil du programme ; il faut deux oui"/><figcaption>Il faut deux « oui » : celui des droits, puis celui du profil</figcaption></figure>

::: info
Les deux contrôles s'ajoutent, ils ne se remplacent pas. Un profil ne **donne** jamais un droit : si Julien n'a pas le droit de lire un fichier, aucun profil ne l'y autorisera. Il ne peut que retirer.
:::

### Il est déjà là

```console
root@srv-tilleuls:~# aa-enabled
Yes
root@srv-tilleuls:~# aa-status | head -n 14
apparmor module is loaded.
11 profiles are loaded.
11 profiles are in enforce mode.
   /usr/bin/man
   /usr/lib/NetworkManager/nm-dhcp-client.action
   /usr/lib/NetworkManager/nm-dhcp-helper
   /usr/lib/connman/scripts/dhclient-script
   /{,usr/}sbin/dhclient
   lsb_release
   man_filter
   man_groff
   nvidia_modprobe
   nvidia_modprobe//kmod
   tcpdump
```

Des profils sont chargés, tous en mode `enforce` : le refus est réel. Vous reconnaissez `tcpdump`, l'outil qui écoute le réseau, et `/usr/bin/man`, la commande qui affiche les manuels. Pourquoi eux ? Parce qu'ils lisent des données venues d'ailleurs, écrites par n'importe qui, avec des droits importants. Un paquet réseau bien tordu, envoyé par un pirate, pourrait détourner `tcpdump`… qui tourne en `root`.

Vérifions que la clôture tient. Je suis `root`, et je demande à `tcpdump` d'écrire dans `/srv` :

```console
root@srv-tilleuls:~# tcpdump -i lo -c 1 -w /srv/capture
tcpdump: /srv/capture: Permission denied
root@srv-tilleuls:~# ls -ld /srv
drwxr-xr-x 5 root root 4096 Dec 23 17:27 /srv
root@srv-tilleuls:~# id -un
root
```

`Permission denied`. À `root`, dans un dossier qui lui appartient. C'est sans doute la première fois que vous voyez cela, et c'est une erreur qui a fait perdre des heures à beaucoup de gens : ils vérifient les droits, qui sont bons, puis recommencent, puis doutent de tout.

::: warning
Retenez ce réflexe : **`root`, des droits corrects, et pourtant `Permission denied` ? Pensez à AppArmor.** Ici, le profil n'autorise que les fichiers en `.pcap` ou `.cap`, `/tmp`, et le dossier personnel de celui qui lance la commande.
:::

### Le petit script de l'accueil

À l'accueil, on a souvent besoin de retrouver un animal. Mais pas question de donner à tout le monde le fichier entier des patients ! Julien a eu une bonne idée : un script qui n'affiche qu'une fiche à la fois, et que `sudo` a le droit de lancer. C'est exactement l'esprit du chapitre 8 : prêter **une** clé, pas le trousseau.

```console
root@srv-tilleuls:~# cat > /usr/local/bin/fiche <<'FIN'
#!/bin/bash
echo "Recherche : $1"
grep -i $1 /srv/dossiers/patients.csv
FIN
root@srv-tilleuls:~# chmod 755 /usr/local/bin/fiche
root@srv-tilleuls:~# echo 'julien ALL=(root) NOPASSWD: /usr/local/bin/fiche' > /etc/sudoers.d/fiche
root@srv-tilleuls:~# chmod 440 /etc/sudoers.d/fiche
root@srv-tilleuls:~# visudo -c
/etc/sudoers: parsed OK
/etc/sudoers.d/README: parsed OK
/etc/sudoers.d/fiche: parsed OK
/etc/sudoers.d/julien-web: parsed OK
```

```console
julien@srv-tilleuls:~$ sudo fiche moka
Recherche : moka
1;Moka;chat;Louise Bernard;06 12 34 56 78;vaccin rage
```

Trois lignes, un usage clair, une règle `sudo` précise. Avant de lire la suite, relisez le script. Voyez-vous le trou ?

::: question
Il n'y a que `grep`, un mot, un fichier… que peut-il arriver ?
:::

Ceci :

```console
julien@srv-tilleuls:~$ sudo fiche "root: /etc/shadow"
Recherche : root: /etc/shadow
/etc/shadow:root:!$6$Ij4XjZGjOOYF9fgr$V7fQPsyKs/dJN70oui3b.CrEiKsKfVc/b5HJ9WUUU0rotks1mJP0vWo.0mrTIbQIto/BmT/C9TzBzdb0ufeWS1:20810:0:99999:7:::
```

Le voilà, le contenu de `/etc/shadow`, offert à un compte ordinaire. Que s'est-il passé ? Dans le script, `$1` n'a **pas de guillemets**. Le shell a donc coupé le texte à l'espace, et `grep` a reçu deux choses : le mot à chercher, `root:`, et un fichier de plus à fouiller, `/etc/shadow`. Il a obéi, avec les droits de `root`.

C'est une erreur minuscule. Elle se trouve dans des milliers de scripts, y compris, un jour, dans l'un des vôtres. Bien sûr, nous allons la corriger. Mais je préfère vous montrer d'abord comment y **survivre** : le jour où vous écrirez ce bogue, vous ne le saurez pas.

### Apprendre sans mordre

Un profil est un simple fichier texte, rangé dans `/etc/apparmor.d`. Son nom est le chemin du programme, avec des points à la place des barres. Écrivons le plus petit possible :

```console
root@srv-tilleuls:~# cat > /etc/apparmor.d/usr.local.bin.fiche <<'FIN'
abi <abi/3.0>,
include <tunables/global>

/usr/local/bin/fiche flags=(complain) {
  include <abstractions/base>
  include <abstractions/bash>

  /usr/local/bin/fiche r,
}
FIN
root@srv-tilleuls:~# apparmor_parser -r /etc/apparmor.d/usr.local.bin.fiche
root@srv-tilleuls:~# aa-status --complaining
1
```

Lisons-le de haut en bas :

| Ligne | Ce qu'elle dit |
|-------|----------------|
| `abi <abi/3.0>,` | la version du langage employée |
| `include <tunables/global>` | des mots tout faits, comme `@{HOME}` |
| `/usr/local/bin/fiche … { }` | le programme concerné, et entre accolades, ce qu'il a le droit de faire |
| `flags=(complain)` | pour l'instant, on **note** sans rien refuser |
| `include <abstractions/base>` | ce dont tout programme a besoin : ses bibliothèques, l'heure, la langue |
| `include <abstractions/bash>` | ce dont `bash` a besoin en plus |
| `/usr/local/bin/fiche r,` | lire (`r`, *read*) son propre texte |

Chaque règle se termine par une **virgule**, même la dernière. C'est la faute de frappe préférée des débutants, et nous la ferons exprès dans un instant.

`apparmor_parser -r` donne le profil au noyau (`-r` comme *replace* : il remplace l'ancien s'il existait). Et `--complaining` compte les profils qui observent sans mordre : un, le nôtre.

Maintenant, laissons le programme travailler normalement, et lisons ce que le noyau a noté :

```console
root@srv-tilleuls:~# fiche moka
Recherche : moka
1;Moka;chat;Louise Bernard;06 12 34 56 78;vaccin rage
root@srv-tilleuls:~# grep 'apparmor="ALLOWED"' /var/log/audit/audit.log | grep -o 'operation=.* denied_mask="[a-z]*"' | cut -d ' ' -f 1,3,6
operation="exec" name="/usr/bin/grep" requested_mask="x"
operation="file_mmap" name="/usr/bin/grep" requested_mask="rm"
operation="open" name="/etc/ld.so.cache" requested_mask="r"
operation="open" name="/usr/lib/x86_64-linux-gnu/libc.so.6" requested_mask="r"
operation="file_mmap" name="/usr/lib/x86_64-linux-gnu/libc.so.6" requested_mask="m"
operation="open" name="/srv/dossiers/patients.csv" requested_mask="r"
```

La fiche de Moka s'est affichée : rien n'a été bloqué. Mais chaque ligne `ALLOWED` dit « ton profil ne le prévoyait pas ; je l'aurais refusé ». C'est notre liste de courses : lancer `grep`, et lire `patients.csv`. C'est tout ce que ce script fait dans la vie.

::: info
Sur un gros programme, on laisse le profil en `complain` plusieurs jours, et l'on fait lire les journaux par `aa-logprof` (paquet `apparmor-utils`), qui propose les règles une par une. Pour trois lignes de script, vos yeux suffisent.
:::

### Fermer la clôture

Deux règles de plus, et surtout, `flags=(complain)` disparaît :

```console
root@srv-tilleuls:~# cat > /etc/apparmor.d/usr.local.bin.fiche <<'FIN'
abi <abi/3.0>,
include <tunables/global>

/usr/local/bin/fiche {
  include <abstractions/base>
  include <abstractions/bash>

  /usr/local/bin/fiche r,
  /usr/bin/grep ix,
  /srv/dossiers/patients.csv r,
}
FIN
root@srv-tilleuls:~# apparmor_parser -r /etc/apparmor.d/usr.local.bin.fiche
root@srv-tilleuls:~# grep fiche /sys/kernel/security/apparmor/profiles
/usr/local/bin/fiche (enforce)
/usr/local/bin/fiche//null-/usr/bin/grep (complain)
```

Le nôtre est passé en `enforce`. (La seconde ligne, `fiche//null-…`, est un brouillon que le noyau s'était fait tout à l'heure pour suivre `grep` pendant qu'il observait. Il disparaîtra au prochain démarrage.)

Une nouveauté dans les règles : `ix`. Le `x` autorise à **lancer** un programme, et la lettre qui le précède dit sous quelle surveillance. Avec `i` comme *inherit*, hériter, `grep` tourne **sous le même profil** que le script. S'il pouvait en sortir, notre clôture aurait un portillon grand ouvert.

Rejouons les deux scènes, l'honnête et l'autre :

```console
julien@srv-tilleuls:~$ sudo fiche moka
Recherche : moka
1;Moka;chat;Louise Bernard;06 12 34 56 78;vaccin rage
julien@srv-tilleuls:~$ sudo fiche "root: /etc/shadow"
Recherche : root: /etc/shadow
grep: /etc/shadow: Permission denied
```

Moka répond toujours présente. Et l'attaque ? Le trou est **encore dans le script**, rien n'a été corrigé, `grep` est toujours lancé par `root`… et il se casse les dents : `/etc/shadow: Permission denied`.

Prenez une seconde pour mesurer ce qui vient d'arriver. Nous n'avons pas trouvé le bogue, nous ne l'avons pas réparé, et pourtant il ne sert plus à rien.

Mieux : la tentative a laissé une trace.

```console
root@srv-tilleuls:~# grep 'apparmor="DENIED"' /var/log/audit/audit.log | tail -n 1
type=AVC msg=audit(1798046916.831:226): apparmor="DENIED" operation="open" profile="/usr/local/bin/fiche" name="/etc/shadow" pid=825 comm="grep" requested_mask="r" denied_mask="r" fsuid=0 ouid=0FSUID="root" OUID="root"
```

Tout y est : le profil, le fichier visé, le programme (`comm`), ce qui était demandé (`r`), et `fsuid=0` : oui, c'était bien `root`. Une ligne `DENIED` sur `/etc/shadow` n'arrive pas par hasard. Elle mérite un message d'alerte, comme ceux du chapitre 26.

### Les deux pièges

**La virgule.** Enlevons celle de la dernière règle, sur une copie :

```console
root@srv-tilleuls:~# sed 's/patients.csv r,/patients.csv r/' /etc/apparmor.d/usr.local.bin.fiche > /root/essai
root@srv-tilleuls:~# apparmor_parser -r /root/essai
AppArmor parser error for /root/essai in profile /root/essai at line 11: syntax error, unexpected TOK_CLOSE
root@srv-tilleuls:~# rm /root/essai
root@srv-tilleuls:~# aa-status --enforced
12
```

`apparmor_parser` montre la ligne **11** alors que la faute est à la ligne 10 : il s'est aperçu du problème en tombant sur l'accolade. Quand il se plaint d'une ligne qui a l'air parfaite, regardez toujours celle du dessus. Et remarquez que le nombre de profils n'a pas bougé : un profil illisible n'est jamais chargé, l'ancien reste en place.

**Le nom.** Un profil s'attache à un **chemin**, pas à un contenu :

```console
root@srv-tilleuls:~# cp /usr/local/bin/fiche /root/fiche
root@srv-tilleuls:~# /root/fiche "root: /etc/shadow" | tail -n 1 | cut -c 1-17
/etc/shadow:root:
root@srv-tilleuls:~# rm /root/fiche
```

La copie s'appelle autrement, elle n'a pas de profil, et `root` a retrouvé tous ses pouvoirs. Est-ce grave ici ? Non : la règle `sudo` ne prête que `/usr/local/bin/fiche`, et ce dossier n'est modifiable que par `root`. Mais retenez-le : une clôture ne protège que la maison qu'elle entoure.

### Et maintenant, on répare

La clôture a tenu ; ce n'est pas une raison pour laisser le trou. Des guillemets autour de `$1`, et `--` pour dire à `grep` « plus aucune option après ceci » :

```console
root@srv-tilleuls:~# sed -i 's/grep -i $1/grep -i -- "$1"/' /usr/local/bin/fiche
root@srv-tilleuls:~# cat /usr/local/bin/fiche
#!/bin/bash
echo "Recherche : $1"
grep -i -- "$1" /srv/dossiers/patients.csv
root@srv-tilleuls:~# fiche 'root: /etc/shadow'
Recherche : root: /etc/shadow
```

Plus de refus dans la réponse : `grep` cherche désormais le texte `root: /etc/shadow`, d'un seul tenant, dans le seul fichier prévu. Il ne trouve rien, et il a raison.

Voilà ce qu'on appelle la **défense en profondeur**, et nous la pratiquons sans la nommer depuis le chapitre 1. Le script est réparé. S'il cachait un second trou, le profil tiendrait. Et si le profil était mal écrit, la règle `sudo` ne prêterait encore que ce programme. Il faudrait se tromper trois fois.

### Cage ou clôture ?

::: question
`systemd` au chapitre 33, AppArmor ici : lequel choisir ?
:::

Les deux, pour des métiers différents :

| | La cage de `systemd` | La clôture d'AppArmor |
|---|---|---|
| Protège | un service | n'importe quel programme, lancé par n'importe qui |
| Se règle par | de grandes idées : « pas de réseau », « disque en lecture seule » | des chemins précis, un par un |
| Demande | dix minutes | une demi-journée pour un gros programme |
| À utiliser pour | tous vos services | ce qui tourne en `root` et lit des données venues d'ailleurs |

Sur d'autres systèmes, comme Red Hat, le même rôle est tenu par **SELinux**. Il est plus complet, et nettement plus difficile à apprendre. L'idée, elle, est la même : ne pas demander seulement *qui*, mais aussi *quoi*.

::: summary
- Les droits `rwx` demandent **qui** ; AppArmor demande **quel programme**. Il faut deux oui.
- `root`, des droits corrects et `Permission denied` : pensez à AppArmor.
- `aa-status` liste les profils ; `/etc/apparmor.d` les contient ; `apparmor_parser -r` les charge.
- `flags=(complain)` : on note (`ALLOWED`). Sans lui : on refuse (`DENIED`). Commencez toujours par le premier.
- Chaque règle finit par une virgule. `r` lire, `w` écrire, `ix` lancer sous le même profil.
- Un profil suit un chemin : une copie ailleurs n'est pas protégée.
- Dans un script, `"$1"` entre guillemets, toujours.
- On répare le trou **et** on garde la clôture.
:::
