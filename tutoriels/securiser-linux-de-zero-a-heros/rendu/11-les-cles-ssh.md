## Les clés SSH

Au chapitre 6, nous avons vu qu'un mot de passe, même long, a deux défauts gênants : il voyage jusqu'au serveur à chaque connexion (dans un tuyau chiffré, certes), et il se devine, pour peu qu'un robot ait assez de temps devant lui. Il existe une bien meilleure façon de prouver son identité à un serveur SSH : la **clé**.

Reprenons l'image de la clé de maison. Avec un mot de passe, vous criez un code à travers la porte, et le gardien vous ouvre s'il est bon. Avec une clé SSH, vous montrez que vous possédez un objet que vous seul avez, sans jamais le donner à personne. Le serveur, lui, ne garde qu'une **serrure** correspondant à votre clé : la voler ne permet pas d'ouvrir la porte.

Dans ce chapitre, Camille va se fabriquer une paire de clés sur son poste, `PC-ADMIN`, installer la serrure sur le serveur, puis se connecter sans plus jamais taper son mot de passe de session.

### Une paire de clés

Une paire de clés SSH, ce sont deux fichiers qui vont ensemble :

- la clé **privée**, qui reste sur votre poste et que personne d'autre ne doit jamais voir ;
- la clé **publique**, qui n'a rien de secret : on la dépose sur chaque serveur où l'on veut se connecter. C'est la serrure.

Quand vous vous connectez, le serveur vous envoie un défi, un message tiré au hasard, et vous demande de le **signer** avec votre clé privée. Il vérifie la signature avec la clé publique qu'il possède : si elle est bonne, c'est que vous détenez la clé privée, et il vous laisse entrer. Votre clé privée n'a jamais quitté votre poste, et rien de ce qui a circulé sur le réseau ne permet de la reconstituer. Un pirate qui a vu passer la signature n'en tire rien : au prochain défi, elle ne vaudra plus.

Sur `PC-ADMIN`, Camille travaille avec le compte `user`. Il n'a pas encore de dossier `~/.ssh`, où l'on range tout ce qui concerne SSH :

```console
user@pc-admin:~$ whoami
user
user@pc-admin:~$ ls -la ~/.ssh
ls: cannot access '/home/user/.ssh': No such file or directory
```

### Fabriquer ses clés : ssh-keygen

La commande `ssh-keygen` fabrique une paire de clés. Trois options nous intéressent :

| Option | Rôle |
|--------|------|
| `-t ed25519` | le type de clé ; `ed25519` est moderne, rapide et sûr, c'est le bon choix aujourd'hui |
| `-C camille@pc-admin` | un commentaire, pour reconnaître la clé parmi d'autres sur le serveur |
| `-f ~/.ssh/id_ed25519` | le fichier de la clé privée ; la clé publique prendra le même nom, avec `.pub` en plus |

Et une quatrième, `-N`, qui donne la **phrase de passe** qui protégera la clé privée. Lancée sans `-N`, la commande vous la demande deux fois, sans l'afficher ; je la fournis ici dans la commande pour que l'exemple tienne en une ligne, mais tapez-la plutôt quand on vous la demande :

```console
user@pc-admin:~$ ssh-keygen -t ed25519 -N 'Le chat de Moka dort au soleil' -C camille@pc-admin -f ~/.ssh/id_ed25519
Generating public/private ed25519 key pair.
Created directory '/home/user/.ssh'.
Your identification has been saved in /home/user/.ssh/id_ed25519
Your public key has been saved in /home/user/.ssh/id_ed25519.pub
The key fingerprint is:
SHA256:zDb7ETuw9PS/K8xBwAPs0O9Qoq/4PjuNW+fRIoe5TAo camille@pc-admin
The key's randomart image is:
+--[ED25519 256]--+
|       o.o       |
|      . + =      |
|       + + o     |
|      .oo . .    |
|       .Soo.     |
|       o.X.=.    |
|    E. +O Xoo.   |
|    ..==.B =+.   |
|     o*=o o  .+o |
+----[SHA256]-----+
```

