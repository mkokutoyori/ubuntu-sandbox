## TP : une porte blindée

Vous savez désormais comment fonctionne SSH, comment remplacer les mots de passe par des clés, comment durcir le serveur et comment mettre un gardien devant la porte. Il est temps de rassembler tout cela. Comme au TP du chapitre 9, je vous donne d'abord le cahier des charges : essayez de le remplir seul, dans le simulateur, avant de lire la correction. Vous avez toutes les cartes en main.

### Le cahier des charges

Le docteur Martin, qui dirige la clinique, a lu un article sur les piratages de cabinets médicaux. Il vous confie cinq consignes :

1. **Julien doit pouvoir administrer le serveur depuis l'accueil.** Depuis le chapitre 12, il n'a plus aucun moyen de se connecter : il lui faut une clé, protégée par une phrase de passe, créée sur `PC-ACCUEIL`, le poste Windows de l'accueil.
2. **Seuls les postes de la clinique peuvent ouvrir une session SSH**, c'est-à-dire les machines du réseau `192.168.10.0/24`. Même avec la bonne clé, une connexion venue d'ailleurs doit être refusée.
3. **Une session oubliée doit se fermer toute seule** après une dizaine de minutes de silence.
4. **Un avertissement légal s'affiche avant toute connexion**, pour rappeler qu'un accès non autorisé est interdit.
5. **Rien de ce qui a été fait dans cette partie ne doit être perdu** : clés, `sshd` durci et Fail2ban restent en place.

::: info
Vous partez de l'état où nous a laissés le chapitre 13. Si vous avez fait une erreur en chemin, importez le lab `09-comptes-en-ordre.json` et reprenez les chapitres 10 à 13.
:::

### Quelques indices

- Windows 11 est livré avec un client OpenSSH : `ssh`, `ssh-keygen` et `ssh-add` s'utilisent dans PowerShell exactement comme sous Linux. Le dossier personnel s'appelle `$HOME` (`C:\Users\…`).
- Le serveur n'accepte plus de mot de passe : `ssh-copy-id` ne peut donc plus déposer la clé de Julien. C'est à vous, sur le serveur, de l'ajouter à son `authorized_keys`, avec les bons propriétaires et les bons droits.
- Sous Windows, l'agent SSH est un **service**, désactivé par défaut. Il se règle avec `Set-Service` et se démarre avec `Start-Service`, dans un PowerShell lancé en administrateur.
- `AllowUsers` accepte des motifs de la forme `compte@adresse`, où `*` remplace n'importe quelle suite de caractères.
- Pour la consigne 3, cherchez les directives `ClientAliveInterval` et `ClientAliveCountMax` dans `man sshd_config`. Pour la consigne 4, la directive `Banner`.

À vous de jouer ! Ne lisez la suite qu'une fois votre solution essayée.

### Correction

#### La clé de Julien

Sur `PC-ACCUEIL`, dans PowerShell, Julien fabrique sa paire de clés exactement comme Camille au chapitre 11, puis affiche sa clé publique :

```powershell
PS C:\Users\User> ssh-keygen -t ed25519 -N 'Le facteur sonne toujours deux fois' -C julien@pc-accueil -f $HOME\.ssh\id_ed25519
Generating public/private ed25519 key pair.
Created directory 'C:\Users\User/.ssh'.
Your identification has been saved in C:\Users\User\.ssh\id_ed25519
Your public key has been saved in C:\Users\User\.ssh\id_ed25519.pub
The key fingerprint is:
SHA256:Q0qPBRq9MblLvR3wH/K9VvxIBEGXxTTW4R8XT6FxCa0 julien@pc-accueil
The key's randomart image is:
+--[ED25519 256]--+
|    ....   .o++%O|
|     o=..   ..B+*|
|    . .*oo   o.oo|
|     .+*. + .E. +|
|     .o.So = + ..|
|      . ... o o o|
|             . +.|
|              + .|
|             .   |
+----[SHA256]-----+
PS C:\Users\User> Get-Content $HOME\.ssh\id_ed25519.pub
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAID5UazvhPbdMMNtmQkvccbqXb6H3WsnAdRwn1VrmvlZs julien@pc-accueil
```

Il ne reste qu'à poser cette serrure sur le serveur. Julien ne pouvant plus se connecter, c'est vous qui le faites, en `root` sur `SRV-TILLEULS`. La commande `install -d` crée le dossier `.ssh` avec, d'un coup, ses droits (`-m 700`), son propriétaire (`-o`) et son groupe (`-g`) ; on ajoute ensuite la clé publique de Julien à son fichier `authorized_keys` :

