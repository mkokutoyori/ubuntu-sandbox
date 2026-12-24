# Partie 7 : Surveiller et réagir {.part}

::: part-intro
Les serrures sont posées, le cadenas est fermé. Reste la question que l'on préfère éviter : et si quelqu'un entrait quand même ? Cette partie parle de ce qui se passe **pendant** et **après**. Nous apprendrons à lire les journaux et à les mettre hors de portée, nous poserons une boîte noire que même `root` ne peut pas faire taire, nous construirons des sauvegardes qu'un rançongiciel ne peut pas atteindre. Puis, un vendredi soir, le téléphone sonnera.
:::

## Lire les journaux de sécurité

Six parties durant, nous avons posé des serrures. Aucune n'est parfaite, et la question n'est pas de savoir si quelqu'un essaiera de les forcer, mais **si vous le saurez**. Selon les enquêtes publiées chaque année, il s'écoule souvent des semaines, parfois des mois, entre une intrusion et sa découverte. Presque toujours, la preuve était là depuis le premier jour, dans un fichier que personne n'avait ouvert.

Ce fichier s'appelle un **journal** (*log*). Un serveur Linux est un grand bavard : il note tout, tout le temps. Notre travail, dans ce chapitre, est d'apprendre à l'écouter.

### Fabriquons quelques traces

Un journal vide n'apprend rien. Jouons donc une petite pièce en quatre actes. Premier acte, sur `PC-PIRATE` : un robot cherche au hasard des pages que l'on trouve souvent sur les sites mal tenus, puis tente sa chance sur le port de SSH.

```console
root@pc-pirate:~# for page in admin wp-login.php phpmyadmin/ .env backup.zip .git/config; do curl -sk -A "Scanner/1.0" -o /dev/null -w "%{http_code} /$page\n" https://192.168.20.10/$page; done
404 /admin
404 /wp-login.php
404 /phpmyadmin/
404 /.env
404 /backup.zip
404 /.git/config
root@pc-pirate:~# nc -zv -w 2 192.168.20.10 22
nc: connect to 192.168.20.10 port 22 (tcp) failed: No route to host
```

La première ligne est une **boucle** : `for` prend un à un les mots de la liste, les range dans `page`, et `curl` demande la page correspondante. Le robot n'a rien trouvé (`404`, « page introuvable »), et le routeur l'a refoulé sur le port 22. Des robots comme celui-là passent sur **tous** les serveurs d'Internet, chaque jour.

Deuxième acte, à l'accueil. Le poste est resté ouvert pendant la pause, et quelqu'un en profite pour deviner des noms de comptes :

```powershell
PS C:\Users\User> foreach ($nom in "admin", "directeur") { ssh -o BatchMode=yes -o StrictHostKeyChecking=no "$nom@srv-tilleuls" }
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
admin@srv-tilleuls: Permission denied (publickey).
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
directeur@srv-tilleuls: Permission denied (publickey).
```

Troisième acte : Julien, connecté au serveur, est curieux.

```console
julien@srv-tilleuls:~$ sudo cat /etc/shadow
[sudo] password for julien:
Sorry, user julien is not allowed to execute '/usr/bin/cat /etc/shadow' as root on srv-tilleuls.
```

Et le dernier acte est tout ce qu'il y a de normal : Camille, elle, fait son travail.

```console
user@pc-admin:~/ac$ ssh -t camille@srv-tilleuls 'sudo systemctl status nginx | head -n 3'
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
[sudo] password for camille:
● nginx.service - A high performance web server and a reverse proxy server
     Loaded: loaded (/lib/systemd/system/nginx.service; enabled; vendor preset: enabled)
     Active: active (running) since Wed 2026-12-23 16:00:28 UTC; 1min 35s ago
Connection to srv-tilleuls closed.
```

L'option `-t` demande un vrai terminal au serveur, sans quoi `sudo` n'aurait personne à qui demander un mot de passe. Baissez le rideau, et passons du côté des enquêteurs.

### Où sont les journaux ?

Presque tous vivent dans `/var/log` :

```console
root@srv-tilleuls:~# ls -l /var/log | grep -E "auth.log|kern.log|syslog|ufw.log|btmp|wtmp|nginx"
-rw-r-----  1 syslog adm              31650 Dec 23 16:02 auth.log
-rw-rw----  1 root   utmp              8832 Dec 23 16:01 btmp
-rw-r-----  1 syslog adm              12071 Dec 23 16:02 kern.log
drwxr-xr-x  2 root   root              4096 Dec 23 14:00 nginx
-rw-r-----  1 syslog adm              33602 Dec 23 16:02 syslog
-rw-r-----  1 syslog adm               1326 Dec 23 16:00 ufw.log
-rw-rw-r--  1 root   utmp              6528 Dec 23 16:02 wtmp
```

