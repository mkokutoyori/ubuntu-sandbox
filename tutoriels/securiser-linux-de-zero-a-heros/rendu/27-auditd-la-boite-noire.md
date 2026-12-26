## auditd, la boîte noire

Les journaux du chapitre précédent ont un défaut dont nous n'avons pas parlé : ils ne contiennent que ce que les programmes **veulent bien** dire. `sshd` note les connexions, `sudo` note les commandes, parce que leurs auteurs l'ont prévu. Mais quand quelqu'un ouvre `patients.csv`, qui le note ? Personne. `cat` n'écrit dans aucun journal.

Or c'est la question que l'on vous posera le jour où un dossier se retrouvera dans la nature : **qui l'a lu ?**

Un avion a le même problème, et la même solution : une boîte noire, qui enregistre tout ce qui passe par les commandes, que les pilotes y pensent ou non. Celle de Linux s'appelle `auditd`. Elle est branchée au seul endroit que personne ne peut contourner : le **noyau**. Pour ouvrir un fichier, un programme, quel qu'il soit, doit le demander au noyau. Il suffit de poser une oreille à cette porte.

<figure><img src="figures/auditd.svg" alt="Tout programme passe par le noyau, qui prévient auditd"/><figcaption>Aucun programme n'ouvre un fichier sans passer par le noyau, et c'est lui qui prévient auditd</figcaption></figure>

### Installer et poser une première oreille

```console
root@srv-tilleuls:~# apt-get install -y auditd
Reading package lists... Done
Building dependency tree... Done
Reading state information... Done
The following NEW packages will be installed:
  auditd
0 upgraded, 1 newly installed, 0 to remove and 0 not upgraded.
Selecting previously unselected package auditd.
Preparing to unpack .../auditd_1%3a3.0.7-1ubuntu0.1_amd64.deb ...
Unpacking auditd (1:3.0.7-1ubuntu0.1) ...
Setting up auditd (1:3.0.7-1ubuntu0.1) ...
root@srv-tilleuls:~# systemctl is-active auditd
active
root@srv-tilleuls:~# auditctl -l
No rules
```

Le service tourne, mais il n'a aucune règle (`No rules`) : la boîte noire est branchée et n'enregistre presque rien. C'est à nous de dire ce qui compte. Commençons par le trésor de la clinique :

```console
root@srv-tilleuls:~# auditctl -w /srv/dossiers -p rwa -k dossiers
root@srv-tilleuls:~# auditctl -l
-w /srv/dossiers -p rwa -k dossiers
```

`auditctl` parle directement au noyau. Traduisons la phrase :

- `-w /srv/dossiers` : surveille (*watch*) ce dossier et tout ce qu'il contient ;
- `-p rwa` : préviens-moi si quelqu'un lit (`r`), écrit (`w`) ou change les droits (`a`, *attribute*) ; il existe aussi `x`, pour l'exécution ;
- `-k dossiers` : colle cette étiquette (*key*) sur ce que tu notes. Elle nous servira à retrouver nos petits.

### Qui a lu ce fichier ?

Depuis `PC-ADMIN`, Camille consulte le fichier, comme elle le fait tous les jours :

```console
user@pc-admin:~/ac$ ssh camille@srv-tilleuls head -n 2 /srv/dossiers/patients.csv
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
id;animal;espece;proprietaire;telephone;dernier_soin
1;Moka;chat;Louise Bernard;06 12 34 56 78;vaccin rage
```

Allons voir la boîte noire. `ausearch` cherche par étiquette, et `-i` traduit les nombres en mots :

```console
root@srv-tilleuls:~# ausearch -k dossiers -i | tail -n 5
----
type=PROCTITLE msg=audit(12/23/2026 16:03:32.960:75) : proctitle=head -n 2 /srv/dossiers/patients.csv
type=PATH msg=audit(12/23/2026 16:03:32.960:75) : item=0 name=/srv/dossiers/patients.csv inode=17256 dev=fd:00 mode=file,660 ouid=root ogid=veto rdev=00:00 nametype=NORMAL cap_fp=none cap_fi=none cap_fe=0 cap_fver=0 cap_frootid=0
type=CWD msg=audit(12/23/2026 16:03:32.960:75) : cwd=/home/camille
type=SYSCALL msg=audit(12/23/2026 16:03:32.960:75) : arch=x86_64 syscall=openat success=yes exit=3 a0=AT_FDCWD a1=0x5522c36a1800 a2=O_RDONLY a3=0x1b6 items=1 ppid=1397 pid=1442 auid=camille uid=camille gid=camille euid=camille suid=camille fsuid=camille egid=camille sgid=camille fsgid=camille tty=(none) ses=16 comm=head exe=/usr/bin/head subj=unconfined key=dossiers
```

