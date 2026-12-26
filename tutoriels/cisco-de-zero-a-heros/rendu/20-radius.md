## Un seul registre : AAA et RADIUS

Comptons. Sept équipements, trois personnes : vingt et un comptes à créer. Un départ, sept suppressions, et *celui qu'on oublie*. Dans une entreprise de deux cents équipements, c'est ingérable, et c'est là que naissent les comptes fantômes d'Alice et de Bob.

L'idée est de tenir **un registre**, à un seul endroit, et que chaque équipement vienne y poser ses questions.

### Trois questions

**AAA**, ce sont trois questions, dans l'ordre :

1. ***Authentication*** : qui êtes-vous ?
2. ***Authorization*** : qu'avez-vous le droit de faire ?
3. ***Accounting*** : qu'avez-vous fait, et quand ?

Et **RADIUS** (RFC 2865 et 2866) est la langue dans laquelle un équipement les pose à un serveur.

<figure><img src="figures/radius.svg" alt="L'équipement interroge le registre central, et se rabat sur ses comptes locaux si celui-ci ne répond pas"/><figcaption>L'équipement ne connaît plus personne : il demande</figcaption></figure>

### Le registre

Un logiciel libre très répandu, **FreeRADIUS**, est déjà installé sur `SRV-MUSEE` :

```console
root@srv-musee:~# dpkg -l freeradius | tail -n 1
ii  freeradius     3.0.26~dfsg~git20220223.1.00ed0241fa-0ubuntu3 amd64        high-performance and highly configurable RADIUS server
root@srv-musee:~# systemctl is-active freeradius
active
```

On lui présente d'abord ceux qui ont le droit de **l'interroger**, avec un secret partagé :

```console
root@srv-musee:~# cat >> /etc/freeradius/3.0/clients.conf <<'FIN'

client reseau-orvalle {
    ipaddr = 10.1.100.0/29
    secret = Cle-Partagee-Orvalle
}
FIN
root@srv-musee:~# tail -n 4 /etc/freeradius/3.0/clients.conf
client reseau-orvalle {
    ipaddr = 10.1.100.0/29
    secret = Cle-Partagee-Orvalle
}
```

Puis les personnes :

```console
root@srv-musee:~# cat >> /etc/freeradius/3.0/users <<'FIN'

adminreseau Cleartext-Password := "Ressort-Central-2027"
    Service-Type = NAS-Prompt-User,
    Cisco-AVPair = "shell:priv-lvl=15"

adele Cleartext-Password := "Oiseau-Chanteur-1"
    Service-Type = NAS-Prompt-User,
    Cisco-AVPair = "shell:priv-lvl=1"
FIN
root@srv-musee:~# grep -c ^adele /etc/freeradius/3.0/users
1
```

La ligne `Cisco-AVPair = "shell:priv-lvl=15"` est la réponse à la deuxième question : vous arrivez au niveau 15, Adèle au niveau 1. Notez aussi que votre mot de passe **central** est différent de celui des comptes locaux ; nous verrons pourquoi.

::: warning
`Cleartext-Password` : les mots de passe sont en clair dans ce fichier. Pour apprendre, c'est commode. En production, on y range des empreintes, ou mieux, on branche FreeRADIUS sur l'annuaire de l'entreprise, et ce serveur devient l'une des machines les mieux gardées de la maison.
:::

```console
root@srv-musee:~# freeradius -C && echo configuration correcte
configuration correcte
root@srv-musee:~# systemctl enable --now freeradius
Synchronizing state of freeradius.service with SysV service script with /lib/systemd/systemd-sysv-install.
Executing: /lib/systemd/systemd-sysv-install enable freeradius
root@srv-musee:~# systemctl restart freeradius
root@srv-musee:~# systemctl is-active freeradius
active
root@srv-musee:~# ss -lun | grep 181
UNCONN 0      0            0.0.0.0:1812      0.0.0.0:*
UNCONN 0      0            0.0.0.0:1813      0.0.0.0:*
```

`freeradius -C` relit la configuration sans la lancer : faites-le toujours avant de redémarrer. Un petit essai sur place, avant d'impliquer le réseau :

```console
root@srv-musee:~# radtest adele Oiseau-Chanteur-1 127.0.0.1 0 testing123
Sent Access-Request Id 1 from 0.0.0.0:49999 to 127.0.0.1:1812 length 123
	Message-Authenticator = 0x
	User-Name = "adele"
	User-Password = "Oiseau-Chanteur-1"
	NAS-IP-Address = 10.1.50.20
	NAS-Port = 0
	Cleartext-Password = "Oiseau-Chanteur-1"
Received Access-Accept Id 1 from 127.0.0.1:1812 to 10.1.50.20:49999 length 68
	Message-Authenticator = 0x969e2282f6bb4fc482b0c14cb9427a11
	Service-Type = NAS-Prompt-User
	Cisco-AVPair = "shell:priv-lvl=1"
```

