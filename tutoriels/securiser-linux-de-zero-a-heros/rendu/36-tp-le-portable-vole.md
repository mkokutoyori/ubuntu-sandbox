## TP : le portable volé

Mercredi, 19 h 12. Un message de Camille :

> « On m'a volé mon sac dans le train. Il y avait l'ordinateur dedans. »

Pas de rançon, pas de page noire, aucun journal suspect. Juste un objet qui n'est plus là, et qui contient de quoi entrer à la clinique. La vraie question n'est pas « comment le retrouver ? ». C'est : **que peut faire, ce soir, celui qui l'a entre les mains ?**

### Le lab

Importez `labs/36-portable-vole.json` : la clinique telle que nous l'avons laissée au chapitre précédent. Si vous avez suivi toute la partie dans le même lab, gardez le vôtre, c'est le même.

**Votre mission :**

1. dresser la liste de ce qui se trouvait dans l'ordinateur ;
2. couper le tunnel ;
3. rendre la clé SSH inutilisable, **partout** ;
4. vérifier que rien n'a été fait avant votre intervention ;
5. fermer ce qui n'a plus de raison d'être ouvert ;
6. profiter du passage pour mettre `nginx` en cage, comme promis au chapitre 33 ;
7. prouver que tout ce qui a changé ce soir, c'est vous ;
8. regarder la clinique depuis Internet, une dernière fois.

Prenez une feuille, faites la première étape de tête, puis essayez seul. Une demi-heure devrait suffire.

::: question
Ordinateur éteint, disque chiffré peut-être… Est-ce vraiment urgent ?
:::

Oui, et pour une raison simple : vous n'en savez rien. Était-il en veille, avec une session ouverte ? La phrase de passe de la clé était-elle dans l'agent, comme au chapitre 31 ? On ne parie pas là-dessus. Une révocation prend cinq minutes ; si l'ordinateur est retrouvé demain, on refera deux clés, et l'on aura perdu un quart d'heure.

### 1. Ce qui a été volé

| Dans l'ordinateur | Ce que cela ouvre | Protégé par |
|-------------------|-------------------|-------------|
| la clé privée WireGuard | le tunnel vers la clinique | **rien** : elle est dans un fichier |
| la clé SSH `camille@portable` | `SRV-TILLEULS`, et le coffre par rebond | une phrase de passe |
| la configuration SSH | rien, mais elle raconte tout : noms, adresses, chemin | rien |

Et ce qui n'y était **pas** : le téléphone, donc les codes du chapitre 32 ; la clé de `PC-ADMIN` ; le mot de passe de Camille. Voilà à quoi servent les couches : le voleur a peut-être une clé, il lui manque encore quelque chose. Nous avons le temps de faire les choses dans l'ordre. Pas celui de dormir dessus.

### 2. Couper le tunnel

On commence par ce qui n'a pas de serrure :

```console
root@srv-tilleuls:~# wg set wg0 peer 'hzJ5wOdm6rqKLjSHiAZh1UimceKsd+FCxtBjvDn3hgM=' remove
root@srv-tilleuls:~# sed -i '/^\[Peer\]/,$d' /etc/wireguard/wg0.conf
root@srv-tilleuls:~# wg
interface: wg0
  public key: doJz1ASKhuM8kQ2/swHn6qzYOvQJJiaMrutXU14GlRQ=
  private key: (hidden)
  listening port: 51820
root@srv-tilleuls:~# cat /etc/wireguard/wg0.conf | grep -c Peer
0
```

La première ligne retire le portable du tunnel **en marche** : l'effet est immédiat. La seconde l'efface du fichier, sinon il reviendrait au prochain redémarrage. C'est un oubli classique, dans un sens comme dans l'autre. `wg` ne montre plus aucun *peer* : le serveur ne connaît plus personne.

Mettons-nous à la place du voleur, sur `PORTABLE-CAMILLE` :