```console
root@srv-tilleuls:/srv/dossiers# install -d -m 700 -o julien -g julien /home/julien/.ssh
root@srv-tilleuls:/srv/dossiers# echo 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAID5UazvhPbdMMNtmQkvccbqXb6H3WsnAdRwn1VrmvlZs julien@pc-accueil' >> /home/julien/.ssh/authorized_keys
root@srv-tilleuls:/srv/dossiers# chown julien:julien /home/julien/.ssh/authorized_keys
root@srv-tilleuls:/srv/dossiers# chmod 600 /home/julien/.ssh/authorized_keys
root@srv-tilleuls:/srv/dossiers# ls -la /home/julien/.ssh
total 12
drwx------ 2 julien julien 4096 Dec 23 16:00 .
drwxr-x--- 3 julien julien 4096 Dec 23 16:00 ..
-rw------- 1 julien julien   99 Dec 23 16:00 authorized_keys
```

Le dossier est en `700`, le fichier en `600`, et tous deux appartiennent à Julien : souvenez-vous, avec `StrictModes`, le serveur refuserait une clé posée dans un fichier que d'autres pourraient modifier.

Sur `PC-ACCUEIL`, il faut ensuite démarrer l'agent SSH. Sous Windows, il tourne comme un service ; Microsoft le livre désactivé, et seul un administrateur peut changer cela :

```powershell
PS C:\Users\Administrator> Get-Service ssh-agent
Status   Name               DisplayName
------   ----               -----------
Stopped  ssh-agent          OpenSSH Authentication Agent
PS C:\Users\Administrator> Set-Service ssh-agent -StartupType Manual
PS C:\Users\Administrator> Start-Service ssh-agent
PS C:\Users\Administrator> Get-Service ssh-agent
Status   Name               DisplayName
------   ----               -----------
Running  ssh-agent          OpenSSH Authentication Agent
```

`Set-Service -StartupType Manual` autorise le service à démarrer, et `Start-Service` le démarre. Julien, revenu à sa session normale, confie sa clé à l'agent (une seule fois, avec sa phrase de passe) et se connecte :

```powershell
PS C:\Users\Administrator> ssh-add $HOME\.ssh\id_ed25519
Enter passphrase for C:\Users\User\.ssh\id_ed25519:
Identity added: C:\Users\User\.ssh\id_ed25519 (julien@pc-accueil)
PS C:\Users\Administrator> ssh-add -l
256 SHA256:Q0qPBRq9MblLvR3wH/K9VvxIBEGXxTTW4R8XT6FxCa0 julien@pc-accueil (ED25519)
PS C:\Users\Administrator> ssh -o StrictHostKeyChecking=accept-new julien@srv-tilleuls hostname
srv-tilleuls
```

Julien est entré. La consigne 1 est remplie.

::: question
Pourquoi ne pas avoir simplement laissé `ssh` demander la phrase de passe à chaque connexion, comme au chapitre 11 ?
:::

Cela fonctionnerait aussi. Mais Julien se connecte plusieurs fois par jour : avec l'agent, il tape sa phrase de passe une fois en arrivant le matin, et elle ne quitte jamais son poste. Une phrase de passe qu'on tape trop souvent finit par devenir courte… ou par disparaître.

#### La bannière

L'avertissement légal se range traditionnellement dans le fichier `/etc/issue.net`. Ubuntu y a mis son nom et sa version : remplaçons ce texte, qui renseignerait un attaquant, par le nôtre :

```console
root@srv-tilleuls:/srv/dossiers# tee /etc/issue.net <<'EOF'
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
EOF
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
```

L'article 323-1 du Code pénal punit l'accès frauduleux à un système informatique. La bannière ne protège rien en elle-même, mais elle prévient : personne ne pourra prétendre être entré « par erreur ».

#### Le piège d'AllowUsers

Pour la consigne 2, l'idée naturelle est d'écrire un nouveau fichier dans `sshd_config.d`, avec une ligne `AllowUsers` plus stricte. Faisons l'essai, sans recharger le serveur, et demandons à `sshd -T` ce qu'il en pense :

```console
root@srv-tilleuls:/srv/dossiers# tee /etc/ssh/sshd_config.d/20-essai.conf <<'EOF'
AllowUsers camille@192.168.10.*
EOF
AllowUsers camille@192.168.10.*
root@srv-tilleuls:/srv/dossiers# sshd -T | grep -i '^allowusers'
allowusers camille
allowusers julien
allowusers camille@192.168.10.*
root@srv-tilleuls:/srv/dossiers# rm /etc/ssh/sshd_config.d/20-essai.conf
```

Surprise : les trois motifs sont présents ! Au chapitre 12, nous avons vu que pour la plupart des directives, la première valeur lue gagne. `AllowUsers` fait partie des exceptions : chaque ligne **s'ajoute** aux précédentes. Notre nouveau fichier n'aurait rien restreint du tout, puisque `camille` et `julien`, sans condition d'adresse, restaient autorisés depuis n'importe où. Nous avons supprimé le fichier d'essai : il faut corriger la ligne existante.

::: warning
`AllowUsers`, `DenyUsers`, `AllowGroups` et `DenyGroups` s'additionnent d'un fichier à l'autre. En cas de doute sur une directive, une seule commande tranche : `sshd -T`.
:::

