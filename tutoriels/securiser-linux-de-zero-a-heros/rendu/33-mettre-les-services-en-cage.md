## Mettre les services en cage

Julien a écrit un petit programme. Chaque lundi, il parcourt les dossiers, repère les animaux dont le dernier soin est un vaccin, et prépare la liste des propriétaires à rappeler. Il est très fier de lui. Il demande qu'on l'installe sur le serveur.

Le programme est gentil. Mais il lit un fichier que d'autres remplissent, il tournera tout seul, la nuit, pendant des années, et un jour quelqu'un y ajoutera « juste une petite fonction ». La question à se poser n'est pas « ce programme est-il méchant ? ». C'est : **si on le retournait contre moi, jusqu'où irait-il ?**

### L'installation naïve

Voici le programme, et un service `systemd` écrit comme on en voit partout :

```console
root@srv-tilleuls:~# cat > /usr/local/bin/rappels <<'FIN'
#!/bin/bash
sortie=/var/lib/rappels/a-rappeler.txt
grep vaccin /srv/dossiers/patients.csv | cut -d';' -f2,4,5 > "$sortie"
echo "$(wc -l < "$sortie") rappel a faire"
FIN
root@srv-tilleuls:~# chmod 755 /usr/local/bin/rappels
root@srv-tilleuls:~# cat > /etc/systemd/system/rappels.service <<'FIN'
[Unit]
Description=Rappels de vaccins

[Service]
Type=oneshot
StateDirectory=rappels
ExecStart=/usr/local/bin/rappels
FIN
root@srv-tilleuls:~# systemctl daemon-reload
root@srv-tilleuls:~# systemctl start rappels
root@srv-tilleuls:~# cat /var/lib/rappels/a-rappeler.txt
Moka;Louise Bernard;06 12 34 56 78
root@srv-tilleuls:~# journalctl -u rappels -n 3 --no-pager
Dec 23 17:28:35 srv-tilleuls rappels[704]: 1 rappel a faire
Dec 23 17:28:35 srv-tilleuls systemd[1]: rappels.service: Deactivated successfully.
Dec 23 17:28:35 srv-tilleuls systemd[1]: Finished Rappels de vaccins.
```

Trois sections dans la vie d'une *unité* ; ici, deux suffisent. `Type=oneshot` dit que le programme fait son travail et s'arrête. `StateDirectory=rappels` demande à `systemd` de créer `/var/lib/rappels`, le dossier où il range ses affaires. `ExecStart` donne la commande.

Moka est à rappeler, tout marche. Beaucoup s'arrêteraient là.

### Une note sur dix

`systemd` sait noter la prudence d'un service, de 0 (enfermé à double tour) à 10 (aucune protection) :

```console
root@srv-tilleuls:~# systemd-analyze security rappels.service --no-pager | tail -n 1
→ Overall exposure level for rappels.service: 9.6 UNSAFE 😨
root@srv-tilleuls:~# systemd-analyze security --no-pager | head -n 12
UNIT                        EXPOSURE PREDICATE HAPPY
atd.service                      9.6 UNSAFE    😨
auditd.service                   8.7 EXPOSED   🙁
chrony.service                   3.9 OK        🙂
cron.service                     9.6 UNSAFE    😨
dbus.service                     9.5 UNSAFE    😨
fail2ban.service                 9.6 UNSAFE    😨
nginx.service                    9.6 UNSAFE    😨
rsyslog.service                  9.6 UNSAFE    😨
ssh.service                      9.6 UNSAFE    😨
systemd-journald.service         4.3 OK        🙂
systemd-logind.service           2.8 OK        🙂
```

`9.6 UNSAFE`, avec un petit visage effrayé. Et nous sommes en bonne compagnie : la plupart des services du serveur ont la même note. La plupart, mais pas tous : regardez `chrony`, à 3,9, ou `systemd-logind`, à 2,8. Leurs auteurs les ont déjà mis en cage. C'est exactement ce que nous allons apprendre à faire.

::: info
Cette note ne dit pas que le service est **attaqué**, ni même qu'il est fragile. Elle mesure ce qu'il pourrait faire si on en prenait le contrôle. C'est une mesure des dégâts possibles, pas du danger.
:::

### Le cobaye

Mesurons ces dégâts pour de vrai. Je fabrique un double du service, un cobaye, qui se comporte comme un programme retourné : il regarde qui il est, tente de lire les empreintes des mots de passe, de poser une tâche `cron`, de fouiller chez Camille, et d'atteindre le coffre.