| Fichier | Ce qu'il raconte |
|---------|------------------|
| `auth.log` | qui se connecte, qui échoue, qui utilise `sudo` |
| `syslog` | la vie du système et des services |
| `kern.log`, `ufw.log` | le noyau, et les paquets refusés par le pare-feu |
| `nginx/access.log`, `nginx/error.log` | chaque visite du site, et ses erreurs |
| `wtmp`, `btmp` | les connexions réussies, et les échecs (deux fichiers binaires) |

Remarquez les droits : `auth.log` appartient à `syslog`, et seul le groupe `adm` peut le lire. C'est voulu. Un journal contient des noms, des adresses, des habitudes : il n'est pas public.

### Lire une ligne

```console
root@srv-tilleuls:~# tail -n 20 /var/log/auth.log
Dec 23 16:00:42 srv-tilleuls systemd-logind[33]: Session 14 logged out. Waiting for processes to exit.
Dec 23 16:00:42 srv-tilleuls systemd-logind[33]: Removed session 14.
Dec 23 16:01:35 srv-tilleuls sshd[167]: Invalid user admin from 192.168.10.20 port 49157
Dec 23 16:01:35 srv-tilleuls sshd[167]: Failed publickey for invalid user admin from 192.168.10.20 port 49157 ssh2
Dec 23 16:01:35 srv-tilleuls sshd[167]: Connection closed by invalid user admin 192.168.10.20 port 49157 [preauth]
Dec 23 16:01:35 srv-tilleuls sshd[168]: Invalid user directeur from 192.168.10.20 port 49158
Dec 23 16:01:35 srv-tilleuls sshd[168]: Failed publickey for invalid user directeur from 192.168.10.20 port 49158 ssh2
Dec 23 16:01:35 srv-tilleuls sshd[168]: Connection closed by invalid user directeur 192.168.10.20 port 49158 [preauth]
Dec 23 16:01:43 srv-tilleuls sudo:   julien : command not allowed ; TTY=pts/0 ; PWD=/home/julien ; USER=root ; COMMAND=/usr/bin/cat /etc/shadow
Dec 23 16:02:03 srv-tilleuls sshd[170]: Accepted publickey for camille from 192.168.10.10 port 49368 ssh2: ED25519 SHA256:gRQz45YE4uMWA3G83HkGH6uXJI5yOPFLsRKjZ1c+3LI
Dec 23 16:02:03 srv-tilleuls sshd[170]: pam_unix(sshd:session): session opened for user camille(uid=1000) by (uid=0)
Dec 23 16:02:03 srv-tilleuls systemd-logind[33]: New session 15 of user camille.
Dec 23 16:02:03 srv-tilleuls sudo:  camille : TTY=pts/0 ; PWD=/home/camille ; USER=root ; COMMAND=/usr/bin/systemctl status nginx
Dec 23 16:02:03 srv-tilleuls sudo: pam_unix(sudo:session): session opened for user root(uid=0) by camille(uid=1000)
Dec 23 16:02:03 srv-tilleuls sudo: pam_unix(sudo:session): session closed for user root
Dec 23 16:02:03 srv-tilleuls sshd[170]: Received disconnect from 192.168.10.10 port 49368:11: disconnected by user
Dec 23 16:02:03 srv-tilleuls sshd[170]: Disconnected from user camille 192.168.10.10 port 49368
Dec 23 16:02:03 srv-tilleuls sshd[170]: pam_unix(sshd:session): session closed for user camille
Dec 23 16:02:03 srv-tilleuls systemd-logind[33]: Session 15 logged out. Waiting for processes to exit.
Dec 23 16:02:03 srv-tilleuls systemd-logind[33]: Removed session 15.
```

Au premier regard, c'est un mur de texte. En fait, toutes les lignes ont la même forme :

| Date | Machine | Programme | Message |
|------|---------|-----------|---------|
| `Dec 22 09:23:25` | `srv-tilleuls` | `sshd[63]` | `Invalid user admin from 192.168.10.20 port 49154` |

Le nombre entre crochets est le numéro du processus (`PID`). Il vaut de l'or : chaque connexion SSH a son propre processus, donc **toutes les lignes qui portent le même numéro racontent la même histoire**. Suivez par exemple celles de Camille, de `Accepted publickey` (elle entre) à `Disconnected` (elle sort), avec entre les deux son passage par `sudo`.

::: info
Vos dates et vos numéros seront évidemment différents des miens. C'est le contenu des messages qui compte.
:::

### Qui est entré ?

C'est toujours la première question. `last` lit `wtmp` et la liste des connexions, de la plus récente à la plus ancienne ; `grep` donne la version détaillée :