`Access-Accept`. Le registre fonctionne.

### L'équipement pose ses questions

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#radius server SRV-MUSEE
R-ORVALLE(config-radius-server)#address ipv4 10.1.50.20 auth-port 1812 acct-port 1813
R-ORVALLE(config-radius-server)#key Cle-Partagee-Orvalle
R-ORVALLE(config-radius-server)#exit
R-ORVALLE(config)#radius-server dead-criteria time 5 tries 2
R-ORVALLE(config)#radius-server deadtime 5
R-ORVALLE(config)#aaa group server radius MUSEE
R-ORVALLE(config-sg-radius)#server name SRV-MUSEE
R-ORVALLE(config-sg-radius)#exit
R-ORVALLE(config)#ip radius source-interface GigabitEthernet0/1
R-ORVALLE(config)#aaa authentication login default group MUSEE local
R-ORVALLE(config)#aaa authorization exec default group MUSEE local
R-ORVALLE(config)#aaa accounting exec default start-stop group MUSEE
R-ORVALLE(config)#end
*Jan  4 07:44:01.995: %SYS-5-CONFIG_I: Configured from console by console
```

C'est plus long, mais tout se lit :

- `radius server` décrit le serveur, ses ports et le secret partagé ;
- `aaa group server radius MUSEE` en fait un groupe, où l'on pourrait en mettre deux ;
- `ip radius source-interface` fixe l'adresse d'où partent les questions. Sans elle, le routeur pourrait se présenter sous une autre de ses adresses, que le registre ne connaît pas ;
- `aaa authentication login default group MUSEE local` : demande au registre, et **s'il ne répond pas**, consulte tes comptes locaux ;
- `aaa accounting exec …` : signale chaque entrée et chaque sortie.

Avant de se déconnecter, on **teste** :

```ios
R-ORVALLE#test aaa group MUSEE adele Oiseau-Chanteur-1 new-code
Attempting authentication test to server-group MUSEE using radius
User was successfully authenticated.
```

```console
root@pc-reseau:~# ssh adele@10.1.100.2
(adele@10.1.100.2) Password:
Musee des Automates - acces reserve au personnel autorise
R-ORVALLE>show privilege
Current privilege level is 1
R-ORVALLE>exit
Connection closed.
Connection to 10.1.100.2 closed.
```

Adèle n'a jamais été créée sur ce routeur, et la voilà, au niveau 1. Et vous, avec le mot de passe central :

```console
root@pc-reseau:~# ssh 10.1.100.2 show privilege
(adminreseau@10.1.100.2) Password:
Current privilege level is 15
```

::: question
Et si j'emploie mon ancien mot de passe, celui du compte local ?
:::

```console
root@pc-reseau:~# ssh 10.1.100.2 show privilege
(adminreseau@10.1.100.2) Password:
adminreseau@10.1.100.2: Permission denied (publickey,keyboard-interactive,password).
```

Refusé. Comprenez bien pourquoi : le registre **a répondu**, et il a dit non. `local` n'est pas un « ou bien », c'est un « en cas de silence ».

::: remember
Dans une liste `group MUSEE local`, on ne passe au suivant que si le précédent **ne répond pas**. Un « non » est une réponse. Sinon, il suffirait de se tromper pour essayer une autre porte.
:::

```ios
R-ORVALLE#show aaa servers
RADIUS: id 1, priority 1, host 10.1.50.20, auth-port 1812, acct-port 1813
     State: current UP, duration 0s, previous duration 0s
     Dead: total time 0s, count 0
     Quarantined: No
     Authen: request 4, timeouts 0, failover 0, retransmission 0
             Response: accept 3, reject 1, challenge 0
             Response: unexpected 0, server error 0, incorrect 0, time 0ms
             Transaction: success 4, failure 0
             Throttled: transaction 0, timeout 0, failure 0
     Author: request 0, timeouts 0, failover 0, retransmission 0
             Response: accept 0, reject 0, challenge 0
             Response: unexpected 0, server error 0, incorrect 0, time 0ms
             Transaction: success 0, failure 0
             Throttled: transaction 0, timeout 0, failure 0
     Account: request 4, timeouts 0, failover 0, retransmission 0
             Request: start 2, interim 0, stop 2
             Response: start 2, interim 0, stop 2
             Response: unexpected 0, server error 0, incorrect 0, time 0ms
             Transaction: success 4, failure 0
             Throttled: transaction 0, timeout 0, failure 0
     Elapsed time since counters last cleared: 0d0h0m
     Estimated Outstanding Access Transactions: 0
     Estimated Outstanding Accounting Transactions: 0
     Estimated Throttled Access Transactions: 0
     Estimated Throttled Accounting Transactions: 0
     Maximum Throttled Transactions: access 0, accounting 0