```console
user@portable-camille:~$ ping -c 2 -W 1 10.8.0.1
PING 10.8.0.1 (10.8.0.1) 56(84) bytes of data.

--- 10.8.0.1 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Pas de refus, pas de message d'erreur : le silence. WireGuard ne répond pas aux inconnus. Vu du train, la clinique vient de disparaître.

::: info
C'est l'avantage d'avoir donné **une paire de clés par appareil**. Si le téléphone et l'ordinateur de Camille partageaient la même, il aurait fallu reconfigurer les deux. Un appareil, une clé, une ligne à effacer.
:::

### 3. Brûler la clé SSH

Le tunnel fermé, la clé SSH ne mène plus nulle part… pour l'instant. Mais une clé perdue reste perdue. On la retire du fichier `authorized_keys`, et on fait mieux : on la met sur une liste noire.

```console
root@srv-tilleuls:~# grep camille@portable /home/camille/.ssh/authorized_keys | sed 's/^from="[^"]*" //' > /etc/ssh/cles-revoquees
root@srv-tilleuls:~# sed -i '/camille@portable$/d' /home/camille/.ssh/authorized_keys
root@srv-tilleuls:~# echo 'RevokedKeys /etc/ssh/cles-revoquees' > /etc/ssh/sshd_config.d/05-revocation.conf
root@srv-tilleuls:~# sshd -t && systemctl reload ssh
root@srv-tilleuls:~# sshd -T | grep -i revoked
revokedkeys /etc/ssh/cles-revoquees
root@srv-tilleuls:~# ssh-keygen -lf /etc/ssh/cles-revoquees
256 SHA256:SJihv6wPEs2qFag/zBSOqnWGLz2RTmlsmL+U73etk4o camille@portable (ED25519)
```

`RevokedKeys` désigne un fichier de clés que `sshd` refusera **toujours**, quel que soit le compte, et même si quelqu'un les remet un jour dans un `authorized_keys`. Ce jour arrive plus souvent qu'on ne croit : on restaure une vieille sauvegarde, et la clé volée revient avec elle.

::: warning
Vérifiez toujours avec `sshd -t` **avant** de recharger. Et ne vous trompez pas de chemin : si le fichier de `RevokedKeys` n'existe pas ou n'est pas lisible, `sshd` refuse **toutes** les clés, y compris les bonnes. Il préfère fermer trop que pas assez. Gardez une session ouverte pendant la manœuvre.
:::

La clé avait aussi sa place au coffre, depuis le chapitre 31 :

```console
root@srv-sauvegarde:~# sed -i '/camille@portable$/d' /home/camille/.ssh/authorized_keys
root@srv-sauvegarde:~# wc -l < /home/camille/.ssh/authorized_keys
0
```

`0` : le coffre n'a plus de compte ouvert à distance pour Camille. C'est l'étape que l'on oublie, et c'est pour elle que la liste de la feuille existe. Sur combien de machines cette clé est-elle déposée ? Si vous ne savez pas répondre, `grep -r` sur tous les `authorized_keys` est votre ami.

### 4. Et avant ?

Camille s'est aperçue du vol à 19 heures. Le sac, lui, a pu disparaître une heure plus tôt. Demandons au serveur qui est entré par le tunnel :

```console
root@srv-tilleuls:~# grep 'Accepted' /var/log/auth.log | grep -c '10\.8\.0\.2'
7
root@srv-tilleuls:~# grep 'Accepted' /var/log/auth.log | tail -n 3
Dec 23 17:28:55 srv-tilleuls sshd[654]: Accepted publickey for camille from 192.168.10.10 port 58254 ssh2: ED25519 SHA256:pe2mr/M+AEsn+QDnw3VfPk2Wi1abWjVl+6svguvbUhY
Dec 23 17:30:58 srv-tilleuls sshd(pam_google_authenticator)[5436]: Accepted google_authenticator for camille
Dec 23 17:30:58 srv-tilleuls sshd[5436]: Accepted keyboard-interactive/pam for camille from 10.8.0.2 port 49860 ssh2
root@srv-tilleuls:~# last -n 5 camille
camille  pts/2        192.168.10.10    Wed Dec 23 16:04 - 16:04  (00:00)
camille  pts/2        192.168.10.10    Wed Dec 23 16:04 - 16:04  (00:00)
camille  pts/2        192.168.10.10    Wed Dec 23 16:02 - 16:02  (00:00)