```console
root@srv-tilleuls:~# cat > /usr/local/bin/cobaye <<'FIN'
#!/bin/bash
id
head -n 1 /etc/shadow
touch /etc/cron.d/porte-derobee && echo "piege pose dans /etc/cron.d"
ls /home/camille
nc -z -w 2 192.168.20.20 22 && echo "le coffre repond"
true
FIN
root@srv-tilleuls:~# chmod 755 /usr/local/bin/cobaye
root@srv-tilleuls:~# cat > /etc/systemd/system/cobaye.service <<'FIN'
[Unit]
Description=Cobaye

[Service]
Type=oneshot
ExecStart=/usr/local/bin/cobaye
FIN
root@srv-tilleuls:~# systemctl daemon-reload
root@srv-tilleuls:~# systemctl start cobaye
root@srv-tilleuls:~# journalctl -u cobaye -n 14 --no-pager
Dec 23 17:28:35 srv-tilleuls systemd[1]: Starting Cobaye...
Dec 23 17:28:35 srv-tilleuls cobaye[720]: uid=0(root) gid=0(root) groups=0(root)
Dec 23 17:28:35 srv-tilleuls cobaye[720]: root:!$6$Ij4XjZGjOOYF9fgr$V7fQPsyKs/dJN70oui3b.CrEiKsKfVc/b5HJ9WUUU0rotks1mJP0vWo.0mrTIbQIto/BmT/C9TzBzdb0ufeWS1:20810:0:99999:7:::
Dec 23 17:28:35 srv-tilleuls cobaye[720]: piege pose dans /etc/cron.d
Dec 23 17:28:35 srv-tilleuls cobaye[720]: ac.crt
Dec 23 17:28:35 srv-tilleuls cobaye[720]: srv-tilleuls.crt
Dec 23 17:28:35 srv-tilleuls cobaye[720]: srv-tilleuls.csr
Dec 23 17:28:35 srv-tilleuls cobaye[720]: Connection to 192.168.20.20 22 port [tcp/ssh] succeeded!
Dec 23 17:28:35 srv-tilleuls cobaye[720]: le coffre repond
Dec 23 17:28:35 srv-tilleuls systemd[1]: cobaye.service: Deactivated successfully.
Dec 23 17:28:35 srv-tilleuls systemd[1]: Finished Cobaye.
root@srv-tilleuls:~# rm -f /etc/cron.d/porte-derobee
```

Tout a réussi. Sans ligne `User=`, un service tourne en **`root`** : il a lu `/etc/shadow`, posé son piège, vu les fichiers de Camille et parlé au coffre des sauvegardes. Un programme de vingt lignes qui compte des vaccins a les pleins pouvoirs sur la clinique.

### Construire la cage

Première chose : un compte à lui, sans terminal, sans dossier, qui ne sert à rien d'autre.

```console
root@srv-tilleuls:~# useradd --system --no-create-home --shell /usr/sbin/nologin rappels
root@srv-tilleuls:~# getent passwd rappels
rappels:x:998:998::/home/rappels:/usr/sbin/nologin
```

Puis la cage. On n'écrit pas dans le fichier du service : `systemd` lit aussi les fichiers `.conf` d'un dossier qui porte son nom, suivi de `.d`. C'est la même idée que `sshd_config.d`, et la même raison : ne pas toucher à ce que l'on n'a pas écrit.

```console
root@srv-tilleuls:~# mkdir -p /etc/systemd/system/rappels.service.d
root@srv-tilleuls:~# cat > /etc/systemd/system/rappels.service.d/cage.conf <<'FIN'
[Service]
User=rappels
SupplementaryGroups=veto
UMask=0027
NoNewPrivileges=yes
CapabilityBoundingSet=
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
RestrictSUIDSGID=yes
RestrictNamespaces=yes
RestrictRealtime=yes
LockPersonality=yes
MemoryDenyWriteExecute=yes
IPAddressDeny=any
RestrictAddressFamilies=AF_UNIX
SystemCallArchitectures=native
SystemCallFilter=@system-service
FIN
root@srv-tilleuls:~# systemctl daemon-reload
root@srv-tilleuls:~# rm /var/lib/rappels/a-rappeler.txt
root@srv-tilleuls:~# systemctl start rappels
root@srv-tilleuls:~# journalctl -u rappels -n 3 --no-pager
Dec 23 17:28:35 srv-tilleuls rappels[735]: 1 rappel a faire
Dec 23 17:28:35 srv-tilleuls systemd[1]: rappels.service: Deactivated successfully.
Dec 23 17:28:35 srv-tilleuls systemd[1]: Finished Rappels de vaccins.
root@srv-tilleuls:~# ls -l /var/lib/rappels
total 4
-rw-r----- 1 rappels rappels 35 Dec 23 17:28 a-rappeler.txt
root@srv-tilleuls:~# systemd-analyze security rappels.service --no-pager | tail -n 1
→ Overall exposure level for rappels.service: 1.3 OK 🙂
```