```console
root@srv-tilleuls:~# last -n 3
camille  pts/0        192.168.10.10    Wed Dec 23 16:02 - 16:02  (00:00)
root     tty1                          Wed Dec 23 16:00   still logged in
reboot   system boot  5.15.0-130-gener Wed Dec 23 16:00   still running

wtmp begins Wed Dec 23 14:00:00 2026
root@srv-tilleuls:~# grep Accepted /var/log/auth.log | tail -n 3
Dec 23 16:00:42 srv-tilleuls sshd[135]: Accepted publickey for camille from 192.168.10.10 port 45798 ssh2: ED25519 SHA256:gRQz45YE4uMWA3G83HkGH6uXJI5yOPFLsRKjZ1c+3LI
Dec 23 16:00:42 srv-tilleuls sshd[148]: Accepted publickey for camille from 192.168.10.10 port 45814 ssh2: ED25519 SHA256:gRQz45YE4uMWA3G83HkGH6uXJI5yOPFLsRKjZ1c+3LI
Dec 23 16:02:03 srv-tilleuls sshd[170]: Accepted publickey for camille from 192.168.10.10 port 49368 ssh2: ED25519 SHA256:gRQz45YE4uMWA3G83HkGH6uXJI5yOPFLsRKjZ1c+3LI
```

`last` montre celui qui a ouvert un terminal : l'utilisateur, l'adresse, le début, la fin. Mais il ne montre **que** cela. Les copies de fichiers faites par Camille au chapitre 25, qui n'ouvrent pas de terminal, n'y sont pas ; elles sont bien dans `auth.log`. Deux sources valent mieux qu'une.

Pour chaque ligne `Accepted`, posez-vous trois questions : **cette personne** devait-elle se connecter, **depuis cette adresse**, et **à cette heure** ? Une connexion de Camille à trois heures du matin depuis un pays où elle n'est jamais allée n'est pas un détail.

### Qui a essayé ?

`lastb` (`b` comme *bad*) est le frère de `last` pour les échecs :

```console
root@srv-tilleuls:~# lastb
directeu ssh:notty    192.168.10.20    Wed Dec 23 16:01 - 16:01  (00:00)
admin    ssh:notty    192.168.10.20    Wed Dec 23 16:01 - 16:01  (00:00)
guest    ssh:notty    192.168.10.10    Wed Dec 23 16:00 - 16:00  (00:00)
oracle   ssh:notty    192.168.10.10    Wed Dec 23 16:00 - 16:00  (00:00)
test     ssh:notty    192.168.10.10    Wed Dec 23 16:00 - 16:00  (00:00)
admin    ssh:notty    192.168.10.10    Wed Dec 23 16:00 - 16:00  (00:00)
root     ssh:notty    203.0.113.66     Wed Dec 23 14:00 - 14:00  (00:00)
julien   ssh:notty    203.0.113.66     Wed Dec 23 14:00 - 14:00  (00:00)
julien   ssh:notty    203.0.113.66     Wed Dec 23 14:00 - 14:00  (00:00)
julien   ssh:notty    203.0.113.66     Wed Dec 23 14:00 - 14:00  (00:00)
julien   ssh:notty    203.0.113.66     Wed Dec 23 14:00 - 14:00  (00:00)
julien   ssh:notty    203.0.113.66     Wed Dec 23 14:00 - 14:00  (00:00)
julien   ssh:notty    203.0.113.66     Wed Dec 23 14:00 - 14:00  (00:00)
julien   ssh:notty    203.0.113.66     Wed Dec 23 14:00 - 14:00  (00:00)
julien   ssh:notty    203.0.113.66     Wed Dec 23 14:00 - 14:00  (00:00)
julien   ssh:notty    203.0.113.66     Wed Dec 23 14:00 - 14:00  (00:00)
julien   ssh:notty    203.0.113.66     Wed Dec 23 14:00 - 14:00  (00:00)
julien   ssh:notty    203.0.113.66     Wed Dec 23 14:00 - 14:00  (00:00)
julien   ssh:notty    203.0.113.66     Wed Dec 23 14:00 - 14:00  (00:00)
julien   ssh:notty    203.0.113.66     Wed Dec 23 14:00 - 14:00  (00:00)
julien   ssh:notty    203.0.113.66     Wed Dec 23 14:00 - 14:00  (00:00)
julien   ssh:notty    203.0.113.66     Wed Dec 23 14:00 - 14:00  (00:00)
lea      ssh:notty    192.168.10.10    Wed Dec 23 14:00 - 14:00  (00:00)

btmp begins Wed Dec 23 14:00:08 2026
root@srv-tilleuls:~# grep 'Invalid user' /var/log/auth.log
Dec 23 16:00:09 srv-tilleuls sshd[259]: Invalid user admin from 203.0.113.66 port 54680
Dec 23 16:00:09 srv-tilleuls sshd[260]: Invalid user test from 203.0.113.66 port 54688
Dec 23 16:00:09 srv-tilleuls sshd[261]: Invalid user oracle from 203.0.113.66 port 54702
Dec 23 16:00:09 srv-tilleuls sshd[263]: Invalid user admin from 192.168.10.10 port 44302
Dec 23 16:00:09 srv-tilleuls sshd[264]: Invalid user test from 192.168.10.10 port 44312
Dec 23 16:00:09 srv-tilleuls sshd[265]: Invalid user oracle from 192.168.10.10 port 44326
Dec 23 16:00:10 srv-tilleuls sshd[266]: Invalid user guest from 192.168.10.10 port 53140
Dec 23 16:01:35 srv-tilleuls sshd[167]: Invalid user admin from 192.168.10.20 port 49157
Dec 23 16:01:35 srv-tilleuls sshd[168]: Invalid user directeur from 192.168.10.20 port 49158
root@srv-tilleuls:~# fail2ban-client status sshd
Status for the jail: sshd
|- Filter
|  |- Currently failed:	0
|  |- Total failed:	0
|  `- File list:	/var/log/auth.log
`- Actions
   |- Currently banned:	0
   |- Total banned:	0
   `- Banned IP list:
