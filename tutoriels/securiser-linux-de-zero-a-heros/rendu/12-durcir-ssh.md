## Durcir le serveur SSH

À la fin du chapitre précédent, Camille se connectait à `SRV-TILLEULS` avec sa clé, sans taper le moindre mot de passe de session. C'est très bien, mais le serveur, lui, accepte toujours les mots de passe : la porte blindée a été posée **à côté** de la vieille porte en bois, qui reste grande ouverte. Le robot du chapitre 1 peut continuer à essayer des mots de passe, et il peut toujours viser le compte `root`.

Dans ce chapitre, nous allons régler le serveur SSH pour qu'il n'accepte plus que ce que nous avons décidé : des clés, pour une liste de comptes choisie, et jamais `root`. Ce réglage tient en quelques lignes, mais une faute de frappe peut vous enfermer dehors : nous allons donc avancer prudemment, en testant chaque étape.

### Ce que pense vraiment le serveur

Au chapitre 10, nous avons lu `/etc/ssh/sshd_config` en filtrant les commentaires. Ce fichier ne dit pourtant pas tout : une directive absente prend sa **valeur par défaut**, qui n'est écrite nulle part dans le fichier. Pour savoir ce que le serveur applique réellement, on lui pose la question avec `sshd -T` (*test étendu*) : il lit toute sa configuration et affiche la valeur **effective** de chaque directive, en minuscules. La liste est longue ; filtrons celles qui nous intéressent :

```console
root@srv-tilleuls:/srv/dossiers# sshd -T | grep -Ei '^(permitrootlogin|passwordauthentication|pubkeyauthentication|kbdinteractiveauthentication|maxauthtries|logingracetime|x11forwarding|allowusers)'
logingracetime 120
maxauthtries 6
permitrootlogin yes
pubkeyauthentication yes
passwordauthentication yes
kbdinteractiveauthentication no
x11forwarding yes
```

Voici ce que nous voyons, et pourquoi c'est inquiétant :

| Directive | Valeur | Ce qu'elle veut dire |
|-----------|--------|----------------------|
| `permitrootlogin` | `yes` | `root` peut se connecter directement, avec un mot de passe |
| `passwordauthentication` | `yes` | les mots de passe sont acceptés |
| `pubkeyauthentication` | `yes` | les clés sont acceptées (tant mieux) |
| `kbdinteractiveauthentication` | `no` | une autre forme de questions-réponses, déjà coupée par Ubuntu |
| `maxauthtries` | `6` | six essais par connexion avant d'être mis dehors |
| `logingracetime` | `120` | deux minutes pour s'authentifier |
| `x11forwarding` | `yes` | le transport d'applications graphiques, inutile sur un serveur |

Aucune ligne `allowusers` n'apparaît : n'importe quel compte du serveur peut tenter sa chance.

### Où écrire nos réglages

Regardez à nouveau la première ligne utile de `sshd_config`, que nous avions vue au chapitre 10 :

```
Include /etc/ssh/sshd_config.d/*.conf
```

Elle dit au serveur de lire, à cet endroit précis, tous les fichiers `.conf` du dossier `/etc/ssh/sshd_config.d`. Et `sshd` a une règle qu'il faut connaître : pour la plupart des directives, **c'est la première valeur lue qui gagne**. Comme l'`Include` se trouve tout en haut du fichier, ce que nous écrirons dans `sshd_config.d` passera avant le reste de `sshd_config`, y compris avant le `PermitRootLogin yes` qui y traîne.

C'est la façon propre de faire : on ne touche pas au fichier livré par Ubuntu, qu'une mise à jour pourrait vouloir remplacer, et tous nos réglages tiennent dans un seul petit fichier, facile à relire, à sauvegarder et à copier sur un autre serveur. Les fichiers sont lus par ordre alphabétique ; un numéro en tête de nom, comme `10-`, permet de choisir l'ordre.

### La faute de frappe qui enferme dehors

Commençons par une erreur, volontaire. Je veux interdire `root`, mais je tape trop vite :