`ssh-keygen` a créé le dossier `~/.ssh`, puis les deux fichiers. L'**empreinte** de la clé (*fingerprint*) est son résumé, comme pour les clés d'hôte du chapitre précédent. Le dessin bizarre, le *randomart*, est une autre façon de représenter la même empreinte, plus facile à comparer d'un coup d'œil ; vous pouvez l'ignorer.

::: question
Une phrase de passe sur la clé ? Mais je croyais qu'on voulait se débarrasser des mots de passe !
:::

On veut surtout qu'ils ne voyagent plus jusqu'au serveur, et qu'on ne puisse plus les deviner à distance. La phrase de passe, elle, ne quitte jamais votre poste : elle sert à **chiffrer** la clé privée sur votre disque. Si quelqu'un vole votre ordinateur portable ou une sauvegarde de votre dossier personnel, il ne pourra rien faire de la clé sans la phrase. C'est votre dernière ligne de défense : ne la laissez pas vide.

Regardons ce que nous avons obtenu :

```console
user@pc-admin:~$ ls -l ~/.ssh
total 8
-rw------- 1 user user 464 Dec 19 16:45 id_ed25519
-rw-r--r-- 1 user user  98 Dec 19 16:45 id_ed25519.pub
user@pc-admin:~$ cat ~/.ssh/id_ed25519.pub
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICkmh0xB1vzVVR1I56ZxsIUqSGorp8jk8u1NSh6vBHMw camille@pc-admin
```

Remarquez les droits : la clé privée est en `rw-------` (`600`), lisible par vous seul ; la clé publique, elle, est lisible par tous, puisqu'elle n'a rien de secret. Son contenu tient sur une ligne : le type de clé, la clé elle-même encodée en caractères lisibles, et le commentaire.

::: warning
La clé privée ne se copie **jamais** ailleurs que sur vos propres machines, ne s'envoie jamais par courriel et ne se dépose jamais sur un serveur. Si vous pensez qu'elle a été volée, fabriquez-en une nouvelle et retirez l'ancienne clé publique de tous les serveurs. C'est l'une des forces des clés : on peut en retirer une sans toucher aux autres.
:::

### Installer la serrure : ssh-copy-id

Pour que le serveur accepte notre clé, il faut ajouter la clé publique au fichier `~/.ssh/authorized_keys` (« clés autorisées ») du compte auquel on veut se connecter, sur le serveur. On pourrait le faire à la main, mais la commande `ssh-copy-id` s'en charge très bien : elle se connecte une dernière fois avec le mot de passe, dépose la clé et règle les droits.

```console
user@pc-admin:~$ sshpass -p Camille2024 ssh-copy-id -i ~/.ssh/id_ed25519.pub camille@srv-tilleuls
/usr/bin/ssh-copy-id: INFO: Source of key(s) to be installed: "/home/user/.ssh/id_ed25519.pub"
/usr/bin/ssh-copy-id: INFO: attempting to log in with the new key(s), to filter out any that are already installed
/usr/bin/ssh-copy-id: INFO: 1 key(s) remain to be installed -- if you are prompted now it is to install the new keys

Number of key(s) added: 1

Now try logging into the machine, with:   "ssh 'camille@srv-tilleuls'"
and check to make sure that only the key(s) you wanted were added.
```

`Number of key(s) added: 1` : la serrure est posée. Allons voir de l'autre côté, sur `SRV-TILLEULS`, dans le compte de Camille :

```console
camille@srv-tilleuls:~$ ls -ld ~/.ssh
drwx------ 2 camille camille 4096 Dec 19 16:45 /home/camille/.ssh
camille@srv-tilleuls:~$ ls -l ~/.ssh
total 4
-rw------- 1 camille camille 98 Dec 19 16:45 authorized_keys
camille@srv-tilleuls:~$ cat ~/.ssh/authorized_keys
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICkmh0xB1vzVVR1I56ZxsIUqSGorp8jk8u1NSh6vBHMw camille@pc-admin
```