wtmp begins Wed Dec 23 13:59:57 2026
```

Le compteur du haut donne le nombre de lignes « Accepted » venues de `10.8.0.2`, l'adresse du portable dans le tunnel. Relisez leurs heures : ce sont nos propres essais des chapitres 30 à 34, et rien d'autre. On **note** cette conclusion, avec l'heure à laquelle on l'a vérifiée ; dans trois mois, quelqu'un la demandera.

Remarquez la dernière connexion : `Accepted google_authenticator`, puis `Accepted keyboard-interactive/pam`. Le code du téléphone a servi. Un voleur sans le téléphone aurait laissé un `Failed` à la place.

::: question
Et si le journal avait été trafiqué ?
:::

Bon réflexe. Il est au coffre aussi, depuis le chapitre 26 : la même commande `grep`, sur `SRV-SAUVEGARDE`, doit donner le même compte.

### 5. Refermer les exceptions

Pour que Camille travaille de chez elle, nous avions ouvert trois choses : une adresse dans `AllowUsers`, une règle du pare-feu, un secret TOTP. Tant qu'elle n'a pas de nouvel ordinateur, elles ne servent à personne :

```console
root@srv-tilleuls:~# rm /home/camille/.google_authenticator
root@srv-tilleuls:~# sed -i 's/ camille@10\.8\.0\.2//' /etc/ssh/sshd_config.d/10-tilleuls.conf
root@srv-tilleuls:~# sshd -t && systemctl reload ssh
root@srv-tilleuls:~# ufw --force delete allow in on wg0 from 10.8.0.2 to any port 22 proto tcp
Rule deleted
root@srv-tilleuls:~# ufw status
Status: active

To                         Action      From
--                         ------      ----
22/tcp                     LIMIT       192.168.10.0/24
80/tcp                     ALLOW       Anywhere
443/tcp                    ALLOW       Anywhere
51820/udp                  ALLOW       Anywhere                   # WireGuard
80/tcp (v6)                ALLOW       Anywhere (v6)
443/tcp (v6)               ALLOW       Anywhere (v6)
51820/udp (v6)             ALLOW       Anywhere (v6)              # WireGuard
```

Il ne reste que l'accès depuis le réseau de la clinique, les deux ports du site, et la porte de WireGuard, qui attendra le remplaçant.

::: question
Le téléphone n'a pas été volé. Pourquoi jeter le secret des codes ?
:::

Parce que Camille l'avait enregistré avec l'ordinateur sous les yeux, et que les codes de secours étaient, peut-être, sur une feuille dans le même sac. Dans le doute, on refait. Demain matin, elle relancera `google-authenticator` et scannera le nouveau code : deux minutes.

### 6. Puisque nous sommes là

Le chapitre 33 a mis en cage un programme de Julien, et laissé une promesse : `nginx`, le seul service que le monde entier peut toucher, tourne toujours à l'air libre.

```console
root@srv-tilleuls:~# systemd-analyze security nginx.service --no-pager | tail -n 1
→ Overall exposure level for nginx.service: 9.6 UNSAFE 😨
root@srv-tilleuls:~# mkdir -p /etc/systemd/system/nginx.service.d
root@srv-tilleuls:~# cat > /etc/systemd/system/nginx.service.d/cage.conf <<'FIN'
[Service]
ProtectSystem=strict
ReadWritePaths=/var/log/nginx /var/lib/nginx /run
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
NoNewPrivileges=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
CapabilityBoundingSet=CAP_NET_BIND_SERVICE CAP_SETUID CAP_SETGID CAP_CHOWN CAP_DAC_OVERRIDE
FIN
root@srv-tilleuls:~# systemctl daemon-reload
root@srv-tilleuls:~# systemctl restart nginx
root@srv-tilleuls:~# systemctl is-active nginx
active
root@srv-tilleuls:~# systemd-analyze security nginx.service --no-pager | tail -n 1
→ Overall exposure level for nginx.service: 5.4 MEDIUM 😐
```

De 9,6 à 5,4. La différence avec le rapport de Julien, qui descendait bien plus bas ? `nginx` a de vrais besoins : le réseau, évidemment ; le port 443, donc `CAP_NET_BIND_SERVICE` ; et des processus qui abandonnent les droits de `root`, donc `CAP_SETUID` et `CAP_SETGID`. Une cage se taille sur mesure. La note n'est pas un concours : ce qui compte, c'est ce qu'un intrus entré par `nginx` ne peut plus faire. Écrire dans `/etc`, par exemple, ou lire les dossiers de `/home`.

La vérification n'est pas `is-active`. C'est un visiteur :

```console
user@pc-admin:~$ curl -sko /dev/null -w "%{http_code}\n" https://srv-tilleuls
200
```

### 7. Prouver que c'était nous

Nous avons touché beaucoup de choses en peu de temps. C'est le moment idéal pour demander à AIDE ce qu'il en pense :

```console
root@srv-tilleuls:~# aide --check --config=/etc/aide/aide.conf | sed -n '/^Added entries/,/^Detailed/p'
Added entries:
---------------------------------------------------