```console
root@srv-tilleuls:/srv/dossiers# tee /etc/ssh/sshd_config.d/10-tilleuls.conf <<'EOF'
PermitRootLogn no
EOF
PermitRootLogn no
root@srv-tilleuls:/srv/dossiers# sshd -t
/etc/ssh/sshd_config.d/10-tilleuls.conf: line 1: Bad configuration option: PermitRootLogn
/etc/ssh/sshd_config.d/10-tilleuls.conf: terminating, 1 bad configuration options
root@srv-tilleuls:/srv/dossiers# echo $?
255
```

Avant de recharger le serveur, j'ai lancé `sshd -t` (*test*). Il relit la configuration sans rien appliquer, et il ne laisse rien passer : la directive `PermitRootLogn` n'existe pas. Il indique le fichier et la ligne fautive, refuse d'aller plus loin (*terminating*) et répond par un code de retour différent de `0`.

Et si j'avais oublié `sshd -t` ? Ubuntu a prévu un filet : avant de recharger le service, `systemd` lance lui-même `sshd -t`, et il renonce si le test échoue. Essayons, puis lisons le journal du service avec `journalctl -u ssh` (`-n 4` pour les quatre dernières lignes) :

```console
root@srv-tilleuls:/srv/dossiers# systemctl reload ssh
Job for ssh.service failed because the control process exited with error code.
See "systemctl status ssh.service" and "journalctl -xeu ssh.service" for details.
root@srv-tilleuls:/srv/dossiers# journalctl -u ssh -n 4 --no-pager
Dec 19 10:57:24 srv-tilleuls sshd[126]: /etc/ssh/sshd_config.d/10-tilleuls.conf: line 1: Bad configuration option: PermitRootLogn
Dec 19 10:57:24 srv-tilleuls sshd[126]: /etc/ssh/sshd_config.d/10-tilleuls.conf: terminating, 1 bad configuration options
Dec 19 10:57:24 srv-tilleuls systemd[1]: ssh.service: Control process exited, code=exited, status=255/EXCEPTION
Dec 19 10:57:24 srv-tilleuls systemd[1]: Reload failed for OpenBSD Secure Shell server.
root@srv-tilleuls:/srv/dossiers# systemctl is-active ssh
active
```

`systemctl` répond seulement que la tâche a échoué et renvoie vers le journal. Le journal, lui, raconte tout : les deux lignes de `sshd -t`, le code de retour `255` de ce *processus de contrôle* (le test lancé avant le rechargement), et `Reload failed`. Le serveur SSH tourne toujours (`active`), avec son ancienne configuration : personne n'a été enfermé dehors.

::: warning
Ce filet ne vous protège que pour un **rechargement**. Un **redémarrage** (`systemctl restart ssh`) commence par arrêter le serveur ; le test échoue ensuite, et le serveur ne repart pas. Les sessions déjà ouvertes survivent, mais plus aucune nouvelle connexion n'est possible. Sur un serveur hébergé à l'autre bout du pays, c'est le coup de téléphone gêné à l'hébergeur, ou le déplacement. Deux réflexes vous éviteront cela :

- lancez **toujours** `sshd -t` avant de recharger le service ;
- gardez **une session ouverte** pendant que vous modifiez la configuration, et testez la connexion depuis une seconde session avant de fermer la première.
:::

### Nos réglages

Remplaçons ce fichier par le bon. Voici ce que nous voulons, directive par directive :

