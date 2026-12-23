# Partie 3 : SSH, la porte d'entrée {.part}

::: part-intro
Un serveur se trouve rarement à portée de main : il est dans une baie, dans une autre ville, ou chez un hébergeur. On l'administre à distance, et sous Linux, la porte qui permet de le faire s'appelle SSH. C'est aussi la porte que les pirates essaient en premier, nous l'avons vu dès le chapitre 1. Dans cette partie, nous allons comprendre comment SSH protège une connexion, remplacer les mots de passe par des clés, durcir la configuration du serveur, puis installer un gardien, Fail2ban, qui bannit les visiteurs trop insistants. Nous finirons par un TP qui transforme la porte en porte blindée.
:::

## Comment fonctionne SSH

Imaginez que vous deviez donner des instructions au gardien d'un entrepôt situé à l'autre bout du pays. Vous pourriez lui téléphoner. Mais si la ligne est écoutée, l'espion entend tout : vos instructions, et surtout le code de l'alarme que vous lui dictez. Il vous faudrait une ligne **chiffrée**, sur laquelle personne ne peut écouter, et un moyen d'être sûr que c'est bien le gardien qui décroche, et non un imposteur.

SSH (*Secure SHell*, « shell sécurisé ») est exactement cela pour un serveur : un tuyau chiffré entre votre poste et la machine, au bout duquel vous tapez des commandes comme si vous étiez assis devant. Avant lui, on utilisait Telnet, qui faisait la même chose… mais en clair : mot de passe compris, tout passait sur le réseau tel quel. Nous verrons dans la partie 5 ce que donne un protocole en clair entre les mains d'un espion.

Dans ce chapitre, nous allons regarder SSH fonctionner, côté serveur et côté client, sans rien modifier encore. Comprendre avant de durcir : c'est la devise de ce cours.

### Un client, un serveur

SSH fonctionne en **client-serveur**. Sur `SRV-TILLEULS` tourne un programme serveur, `sshd` (le `d` final signifie *daemon*, c'est-à-dire un service qui tourne en arrière-plan). Il attend les connexions sur le **port 22**, le port réservé à SSH. Sur votre poste, le programme client s'appelle simplement `ssh`.

Vérifions que le serveur écoute bien. La commande `ss` (que nous avons utilisée au chapitre 4) liste les ports ouverts ; filtrons le port 22 :

```console
root@srv-tilleuls:/srv/dossiers# ss -tlnp | grep :22
LISTEN 0      128          0.0.0.0:22        0.0.0.0:*    users:(("sshd",pid=46,fd=3))
LISTEN 0      128             [::]:22           [::]:*    users:(("sshd",pid=46,fd=4))
```

`sshd` écoute sur `0.0.0.0:22`, c'est-à-dire sur toutes les adresses IPv4 de la machine, et sur `[::]:22`, son équivalent en IPv6. Autrement dit, n'importe qui pouvant joindre le serveur peut frapper à cette porte. Retenez-le : nous y reviendrons au chapitre 12, puis dans la partie 4 consacrée au pare-feu.

### Qui êtes-vous, serveur ?

Revenons à notre gardien d'entrepôt. Avant de lui dicter le code de l'alarme, vous voulez être sûr que c'est bien lui au bout du fil. SSH règle ce problème avec une **clé d'hôte** (*host key*) : chaque serveur possède une paire de clés qui lui est propre, générée au moment de son installation, et dont il se sert pour prouver son identité à chaque connexion.

Nous verrons au chapitre 24 comment fonctionnent ces paires de clés. Pour l'instant, retenez qu'une paire de clés comprend deux moitiés : une clé **privée**, que le serveur garde jalousement, et une clé **publique**, qu'il montre à tout le monde. Ce qu'on signe avec la clé privée, n'importe qui peut le vérifier avec la clé publique, mais seul le détenteur de la clé privée peut le signer.

Les clés d'hôte se trouvent dans `/etc/ssh`. Il y en a une par algorithme ; regardons les clés publiques, et affichons l'**empreinte** de la plus moderne, la clé `ed25519` :

```console
root@srv-tilleuls:/srv/dossiers# ls /etc/ssh/*.pub
/etc/ssh/ssh_host_ecdsa_key.pub    /etc/ssh/ssh_host_rsa_key.pub
/etc/ssh/ssh_host_ed25519_key.pub
root@srv-tilleuls:/srv/dossiers# ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
256 SHA256:iE++F0hr+pW9JwRYeGV4jN5uGNHwS/9Z965f3cfpXSE root@Server1 (ED25519)
```

Une empreinte (*fingerprint*) est un résumé court de la clé publique, plus facile à comparer à l'œil que la clé entière. `SHA256:` indique comment elle a été calculée ; la longue suite de caractères qui suit est le résumé lui-même. Le `256` du début est la taille de la clé, en bits.

::: question
Et ce `root@Server1` à la fin ? Notre serveur s'appelle `srv-tilleuls` !
:::

C'est un simple commentaire, qui rappelle sur quelle machine la clé a été créée. Les clés d'hôte sont générées une fois pour toutes, au premier démarrage du serveur ; à ce moment-là, la machine portait encore son nom d'origine, `Server1`, avant qu'on la rebaptise. Le commentaire n'a aucune importance pour la sécurité : seule compte la clé elle-même.

Et côté client ? La première fois que vous vous connectez à un serveur, `ssh` vous prévient qu'il ne connaît pas encore son identité (*The authenticity of host … can't be established*), vous montre l'empreinte de sa clé, et vous demande si vous voulez continuer : `yes`, `no`, ou l'empreinte attendue, si vous l'avez sous la main. On peut aussi lui demander d'être intransigeant, avec l'option `StrictHostKeyChecking=yes` : il refuse alors tout serveur qu'il ne connaît pas déjà, sans même poser la question. Essayons depuis `SRV-SAUVEGARDE`, qui ne s'est encore jamais connecté au serveur de la clinique :