C'est effrayant, mais c'est une seule scène, racontée par quatre témoins. On la lit de haut en bas :

| Témoin | Ce qu'il dit |
|--------|--------------|
| `PROCTITLE` | la commande tapée : `head -n 2 /srv/dossiers/patients.csv` |
| `PATH` | le fichier touché, ses droits, son propriétaire |
| `CWD` | le dossier où se trouvait la personne |
| `SYSCALL` | la demande faite au noyau, et surtout **qui** l'a faite |

Dans la dernière ligne, quatre mots suffisent presque toujours : `success=yes` (le noyau a accepté), `auid=camille` (nous y venons), `exe=/usr/bin/head` (le programme) et `key=dossiers` (notre étiquette). `sshd` et `sudo` n'ont rien vu, `head` n'a rien dit, et pourtant tout est là.

### Même les échecs

Imaginons maintenant le scénario que nous redoutons depuis le début : une faille dans le site web. Le pirate peut faire exécuter des commandes à `nginx`, avec le compte `www-data`. Jouons son rôle :

```console
root@srv-tilleuls:~# sudo -u www-data cat /srv/dossiers/patients.csv
cat: /srv/dossiers/patients.csv: Permission denied
```

Les droits du chapitre 7 tiennent bon. Et la boîte noire ?

```console
root@srv-tilleuls:~# ausearch -k dossiers --success no -i | grep -oE "proctitle=.*|success=no|exit=[A-Z]+| uid=[^ ]+"
proctitle=cat /srv/dossiers/patients.csv
success=no
exit=EACCES
 uid=www-data
```

`--success no` ne garde que les refus. En voici un, et il est explosif : `www-data`, le compte du serveur web, a voulu lire les dossiers des patients. Un serveur web n'a **aucune** raison de le faire. Sur un vrai serveur, cette seule ligne justifie de réveiller quelqu'un. L'échec d'un pirate est souvent votre meilleur signal d'alarme : il se produit **avant** la réussite.

### Le nom qui ne s'efface pas

Camille a le droit d'utiliser `sudo`. Si elle lit le fichier en tant que `root`, que verrons-nous ?

```console
user@pc-admin:~/ac$ ssh -t camille@srv-tilleuls 'sudo grep Moka /srv/dossiers/patients.csv'
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
[sudo] password for camille:
1;Moka;chat;Louise Bernard;06 12 34 56 78;vaccin rage
Connection to srv-tilleuls closed.
```

```console
root@srv-tilleuls:~# ausearch -k dossiers -i | tail -n 1 | grep -oE " (auid|uid|euid|exe)=[^ ]+"
 auid=camille
 uid=root
 euid=root
 exe=/usr/bin/grep
```

Deux noms différents ! `uid=root` : le programme avait les pouvoirs de `root`. `auid=camille` : mais c'est Camille qui était au clavier.

L'**auid** (*audit user id*) est collé sur la personne au moment où elle se connecte, et il ne change plus : ni `sudo`, ni `su`, ni dix changements d'identité à la suite n'y peuvent rien. Tous les enfants de sa session en héritent. C'est le bracelet de l'hôpital, celui que l'on met à l'entrée. Voilà pourquoi, depuis le chapitre 8, je vous répète de ne jamais vous connecter directement en `root` : si trois personnes partagent `root`, les trois bracelets portent le même nom, et la boîte noire ne sert plus à rien.

### De vraies règles

Une règle tapée avec `auditctl` disparaît au redémarrage. Les règles durables sont des fichiers dans `/etc/audit/rules.d`, que `augenrules` rassemble et charge :

```console
root@srv-tilleuls:~# cat > /etc/audit/rules.d/50-clinique.rules <<'FIN'
# Les dossiers des patients
-w /srv/dossiers -p rwa -k dossiers

# Les comptes et les pouvoirs
-w /etc/passwd -p wa -k comptes
-w /etc/shadow -p wa -k comptes
-w /etc/group -p wa -k comptes
-w /etc/sudoers -p wa -k comptes
-w /etc/sudoers.d -p wa -k comptes

# Les serrures
-w /etc/ssh/sshd_config -p wa -k serrures
-w /etc/ufw -p wa -k serrures
-w /etc/rsyslog.d -p wa -k serrures

# Tout ce qu'une personne lance avec les pouvoirs de root
-a always,exit -F arch=b64 -S execve -F auid>=1000 -F auid!=unset -F euid=0 -k racine
FIN
root@srv-tilleuls:~# augenrules --load > /dev/null
root@srv-tilleuls:~# auditctl -l
-w /srv/dossiers -p rwa -k dossiers
-w /etc/passwd -p wa -k comptes
-w /etc/shadow -p wa -k comptes
-w /etc/group -p wa -k comptes
-w /etc/sudoers -p wa -k comptes
-w /etc/sudoers.d -p wa -k comptes
-w /etc/ssh/sshd_config -p wa -k serrures
-w /etc/ufw -p wa -k serrures
-w /etc/rsyslog.d -p wa -k serrures
-a always,exit -F arch=b64 -S execve -F auid>=1000 -F auid!=-1 -F euid=0 -F key=racine
```