| Directive | Effet |
|-----------|-------|
| `PermitRootLogin no` | `root` ne peut plus se connecter en SSH, quelle que soit la méthode ; on se connecte avec son compte, puis on utilise `sudo` |
| `PasswordAuthentication no` | plus aucun mot de passe : seules les clés ouvrent la porte |
| `KbdInteractiveAuthentication no` | on ferme aussi cette autre forme de questions-réponses (Ubuntu le fait déjà, autant l'écrire) |
| `MaxAuthTries 3` | trois essais par connexion, pas six |
| `LoginGraceTime 30` | trente secondes pour s'authentifier, pas deux minutes |
| `X11Forwarding no` | pas d'applications graphiques transportées |
| `AllowUsers camille julien` | seuls ces deux comptes ont le droit de se connecter |

`AllowUsers` est la directive la plus puissante de la liste. Elle renverse la logique : au lieu d'interdire les comptes un par un, on dresse la liste de ceux qui ont le droit d'entrer, et **tous les autres** sont refusés, y compris les comptes que quelqu'un créerait demain sans vous prévenir. Léa, l'assistante, n'administre pas le serveur : elle n'est pas dans la liste.

```console
root@srv-tilleuls:/srv/dossiers# tee /etc/ssh/sshd_config.d/10-tilleuls.conf <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
MaxAuthTries 3
LoginGraceTime 30
X11Forwarding no
AllowUsers camille julien
EOF
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
MaxAuthTries 3
LoginGraceTime 30
X11Forwarding no
AllowUsers camille julien
root@srv-tilleuls:/srv/dossiers# sshd -t
root@srv-tilleuls:/srv/dossiers# echo $?
0
root@srv-tilleuls:/srv/dossiers# systemctl reload ssh
root@srv-tilleuls:/srv/dossiers# systemctl is-active ssh
active
```

`sshd -t` ne dit rien et renvoie `0` : la configuration est correcte. On demande alors au service de la relire avec `systemctl reload ssh`. *Recharger* (`reload`) plutôt que *redémarrer* (`restart`) : le serveur relit sa configuration sans couper les sessions en cours.

::: info
Sous Ubuntu, le service s'appelle `ssh`, et non `sshd` comme sur d'autres distributions. `systemctl reload sshd` fonctionne aussi, grâce à un alias, mais autant utiliser le vrai nom.
:::

Vérifions que le serveur a bien compris :

```console
root@srv-tilleuls:/srv/dossiers# sshd -T | grep -Ei '^(permitrootlogin|passwordauthentication|maxauthtries|logingracetime|x11forwarding|allowusers)'
logingracetime 30
maxauthtries 3
permitrootlogin no
passwordauthentication no
x11forwarding no
allowusers camille
allowusers julien
```

Toutes les valeurs ont changé. Remarquez que `sshd -T` affiche `allowusers` une fois par compte.

### Les essais

Une configuration se juge à ses effets. Mettons-nous successivement à la place du pirate, de Camille et de Léa.

Le pirate, depuis Internet, tente sa chance sur `root`. Avant, le serveur lui aurait demandé un mot de passe ; maintenant, il ne lui laisse même pas l'occasion d'en taper un :

```console
root@pc-pirate:~# ssh -o StrictHostKeyChecking=no root@192.168.20.10
root@192.168.20.10: Permission denied (publickey).
```

`Permission denied (publickey)` : le serveur annonce qu'il n'accepte plus qu'une seule méthode, la clé publique. Sans clé autorisée, il n'y a rien à essayer. Le robot du chapitre 1 peut deviner tous les mots de passe qu'il veut : il n'y a plus de serrure à mot de passe à forcer.

Camille, elle, se connecte toujours avec sa clé :

```console
user@pc-admin:~$ ssh camille@srv-tilleuls hostname
srv-tilleuls
```

Pas même de phrase de passe : l'agent SSH que nous avons démarré au chapitre précédent tient toujours sa clé. Si vous avez fermé le terminal entre-temps, `ssh` vous redemande simplement la phrase de passe.

Et si Camille, par habitude, essaie son ancien mot de passe ? L'option `-o PubkeyAuthentication=no` demande au client de ne pas présenter de clé, pour simuler un poste qui n'en a pas :

```console
user@pc-admin:~$ sshpass -p Camille2024 ssh -o PubkeyAuthentication=no camille@srv-tilleuls hostname
camille@srv-tilleuls: Permission denied (publickey).
```

Refusé, alors que le mot de passe est le bon. C'est exactement ce que nous voulions.

Léa, enfin, essaie de se connecter depuis `SRV-SAUVEGARDE` :

```console
root@srv-sauvegarde:~# ssh -o StrictHostKeyChecking=no lea@srv-tilleuls
Warning: Permanently added 'srv-tilleuls' (ED25519) to the list of known hosts.
lea@srv-tilleuls: Permission denied (publickey).
```

Refusée elle aussi. Vu du client, rien ne distingue ce refus du précédent : le serveur ne dit pas à un inconnu pourquoi il ne le laisse pas entrer. C'est le journal qui raconte la vraie histoire.

### Ce que raconte le journal

```console
root@srv-tilleuls:/srv/dossiers# grep sshd /var/log/auth.log | tail -n 8
Dec 19 10:57:24 srv-tilleuls sshd[102]: Accepted publickey for camille from 192.168.10.10 port 32782 ssh2: ED25519 SHA256:LXVyjg0QEREmZgCEf7OT/W4o392eZdk5n+VjiZ8JFW8
Dec 19 10:57:24 srv-tilleuls sshd[102]: pam_unix(sshd:session): session opened for user camille(uid=1000) by (uid=0)
Dec 19 10:57:24 srv-tilleuls sshd[102]: Received disconnect from 192.168.10.10 port 32782:11: disconnected by user
Dec 19 10:57:24 srv-tilleuls sshd[102]: Disconnected from user camille 192.168.10.10 port 32782
Dec 19 10:57:24 srv-tilleuls sshd[102]: pam_unix(sshd:session): session closed for user camille
Dec 19 10:57:24 srv-tilleuls sshd[105]: Connection closed by authenticating user camille 192.168.10.10 port 32784 [preauth]
Dec 19 10:57:24 srv-tilleuls sshd[106]: User lea from 192.168.20.20 not allowed because not listed in AllowUsers
Dec 19 10:57:24 srv-tilleuls sshd[106]: Connection closed by invalid user lea 192.168.20.20 port 32771 [preauth]
```

Lisons-le de haut en bas. La connexion de Camille avec sa clé est acceptée (`Accepted publickey`), avec l'empreinte de la clé utilisée : en cas de doute, on sait **quelle** clé est entrée. Sa tentative avec mot de passe se termine par `Connection closed by authenticating user camille` : le client, n'ayant aucune méthode acceptable à proposer, a abandonné. Pour Léa, le serveur écrit noir sur blanc `not allowed because not listed in AllowUsers`, puis la traite en **utilisateur invalide** (`invalid user lea`), exactement comme un compte qui n'existerait pas.

::: question
Et Julien ? Il est dans `AllowUsers`, mais il n'a pas de clé !
:::

Bien vu. Julien ne peut plus se connecter du tout : il n'a qu'un mot de passe, et le serveur n'en veut plus. C'est le piège classique du durcissement SSH : on coupe les mots de passe **après** avoir vérifié que chaque personne autorisée a sa clé en place, pas avant. Ici, c'est sans gravité : Julien ne se connecte pas à distance en ce moment, et nous lui installerons sa clé lors du TP du chapitre 14.

::: summary
- `sshd -T` affiche la configuration **effective** du serveur, valeurs par défaut comprises ; `sshd -t` vérifie la configuration sans l'appliquer.
- On écrit ses réglages dans un fichier de `/etc/ssh/sshd_config.d/` ; pour la plupart des directives, la **première valeur lue gagne**, et ce dossier est lu en premier.
- Lancez **toujours** `sshd -t` avant `systemctl reload ssh`, et gardez une session ouverte pendant les modifications ; en cas d'échec, `journalctl -u ssh` dit pourquoi.
- `PermitRootLogin no` interdit `root` ; `PasswordAuthentication no` ne laisse entrer que les clés ; `AllowUsers` dresse la liste des seuls comptes autorisés.
- `MaxAuthTries` et `LoginGraceTime` réduisent le temps et le nombre d'essais laissés à un attaquant.
- Avant de couper les mots de passe, vérifiez que chaque compte autorisé a sa clé en place.
:::