```

Voilà notre curieux de la pause : `admin`, `directeur`, deux comptes qui n'existent pas, essayés depuis `192.168.10.20`. Ce n'est pas Internet, c'est **le poste de l'accueil**. Les attaques ne viennent pas toujours de dehors.

::: question
Et Fail2ban ? Il n'a banni personne !
:::

Bien vu. C'est notre faute, ou plutôt notre choix : au chapitre 13, nous lui avons demandé d'ignorer tout le réseau des bureaux (`ignoreip`) pour ne jamais nous enfermer dehors. Il fait ce que nous lui avons dit. Un outil automatique n'a que l'intelligence de ses réglages, et c'est pour cela qu'un humain doit aussi regarder.

Sur un vrai serveur, vous n'auriez pas deux lignes mais dix mille. On ne les lit pas, on les **compte**. Voici la recette la plus utile de ce chapitre :

```console
root@srv-tilleuls:~# grep -oE 'Invalid user .* from [0-9.]+' /var/log/auth.log | awk '{print $5}' | sort | uniq -c | sort -rn
      4 192.168.10.10
      3 203.0.113.66
      2 192.168.10.20
```

Lisez-la de gauche à droite, comme un tapis roulant :

1. `grep -oE` ne garde que le morceau de ligne qui nous intéresse (`-o`, *only*) ;
2. `awk '{print $5}'` découpe en mots et affiche le cinquième : l'adresse ;
3. `sort` range les adresses, pour que les identiques se suivent ;
4. `uniq -c` les regroupe et les compte ;
5. `sort -rn` classe du plus grand au plus petit.

Dix mille lignes deviennent un petit classement, et le coupable est en haut. Gardez cette recette : en changeant le `grep` et le numéro du mot, elle répond à presque toutes les questions.

### Qui a voulu plus de pouvoirs ?

`sudo` note tout, les succès comme les refus :

```console
root@srv-tilleuls:~# grep 'sudo:.*COMMAND=' /var/log/auth.log | tail -n 2
Dec 23 16:01:43 srv-tilleuls sudo:   julien : command not allowed ; TTY=pts/0 ; PWD=/home/julien ; USER=root ; COMMAND=/usr/bin/cat /etc/shadow
Dec 23 16:02:03 srv-tilleuls sudo:  camille : TTY=pts/0 ; PWD=/home/camille ; USER=root ; COMMAND=/usr/bin/systemctl status nginx
```

La ligne de Camille est banale : elle a regardé l'état de `nginx`. Celle de Julien se lit d'un trait : le compte `julien`, dans son dossier, a voulu lire `/etc/shadow`, et `sudo` a répondu `command not allowed`. Il n'a rien obtenu, mais maintenant vous savez que c'est arrivé. Cela mérite une conversation, pas forcément une sanction : peut-être que son mot de passe circule sans qu'il le sache.

### Ce que raconte le site

Les journaux de `nginx` ont leur propre format :

```console
root@srv-tilleuls:~# tail -n 3 /var/log/nginx/access.log
203.0.113.66 - - [23/Dec/2026:16:01:30 +0000] "GET /.env HTTP/1.1" 404 153 "-" "Scanner/1.0"
203.0.113.66 - - [23/Dec/2026:16:01:30 +0000] "GET /backup.zip HTTP/1.1" 404 153 "-" "Scanner/1.0"
203.0.113.66 - - [23/Dec/2026:16:01:30 +0000] "GET /.git/config HTTP/1.1" 404 153 "-" "Scanner/1.0"
root@srv-tilleuls:~# awk '$9 == 404 {print $1}' /var/log/nginx/access.log | sort | uniq -c | sort -rn
      6 203.0.113.66