Trois groupes, trois étiquettes, et une dernière règle un peu spéciale. Elle ne surveille pas un fichier mais une **action** : `execve` est la demande faite au noyau pour lancer un programme. `auid>=1000` désigne une vraie personne (les comptes humains commencent à 1000), `auid!=unset` écarte les services, qui n'ont pas de bracelet, et `euid=0` désigne les pouvoirs de `root`. En français : « note tout ce qu'une personne lance avec les pouvoirs de `root` ».

::: warning
Résistez à l'envie de tout surveiller. Une règle `-w / -p r` enregistrerait des milliers d'événements par seconde, ralentirait le serveur et remplirait le disque ; et dans dix millions de lignes, on ne trouve plus rien. Surveillez ce dont la modification vous ferait lever de votre chaise.
:::

### L'enquête

Un soir, quelqu'un qui a vu Camille taper son mot de passe profite de son poste resté ouvert :

```console
user@pc-admin:~/ac$ ssh -t camille@srv-tilleuls 'sudo usermod -aG sudo lea'
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
[sudo] password for camille:
Connection to srv-tilleuls closed.
```

Aucun message, rien de cassé. `lea`, un compte ordinaire, vient de recevoir tous les pouvoirs. C'est ainsi que l'on installe une **porte dérobée** (*backdoor*) : discrètement, avec les outils du système. Le lendemain matin, vous ouvrez la boîte noire :

```console
root@srv-tilleuls:~# ausearch -k comptes -i | grep -o "proctitle=.*" | sort -u
proctitle=usermod -aG sudo lea
root@srv-tilleuls:~# ausearch -k racine -i | grep -oE "proctitle=.*|auid=[^ ]+"
auid=root
proctitle=sudo usermod -aG sudo lea
auid=camille
proctitle=usermod -aG sudo lea
auid=camille
```

L'étiquette `comptes` a donné la commande exacte, et l'étiquette `racine` a donné la personne. Heure, commande, auteur : il ne reste qu'à demander à Camille ce qu'elle faisait hier soir, puis à refermer la porte.

```console
root@srv-tilleuls:~# gpasswd -d lea sudo
Removing user lea from group sudo
root@srv-tilleuls:~# id lea
uid=1003(lea) gid=1004(lea) groups=1004(lea),1000(veto),1005(labo)
```

::: question
Et si Camille répond qu'elle n'y est pour rien ?
:::

Alors croyez-la, et cherchez plus loin. La boîte noire prouve que la commande venait de **la session** de Camille, pas de ses doigts. L'adresse d'origine est dans `auth.log`, l'heure se compare aux horaires de la clinique. C'est une piste, pas un verdict. Les tribunaux le savent, et vous devez le savoir aussi.

### Prendre de la hauteur

`ausearch` cherche une aiguille. `aureport`, lui, mesure la botte de foin :

```console
root@srv-tilleuls:~# aureport -k --summary
Key Summary Report
===========================
total  key
===========================
7  comptes
6  dossiers
3  serrures
3  racine
root@srv-tilleuls:~# aureport -x --summary | head -n 9
Executable Summary Report
=================================
total  file
=================================
21  /usr/bin/sudo
17  /usr/sbin/sshd
2  /usr/sbin/usermod
1  /usr/lib/systemd/systemd
root@srv-tilleuls:~# aureport -l -i
Login Report
============================================
# date time auid host term exe success event
============================================
1. 12/23/2026 16:03:57 camille 192.168.10.10 /dev/pts/0 /usr/sbin/sshd yes 89
2. 12/23/2026 16:04:17 camille 192.168.10.10 /dev/pts/0 /usr/sbin/sshd yes 118
```

Combien d'événements par étiquette, par programme, et la liste des connexions. Lancé avec notre rapport du matin, il donne l'allure générale en dix lignes. Un programme inconnu dans la liste, une étiquette qui passe de six à six cents : c'est là qu'il faut creuser avec `ausearch`.

