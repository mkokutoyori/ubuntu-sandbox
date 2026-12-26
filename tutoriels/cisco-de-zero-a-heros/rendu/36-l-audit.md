## L'audit

« Maintenant, prouvez-le. »

Adèle ne met pas votre parole en doute. L'assureur, si. Il envoie quelqu'un vendredi, avec un questionnaire et un stylo rouge. Devançons-le.

### Auditer, c'est comparer

Un audit ne cherche pas à savoir si le réseau « va bien ». Il compare **ce qui est** à **ce qui devrait être**, et il garde la trace. Pour chaque point, quatre colonnes :

| Ce que l'on attend | Comment on le vérifie | Ce que l'on constate | Que fait-on ? |
|---|---|---|---|

La deuxième colonne est la plus importante. Une affirmation sans commande pour la vérifier est une opinion.

### Du dehors : quelles portes ?

```console
root@pc-reseau:~# for ip in 10.1.100.2 10.1.99.3 10.1.99.4; do echo "== $ip"; nmap -p 22,23,80,443 $ip | awk '/open|closed/'; done
== 10.1.100.2
22/tcp  open   ssh
23/tcp  closed telnet
80/tcp  closed http
443/tcp closed https
== 10.1.99.3
22/tcp  open   ssh
23/tcp  closed telnet
80/tcp  closed http
443/tcp closed https
== 10.1.99.4
22/tcp  open   ssh
23/tcp  closed telnet
80/tcp  closed http
443/tcp closed https
```

SSH, et rien d'autre. `23/tcp closed` : Telnet est bien mort, sur les trois.

### Du dedans : quels comptes ?

```ios
R-ORVALLE#show running-config | include ^username|enable secret|service password
service password-encryption
enable secret 9 $9$cb3be3919c3c4a$Q4kr6q8ggFkRpRQ.1.96HST2JscfzG19VFqLqqqk9EE
username adminreseau privilege 15 secret 9 $9$117ee33760db2e$uS4g2pvopiPP5y1ujvna01uM.amI2r0qmcLdwQA6xNU
username firmin view RONDE secret 5 $1$40cf34b3$h8YtQ3P47yDbrS2FoRSIN/
```

Les fantômes `alice`, `bob`, `carl` et `dave` ne sont pas revenus. Mais regardez les chiffres après `secret` :

- `9` : scrypt, conçu pour être lent à deviner ;
- `5` : MD5, qu'une bonne carte graphique essaie des milliards de fois par seconde.

Le compte de Firmin est resté en arrière. **Un écart.** Petit, mais c'est ainsi que commence un rapport honnête. On corrige :

```ios
R-ORVALLE#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-ORVALLE(config)#username firmin view RONDE algorithm-type scrypt secret Ronde-de-Nuit-1874
R-ORVALLE(config)#end
```

```ios
R-ORVALLE#show running-config | include ^username
username adminreseau privilege 15 secret 9 $9$117ee33760db2e$uS4g2pvopiPP5y1ujvna01uM.amI2r0qmcLdwQA6xNU
username firmin view RONDE secret 9 $9$8fad756a15a493$u2oSeJcNx2wgqa53A0qIIh1BplsOcDHhSL58i21Vt8A
```

::: info
Les commutateurs du musée, eux, ne connaissent pas scrypt : leur système est trop ancien. L'écart reste donc ouvert, avec un responsable et une date. *Accepté*, *documenté*, *daté* : c'est ce qui distingue un risque d'un oubli.
:::

### Qui peut entrer, et comment ?

```ios
R-ORVALLE#show running-config | section line vty
line vty 0 4
 exec-timeout 10 0
 access-class ADMINISTRATEURS in
 login local
 transport input ssh
!
```

```ios
R-ORVALLE#show snmp user
User name: veilleur
Engine ID: 800000090300020000000020
storage-type: nonvolatile        active
Authentication Protocol: SHA
Privacy Protocol: AES128
Group-name: SURVEILLANTS
```

SSH seulement, depuis le VLAN d'administration, avec déconnexion au bout de dix minutes. La supervision est authentifiée **et** chiffrée.

### Les prises de la galerie

```ios
SW-ACCUEIL#show port-security
Secure Port  MaxSecureAddr  CurrentAddr  SecurityViolation  Security Action
                (Count)       (Count)          (Count)
---------------------------------------------------------------------------
      Fa0/1              2            1                  0         Restrict
      Fa0/2              1            1                  0         Shutdown
      Fa0/3              1            1                  0         Shutdown
---------------------------------------------------------------------------

Total Addresses in System: 3
SW-ACCUEIL#show ip dhcp snooping | include enabled
Switch DHCP snooping is enabled
Verification of hwaddr field is enabled
Verification of giaddr field is enabled
SW-ACCUEIL#show ip arp inspection | include Enabled
 10       Enabled          Active                         No
 20       Enabled          Active                         No
 40       Enabled          Active                         No
```

### L'essai qui doit échouer

Un audit contient toujours une épreuve négative. Reprenons la chaise pliante :

```console
root@pc-intrus:~# ssh -o ConnectTimeout=2 -o StrictHostKeyChecking=no adminreseau@10.1.99.1 2>&1 | tail -1
ssh: connect to host 10.1.99.1 port 22: No route to host
```

### Les traces

```ios
R-ORVALLE#show logging | include Logging to
        Logging to 10.1.50.20  (udp port 514, audit disabled,
```

Les journaux partent ailleurs. Si quelqu'un efface ceux du routeur, il reste ceux du serveur.

```ios
R-ORVALLE#write memory
Building configuration...
[OK]
```

### La grille

Voici la grille complète, à recopier et à dérouler deux fois par an :

| Ce que l'on attend | La commande | Chapitre |
|---|---|---|
| des secrets, et pas des mots de passe lisibles | `show running-config`, les lignes `secret` et `password` | 4, 36 |
| aucun compte inconnu | `show running-config`, les lignes `username` | 19 |
| SSH version 2, pas de Telnet | `show ip ssh`, `nmap -p 22,23` | 18 |
| un accès réservé à l'administration | `show running-config`, le bloc `line vty` | 18 |
| l'heure, authentifiée | `show ntp status` | 21 |
| des journaux envoyés ailleurs | `show logging` | 22 |
| SNMPv3 chiffré, et rien d'autre | `show snmp user` | 23 |
| une copie de la configuration, essayée | `show archive` | 24 |
| les prises vides éteintes | `show interfaces status` | 30 |
| les prises de postes protégées | `show port-security`, `show ip dhcp snooping` | 28, 29 |
| des filtres dont les compteurs montent | `show access-lists` | 31 |
| des voisins authentifiés | `show ip ospf interface` | 34 |

### Exercice

L'auditeur demande : « Comment savez-vous que votre sauvegarde fonctionne ? » Que répondez-vous ?

::: info
**Correction.** Surtout pas « elle se lance tous les soirs ». Une sauvegarde fonctionne quand on l'a **restaurée**. Montrez la date du dernier essai, et ce que vous avez comparé ensuite (chapitre 24). Si vous n'avez pas de date, vous avez un écart de plus, et c'est très bien : vous venez de le trouver avant lui.
:::

### En résumé

- Auditer, c'est comparer l'attendu au constaté, commande à l'appui.
- On vérifie du dehors, du dedans, et l'on essaie ce qui doit échouer.
- Un écart que l'on ne peut pas corriger s'accepte par écrit, avec un nom et une date.
- Trouver ses propres écarts n'est pas une honte ; les laisser trouver par un autre, un peu plus.
