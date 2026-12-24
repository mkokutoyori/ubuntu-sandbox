## Fail2ban contre la force brute

Depuis le chapitre précédent, notre serveur SSH n'accepte plus aucun mot de passe. Le robot du chapitre 1 peut essayer toute la nuit : il n'a aucune chance. Mais il essaie quand même. Chaque tentative occupe un peu le serveur, remplit le journal de lignes inutiles, et noie les rares événements qui mériteraient votre attention. Et tous les services ne sont pas aussi bien protégés que SSH.

Imaginez le gardien d'un parking. Une voiture passe, s'arrête devant chaque portière et essaie la poignée. Le gardien ne peut pas empêcher la première tentative, mais au bout de trois portières, il note la plaque et baisse la barrière : cette voiture ne rentrera plus de la journée. C'est exactement ce que fait **Fail2ban** (« échec, donc bannissement ») : il lit les journaux du serveur, compte les échecs de chaque adresse IP, et quand une adresse dépasse la limite, il ajoute une règle au **pare-feu** du serveur pour la bloquer pendant un certain temps.

### Installation

Fail2ban ne fait pas partie d'une installation minimale d'Ubuntu. Sous Ubuntu, les logiciels s'installent avec le **gestionnaire de paquets** `apt` : `apt install` suivi du nom du paquet le télécharge depuis les dépôts d'Ubuntu, l'installe et le configure, avec tout ce dont il a besoin. L'option `-y` répond « oui » d'avance à la question de confirmation. Le service démarre tout seul :

```console
root@srv-tilleuls:/srv/dossiers# apt install -y fail2ban
Reading package lists... Done
Building dependency tree... Done
Reading state information... Done
The following NEW packages will be installed:
  fail2ban
0 upgraded, 1 newly installed, 0 to remove and 78 not upgraded.
Selecting previously unselected package fail2ban.
Preparing to unpack .../fail2ban_0.11.2-6_all.deb ...
Unpacking fail2ban (0.11.2-6) ...
Setting up fail2ban (0.11.2-6) ...
root@srv-tilleuls:/srv/dossiers# systemctl is-active fail2ban
active
```

Ses fichiers de configuration se trouvent dans `/etc/fail2ban` :

```console
root@srv-tilleuls:/srv/dossiers# ls /etc/fail2ban /etc/fail2ban/jail.d
/etc/fail2ban:
action.d       fail2ban.d  jail.conf  paths-arch.conf	 paths-debian.conf
fail2ban.conf  filter.d    jail.d     paths-common.conf  paths-opensuse.conf

/etc/fail2ban/jail.d:
defaults-debian.conf
root@srv-tilleuls:/srv/dossiers# cat /etc/fail2ban/jail.d/defaults-debian.conf
[sshd]
enabled = true
```

Quelques mots de vocabulaire avant d'aller plus loin. Une **prison** (*jail*) surveille un service : elle lit un journal, y cherche les échecs avec un **filtre**, et applique une **action** (en général une règle de pare-feu) aux adresses qui dépassent la limite. Le fichier `jail.conf` décrit des dizaines de prisons, une par service connu, mais elles sont toutes désactivées. Ubuntu en active une seule, `sshd`, grâce au petit fichier `jail.d/defaults-debian.conf` que vous venez de lire.

::: warning
Ne modifiez **jamais** `jail.conf`. Le fichier lui-même le dit en toutes lettres dans ses premières lignes : une mise à jour du paquet le remplacera. Vos réglages vont dans un fichier `jail.local`, qui n'existe pas encore et que Fail2ban lit **après** `jail.conf` : ce que vous y écrivez l'emporte.
:::

### Les trois réglages qui comptent

Fail2ban lit ses fichiers dans cet ordre : `jail.conf`, les fichiers `.conf` de `jail.d`, puis `jail.local`, et enfin les fichiers `.local` de `jail.d`. Chaque fichier peut contenir une section `[DEFAULT]`, valable pour toutes les prisons, et une section par prison, comme `[sshd]`. Voyons les valeurs par défaut de trois réglages essentiels :