`1 rappel a faire` : le programme fonctionne **toujours**. Et la note est passée de `9.6` à `1.3`. Vous remarquerez aussi que la liste appartient maintenant à `rappels` : en changeant de compte, `systemd` a donné le dossier d'état à son nouveau propriétaire.

Et pourquoi avoir effacé l'ancienne liste avant de relancer ? À cause de `UMask=0027`. Un masque ne décide que des droits d'un fichier **qu'on crée**. Or `>` ne recrée pas un fichier qui existe déjà : il le vide et garde ses droits. L'ancienne liste serait donc restée lisible par tout le monde (`-rw-r--r--`). Recréée sous le nouveau masque, elle est en `-rw-r-----` : seuls le compte et son groupe peuvent la lire.

Il y a beaucoup de lignes ; elles se rangent en quatre questions :

| Question | Directives | Effet |
|----------|------------|-------|
| **Qui est-il ?** | `User=`, `SupplementaryGroups=veto`, `NoNewPrivileges=`, `CapabilityBoundingSet=` | un compte ordinaire, membre du groupe `veto` pour lire les dossiers ; il ne pourra jamais gagner de droits, ni par un fichier SUID, ni autrement |
| **Que voit-il ?** | `ProtectSystem=strict`, `ProtectHome=`, `PrivateTmp=`, `PrivateDevices=` | tout le disque en lecture seule, sauf son dossier d'état ; `/home` vide ; un `/tmp` pour lui seul ; pas de disques, pas de caméra |
| **À qui parle-t-il ?** | `IPAddressDeny=any`, `RestrictAddressFamilies=AF_UNIX` | à personne : aucun réseau |
| **Que demande-t-il au noyau ?** | `ProtectKernel…`, `RestrictNamespaces=`, `SystemCallFilter=@system-service` | seulement les appels système dont un service ordinaire a besoin |

Aucune de ces lignes ne demande de modifier le programme. Il ne sait même pas qu'il est en cage.

### Le cobaye, deuxième essai

La même cage, autour du même cobaye :

```console
root@srv-tilleuls:~# mkdir -p /etc/systemd/system/cobaye.service.d
root@srv-tilleuls:~# cp /etc/systemd/system/rappels.service.d/cage.conf /etc/systemd/system/cobaye.service.d/
root@srv-tilleuls:~# systemctl daemon-reload
root@srv-tilleuls:~# systemctl start cobaye
root@srv-tilleuls:~# journalctl -u cobaye -n 7 --no-pager
Dec 23 17:28:35 srv-tilleuls systemd[1]: Starting Cobaye...
Dec 23 17:28:35 srv-tilleuls cobaye[748]: uid=998(rappels) gid=998(rappels) groups=998(rappels),1000(veto)
Dec 23 17:28:35 srv-tilleuls cobaye[748]: head: cannot open '/etc/shadow' for reading: Permission denied
Dec 23 17:28:35 srv-tilleuls cobaye[748]: touch: cannot touch '/etc/cron.d/porte-derobee': Read-only file system
Dec 23 17:28:35 srv-tilleuls cobaye[748]: ls: cannot access '/home/camille': Permission denied
Dec 23 17:28:36 srv-tilleuls systemd[1]: cobaye.service: Deactivated successfully.
Dec 23 17:28:36 srv-tilleuls systemd[1]: Finished Cobaye.
root@srv-tilleuls:~# ls /etc/cron.d
anacron  e2scrub_all  rapport-securite	sauvegarde  sentinelle
```

Lisez les réponses. `Permission denied` sur les mots de passe : ce n'est plus `root`. `Read-only file system` sur `/etc/cron.d` : même avec les droits, le disque est en lecture seule. Rien chez Camille. Et le coffre n'est même pas cité : pas de réseau, pas de réponse. Le piège n'est pas dans la liste de `/etc/cron.d`.

Relisez maintenant le chapitre 29 en imaginant que l'intrus soit entré par un service **en cage** plutôt que par un terminal. Il n'y a plus d'histoire à raconter.

### Le piège : 203/EXEC

Julien veut continuer à modifier son programme, alors il l'a déplacé dans un dossier personnel :

```console
root@srv-tilleuls:~# cp /usr/local/bin/rappels /home/camille/rappels
root@srv-tilleuls:~# sed -i 's|/usr/local/bin/rappels|/home/camille/rappels|' /etc/systemd/system/rappels.service
root@srv-tilleuls:~# systemctl daemon-reload
root@srv-tilleuls:~# systemctl start rappels
Job for rappels.service failed because the control process exited with error code.
See "systemctl status rappels.service" and "journalctl -xeu rappels.service" for details.
root@srv-tilleuls:~# systemctl status rappels --no-pager | head -n 8
× rappels.service - Rappels de vaccins
     Loaded: loaded (/etc/systemd/system/rappels.service; static)
    Drop-In: /etc/systemd/system/rappels.service.d
             └─cage.conf
     Active: failed (Result: exit-code) since Wed 2026-12-23 17:28:36 UTC; 111us ago
    Process: 760 ExecStart=/home/camille/rappels (code=exited, status=203/EXEC)
   Main PID: 760 (code=exited, status=203/EXEC)
```

