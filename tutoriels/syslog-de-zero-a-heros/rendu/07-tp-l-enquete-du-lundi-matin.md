## TP : l'enquête du lundi matin

Lundi, 8 h 30. Le café fume à peine que le patron de la Brûlerie passe la tête dans votre bureau :

> « Margot me dit que quelqu'un a essayé d'entrer sur le serveur web ce week-end. Et le poste d'administration aurait perdu le réseau un moment, samedi. Je veux savoir qui, quoi, et quand. Tu me fais ça pour midi ? »

Vous savez maintenant lire les journaux de Linux, de Cisco et de Windows, et décortiquer un message syslog. C'est le moment de mettre tout cela bout à bout. Comme dans tout bon TP, je vous donne d'abord ce qu'il faut trouver, sans les commandes ; la correction vient ensuite. Jouez le jeu : cherchez avant de lire la suite.

### Préparer la scène

Notre laboratoire est un monde bien sage : personne n'y entre jamais sans nous. Pour avoir quelque chose à chercher, nous allons donc jouer nous-mêmes le visiteur du week-end. Ouvrez le terminal de `PC-ADMIN` et lancez ces commandes, telles quelles :

```console
root@pc-admin:~# for compte in root test stagiaire; do sshpass -p 123456 ssh -o StrictHostKeyChecking=no $compte@srv-web true; done
Permission denied, please try again.
Permission denied, please try again.
Permission denied, please try again.
root@pc-admin:~# sshpass -p 123456 ssh -o StrictHostKeyChecking=no Administrator@srv-fichiers true
Permission denied, please try again.
root@pc-admin:~# ip link set eth0 down; sleep 8; ip link set eth0 up
```

Ne cherchez pas à tout analyser maintenant : c'est justement le travail des journaux. À partir de cet instant, oubliez ce que vous venez de taper. Vous êtes l'enquêteur, et seuls les journaux ont le droit de vous répondre.

::: info
Le `sleep 8` n'est pas là par hasard : il laisse au poste le temps de rester débranché huit secondes avant de revenir, comme un câble qu'on aurait arraché puis remis.
:::

### Le cahier des charges

À midi, vous devez pouvoir répondre aux cinq questions suivantes, preuves à l'appui :

1. **Sur `SRV-WEB`** : quels comptes ont été essayés, et depuis quelle adresse ? Lesquels existent vraiment sur la machine ?
2. **Sur `SRV-FICHIERS`** : le visiteur est-il aussi passé par là ? Combien d'échecs de connexion le journal `Security` a-t-il retenus, et d'où venaient-ils ?
3. **Sur `SW-BUREAU`** : un port a-t-il perdu son lien ? Lequel, à quelle heure, et pendant combien de temps ? Prouvez quelle machine y est branchée.
4. **Le PRI** : avec quelle catégorie et quelle gravité sshd a-t-il écrit ses lignes « Failed password » ? Calculez le PRI, puis faites-le confirmer par le journal.
5. **La trace** : laissez dans `/var/log/auth.log` de `SRV-WEB` une ligne de gravité `warning`, étiquetée `enquete`, qui résume ce que vous avez trouvé. Quel est son PRI ?

*Pistes : `grep`, `getent`, `Get-WinEvent -FilterHashtable`, `show logging | include`, `show mac address-table`, `ip -br link`, `journalctl -o verbose` et `logger -s`.*

### Correction

#### 1. Les comptes essayés sur SRV-WEB

Une tentative de connexion SSH ratée laisse une ligne `Failed password` dans `auth.log` : nous l'avons vu au chapitre 3. Commençons par là :

```console
root@srv-web:~# grep "Failed password" /var/log/auth.log
Jan  4 08:05:02 srv-web sshd[79]: Failed password for invalid user admin from 192.168.10.20 port 54264 ssh2
Jan  4 08:05:02 srv-web sshd[80]: Failed password for margot from 192.168.10.20 port 54274 ssh2
Jan  4 08:11:42 srv-web sshd[91]: Failed password for root from 192.168.10.20 port 37196 ssh2
Jan  4 08:11:42 srv-web sshd[92]: Failed password for invalid user test from 192.168.10.20 port 37202 ssh2
Jan  4 08:11:42 srv-web sshd[93]: Failed password for invalid user stagiaire from 192.168.10.20 port 37218 ssh2
```

Les deux premières lignes ne sont pas du visiteur : ce sont nos propres essais du chapitre 3, avec `admin` et `margot` ; leur heure, quelques minutes plus tôt, les trahit. Les trois suivantes sont celles du visiteur : `root`, puis `test` et `stagiaire`, toutes depuis **192.168.10.20**, l'adresse de `PC-ADMIN`.