f+++++++++++++++++: /etc/ssh/cles-revoquees
f+++++++++++++++++: /etc/ssh/sshd_config.d/05-revocation.conf
d+++++++++++++++++: /etc/systemd/system/nginx.service.d
f+++++++++++++++++: /etc/systemd/system/nginx.service.d/cage.conf

---------------------------------------------------
Removed entries:
---------------------------------------------------

f-----------------: /home/camille/.google_authenticator

---------------------------------------------------
Changed entries:
---------------------------------------------------

d =.... mc.. .. . : /etc/ssh
d =.... mc.. .. . : /etc/ssh/sshd_config.d
f <.... mci.H.. . : /etc/ssh/sshd_config.d/10-tilleuls.conf
d =.... mc.n .. . : /etc/systemd/system
f <.... mc..H.. . : /etc/ufw/user.rules
d =.... mc.. .. . : /etc/wireguard
f <.... mci.H.. . : /etc/wireguard/wg0.conf
d =.... mc.. .. . : /home/camille
d =.... mc.. .. . : /home/camille/.ssh
f <.... mci.H.. . : /home/camille/.ssh/authorized_keys
f >.... mci.H.. . : /run/nginx.pid
f >.... mc..H.. . : /var/log/nginx/access.log

---------------------------------------------------
Detailed information about changes:
```

Prenez votre feuille, et cochez. En haut, les fichiers **ajoutés** : la liste noire des clés, son réglage, et la cage de `nginx`. En dessous, les fichiers **modifiés**. `/etc/wireguard/wg0.conf` : le tunnel. `/etc/ssh` : la révocation et `AllowUsers`. `/etc/ufw` : la règle retirée. `/home/camille` : la clé et le secret des codes. `access.log` : le visiteur de l'étape 6. **Chaque ligne a son explication.** Si l'une d'elles n'en avait pas, le TP changerait de titre.

Alors seulement, on accepte :

```console
root@srv-tilleuls:~# aide --update --config=/etc/aide/aide.conf > /dev/null
root@srv-tilleuls:~# cp /var/lib/aide/aide.db.new /var/lib/aide/aide.db
root@srv-tilleuls:~# sha256sum /var/lib/aide/aide.db
94dd6338ff0d777b4e216c7ad95d2a73079278b6752d88876b12a0e68766a7ed  /var/lib/aide/aide.db
```

L'empreinte ira au coffre, comme au chapitre 35, dès que le prochain ordinateur aura sa propre clé. En attendant, recopiez-la sur la feuille : c'est aussi un endroit que le serveur ne peut pas modifier.

### 8. Vu du dehors

Nous avions ouvert ce cours en regardant la clinique avec les yeux du pirate. Refermons-le de la même façon. Même machine, même commande :

```console
root@pc-pirate:~# nmap -Pn 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-23 17:31 UTC
Nmap scan report for 192.168.20.10
Host is up (0.000042s latency).
Not shown: 984 filtered tcp ports (no-response), 14 filtered tcp ports (admin-prohibited)
PORT    STATE SERVICE
80/tcp  open  http
443/tcp open  https