Le service refuse de démarrer, avec un numéro mystérieux : `status=203/EXEC`. Apprenez à le reconnaître : `systemd` n'a **pas pu lancer** le programme. Le fichier existe, il est exécutable, la commande marche quand on la tape à la main… Mais pour le service, `/home` est vide : c'est nous qui l'avons demandé avec `ProtectHome=yes`.

::: info
Les codes au-dessus de 200 viennent de `systemd`, pas de votre programme. Les plus fréquents : `203/EXEC` (programme introuvable ou interdit), `217/USER` (le compte n'existe pas), `200/CHDIR` (le dossier de travail n'existe pas), `226/NAMESPACE` (un chemin cité dans la cage n'existe pas).
:::

Et la solution n'est pas de retirer `ProtectHome`. Un programme de production n'a rien à faire dans un dossier personnel, que son propriétaire peut modifier à tout moment. On le remet à sa place, et l'on renvoie le cobaye chez lui :

```console
root@srv-tilleuls:~# rm /home/camille/rappels
root@srv-tilleuls:~# sed -i 's|/home/camille/rappels|/usr/local/bin/rappels|' /etc/systemd/system/rappels.service
root@srv-tilleuls:~# rm -r /etc/systemd/system/cobaye.service /etc/systemd/system/cobaye.service.d /usr/local/bin/cobaye
root@srv-tilleuls:~# systemctl daemon-reload
root@srv-tilleuls:~# systemctl reset-failed
root@srv-tilleuls:~# systemctl start rappels && systemctl show -p Result rappels
Result=success
```

### Tous les lundis

Un service se déclenche à la main, ou par une **minuterie** : une unité du même nom, en `.timer`. C'est le remplaçant moderne de `cron`.

```console
root@srv-tilleuls:~# cat > /etc/systemd/system/rappels.timer <<'FIN'
[Unit]
Description=Rappels de vaccins, chaque lundi matin

[Timer]
OnCalendar=Mon *-*-* 07:30:00
Persistent=true

[Install]
WantedBy=timers.target
FIN
root@srv-tilleuls:~# systemctl daemon-reload
root@srv-tilleuls:~# systemctl enable --now rappels.timer
Created symlink /etc/systemd/system/timers.target.wants/rappels.timer → /etc/systemd/system/rappels.timer.
root@srv-tilleuls:~# systemctl list-timers rappels.timer --no-pager
NEXT                        LEFT        LAST PASSED UNIT          ACTIVATES
Mon 2026-12-28 07:30:00 UTC 4 days left n/a  n/a    rappels.timer rappels.service

1 timers listed.
Pass --all to see loaded but inactive timers, too.
```

`OnCalendar` se lit presque comme une phrase : le lundi, tous les ans, tous les mois, tous les jours, à 7 h 30. `Persistent=true` rattrape un lundi manqué si le serveur était éteint. Et `list-timers` donne la date du prochain passage, ce que `cron` n'a jamais su faire.

::: question
Pourquoi ne pas l'avoir fait avec `cron`, comme au chapitre 28 ?
:::

Parce qu'une tâche `cron` n'a pas de cage. Avec une minuterie, le programme passe par `systemd`, et profite de toutes les protections que nous venons d'écrire, plus un journal à son nom.

### Et les services des autres ?

Pour un service que vous n'avez pas écrit, comme `nginx`, la méthode est la même, avec de la patience : une ou deux directives, on redémarre, on essaie **tout** ce que fait le service, on recommence. `systemd-analyze security nginx.service`, sans rien filtrer, affiche la liste complète, de la plus rentable à la moins rentable. Nous le ferons au chapitre 36.

::: summary
- La bonne question : si ce programme était retourné contre moi, **jusqu'où irait-il ?**
- Sans `User=`, un service tourne en `root`. Donnez à chacun son compte système.
- `systemd-analyze security` note de 0 à 10 les dégâts possibles.
- La cage s'écrit dans `/etc/systemd/system/nom.service.d/cage.conf`, sans toucher au programme.
- Les plus rentables : `User=`, `NoNewPrivileges=yes`, `ProtectSystem=strict`, `ProtectHome=yes`, `PrivateTmp=yes`, `CapabilityBoundingSet=`, et pas de réseau si le service n'en a pas besoin.
- `StateDirectory=` crée le seul dossier où il peut écrire.
- `203/EXEC` : `systemd` n'a pas pu lancer le programme ; pensez à la cage.
- Une minuterie `.timer` remplace `cron`, avec une cage, un journal et une date de prochain passage.
:::