```console
root@srv-tilleuls:/srv/dossiers# grep -E '^(bantime|findtime|maxretry) ' /etc/fail2ban/jail.conf | head -n 3
bantime  = 10m
findtime  = 10m
maxretry = 5
```

| Réglage | Défaut | Signification |
|---------|--------|---------------|
| `maxretry` | `5` | nombre d'échecs tolérés avant le bannissement |
| `findtime` | `10m` | la fenêtre de temps dans laquelle on compte ces échecs |
| `bantime` | `10m` | la durée du bannissement |

Autrement dit, par défaut : cinq échecs en moins de dix minutes, et l'adresse est bannie pour dix minutes. Les durées s'écrivent avec une unité : `s` pour les secondes, `m` pour les minutes, `h` pour les heures, `d` pour les jours, `w` pour les semaines.

Le programme `fail2ban-client` permet d'interroger le service. Sans argument, `status` liste les prisons actives ; suivi du nom d'une prison, il en donne l'état :

```console
root@srv-tilleuls:/srv/dossiers# fail2ban-client status
Status
|- Number of jail:	1
`- Jail list:	sshd
root@srv-tilleuls:/srv/dossiers# fail2ban-client status sshd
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

La partie *Filter* indique combien d'adresses ont des échecs en cours de comptage (*Currently failed*), combien d'échecs ont été vus en tout (*Total failed*), et quel journal est surveillé : `/var/log/auth.log`, le journal des authentifications que nous avons déjà lu plusieurs fois. La partie *Actions* liste les adresses bannies. Pour l'instant, tout est à zéro.

### Notre réglage

Écrivons notre `jail.local`. Nous allons être un peu plus sévères que les valeurs par défaut :

```console
root@srv-tilleuls:/srv/dossiers# tee /etc/fail2ban/jail.local <<'EOF'
[DEFAULT]
bantime  = 1h
findtime = 10m
maxretry = 3
ignoreip = 127.0.0.1/8 ::1 192.168.10.0/24
EOF
[DEFAULT]
bantime  = 1h
findtime = 10m
maxretry = 3
ignoreip = 127.0.0.1/8 ::1 192.168.10.0/24
root@srv-tilleuls:/srv/dossiers# systemctl restart fail2ban
root@srv-tilleuls:/srv/dossiers# fail2ban-client get sshd bantime
3600
root@srv-tilleuls:/srv/dossiers# fail2ban-client get sshd maxretry
3
root@srv-tilleuls:/srv/dossiers# fail2ban-client get sshd ignoreip
These IP addresses/networks are ignored:
|- 127.0.0.1/8
|- ::1
`- 192.168.10.0/24
```

Trois échecs en dix minutes, et l'adresse est bannie pour une heure. La ligne `ignoreip` mérite qu'on s'y arrête : elle donne la liste des adresses que Fail2ban ne bannira **jamais**. On y met l'adresse de la machine elle-même (`127.0.0.1/8` et `::1`), et surtout le réseau des postes de la clinique, `192.168.10.0/24` : imaginez que Camille se trompe trois fois de compte un lundi matin, elle se retrouverait bannie de son propre serveur pendant une heure. La notation `/24`, que nous détaillerons dans la partie 4, désigne toutes les adresses de `192.168.10.0` à `192.168.10.255`.

Après un redémarrage du service, les commandes `fail2ban-client get` confirment que la prison `sshd` a bien pris en compte nos valeurs, `bantime` étant donné en secondes.

::: info
`systemctl restart fail2ban` ne fait pas oublier les bannissements en cours : Fail2ban les garde dans une petite base de données et les rétablit au démarrage. Vous le verrez dans son journal, sous la forme `Restore Ban`.
:::

### L'attaque

Mettons-nous à la place du pirate. Il essaie trois noms de compte courants, `admin`, `test` et `oracle`, puis revient à la charge :

```console
root@pc-pirate:~# for compte in admin test oracle; do ssh -o BatchMode=yes $compte@192.168.20.10; done
admin@192.168.20.10: Permission denied (publickey).
test@192.168.20.10: Permission denied (publickey).
oracle@192.168.20.10: Permission denied (publickey).
root@pc-pirate:~# ssh -o BatchMode=yes admin@192.168.20.10
ssh: connect to host 192.168.20.10 port 22: Connection refused
```

Les trois premières tentatives sont refusées par SSH, comme au chapitre précédent : `Permission denied (publickey)`. La quatrième n'atteint même plus SSH : `Connection refused`, la connexion est refusée avant d'avoir commencé. Le pirate est banni.

### Ce qui s'est passé côté serveur

```console
root@srv-tilleuls:/srv/dossiers# fail2ban-client status sshd
Status for the jail: sshd
|- Filter
|  |- Currently failed:	0
|  |- Total failed:	3
|  `- File list:	/var/log/auth.log
`- Actions
   |- Currently banned:	1
   |- Total banned:	1
   `- Banned IP list:	203.0.113.66
root@srv-tilleuls:/srv/dossiers# tail -n 4 /var/log/fail2ban.log
2026-12-24 05:54:04,334 fail2ban.filter         [246]: INFO    [sshd] Found 203.0.113.66 - 2026-12-24 05:54:04
2026-12-24 05:54:04,335 fail2ban.filter         [246]: INFO    [sshd] Found 203.0.113.66 - 2026-12-24 05:54:04
2026-12-24 05:54:04,436 fail2ban.filter         [246]: INFO    [sshd] Found 203.0.113.66 - 2026-12-24 05:54:04
2026-12-24 05:54:04,436 fail2ban.actions        [246]: NOTICE  [sshd] Ban 203.0.113.66
root@srv-tilleuls:/srv/dossiers# iptables -L f2b-sshd -n
Chain f2b-sshd (1 references)
target     prot opt source               destination
REJECT     all  --  203.0.113.66         0.0.0.0/0            reject-with icmp-port-unreachable
RETURN     all  --  0.0.0.0/0            0.0.0.0/0
```