Pour `test` et `stagiaire`, sshd précise `invalid user` : ces comptes n'existent pas. Chacun a d'ailleurs laissé une autre ligne, plus tôt, au moment même où le visiteur a annoncé son nom :

```console
root@srv-web:~# grep "Invalid user" /var/log/auth.log
Jan  4 08:05:02 srv-web sshd[79]: Invalid user admin from 192.168.10.20 port 54264
Jan  4 08:11:42 srv-web sshd[92]: Invalid user test from 192.168.10.20 port 37202
Jan  4 08:11:42 srv-web sshd[93]: Invalid user stagiaire from 192.168.10.20 port 37218
```

La première ligne, encore une fois, est un souvenir du chapitre 3.

Vérifions avec la base des comptes de la machine. La commande `getent passwd` cherche des comptes par leur nom, et ne répond que pour ceux qu'elle trouve :

```console
root@srv-web:~# getent passwd root test stagiaire
root:x:0:0:root:/root:/bin/bash
root@srv-web:~# echo $?
2
```

Seul `root` existe. Le code de retour `2` signifie qu'au moins un des noms demandés est introuvable.

::: question
Et `root`, alors ? Il existe, lui. Le visiteur avait-il une chance ?
:::

Aucune. Sur Ubuntu, sshd refuse par défaut toute connexion de `root` par mot de passe. Le fichier de configuration le rappelle, dans une ligne mise en commentaire qui montre la valeur par défaut :

```console
root@srv-web:~# grep '^#PermitRootLogin' /etc/ssh/sshd_config
#PermitRootLogin prohibit-password
```

`prohibit-password` : pour `root`, une clé, jamais un mot de passe. Et pourtant, PAM a écrit une ligne juste avant le « Failed password for root » :

```console
root@srv-web:~# grep "user=root" /var/log/auth.log
Jan  4 08:11:42 srv-web sshd[91]: pam_unix(sshd:auth): authentication failure; logname= uid=0 euid=0 tty=ssh ruser= rhost=192.168.10.20  user=root
```

Pourquoi PAM s'en mêle-t-il, puisque la réponse était non d'avance ? Pour ne rien laisser deviner : sshd fait semblant de vérifier, en confiant à PAM un **faux** mot de passe que PAM refuse forcément. Ainsi, le visiteur reçoit exactement la même réponse, au bout du même temps, que le bon mot de passe ait été tapé ou non. Il ne saura jamais s'il avait trouvé.

#### 2. Le passage par SRV-FICHIERS

Côté Windows, un échec de connexion, c'est l'événement **4625** du journal `Security` (chapitre 5). Comptons-les, dans un PowerShell **administrateur** :

```powershell
PS C:\Users\Administrator> (Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625}).Count
2
```

Deux échecs : celui que nous avions provoqué au chapitre 5, et celui du visiteur. Mais d'où venait-il ? Vous vous souvenez peut-être que la fiche 4625 d'une connexion SSH ne le dit pas : son champ `Source Network Address` vaut `-`. C'est le journal du serveur OpenSSH qui a l'adresse :

```powershell
PS C:\Users\Administrator> Get-WinEvent -LogName OpenSSH/Operational -MaxEvents 4
   ProviderName: OpenSSH

TimeCreated                      Id LevelDisplayName Message
-----------                      -- ---------------- -------
1/4/2027 8:11:42 AM               4 Information      sshd: Connection closed by authenticating user Administrator 192.168.10.20 port 37756 [preauth]
1/4/2027 8:11:42 AM               4 Information      sshd: Failed password for Administrator from 192.168.10.20 port 37756 ssh2
1/4/2027 8:11:12 AM               4 Information      sshd: Connection closed by authenticating user Administrator 192.168.10.20 port 57968 [preauth]
1/4/2027 8:11:12 AM               4 Information      sshd: Failed password for Administrator from 192.168.10.20 port 57968 ssh2
```

Les deux lignes du bas sont notre essai du chapitre 5 ; les deux du haut sont celles du visiteur. Même adresse que sur `SRV-WEB`, **192.168.10.20**, et même méthode : un mot de passe au hasard, cette fois pour le compte `Administrator`.

::: remember
Un journal ne dit pas tout, et chacun dit les choses à sa façon. Quand une fiche est muette, cherchez qui d'autre a vu passer l'événement : ici, le journal `Security` sait **qui** a échoué, celui d'OpenSSH sait **d'où**.
:::

#### 3. La coupure sur SW-BUREAU