Le dossier `~/.ssh` est en `drwx------` et le fichier `authorized_keys` en `rw-------`. Ces droits ne sont pas un détail : si d'autres utilisateurs pouvaient écrire dans ce fichier, ils pourraient y ajouter **leur** clé et se connecter sous l'identité de Camille. Le serveur SSH le sait, et il refuse d'utiliser un `authorized_keys` trop ouvert. On reconnaît, dans le fichier, la ligne de notre clé publique, commentaire compris.

### Se connecter avec sa clé

Essayons :

```console
user@pc-admin:~$ ssh camille@srv-tilleuls hostname
Enter passphrase for key '/home/user/.ssh/id_ed25519':
srv-tilleuls
```

Le serveur n'a pas demandé le mot de passe de Camille. C'est le client `ssh` qui demande la phrase de passe, pour déchiffrer la clé privée sur le poste, puis signe le défi du serveur avec elle. Rien de ce que vous avez tapé n'a quitté `PC-ADMIN`.

::: info
Si `ssh` vous demande `camille@srv-tilleuls's password:` au lieu de la phrase de passe, c'est que la clé n'a pas été acceptée : mauvais compte, mauvais fichier, ou droits trop ouverts sur `~/.ssh`. Lancez `ssh -v` (*verbose*) : il raconte en détail ce qu'il essaie, et pourquoi le serveur refuse.
:::

### L'agent SSH

Taper sa phrase de passe à chaque connexion devient vite pénible quand on administre plusieurs serveurs. L'**agent SSH** règle ce problème : c'est un petit programme qui garde vos clés **déchiffrées en mémoire** le temps de votre session, et qui signe les défis à la place de `ssh`. On le démarre avec `ssh-agent`, on lui confie une clé avec `ssh-add` (qui demande la phrase de passe une seule fois), et `ssh-add -l` liste les clés qu'il détient :

```console
user@pc-admin:~$ eval $(ssh-agent)
Agent pid 52
user@pc-admin:~$ ssh-add ~/.ssh/id_ed25519
Enter passphrase for /home/user/.ssh/id_ed25519:
Identity added: /home/user/.ssh/id_ed25519 (camille@pc-admin)
user@pc-admin:~$ ssh-add -l
256 SHA256:zDb7ETuw9PS/K8xBwAPs0O9Qoq/4PjuNW+fRIoe5TAo camille@pc-admin (ED25519)
user@pc-admin:~$ ssh camille@srv-tilleuls hostname
srv-tilleuls
```

La connexion suivante n'a rien demandé du tout : c'est l'agent qui a signé. Sur un poste de travail avec un environnement graphique, Ubuntu démarre un agent tout seul à l'ouverture de session ; vous n'avez alors que `ssh-add` à taper.

::: warning
Pratique, l'agent a son revers : tant qu'il tourne, quiconque prend le contrôle de votre session peut l'utiliser pour se connecter à vos serveurs. Verrouillez votre écran quand vous vous absentez, et videz l'agent en fin de journée avec `ssh-add -D`.
:::

Notre clé fonctionne. Mais pour l'instant, rien n'empêche un pirate d'essayer des mots de passe sur le serveur, comme au chapitre 6 : la porte du mot de passe est toujours ouverte, à côté de celle de la clé. Nous la fermerons au chapitre suivant.

::: summary
- Une paire de clés SSH comprend une clé **privée**, qui ne quitte jamais votre poste, et une clé **publique**, qu'on dépose sur les serveurs.
- `ssh-keygen -t ed25519 -C commentaire -f ~/.ssh/id_ed25519` fabrique une paire ; protégez toujours la clé privée par une **phrase de passe**.
- `ssh-copy-id compte@serveur` ajoute la clé publique au fichier `~/.ssh/authorized_keys` du compte, sur le serveur.
- `~/.ssh` doit être en `700` et `authorized_keys` en `600`, sinon le serveur refuse la clé.
- À la connexion, `ssh` demande la phrase de passe de la clé ; rien de secret ne quitte le poste.
- `ssh-agent` garde les clés déchiffrées en mémoire, `ssh-add` lui en confie une, `ssh-add -l` les liste et `ssh-add -D` les retire toutes.
:::