```console
root@srv-sauvegarde:~# ssh -o StrictHostKeyChecking=yes camille@srv-tilleuls
No ED25519 host key is known for srv-tilleuls and you have requested strict checking.
Host key verification failed.
```

Pas de clé connue pour `srv-tilleuls`, donc pas de connexion : `Host key verification failed`. C'est le réglage qu'on choisit pour les scripts qui tournent sans personne devant l'écran.

En temps normal, si vous répondez `yes` à la question, le client enregistre la clé dans le fichier `~/.ssh/known_hosts` (« hôtes connus ») et ne vous posera plus la question. Nous nous sommes déjà connectés à `SRV-TILLEULS` depuis `PC-ADMIN` au chapitre 5 : sa clé y est donc enregistrée. La commande `ssh-keygen -F` la retrouve, et l'option `-l` en affiche l'empreinte :

```console
root@pc-admin:~# ssh-keygen -F srv-tilleuls -l
# Host srv-tilleuls found: line 1
srv-tilleuls ED25519 SHA256:iE++F0hr+pW9JwRYeGV4jN5uGNHwS/9Z965f3cfpXSE
```

C'est la même empreinte que celle que nous venons de lire sur le serveur, `868cd734e3fdb7ddda8fc28bb42ea3f3424614ac0924ce98c98712f3dec752c5`. Tout va bien.

::: warning
Cette question de la première connexion n'est **pas** une formalité. C'est le seul moment où vous pouvez démasquer un imposteur qui se ferait passer pour votre serveur : comparez l'empreinte affichée avec celle que vous a donnée l'administrateur du serveur (ou que vous avez lue vous-même dessus, comme nous venons de le faire). Ensuite, si la clé d'un serveur connu change un jour, `ssh` refusera de se connecter avec un gros avertissement, `WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!`. Ne l'ignorez jamais : soit le serveur a été réinstallé, soit quelqu'un essaie de se glisser entre vous et lui.
:::

### Qui êtes-vous, utilisateur ?

Le serveur a prouvé son identité ; c'est maintenant à vous de prouver la vôtre. Il existe plusieurs méthodes. Pour l'instant, à la clinique, c'est le **mot de passe** qui est utilisé : le client l'envoie au serveur, à l'intérieur du tuyau chiffré, et le serveur le vérifie comme pour une connexion sur place (c'est PAM qui s'en charge, avec les règles que nous avons posées au chapitre 6).