Un commutateur Cisco écrit un message à chaque fois qu'un port perd ou retrouve son lien (chapitre 4). Plutôt que de lire tout le tampon, demandons-lui seulement les pertes de lien :

```ios
SW-BUREAU>enable
SW-BUREAU#show logging | include to down
*Jan  4 08:11:42.221: %LINK-3-UPDOWN: Interface FastEthernet0/2, changed state to down
*Jan  4 08:11:42.221: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/2, changed state to down
```

Un seul port est tombé : `FastEthernet0/2`. Filtrons maintenant le tampon sur ce port, pour avoir toute son histoire :

```ios
SW-BUREAU#show logging | include FastEthernet0/2
*Jan  4 08:05:00.000: %LINK-3-UPDOWN: Interface FastEthernet0/2, changed state to up
*Jan  4 08:05:00.000: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/2, changed state to up
*Jan  4 08:11:42.221: %LINK-3-UPDOWN: Interface FastEthernet0/2, changed state to down
*Jan  4 08:11:42.221: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/2, changed state to down
*Jan  4 08:11:50.222: %LINK-3-UPDOWN: Interface FastEthernet0/2, changed state to up
*Jan  4 08:11:50.222: %LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/2, changed state to up
```

Les deux premières lignes datent du démarrage du laboratoire. Les quatre suivantes racontent la coupure : lien perdu à **Jan  4 08:11:42.221**, retrouvé à **Jan  4 08:11:50.222**, soit huit secondes plus tard.

Mais quelle machine est branchée sur ce port ? On pourrait suivre le câble des yeux sur le plan de travail ; dans une vraie salle, avec deux cents câbles, bon courage ! Il y a beaucoup plus sûr : l'adresse MAC. Le commutateur retient celle de chaque machine qu'il entend parler, avec le port où il l'a entendue :

```ios
SW-BUREAU#show mac address-table interface FastEthernet0/2
          Mac Address Table
-------------------------------------------

Vlan    Mac Address       Type        Ports
----    -----------       --------    -----
   1    0200.0000.0038    DYNAMIC     Fa0/2

Total Mac Addresses for this criterion: 1
```

Une seule adresse sur ce port. Soupçonnons le poste d'administration, et demandons-lui la sienne :

```console
root@pc-admin:~# ip -br link show eth0
eth0             UP             02:00:00:00:00:38 <BROADCAST,UP,MULTICAST,LOWER_UP>
```

`0200.0000.0038` d'un côté, `02:00:00:00:00:38` de l'autre : c'est la même adresse, simplement écrite à la manière de Cisco (trois groupes de quatre chiffres hexadécimaux) et à celle de Linux (six groupes de deux). Le poste du port `Fa0/2`, c'est bien `PC-ADMIN`.

#### 4. Le PRI de « Failed password »

Les lignes de sshd arrivent dans `auth.log` : leur catégorie est donc `auth` ou `authpriv`. Pour la gravité, rien dans la ligne ne la montre. On peut parier sur `info`, la gravité des messages ordinaires, et calculer : `auth` vaut 4, `info` vaut 6, donc PRI = 4 × 8 + 6 = **38**.

Pour en avoir le cœur net, demandons au journal de systemd, qui garde la catégorie et la gravité de chaque message. L'option `-g` cherche un texte, `-o verbose` affiche tous les champs, et `--output-fields` n'en garde que trois :

```console
root@srv-web:~# journalctl -u ssh -g 'Failed password for root' -o verbose --output-fields=SYSLOG_FACILITY,PRIORITY,MESSAGE
Mon 2027-01-04 08:11:42.017242 UTC [s=deec75214baacee5a65a59b387ed20f9;i=72;b=09f5a3415e8649bdbbc8a85498b33410;m=1824129a;t=6643a0a2f4eda;x=8101ca61b89dbfad]
    PRIORITY=6
    SYSLOG_FACILITY=4
    MESSAGE=Failed password for root from 192.168.10.20 port 37196 ssh2
```

`PRIORITY=6` et `SYSLOG_FACILITY=4` : `auth.info`, PRI 38. Pari gagné. Et la ligne de PAM, juste avant ?

```console
root@srv-web:~# journalctl -g 'user=root' -o verbose --output-fields=SYSLOG_FACILITY,PRIORITY,MESSAGE
Mon 2027-01-04 08:11:42.017217 UTC [s=deec75214baacee5a65a59b387ed20f9;i=71;b=09f5a3415e8649bdbbc8a85498b33410;m=18241281;t=6643a0a2f4ec1;x=adebad28df77d8d3]
    PRIORITY=5
    SYSLOG_FACILITY=10
    MESSAGE=pam_unix(sshd:auth): authentication failure; logname= uid=0 euid=0 tty=ssh ruser= rhost=192.168.10.20  user=root
```