### Deux ceintures

Première ceinture : envoyer la boîte noire dans le coffre, comme les autres journaux. `auditd` a un petit greffon qui recopie tout vers `rsyslog`, et `rsyslog`, depuis le chapitre précédent, envoie tout à `SRV-SAUVEGARDE` :

```console
root@srv-tilleuls:~# sed -i 's/^active = no/active = yes/' /etc/audit/plugins.d/syslog.conf
root@srv-tilleuls:~# systemctl restart auditd
root@srv-tilleuls:~# auditctl -l | wc -l
10
```

```console
root@srv-tilleuls:~# sudo -u www-data cat /srv/dossiers/patients.csv
cat: /srv/dossiers/patients.csv: Permission denied
```

```console
root@srv-sauvegarde:/home/depot# ls /var/log/distant/srv-tilleuls
audisp-syslog.log    kernel.log    sudo.log		       usermod.log
auditd.log	     root.log	   systemd-logind.log
fail2ban-server.log  rsyslogd.log  systemd-sysv-generator.log
gpasswd.log	     sshd.log	   systemd.log
root@srv-sauvegarde:/home/depot# grep -c "key=.dossiers" /var/log/distant/srv-tilleuls/audisp-syslog.log
2
root@srv-sauvegarde:/home/depot# grep "key=.dossiers" /var/log/distant/srv-tilleuls/audisp-syslog.log | grep -oE "success=no|comm=[^ ]+| UID=.[a-z-]+"
success=no
comm="cat"
 UID="www-data
```

La tentative du faux `www-data` est déjà dans le coffre.

Seconde ceinture : empêcher `root` lui-même d'éteindre les oreilles. La directive `-e 2` rend les règles **définitives** :

```console
root@srv-tilleuls:~# echo "-e 2" > /etc/audit/rules.d/99-verrou.rules
root@srv-tilleuls:~# augenrules --load > /dev/null
root@srv-tilleuls:~# auditctl -s | head -n 1
enabled 2
root@srv-tilleuls:~# auditctl -D
Error deleting rule (Operation not permitted)
There was an error while processing parameters
```

`enabled 2`, et `auditctl -D` (*delete*, tout effacer) est refusé, alors que nous sommes `root`. La seule façon de changer une règle est de modifier les fichiers **puis de redémarrer** le serveur, et un serveur qui redémarre sans raison, cela se remarque. Le fichier s'appelle `99-verrou.rules` pour être lu en dernier : une fois le verrou tourné, aucune règle ne passe plus.

::: remember
Ne posez le verrou qu'à la fin, quand vos règles vous conviennent. Pendant la mise au point, il vous obligerait à redémarrer à chaque essai.
:::

### Le bilan

```console
root@srv-tilleuls:~# systemctl is-enabled auditd
enabled
root@srv-tilleuls:~# auditctl -s | head -n 1
enabled 2
root@srv-tilleuls:~# auditctl -l | wc -l
10
root@srv-tilleuls:~# stat -c "%a %U:%G %n" /var/log/audit/audit.log
640 root:adm /var/log/audit/audit.log
```

Le service démarre avec le serveur, dix règles sont actives et verrouillées, le journal n'est lisible que par `root` et le groupe `adm`, et une copie part au fur et à mesure.

Nous savons maintenant empêcher, et nous savons voir. Il reste un dernier cas, celui où tout a échoué : le disque qui brûle, le rançongiciel qui chiffre tout, le `rm` malheureux un vendredi à 18 heures. Ce jour-là, une seule chose compte : la sauvegarde.

::: summary
- `auditd` enregistre ce que voit le **noyau** : aucun programme ne peut l'éviter.
- Surveiller un fichier : `-w chemin -p rwxa -k etiquette`. Surveiller une action : `-a always,exit -S execve …`.
- `auditctl` agit tout de suite ; `/etc/audit/rules.d` et `augenrules --load` rendent les règles durables.
- `ausearch -k etiquette -i` retrouve un événement ; `--success no` ne montre que les refus ; `aureport` résume.
- L'**auid** est l'identité de la connexion : il survit à `sudo` et à `su`. Encore une raison de ne jamais se connecter en `root`.
- Une lecture refusée au compte `www-data` est un signal d'alarme.
- `active = yes` dans `/etc/audit/plugins.d/syslog.conf` envoie la boîte noire dans le coffre ; `-e 2` la verrouille jusqu'au prochain redémarrage.
- Peu de règles, bien choisies. La boîte noire donne une piste, pas un coupable.
:::