```

### La troisième question

```console
root@srv-musee:~# ls /var/log/freeradius/radacct/
10.1.100.2
root@srv-musee:~# cat /var/log/freeradius/radacct/*/detail-* | grep -E "User-Name|Acct-Status-Type|Calling-Station-Id|Acct-Session-Time"
	User-Name = "adele"
	Acct-Status-Type = Start
	User-Name = "adele"
	Acct-Status-Type = Stop
	Acct-Session-Time = 0
	User-Name = "adminreseau"
	Acct-Status-Type = Start
	User-Name = "adminreseau"
	Acct-Status-Type = Stop
	Acct-Session-Time = 0
```

Qui, début, fin, durée. Ce registre-là est ailleurs que sur l'équipement : quelqu'un qui efface ses traces sur le routeur ne les efface pas ici.

### Et si le registre tombe ?

C'est *la* question. Arrêtons-le.

```console
root@srv-musee:~# systemctl stop freeradius
root@srv-musee:~# systemctl is-active freeradius
inactive
```

```console
root@pc-reseau:~# ssh 10.1.100.2 show privilege
(adminreseau@10.1.100.2) Password:
Current privilege level is 15
```

Vous êtes entré, avec cette fois le mot de passe **local**. Le routeur a posé sa question, attendu, renoncé, et sorti le compte de secours :

```ios
R-ORVALLE#show logging | include RADIUS
*Jan  4 07:44:17.001: %RADIUS-4-RADIUS_DEAD: RADIUS server 10.1.50.20:1812,1813 is not responding.
R-ORVALLE#show aaa servers | include State
     State: current DEAD, duration 0s, previous duration 0s
```

`DEAD` : il ne perdra plus de temps à le solliciter pendant cinq minutes (`deadtime 5`).

Voilà pourquoi les deux mots de passe sont différents. Le compte local est une **clé sous verre** : un secret long, rangé dans un coffre, dont on ne se sert que le jour où le registre est en panne. Et son usage doit se remarquer.

```console
root@srv-musee:~# systemctl start freeradius
root@srv-musee:~# systemctl is-active freeradius
active
```

::: error
**Impossible d'entrer après `aaa new-model`, ni par le registre, ni en local.** Vous avez écrit `group MUSEE` sans `local`, et le registre ne répond pas. Il reste la console et la procédure de récupération du constructeur, c'est-à-dire une très longue soirée.
:::

::: info
**TACACS+** est l'autre grand protocole de cette famille, venu de Cisco. Il sépare les trois questions, chiffre tout l'échange, et sait autoriser **commande par commande**. On le préfère souvent pour administrer des équipements, et RADIUS pour les accès des utilisateurs, comme le Wi-Fi ou le VPN.
:::

### Exercice

Branchez `R-SECOURS` sur le registre, puis connectez-vous dessus avec le compte d'Adèle.

::: info
**Correction.**

```ios
R-SECOURS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-SECOURS(config)#radius server SRV-MUSEE
R-SECOURS(config-radius-server)#address ipv4 10.1.50.20 auth-port 1812 acct-port 1813
R-SECOURS(config-radius-server)#key Cle-Partagee-Orvalle
R-SECOURS(config-radius-server)#exit
R-SECOURS(config)#radius-server dead-criteria time 5 tries 2
R-SECOURS(config)#radius-server deadtime 5
R-SECOURS(config)#aaa group server radius MUSEE
R-SECOURS(config-sg-radius)#server name SRV-MUSEE
R-SECOURS(config-sg-radius)#exit
R-SECOURS(config)#ip radius source-interface GigabitEthernet0/1
R-SECOURS(config)#aaa authentication login default group MUSEE local
R-SECOURS(config)#aaa authorization exec default group MUSEE local
R-SECOURS(config)#aaa accounting exec default start-stop group MUSEE
R-SECOURS(config)#end
*Jan  4 07:44:17.002: %SYS-5-CONFIG_I: Configured from console by console
```

```console
root@pc-reseau:~# ssh adele@10.1.100.3
(adele@10.1.100.3) Password:
Musee des Automates - acces reserve au personnel autorise
R-SECOURS>show privilege
Current privilege level is 1
R-SECOURS>exit
Connection closed.
Connection to 10.1.100.3 closed.
```

Un seul geste sur le registre, et Adèle peut consulter tous les routeurs qui lui font confiance. Un seul geste aussi pour lui retirer cet accès.
:::

### En résumé

- AAA : qui êtes-vous, qu'avez-vous le droit de faire, qu'avez-vous fait.
- RADIUS centralise les réponses ; `radius server`, un groupe, puis les listes `aaa`.
- `local` en dernier recours, avec un mot de passe **différent**, gardé sous verre.
- Un refus n'est pas une panne : on ne passe au suivant qu'en cas de silence.
- On teste (`test aaa`) avant de fermer sa session.