L'état de la prison montre l'adresse du pirate dans la liste des bannis, et trois échecs comptés. Le journal de Fail2ban, `/var/log/fail2ban.log`, raconte la scène : trois lignes `Found`, une par échec trouvé dans `auth.log` avec l'heure de l'échec, puis la ligne `Ban`.

La dernière commande montre **comment** l'adresse est bloquée. Fail2ban a créé dans le pare-feu du serveur une chaîne de règles nommée `f2b-sshd`, par laquelle passe tout le trafic à destination du port de SSH. La règle `REJECT` en tête de chaîne rejette tout ce qui vient de `203.0.113.66` en répondant « port fermé » (`icmp-port-unreachable`) : c'est cette réponse que le client du pirate a traduite par `Connection refused`. La règle `RETURN` laisse passer tous les autres. Nous apprendrons à lire et à écrire ces règles nous-mêmes dans la partie 4, consacrée au pare-feu.

### La liste blanche à l'épreuve

Vérifions que `ignoreip` fait son travail. Depuis `PC-ADMIN`, Camille se trompe quatre fois de nom de compte :

```console
user@pc-admin:~$ for compte in admin test oracle guest; do ssh -o BatchMode=yes $compte@srv-tilleuls; done
admin@srv-tilleuls: Permission denied (publickey).
test@srv-tilleuls: Permission denied (publickey).
oracle@srv-tilleuls: Permission denied (publickey).
guest@srv-tilleuls: Permission denied (publickey).
```

Quatre refus, comme pour le pirate, mais aucun `Connection refused` : `PC-ADMIN` n'est pas banni. Le journal de Fail2ban dit pourquoi :