#### Les réglages

Modifions donc la ligne `AllowUsers` de `10-tilleuls.conf` avec `sed`, et ajoutons-y les réglages des consignes 3 et 4 :

```console
root@srv-tilleuls:/srv/dossiers# sed -i 's/^AllowUsers .*/AllowUsers camille@192.168.10.* julien@192.168.10.*/' /etc/ssh/sshd_config.d/10-tilleuls.conf
root@srv-tilleuls:/srv/dossiers# tee -a /etc/ssh/sshd_config.d/10-tilleuls.conf <<'EOF'
ClientAliveInterval 300
ClientAliveCountMax 2
Banner /etc/issue.net
EOF
ClientAliveInterval 300
ClientAliveCountMax 2
Banner /etc/issue.net
root@srv-tilleuls:/srv/dossiers# sshd -t && systemctl reload ssh
root@srv-tilleuls:/srv/dossiers# sshd -T | grep -Ei '^(allowusers|clientalive|banner)'
clientaliveinterval 300
clientalivecountmax 2
banner /etc/issue.net
allowusers camille@192.168.10.*
allowusers julien@192.168.10.*
```

Le serveur envoie désormais, toutes les 300 secondes (cinq minutes) de silence, un petit message au client pour vérifier qu'il est toujours là (`ClientAliveInterval 300`). S'il reste sans réponse deux fois de suite (`ClientAliveCountMax 2`), il coupe la session : un client parti sans se déconnecter est mis dehors au bout de dix minutes. `Banner` désigne le fichier à afficher avant l'authentification. Et `AllowUsers` n'accepte plus Camille et Julien que depuis le réseau des postes.

### Les vérifications

Un TP ne s'arrête pas à la configuration : il faut prouver que chaque consigne est respectée. Camille, depuis `PC-ADMIN`, sur le réseau des postes :

```console
user@pc-admin:~$ ssh camille@srv-tilleuls hostname
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
srv-tilleuls
```

La bannière s'affiche, puis la connexion réussit. Depuis `SRV-SAUVEGARDE`, qui n'est pas sur le réseau des postes, la même Camille, avec un compte valide, est refusée :

```console
root@srv-sauvegarde:~# ssh -o BatchMode=yes camille@srv-tilleuls hostname
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
camille@srv-tilleuls: Permission denied (publickey).
```

Le serveur affiche sa bannière à tout le monde, puis refuse. Le journal en donne la raison :

```console
root@srv-tilleuls:/srv/dossiers# grep 'not allowed' /var/log/auth.log | tail -n 1
Dec 23 16:00:17 srv-tilleuls sshd[334]: User camille from 192.168.20.20 not allowed because not listed in AllowUsers
```

Et un dernier coup d'œil d'ensemble, pour la consigne 5 :

```console
root@srv-tilleuls:/srv/dossiers# sshd -T | grep -Ei '^(permitrootlogin|passwordauthentication|maxauthtries)'
maxauthtries 3
permitrootlogin no
passwordauthentication no
root@srv-tilleuls:/srv/dossiers# fail2ban-client status sshd | head -n 1
Status for the jail: sshd
root@srv-tilleuls:/srv/dossiers# systemctl is-active ssh fail2ban
active
active
```

`root` refusé, mots de passe refusés, trois essais par connexion, Fail2ban en faction : notre porte est blindée.

::: info
Le lab `14-porte-blindee.json` contient la clinique dans l'état exact où nous la laissons. Il vous servira de point de départ pour la partie 4.
:::

### Pour aller plus loin

Quelques idées pour prolonger ce TP, si vous en avez envie :

- Changez le port d'écoute de SSH (directive `Port`) et observez ce que voit un `nmap` depuis `PC-PIRATE`. Vous constaterez que ce n'est qu'un camouflage : un scan complet le retrouve en quelques secondes.
- Donnez à Julien une deuxième clé, sur un autre poste, puis retirez-la de son `authorized_keys` : vous verrez qu'on peut révoquer un poste sans toucher aux autres.
- Faites-vous bannir par Fail2ban depuis `SRV-SAUVEGARDE`, qui n'est pas dans `ignoreip`, puis levez le bannissement à la main.

::: summary
- Sous Windows, `ssh-keygen`, `ssh-add` et `ssh` s'utilisent dans PowerShell comme sous Linux ; l'agent est un service à activer (`Set-Service`, `Start-Service`).
- Quand les mots de passe sont interdits, l'administrateur pose lui-même la clé publique dans `authorized_keys`, avec `700` sur `.ssh` et `600` sur le fichier.
- `AllowUsers compte@motif` restreint aussi l'adresse d'origine ; attention, les lignes `AllowUsers` s'**additionnent**.
- `ClientAliveInterval` et `ClientAliveCountMax` coupent les sessions abandonnées ; `Banner` affiche un avertissement avant l'authentification.
- Chaque consigne se prouve : une connexion qui réussit, une qui échoue, et le journal qui dit pourquoi.
:::