Une fois connecté, on peut ouvrir un terminal sur le serveur, ou simplement lui faire exécuter une commande, qu'on ajoute à la fin de la commande `ssh`. C'est très pratique pour les vérifications rapides. Je fournis ici le mot de passe avec `sshpass`, pour que l'exemple tienne en une ligne ; vous, tapez-le quand `ssh` vous le demande :

```console
root@pc-admin:~# sshpass -p Camille2024 ssh camille@srv-tilleuls 'hostname; whoami; uptime'
srv-tilleuls
camille
 22:57:47 up 0 min,  1 user,  load average: 0.00, 0.00, 0.00
```

Les trois commandes se sont exécutées sur `SRV-TILLEULS`, sous l'identité de Camille, et leur résultat est revenu dans votre terminal par le tuyau chiffré.

::: info
`sshpass` est une facilité pour les exemples du livre et les scripts de test, pas un outil d'administration : le mot de passe apparaît en clair dans la commande, donc dans l'historique et dans la liste des processus. Au chapitre suivant, nous nous débarrasserons de toute façon des mots de passe.
:::

### La configuration du serveur

Le comportement de `sshd` est réglé par le fichier `/etc/ssh/sshd_config`. Il est long, mais presque tout y est en commentaire : les options commentées gardent leur valeur par défaut. Voici ce qui reste quand on retire les commentaires :

```console
root@srv-tilleuls:/srv/dossiers# grep -Ev '^#|^$' /etc/ssh/sshd_config
Include /etc/ssh/sshd_config.d/*.conf
PermitRootLogin yes
KbdInteractiveAuthentication no
UsePAM yes
X11Forwarding yes
PrintMotd no
AcceptEnv LANG LC_*
Subsystem       sftp    /usr/lib/openssh/sftp-server
```

Quelques lignes méritent déjà notre attention :

| Ligne | Signification |
|-------|---------------|
| `Include /etc/ssh/sshd_config.d/*.conf` | lit aussi les fichiers de ce dossier, comme `sudoers.d` au chapitre 8 |
| `PermitRootLogin yes` | `root` peut se connecter directement : c'est la faille du chapitre 1 |
| `KbdInteractiveAuthentication no` | désactive une méthode d'authentification interactive que nous n'utilisons pas |
| `UsePAM yes` | confie la vérification des mots de passe à PAM |
| `X11Forwarding yes` | permet d'afficher des fenêtres graphiques du serveur, inutile sur un serveur sans écran |

Vous l'avez remarqué : l'option qui autorise les mots de passe n'apparaît nulle part. Elle garde donc sa valeur par défaut, `yes`, comme nous l'avons vu au chapitre 4 avec `sshd -T`. Nous corrigerons tout cela au chapitre 12.

### Les traces

Chaque connexion laisse une trace dans le journal d'authentification, `/var/log/auth.log`. Voici celle de Camille, il y a quelques instants :

```console
root@srv-tilleuls:/srv/dossiers# grep 'Accepted password for camille from 192\.168\.10\.10' /var/log/auth.log | tail -n 1
Dec 23 22:57:47 srv-tilleuls sshd[135]: Accepted password for camille from 192.168.10.10 port 52078 ssh2
```

On y lit la date, le nom de la machine, le programme (`sshd`) et son numéro de processus, puis l'essentiel : `Accepted password for camille from 192.168.10.10`, soit la méthode utilisée, le compte et l'adresse d'où venait la connexion. Le `port` qui suit est le port choisi par le client pour cette connexion, sans intérêt pour nous. Ces lignes seront la matière première de Fail2ban au chapitre 13.

::: summary
- SSH ouvre un tuyau **chiffré** entre un client (`ssh`) et un serveur (`sshd`), qui écoute par défaut sur le port 22.
- Le serveur prouve son identité avec sa **clé d'hôte** ; le client mémorise l'empreinte des serveurs connus dans `~/.ssh/known_hosts`.
- À la première connexion, comparez l'empreinte affichée avec celle du serveur (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`) ; un changement d'empreinte ultérieur doit toujours vous alarmer.
- L'utilisateur prouve ensuite la sienne ; à la clinique, pour l'instant, par mot de passe.
- `ssh compte@serveur 'commande'` exécute une commande à distance.
- La configuration du serveur est dans `/etc/ssh/sshd_config` ; les connexions sont tracées dans `/var/log/auth.log`.
:::