root@srv-tilleuls:~# awk -F'"' '{print $6}' /var/log/nginx/access.log | sort | uniq -c | sort -rn
     15 curl/8.5.0
      6 Scanner/1.0
      1 -
```

Une ligne contient l'adresse du visiteur, la date, la demande (`GET /.env`), la réponse (`404`), la taille, la page d'où il vient (`-`, aucune) et le nom que donne son navigateur. Ici, `awk` montre toute sa force : `$9 == 404` ne garde que les lignes dont le neuvième mot est `404`, et `-F'"'` découpe la ligne aux guillemets plutôt qu'aux espaces, ce qui met le nom du navigateur en sixième position.

Le verdict est clair : une seule adresse a demandé six pages inexistantes, et son navigateur se nomme `Scanner/1.0`. Un vrai pirate se ferait appeler `Mozilla`, mais il ne pourrait pas cacher ses erreurs `404` : un visiteur normal clique sur des liens qui existent.

Regardez aussi **ce qu'il cherchait** : `/.env` et `/backup.zip` contiennent souvent des mots de passe, `/.git/config` révèle le code du site. Le robot vous donne gratuitement la liste des erreurs à ne pas commettre.

### Le journal de systemd

Depuis le chapitre 12, nous croisons `journalctl`. C'est une seconde porte vers les mêmes informations : `systemd-journald` les range dans une base, que l'on interroge au lieu de la parcourir :

```console
root@srv-tilleuls:~# journalctl -u ssh -n 3 --no-pager
Dec 23 16:02:03 srv-tilleuls sshd[170]: Received disconnect from 192.168.10.10 port 49368:11: disconnected by user
Dec 23 16:02:03 srv-tilleuls sshd[170]: Disconnected from user camille 192.168.10.10 port 49368
Dec 23 16:02:03 srv-tilleuls sshd[170]: pam_unix(sshd:session): session closed for user camille
root@srv-tilleuls:~# journalctl -p err --since today --no-pager
Dec 23 14:00:00 srv-tilleuls systemd[1]: systemd-journald.socket: Socket service systemd-journald.service already active, refusing.
Dec 23 14:00:00 srv-tilleuls systemd[1]: Failed to listen on Journal Socket.
Dec 23 14:00:00 srv-tilleuls systemd[1]: systemd-journald-dev-log.socket: Socket service systemd-journald.service already active, refusing.
Dec 23 14:00:00 srv-tilleuls systemd[1]: Failed to listen on Journal Socket (/dev/log).
Dec 23 14:00:00 srv-tilleuls systemd[1]: systemd-journald-audit.socket: Socket service systemd-journald.service already active, refusing.
Dec 23 14:00:00 srv-tilleuls systemd[1]: Failed to listen on Journal Audit Socket.
Dec 23 14:00:09 srv-tilleuls systemd[1]: Reload failed for OpenBSD Secure Shell server.
root@srv-tilleuls:~# journalctl _COMM=sudo -n 3 --no-pager
Dec 23 16:02:03 srv-tilleuls sudo[184]:  camille : TTY=pts/0 ; PWD=/home/camille ; USER=root ; COMMAND=/usr/bin/systemctl status nginx
Dec 23 16:02:03 srv-tilleuls sudo[184]: pam_unix(sudo:session): session opened for user root(uid=0) by camille(uid=1000)
Dec 23 16:02:03 srv-tilleuls sudo[184]: pam_unix(sudo:session): session closed for user root
root@srv-tilleuls:~# journalctl -g "Invalid user" --no-pager
Dec 23 16:00:09 srv-tilleuls sshd[259]: Invalid user admin from 203.0.113.66 port 54680
Dec 23 16:00:09 srv-tilleuls sshd[260]: Invalid user test from 203.0.113.66 port 54688
Dec 23 16:00:09 srv-tilleuls sshd[261]: Invalid user oracle from 203.0.113.66 port 54702
Dec 23 16:00:09 srv-tilleuls sshd[263]: Invalid user admin from 192.168.10.10 port 44302
Dec 23 16:00:09 srv-tilleuls sshd[264]: Invalid user test from 192.168.10.10 port 44312
Dec 23 16:00:09 srv-tilleuls sshd[265]: Invalid user oracle from 192.168.10.10 port 44326
Dec 23 16:00:10 srv-tilleuls sshd[266]: Invalid user guest from 192.168.10.10 port 53140
-- Boot aa2ee552d5c2446d9059b59d91895ced --
-- Boot ab2ee6e548374305a251636674d9b5cd --
Dec 23 16:01:35 srv-tilleuls sshd[167]: Invalid user admin from 192.168.10.20 port 49157
Dec 23 16:01:35 srv-tilleuls sshd[168]: Invalid user directeur from 192.168.10.20 port 49158
```

- `-u ssh` : un seul service ;
- `-n 3` : les trois dernières lignes ; `-f`, comme pour `tail`, les affiche au fil de l'eau ;
- `-p err` : seulement les erreurs et pire ; `--since today`, `--since "1 hour ago"` : une période ;
- `_COMM=sudo` : un seul programme, quel que soit le service ;
- `-g` : une recherche dans le message, comme `grep`.

Lequel choisir ? Pour une question précise sur un service, `journalctl`. Pour compter et classer, les fichiers et nos tapis roulants.

### Le rapport du matin

Soyons honnêtes : personne ne tape ces commandes chaque jour. Alors mettons nos tapis roulants bout à bout dans un script, et demandons à `cron` de nous préparer la lecture du café :

```console
root@srv-tilleuls:~# cat > /usr/local/sbin/rapport-securite <<'FIN'
#!/bin/bash
echo "Rapport de $(hostname), le $(date '+%d/%m/%Y a %H:%M')"
echo "--- Connexions SSH acceptees"
grep 'Accepted' /var/log/auth.log | awk '{print $9, "depuis", $11}' | sort | uniq -c
echo "--- Comptes inconnus essayes en SSH, par adresse"
grep -oE 'Invalid user .* from [0-9.]+' /var/log/auth.log | awk '{print $NF}' | sort | uniq -c | sort -rn
echo "--- sudo refuses"
grep 'command not allowed' /var/log/auth.log | awk '{print $6}' | sort | uniq -c
echo "--- Pages introuvables, par adresse"
awk '$9 == 404 {print $1}' /var/log/nginx/access.log | sort | uniq -c | sort -rn | head -n 5
FIN
root@srv-tilleuls:~# chmod 750 /usr/local/sbin/rapport-securite
root@srv-tilleuls:~# rapport-securite
Rapport de srv-tilleuls, le 23/12/2026 a 16:02
--- Connexions SSH acceptees
     11 camille depuis 192.168.10.10
      1 julien depuis 192.168.10.20
      1 julien depuis 203.0.113.66
      1 root depuis 203.0.113.66