```console
root@srv-tilleuls:/srv/dossiers# grep Ignore /var/log/fail2ban.log
2026-12-24 05:54:04,537 fail2ban.filter         [246]: INFO    [sshd] Ignore 192.168.10.10 by ip
2026-12-24 05:54:04,537 fail2ban.filter         [246]: INFO    [sshd] Ignore 192.168.10.10 by ip
2026-12-24 05:54:04,539 fail2ban.filter         [246]: INFO    [sshd] Ignore 192.168.10.10 by ip
2026-12-24 05:54:04,539 fail2ban.filter         [246]: INFO    [sshd] Ignore 192.168.10.10 by ip
2026-12-24 05:54:04,590 fail2ban.filter         [246]: INFO    [sshd] Ignore 192.168.10.10 by ip
2026-12-24 05:54:04,591 fail2ban.filter         [246]: INFO    [sshd] Ignore 192.168.10.10 by ip
2026-12-24 05:54:04,642 fail2ban.filter         [246]: INFO    [sshd] Ignore 192.168.10.10 by ip
2026-12-24 05:54:04,642 fail2ban.filter         [246]: INFO    [sshd] Ignore 192.168.10.10 by ip
root@srv-tilleuls:/srv/dossiers# fail2ban-client status sshd | grep 'Banned IP'
   `- Banned IP list:	203.0.113.66
```

Fail2ban a bien vu chaque échec, mais il l'a ignoré parce que l'adresse `192.168.10.10` fait partie de la liste `ignoreip` (`by ip`). Vous remarquerez que chaque tentative de Camille compte double : son client SSH a proposé sa clé (refusée, puisque le compte n'existe pas), et `sshd` a écrit une ligne de plus dans `auth.log`. Le pirate, qui n'avait pas de clé à proposer, n'en a laissé qu'une par tentative.

### Lever un bannissement

Il arrive qu'on doive débannir une adresse à la main, par exemple un collègue en déplacement qui s'est trompé trop souvent. La commande `set sshd unbanip` s'en charge et répond par le nombre d'adresses débannies :

```console
root@srv-tilleuls:/srv/dossiers# fail2ban-client set sshd unbanip 203.0.113.66
1
root@srv-tilleuls:/srv/dossiers# iptables -L f2b-sshd -n
Chain f2b-sshd (1 references)
target     prot opt source               destination
RETURN     all  --  0.0.0.0/0            0.0.0.0/0
root@srv-tilleuls:/srv/dossiers# tail -n 1 /var/log/fail2ban.log
2026-12-24 05:54:04,742 fail2ban.actions        [246]: NOTICE  [sshd] Unban 203.0.113.66
```

La règle `REJECT` a disparu de la chaîne `f2b-sshd`, et le journal de Fail2ban note l'`Unban`. Sans intervention, le bannissement se serait levé tout seul au bout d'une heure.

::: question
Avec Fail2ban, on est donc tranquille ?
:::

Fail2ban est un excellent complément, pas une protection en soi. Il bannit des **adresses**, et un attaquant sérieux en possède des milliers : en changeant d'adresse toutes les deux tentatives, il passe sous le seuil. Fail2ban ralentit les robots, allège les journaux et décourage les attaques grossières ; ce qui protège réellement votre serveur, ce sont les clés SSH et l'interdiction des mots de passe du chapitre précédent. Pensez la sécurité comme une série de couches : chacune arrête une partie des attaques, aucune ne les arrête toutes.

::: summary
- **Fail2ban** lit les journaux, compte les échecs de chaque adresse IP et la bannit par une règle de pare-feu quand elle dépasse la limite.
- Une **prison** (*jail*) associe un journal, un **filtre** et une **action** ; Ubuntu active la prison `sshd`.
- Ne modifiez jamais `jail.conf` : vos réglages vont dans `jail.local`, lu après lui.
- `maxretry` échecs en `findtime` entraînent un bannissement de `bantime` ; les durées s'écrivent `10m`, `1h`, `1d`…
- `ignoreip` liste les adresses à ne jamais bannir : mettez-y vos propres postes.
- `fail2ban-client status sshd` donne l'état de la prison, `set sshd unbanip` lève un bannissement, et `/var/log/fail2ban.log` raconte tout.
- Fail2ban complète les clés SSH, il ne les remplace pas.
:::