Nmap done: 1 IP address (1 host up) scanned in 13.10 seconds
```

Au chapitre 1, trois portes s'ouvraient au monde entier : FTP, SSH et le site. La première n'existe plus, la deuxième est murée. Il reste le site web, volontairement, et chiffré. Et le VPN ? Il n'apparaît pas : `nmap` a regardé les ports TCP, WireGuard écoute en UDP, et ne répond de toute façon qu'à ceux qu'il connaît.

### Le compte rendu

Une page, comme la dernière fois :

- **19 h 12** : vol signalé par Camille. Merci à elle : une heure de honte en moins, c'est une heure de gagnée.
- **19 h 20** : tunnel coupé, clé révoquée sur les deux serveurs.
- **19 h 30** : journaux relus, aucune connexion entre le vol et la révocation.
- **Reste à faire** : porter plainte ; chiffrer le disque du prochain ordinateur (une case à cocher pendant l'installation d'Ubuntu) ; refaire une paire de clés WireGuard et une paire SSH, **jamais** recopier les anciennes.

Faut-il prévenir la CNIL ? Aucun dossier de patient n'était sur l'ordinateur : c'était tout l'intérêt de travailler **sur** le serveur au lieu d'en copier les fichiers. On l'écrit quand même au registre des incidents, avec cette phrase.

Comparez avec le vendredi soir. Là-bas, un serveur à reconstruire et des nuits courtes. Ici, dix minutes, un café, et personne à la clinique ne s'est rendu compte de rien. Ce n'est pas de la chance : c'est que tout ce qu'il fallait révoquer avait **un nom, une clé, une ligne**.

### Pour finir

Regardez le chemin. Au début de ce cours, une commande suffisait pour lire les dossiers des patients depuis l'autre bout du monde. Aujourd'hui, on vole l'ordinateur de l'administratrice, et il ne se passe rien.

La sécurité n'est pas un état que l'on atteint : c'est une habitude. Un serveur se met à jour, se relit, se surveille, se restaure pour de faux avant de l'être pour de vrai. Vous avez maintenant les réflexes, et surtout la méthode : **observer, comprendre, fermer, vérifier**. Elle marche pour les outils de ce cours comme pour ceux qui n'existent pas encore.

Bonne route. Et verrouillez votre écran.

::: summary
- Un appareil volé : d'abord la **liste** de ce qu'il ouvrait, ensuite les gestes.
- Une paire de clés par appareil, toujours : révoquer devient effacer une ligne.
- WireGuard : `wg set … peer … remove` pour l'instant présent, le fichier `wg0.conf` pour demain.
- `RevokedKeys` interdit une clé partout, même si elle revient d'une sauvegarde ; le fichier doit exister et se lire.
- Refermer les exceptions : `AllowUsers`, pare-feu, secret TOTP.
- Vérifier le **passé** autant que l'avenir : les journaux, et leur copie au coffre.
- AIDE transforme « je crois que je n'ai rien oublié » en liste à cocher.
- La meilleure donnée volée est celle qui n'était pas sur l'ordinateur.
:::