--- Comptes inconnus essayes en SSH, par adresse
      4 192.168.10.10
      3 203.0.113.66
      2 192.168.10.20
--- sudo refuses
      3 julien
--- Pages introuvables, par adresse
      6 203.0.113.66
root@srv-tilleuls:~# echo '0 7 * * * root /usr/local/sbin/rapport-securite > /root/rapport.txt' > /etc/cron.d/rapport-securite
```

Le fichier de `/etc/cron.d` se lit ainsi : à la minute 0, à 7 heures, tous les jours, en tant que `root`, lancer le script et ranger le résultat dans `/root/rapport.txt`. Notre rapport tient sur un écran : dix secondes suffisent pour sentir que quelque chose cloche, à condition de connaître son allure des jours calmes. C'est la vraie compétence de ce chapitre : savoir à quoi ressemble la **normale**.

::: info
Quand les serveurs se comptent par dizaines, des logiciels font ce travail : `logwatch` pour un rapport quotidien, et les **SIEM** (Wazuh, la suite Elastic, Splunk…) pour rassembler, recouper et alerter. Ils appliquent exactement la méthode que vous venez de suivre.
:::

### Un témoin que l'on peut faire taire

Notre rapport repose sur une hypothèse fragile : que les journaux disent la vérité. Mettons-nous une minute à la place d'un pirate qui a réussi à devenir `root`. Quelle est la première chose qu'il fait ?

```console
root@srv-tilleuls:~# sed -i '/julien/d' /var/log/auth.log
root@srv-tilleuls:~# grep -c julien /var/log/auth.log
0
```

Plus une trace de Julien. Une commande, une seconde, et tout ce que nous venons d'apprendre ne sert plus à rien. L'attribut `+a` du chapitre 23 l'aurait gêné, mais `root` peut aussi l'enlever.

La seule vraie défense est que le journal **ne soit plus là** quand le pirate arrive. Chaque ligne doit partir, au moment même où elle est écrite, vers une autre machine, comme un navire qui envoie sa position au port. Nous en avons une toute trouvée : `SRV-SAUVEGARDE`.

Commençons par le port. `rsyslog`, le programme qui écrit les fichiers de `/var/log`, sait aussi recevoir :

```console
root@srv-sauvegarde:/home/depot# cat > /etc/rsyslog.d/10-reception.conf <<'FIN'
module(load="imtcp")
module(load="imudp")

template(name="ParMachine" type="string"
         string="/var/log/distant/%HOSTNAME%/%PROGRAMNAME%.log")

ruleset(name="machines") {
    action(type="omfile" dynaFile="ParMachine")
}
ruleset(name="routeur") {
    action(type="omfile" file="/var/log/distant/routeur.log")
}