Surprise : catégorie **10**, `authpriv`, gravité 5, `notice`, soit un PRI de 10 × 8 + 5 = **85**. Le même événement a donc produit deux lignes dans deux catégories différentes. Ce n'est pas un hasard : PAM écrit toujours dans `authpriv`, la catégorie des messages qui peuvent contenir des informations sensibles, quel que soit le programme qui l'appelle. Les deux finissent dans le même fichier parce que la règle de rsyslog que nous avons lue au chapitre 3 est `auth,authpriv.*`.

#### 5. Laisser une trace

Dernière étape : consigner l'enquête dans le journal lui-même. Une ligne de gravité `warning` (4), en catégorie `auth` (4), aura le PRI 4 × 8 + 4 = **36**. `logger -s` nous montre le message envoyé :

```console
root@srv-web:~# logger -s -p auth.warning -t enquete "PC-ADMIN a essaye root, test et stagiaire"
<36>Jan  4 08:11:50 enquete: PC-ADMIN a essaye root, test et stagiaire
root@srv-web:~# tail -n 1 /var/log/auth.log
Jan  4 08:11:50 srv-web enquete: PC-ADMIN a essaye root, test et stagiaire
```

Le PRI est bien `<36>`, et la ligne a atterri dans `auth.log`, à la suite de celles du visiteur. Le prochain qui ouvrira ce fichier saura que quelqu'un est déjà passé par là.

### Le bilan

Midi moins le quart. Voici ce que vous pouvez rapporter au patron :

| Heure | Où | Ce que disent les journaux |
| --- | --- | --- |
| Jan  4 08:11:42 | `SRV-WEB` | trois mots de passe essayés depuis 192.168.10.20 : `root` (connexion par mot de passe interdite), `test` et `stagiaire` (comptes inexistants) |
| 1/4/2027 8:11:42 AM | `SRV-FICHIERS` | un mot de passe essayé pour `Administrator`, depuis 192.168.10.20 |
| Jan  4 08:11:42.221 | `SW-BUREAU` | le port de `PC-ADMIN` perd son lien pendant 8 secondes |

Conclusion : quelqu'un s'est assis devant `PC-ADMIN`, a essayé quelques comptes évidents sur deux serveurs, sans succès, puis a débranché le câble du poste et l'a rebranché. Il est temps de changer la serrure du bureau…

Mais regardez **comment** vous avez obtenu ce tableau. Il vous a fallu ouvrir quatre terminaux, sur quatre machines, avec trois langages de commandes différents. Et les heures du tableau sont écrites de trois façons : `Jan  4 08:11:42` sous Linux, `1/4/2027 8:11:42 AM` sous Windows, `*Jan  4 08:11:42.221` sous Cisco, où l'astérisque avoue une horloge que personne n'a réglée. Ici, toutes les horloges du laboratoire sont d'accord ; sur un vrai réseau, rien ne le garantit, et une enquête dont les horloges mentent raconte une autre histoire que celle qui s'est passée.

Imaginez maintenant le même travail sur cinquante machines. Ou sur un serveur que le visiteur aurait eu le temps de nettoyer : un journal qui ne vit que sur la machine attaquée disparaît avec elle. C'est exactement ce que nous allons régler. Dans la partie 2, tous nos équipements enverront leurs messages à `SRV-LOGS`, et une enquête comme celle-ci se mènera depuis **un seul** terminal. Les horloges, elles, attendront la partie 4.

::: summary
- Une enquête croise plusieurs journaux : `auth.log` sur Linux, `Security` et `OpenSSH/Operational` sur Windows, le tampon de `show logging` sur Cisco.
- `Invalid user` et `Failed password for invalid user` signalent un compte inexistant ; `getent passwd` le confirme.
- Pour un `root` interdit de mot de passe, sshd confie à PAM un faux mot de passe : la réponse est la même que le mot de passe soit bon ou non.
- La fiche 4625 d'une connexion SSH ne donne pas l'adresse de la machine ; le journal d'OpenSSH, si.
- Le tampon d'un commutateur date chaque perte de lien (`show logging | include to down`), et sa table d'adresses MAC relie un port à une machine.
- sshd écrit en `auth.info` (PRI 38), PAM en `authpriv.notice` (PRI 85) ; `journalctl -o verbose` montre `SYSLOG_FACILITY` et `PRIORITY` de chaque message.
- Mener une enquête machine par machine est long et fragile : c'est la raison d'être de la centralisation.
:::