input(type="imtcp" port="514" ruleset="machines")
input(type="imudp" port="514" ruleset="routeur")
FIN
root@srv-sauvegarde:/home/depot# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-sauvegarde:/home/depot# systemctl restart rsyslog
root@srv-sauvegarde:/home/depot# ufw allow proto tcp from 192.168.20.10 to any port 514 comment 'journaux de SRV-TILLEULS'
Rule added
root@srv-sauvegarde:/home/depot# ufw allow proto udp from 192.168.20.1 to any port 514 comment 'journaux de R-TILLEULS'
Rule added
root@srv-sauvegarde:/home/depot# ss -tulnp | grep 514
udp   UNCONN 0      0            0.0.0.0:514       0.0.0.0:*    users:(("rsyslogd",pid=69,fd=6))
udp   UNCONN 0      0               [::]:514          [::]:*    users:(("rsyslogd",pid=69,fd=7))
tcp   LISTEN 0      25           0.0.0.0:514       0.0.0.0:*    users:(("rsyslogd",pid=69,fd=4))
tcp   LISTEN 0      25              [::]:514          [::]:*    users:(("rsyslogd",pid=69,fd=5))
```

- `imtcp` et `imudp` ouvrent le port 514, celui des journaux, en TCP et en UDP ;
- le modèle (`template`) `ParMachine` fabrique le nom du fichier : un dossier par machine, un fichier par programme ;
- chaque entrée (`input`) est reliée à sa règle : les serveurs d'un côté, le routeur de l'autre.

`rsyslogd -N1` vérifie la configuration sans rien lancer, comme `sshd -t` ou `nginx -t`. Et le pare-feu n'ouvre la porte qu'aux deux machines qui ont quelque chose à envoyer.

Le navire, maintenant :

```console
root@srv-tilleuls:~# cat > /etc/rsyslog.d/90-copie.conf <<'FIN'
*.* action(type="omfwd" target="192.168.20.20" port="514" protocol="tcp"
           queue.type="LinkedList" queue.size="10000"
           action.resumeRetryCount="-1")
FIN
root@srv-tilleuls:~# rsyslogd -N1
rsyslogd: version 8.2610.0, config validation run (level 1), master config /etc/rsyslog.conf
rsyslogd: End of config validation run. Bye.
root@srv-tilleuls:~# systemctl restart rsyslog
root@srv-tilleuls:~# logger -p auth.notice "premier message envoye a SRV-SAUVEGARDE"
```

`*.*` signifie « tout ». La file d'attente (`queue`) garde jusqu'à dix mille messages si `SRV-SAUVEGARDE` est arrêté, et `resumeRetryCount="-1"` demande de réessayer jusqu'à ce que cela marche. `logger` écrit une ligne dans le journal à la main : c'est parfait pour un essai.

Le routeur a lui aussi des choses à dire, puisque c'est lui qui voit passer les curieux d'Internet :

```ios
R-TILLEULS#enable
R-TILLEULS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-TILLEULS(config)#logging host 192.168.20.20
R-TILLEULS(config)#logging trap informational
R-TILLEULS(config)#end
*Dec 23 16:02:08.605: %SYS-5-CONFIG_I: Configured from console by console
R-TILLEULS#show logging | include Trap|Logging to
    Trap logging: level informational, 2051 message lines logged
        Logging to 192.168.20.20  (udp port 514, audit disabled,
R-TILLEULS#copy running-config startup-config
Building configuration...
[OK]
Building configuration...

[OK]
```

Rejouons deux scènes, et ouvrons le coffre :

```console
root@pc-pirate:~# nc -zv -w 2 192.168.20.10 22
nc: connect to 192.168.20.10 port 22 (tcp) failed: No route to host
```

```console
julien@srv-tilleuls:~$ sudo cat /etc/shadow
[sudo] password for julien:
Sorry, user julien is not allowed to execute '/usr/bin/cat /etc/shadow' as root on srv-tilleuls.
```

```console
root@srv-sauvegarde:/home/depot# ls -R /var/log/distant
/var/log/distant:
routeur.log  srv-tilleuls

/var/log/distant/srv-tilleuls:
fail2ban-server.log  root.log  rsyslogd.log  sudo.log  systemd.log
root@srv-sauvegarde:/home/depot# cat /var/log/distant/srv-tilleuls/root.log
Dec 23 16:02:08 srv-tilleuls root: premier message envoye a SRV-SAUVEGARDE
root@srv-sauvegarde:/home/depot# grep COMMAND /var/log/distant/srv-tilleuls/sudo.log
Dec 23 16:02:22 srv-tilleuls sudo:   julien : command not allowed ; TTY=pts/0 ; PWD=/home/julien ; USER=root ; COMMAND=/usr/bin/cat /etc/shadow
root@srv-sauvegarde:/home/depot# grep SEC /var/log/distant/routeur.log
Dec 23 16:02:18 192.168.20.1 2052: *Dec 23 16:02:18.606: %SEC-6-IPACCESSLOGP: list DEPUIS-INTERNET denied tcp 203.0.113.66(56266) -> 192.168.20.10(22), 1 packet
```

Tout est là, au même endroit : le message d'essai, la tentative de Julien, et sur la ligne du routeur (`%SEC-6-IPACCESSLOGP`) le port 22 refusé à `203.0.113.66`. Une seule machine à surveiller, et des histoires que l'on peut recouper.

Le pirate peut toujours effacer. Essayons :

```console
root@srv-tilleuls:~# > /var/log/auth.log
root@srv-tilleuls:~# ls -l /var/log/auth.log
-rw-r----- 1 syslog adm 0 Dec 23 16:02 /var/log/auth.log
```

```console
root@srv-sauvegarde:/home/depot# grep -c julien /var/log/distant/srv-tilleuls/sudo.log
1
```

Le journal du serveur est vide, celui du coffre est intact. Pour le faire taire, il faudrait maintenant forcer **aussi** `SRV-SAUVEGARDE`, qui n'accepte de SSH que depuis deux adresses. Et un serveur dont les journaux s'arrêtent soudain est, en soi, une alarme.

::: info
Nos journaux traversent le réseau des serveurs en clair. Entre deux machines posées dans la même armoire, c'est acceptable ; à travers Internet, ça ne l'est pas. `rsyslog` sait chiffrer ses envois avec TLS, et vous savez déjà fabriquer les certificats.
:::

### Pas trop court, pas trop long

Un journal qui grossit sans fin remplit le disque, et un disque plein arrête le serveur. `logrotate` passe chaque nuit et tourne les pages :

```console
root@srv-tilleuls:~# sed -n '/{/,/}/p' /etc/logrotate.d/rsyslog
{
	rotate 4
	weekly
	missingok
	notifempty
	compress
	delaycompress
	sharedscripts
	postrotate
		/usr/lib/rsyslog/rsyslog-rotate
	endscript
}
```

`weekly` et `rotate 4` : une page par semaine, quatre conservées, les plus vieilles compressées. Un mois, c'est court. Si l'intrusion est découverte au bout de deux mois, la preuve n'existe plus. Mais garder trop longtemps pose un autre problème : un journal contient des données personnelles. En France, la CNIL recommande une durée de six mois à un an pour les journaux de sécurité. C'est le bon réglage pour notre coffre.

::: remember
Des journaux ne se comparent que si toutes les machines ont **la même heure**. `timedatectl` indique si l'horloge est synchronisée. Sur un vrai réseau, faites pointer chaque machine, routeur compris, vers le même serveur de temps (`NTP`).
:::

### À vous de jouer

En changeant un seul mot dans nos commandes, répondez à ces deux questions :

1. Quelles adresses le pare-feu de `SRV-TILLEULS` a-t-il refusées le plus souvent ?
2. Quelles sont les pages les plus demandées du site ?

Cherchez un peu avant de lire la suite… Voici ma solution :

```console
root@srv-tilleuls:~# grep -oE 'SRC=[0-9.]+' /var/log/ufw.log | sort | uniq -c | sort -rn | head -n 3
      3 SRC=192.168.10.10
      2 SRC=203.0.113.66
root@srv-tilleuls:~# awk '{print $7}' /var/log/nginx/access.log | sort | uniq -c | sort -rn | head -n 3
     13 /
      2 /?animal=Moka&telephone=0612345678
      1 /wp-login.php
```

Pour la première, `ufw.log` contient `SRC=` devant chaque adresse. Pour la seconde, la page est le septième mot de `access.log`.

::: summary
- Les journaux sont dans `/var/log` : `auth.log` pour les connexions et `sudo`, `ufw.log` pour le pare-feu, `nginx/access.log` pour le site.
- Une ligne : date, machine, programme et son numéro, message. Le même numéro raconte la même histoire.
- `last` : qui est entré ; `lastb` : qui a échoué ; `grep Accepted` : le détail.
- La recette : `grep -oE … | awk '{print $N}' | sort | uniq -c | sort -rn`. On ne lit pas dix mille lignes, on les compte.
- `journalctl -u`, `-p`, `--since`, `-g` interroge le journal de systemd.
- Un journal local peut être effacé par celui qui a tout pris : **envoyez-le ailleurs**, au moment où il est écrit (`omfwd` d'un côté, `imtcp` de l'autre).
- `logrotate` tourne les pages ; gardez de six mois à un an, et des horloges à la même heure.
- Un petit rapport quotidien, lu chaque matin, vaut mieux qu'un gros logiciel que personne ne regarde.
:::
