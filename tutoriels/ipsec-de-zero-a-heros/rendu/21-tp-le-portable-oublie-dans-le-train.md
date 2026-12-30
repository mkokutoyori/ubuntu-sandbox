## TP : le portable oublié dans le train

Lundi, 9 h 10. Le téléphone sonne avant même que le café ait fini de passer. C'est Yannick, d'une cabine, et sa voix n'est pas brillante.

« Voilà. J'ai pris le train de 7 h 12. Et mon portable est resté dedans. Il était allumé. Le tunnel était monté. »

Vous avez lu tout ce qu'il faut. À vous de jouer.

### Le sujet

Quatre demandes sur votre bureau, dans cet ordre. Les deux premières ne peuvent pas attendre.

> **1. Yannick.** « Fermez-moi ça. Mais Solène est en rendez-vous chez un client, ne la coupez pas, elle est en train de signer. »
>
> **2. Yannick, dix minutes plus tard.** « On m'a prêté un autre portable. Je peux travailler ? »
>
> **3. Solène, à midi.** « Le client m'a laissée sur son Wi-Fi. Il y a un informaticien qui me regarde bizarrement. Tu pourrais faire en sorte qu'il ne voie **rien** ? Même pas les sites où je vais ? »
>
> **4. La directrice, en fin de journée.** « Au fait, ce vieux casier FTP. On en a encore besoin ? »

Pour chacune, avant de toucher un clavier, écrivez sur une feuille :

- ce que vous allez faire, et **dans quel ordre** ;
- comment vous **prouverez** que c'est fait ;
- ce que vous vérifierez pour être sûr de n'avoir **rien cassé d'autre**.

Et deux questions de réflexion, à garder en tête :

- **a.** Faut-il révoquer un certificat ?
- **b.** Que trouve-t-on **d'autre** sur ce portable ?

::: info
Dans le laboratoire, `NOMADE-LNX` jouera trois rôles : le portable de Yannick, puis le même entre les mains du voleur, puis le portable prêté. Le mot de passe nous dira qui parle. `NOMADE-WIN` reste où il est : une box d'hôtel ou le Wi-Fi d'un client, pour Solène, c'est la même chose.
:::

Prenez votre temps. Une demi-heure, c'est très honorable. La correction commence à la page suivante, et elle ne s'enfuira pas.

### Correction de la demande 1 : mettre le voleur dehors

Qui est là ?

```fortios
FGT-TREVAL # diagnose vpn ike gateway list name VPN-NOMADES
vd: root/0
name: VPN-NOMADES_0
version: 2
interface: wan1 8
addr: 203.0.113.2:4500 -> 203.0.113.6:4500
created: 185s ago
eap-user: solene
assigned IPv4 address: 10.99.0.10/255.255.255.0
IKE SA: created 1/1
IPsec SA: created 1/1
------------------------------------------------------
vd: root/0
name: VPN-NOMADES_1
version: 2
interface: wan1 8
addr: 203.0.113.2:4500 -> 203.0.113.6:1025
created: 40s ago
eap-user: yannick
assigned IPv4 address: 10.99.0.11/255.255.255.0
IKE SA: created 1/1
IPsec SA: created 1/1
```

Deux sessions. Celle de Yannick est `VPN-NOMADES_1`. **Le numéro compte** : `clear name VPN-NOMADES` tout court couperait aussi Solène, au moment de la signature.

Deux gestes, dans l'ordre du chapitre 19. Le compte :

```fortios
FGT-TREVAL # config user local
FGT-TREVAL (local) # edit "yannick"
FGT-TREVAL (yannick) # set status disable
FGT-TREVAL (yannick) # next
FGT-TREVAL (local) # end
```

Puis la session :

```fortios
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-NOMADES_1
FGT-TREVAL # diagnose vpn ike gateway list name VPN-NOMADES
vd: root/0
name: VPN-NOMADES_0
version: 2
interface: wan1 8
addr: 203.0.113.2:4500 -> 203.0.113.6:4500
created: 225s ago
eap-user: solene
assigned IPv4 address: 10.99.0.10/255.255.255.0
IKE SA: created 1/1
IPsec SA: created 1/1
```

Il ne reste que Solène. Et si l'on avait fait l'inverse ? Souvenez-vous de la dernière partie de `ipsec.conf` : `dpdaction=restart`. Le portable est réglé pour **rappeler tout seul**. Entre la coupure et la fermeture du compte, il serait revenu, avec le bon mot de passe.

La preuve, maintenant. Mettons-nous à la place de celui qui a ramassé le portable :

```console
root@nomade-lnx:~# ping -c 2 10.10.0.20 | tail -n 2
2 packets transmitted, 0 received, +2 errors, 100% packet loss, time 1000ms
root@nomade-lnx:~# ipsec restart > /dev/null
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
root@nomade-lnx:~# sleep 2
root@nomade-lnx:~# ipsec up moulins | tail -n 3
EAP-MS-CHAPv2 failed with error ERROR_AUTHENTICATION_FAILURE: 'Authentication'
EAP_MSCHAPV2 method failed
establishing connection 'moulins' failed
```

Plus de réseau, et plus d'entrée. Il a pourtant le bon mot de passe, écrit noir sur blanc dans `ipsec.secrets`. C'est le **compte** qui n'existe plus à ses yeux. Et Solène ?

```powershell
PS C:\Users\Administrator> ping -n 2 10.10.0.20
Pinging 10.10.0.20 with 32 bytes of data:
Reply from 10.10.0.20: bytes=32 time<1ms TTL=63
Reply from 10.10.0.20: bytes=32 time<1ms TTL=63

Ping statistics for 10.10.0.20:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

Elle signe. Reste à garder une trace, pour le rapport et pour la police :

```fortios
FGT-TREVAL # execute log filter reset
FGT-TREVAL # execute log filter category event
FGT-TREVAL # execute log filter field subtype vpn
FGT-TREVAL # execute log filter view-lines 100
FGT-TREVAL # execute log filter field level error
FGT-TREVAL # execute log display | grep yannick
23: date=2026-12-28 time=15:15:54 eventtime=1798467354554699500 logid="0101037124" type="event" subtype="vpn" level="error" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec phase 1 error" msg="IPsec phase 1 error" action="negotiate" remip=203.0.113.6 locip=203.0.113.2 remport=4500 locport=4500 outintf="wan1" cookies="d633d225eb9e1de7/63ff06c983bc3bd0" user="N/A" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=N/A vpntunnel="VPN-NOMADES" status="negotiate_error" reason="IPv4 address pool is exhausted" eapuser="yannick"
24: date=2026-12-28 time=15:18:37 eventtime=1798467517555626200 logid="0101037124" type="event" subtype="vpn" level="error" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec phase 1 error" msg="IPsec phase 1 error" action="negotiate" remip=203.0.113.6 locip=203.0.113.2 remport=4500 locport=4500 outintf="wan1" cookies="40ec81bea78a644c/113c0fccf4e7b93b" user="N/A" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=N/A vpntunnel="VPN-NOMADES" status="negotiate_error" reason="EAP authentication failed" eapuser="yannick"
```

La seconde ligne est la bonne : `EAP authentication failed`, `eapuser="yannick"`, avec l'heure et l'adresse d'où l'on a essayé. (La première date de l'exercice du chapitre 20, la plage épuisée. Un journal n'oublie rien, c'est son métier.)

**Question a : faut-il révoquer un certificat ?** Non. Sur ce portable, il n'y a qu'**un** certificat, celui de l'autorité, et il est public. Yannick se présentait par mot de passe. S'il avait eu un certificat personnel, alors oui : on le révoquait, et l'on publiait la liste sur-le-champ, comme au chapitre 18.

**Question b : qu'y a-t-il d'autre ?** C'est la question que l'on oublie. La commande de la boulangerie, les courriels, l'historique du navigateur, des mots de passe enregistrés. Et le mot de passe du **casier FTP**, que Yannick a tapé dans une ligne de commande au premier chapitre. Il est dans l'historique du terminal. Patience, la directrice y pense déjà.

::: remember
Un portable perdu n'est pas une panne de VPN, c'est une **liste** : tout ce qu'il savait, il faut le considérer comme connu. Le VPN n'en est que la première ligne. La parade se pose avant le voyage : un disque **chiffré**, et une session qui se verrouille.
:::

### Correction de la demande 2 : remettre Yannick au travail

Rouvrir le compte avec le **même** mot de passe serait rouvrir la porte au voleur. On en choisit un neuf d'abord, on réactive ensuite :

```fortios
FGT-TREVAL # config user local
FGT-TREVAL (local) # edit "yannick"
FGT-TREVAL (yannick) # set passwd "Avoine-Grillee-58"
FGT-TREVAL (yannick) # set status enable
FGT-TREVAL (yannick) # next
FGT-TREVAL (local) # end
```

Sur le portable prêté, la connexion est la même. Seul le secret change :

```console
root@nomade-lnx:~# echo 'yannick : EAP "Avoine-Grillee-58"' > /etc/ipsec.secrets
root@nomade-lnx:~# chmod 600 /etc/ipsec.secrets
root@nomade-lnx:~# ipsec rereadsecrets
root@nomade-lnx:~# ipsec up moulins | tail -n 1
connection 'moulins' established successfully
root@nomade-lnx:~# curl -s http://commandes.moulins.example/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
```

`ipsec rereadsecrets` fait relire le fichier sans redémarrer le service. Yannick travaille. Le portable du train, lui, a toujours l'ancien mot de passe, et il peut le garder en souvenir.

::: question
Combien de temps tout cela a-t-il pris ?
:::

Dix minutes, dont neuf au téléphone. Comparez avec ce que nous racontions à la fin du chapitre 16 : avec une clé partagée, il aurait fallu en changer **sur tous les portables**, le même matin. Voilà ce que l'on achète avec un compte par personne.

### Correction de la demande 3 : tout par Tréval

Que voit l'informaticien au regard bizarre ? Il est sur le chemin, comme l'était `ECOUTE`. Mettons-nous à sa place, et ignorons tout ce qui est déjà dans le tunnel :

```console
root@ecoute:~# tcpdump -i eth0 -n -w chambre.pcap host 203.0.113.6 and not udp port 4500 &
[1] 80
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\Administrator> tracert -d 203.0.113.22
Tracing route to 203.0.113.22 over a maximum of 30 hops

  1    <1 ms    <1 ms    <1 ms  192.168.1.1
  2    <1 ms    <1 ms    <1 ms  203.0.113.5
  3    <1 ms    <1 ms    <1 ms  198.18.0.1
  4    <1 ms    <1 ms    <1 ms  203.0.113.22

Trace complete.
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 12 packets captured
12 packets received by filter
0 packets dropped by kernel
tcpdump -n -r chambre.pcap | head -n 4
reading from file chambre.pcap, link-type EN10MB (Ethernet), snapshot length 262144
14:20:37.556297 IP 203.0.113.6 > 203.0.113.22: ICMP echo request, id 10, seq 7, length 64
14:20:37.556298 IP 198.18.0.1 > 203.0.113.6: ICMP time exceeded in-transit, length 36
14:20:37.556305 IP 203.0.113.6 > 203.0.113.22: ICMP echo request, id 10, seq 8, length 64
14:20:37.556306 IP 198.18.0.1 > 203.0.113.6: ICMP time exceeded in-transit, length 36
[1]+  Done                    tcpdump -i eth0 -n -w chambre.pcap host 203.0.113.6 and not udp port 4500
```

Il voit tout le reste : à qui Solène parle, quand, et combien. C'est le prix du tunnel **partagé**. Elle demande le tunnel **complet**.

Il faut agir des deux côtés. À Tréval, d'abord : si tout arrive ici, il faut bien laisser ressortir vers Internet, en traduisant les adresses. `10.99.0.10` n'est pas plus connue du vaste monde que `10.10.0.20`.

```fortios
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 62
new entry '62' added
FGT-TREVAL (62) # set name "Nomades-vers-Internet"
FGT-TREVAL (62) # set srcintf "VPN-NOMADES"
FGT-TREVAL (62) # set dstintf "wan1"
FGT-TREVAL (62) # set srcaddr "NET-NOMADES"
FGT-TREVAL (62) # set dstaddr "all"
FGT-TREVAL (62) # set action accept
FGT-TREVAL (62) # set schedule "always"
FGT-TREVAL (62) # set service "HTTP" "HTTPS" "PING"
FGT-TREVAL (62) # set nat enable
FGT-TREVAL (62) # set logtraffic all
FGT-TREVAL (62) # next
FGT-TREVAL (policy) # end
```

`srcintf "VPN-NOMADES"`, `dstintf "wan1"`, et `nat enable`. Les nomades sortent maintenant sous l'adresse de Tréval. Remarquez `logtraffic all` : puisque c'est l'adresse du moulin qui apparaîtra chez les autres, mieux vaut savoir qui a fait quoi.

Sur le portable, on retire la fourche :

```powershell
PS C:\Users\Administrator> rasdial Moulins /disconnect
Command completed successfully.
PS C:\Users\Administrator> Set-VpnConnection -Name "Moulins" -AllUserConnection -SplitTunneling $false
PS C:\Users\Administrator> rasdial Moulins solene Levain-Chef-7
Connecting to Moulins...
Verifying username and password...
Registering your computer on the network...
Successfully connected to Moulins.
Command completed successfully.
```

Et l'on tend de nouveau l'oreille :

```console
root@ecoute:~# tcpdump -i eth0 -n -w chambre-2.pcap host 203.0.113.6 and not udp port 4500 &
[1] 81
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\Administrator> ping -n 2 203.0.113.22
Pinging 203.0.113.22 with 32 bytes of data:
Reply from 203.0.113.22: bytes=32 time<1ms TTL=62
Reply from 203.0.113.22: bytes=32 time<1ms TTL=62

Ping statistics for 203.0.113.22:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
PS C:\Users\Administrator> curl.exe -sI http://203.0.113.22/moulins.crl
HTTP/1.1 200 OK
Server: nginx/1.24.0
Date: Mon, 28 Dec 2026 14:22:17 GMT
Content-Type: application/octet-stream
Content-Length: 735
Last-Modified: Mon, 28 Dec 2026 13:56:01 GMT
Connection: keep-alive
ETag: "6b326a71-2df"
Accept-Ranges: bytes
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 0 packets captured
0 packets received by filter
0 packets dropped by kernel
tcpdump -n -r chambre-2.pcap | wc -l
reading from file chambre-2.pcap, link-type EN10MB (Ethernet), snapshot length 262144
0
[1]+  Done                    tcpdump -i eth0 -n -w chambre-2.pcap host 203.0.113.6 and not udp port 4500
```

**Zéro.** Solène a fait un `ping`, puis visité un site, et l'informaticien n'a capturé **aucun** paquet en dehors du tunnel. Le travail marche toujours, évidemment :

```powershell
PS C:\Users\Administrator> curl.exe -s http://commandes.moulins.example/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
```

::: warning
« Rien » a tout de même deux limites. L'informaticien voit encore **qu'il y a** un tunnel, vers `203.0.113.2`, et combien d'octets y passent. Et la confidentialité s'arrête à Tréval : entre le moulin et le site visité, le trafic circule comme d'habitude. Un tunnel complet ne rend pas invisible, il **déplace** l'endroit d'où l'on part. Voilà d'ailleurs exactement ce que vendent les « VPN » de la publicité à la télévision.
:::

::: question
On le laisse comme ça pour toujours ?
:::

À discuter. Tout le trafic de Solène occupe désormais la ligne de Tréval, deux fois : une fois à l'aller, une fois au retour. Pour deux personnes, c'est invisible. Pour deux cents, en visioconférence, c'est une panne. Beaucoup d'entreprises gardent le partagé par défaut, et réservent le complet aux réseaux hostiles.

### Correction de la demande 4 : fermer le casier

« On en a encore besoin ? » Faisons le compte. Les commandes passent par le tunnel. Les moulins se parlent entre eux. Reste une seule chose publiée sur cette machine et utile à d'autres : la **liste de révocation**, que Kermaric et le FortiGate viennent lire en HTTP. Elle n'a rien de secret, et elle n'a rien à voir avec le FTP.

On regarde avant de jeter, on vide, on verrouille le compte, et l'on arrête le service :

```console
root@srv-extranet:~# ls -l /home/yannick
total 48
-rw-r--r-- 1 yannick yannick 1724 Dec 28 13:57 brezac.crt
-rw-r--r-- 1 yannick yannick  178 Dec 28 07:56 brezac.pub
-rw-r--r-- 1 yannick yannick   70 Dec 28 07:56 brezac.sig
-rw-r--r-- 1 yannick yannick   48 Dec 28 07:53 commande.enc
-rw-r--r-- 1 yannick yannick   64 Dec 28 07:33 commande.txt
-rw-r--r-- 1 root    root    1001 Dec 28 13:42 demande-1.csr
-rw-r--r-- 1 yannick yannick 1001 Dec 28 13:42 demande-2.csr
-rw-r--r-- 1 yannick yannick   33 Dec 28 07:50 iv.txt
-rw-r--r-- 1 yannick yannick 1944 Dec 28 13:41 moulins-ca.crt
-rw-r--r-- 1 yannick yannick   93 Dec 28 07:57 preuve.txt
-rw------- 1 yannick yannick  230 Dec 28 07:30 recette-farine-de-treval.txt
-rw-r--r-- 1 yannick yannick  178 Dec 28 07:57 yannick.pub
root@srv-extranet:~# rm -rf /home/yannick/*
root@srv-extranet:~# passwd -l yannick
passwd: password expiry information changed.
root@srv-extranet:~# systemctl disable --now vsftpd
Synchronizing state of vsftpd.service with SysV service script with /lib/systemd/systemd-sysv-install.
Executing: /lib/systemd/systemd-sysv-install disable vsftpd
Removed /etc/systemd/system/multi-user.target.wants/vsftpd.service.
root@srv-extranet:~# ss -lnt
State    Recv-Q   Send-Q     Local Address:Port     Peer Address:Port  Process
LISTEN   0        4096       127.0.0.53%lo:53            0.0.0.0:*
LISTEN   0        128              0.0.0.0:22            0.0.0.0:*
LISTEN   0        4096             0.0.0.0:1521          0.0.0.0:*
LISTEN   0        511              0.0.0.0:80            0.0.0.0:*
LISTEN   0        128                 [::]:22               [::]:*
LISTEN   0        4096                [::]:1521             [::]:*
```

Prenez une seconde pour lire la première liste. La recette de 1902 est encore là. Depuis **le premier chapitre**, elle attendait dans un casier dont l'espion connaissait le mot de passe. Vous n'y pensiez plus ? Personne n'y pensait plus. C'est bien le problème des casiers.

`ss -lnt` montre les portes encore ouvertes : plus de `:21`. Le port 80 est là, pour la liste. Une dernière visite de l'espion :

```console
root@ecoute:~# curl -s -m 5 ftp://yannick:Froment1902@203.0.113.22/ || echo 'casier ferme'
casier ferme
root@ecoute:~# curl -sI http://203.0.113.22/moulins.crl | head -n 1
HTTP/1.1 200 OK
```

`casier ferme`. Et la liste de révocation se lit toujours : `200 OK`.

::: warning
Une machine que l'on vide n'est pas une machine que l'on oublie. Il reste ici un accès d'administration sur le port 22, et un port 1521 dont personne ne se souvient. Notez-les : la partie suivante aime beaucoup les choses oubliées.
:::

### Votre note de fin de journée

Un bon travail se termine par quelques lignes que l'on peut relire dans six mois. Les vôtres pourraient ressembler à ceci :

> **Lundi.** Portable de Yannick perdu dans le train de 7 h 12, tunnel monté. Compte désactivé **puis** session coupée à 9 h 15. Une tentative de reconnexion refusée ensuite (journal en pièce jointe). Aucune interruption pour Solène.
>
> **Remis en service** à 9 h 40 sur un portable prêté, mot de passe neuf. Aucun certificat à révoquer.
>
> **Changé.** Solène passe tout son trafic par Tréval (politique 62). À revoir si l'équipe s'agrandit.
>
> **Supprimé.** Le casier FTP, son contenu et son compte. Seule la liste de révocation reste publiée, en HTTP.
>
> **À faire.** Chiffrer le disque de tous les portables. Changer les mots de passe que Yannick avait enregistrés.

### Si vous aviez dû noter votre copie

| Ce que l'on attendait | Points |
|---|---|
| Désactiver le compte **avant** de couper la session | 4 |
| Couper **une** session, et vérifier que Solène n'a rien senti | 3 |
| Prouver l'éviction, côté portable et côté journal | 3 |
| Ne **pas** révoquer de certificat, et savoir pourquoi | 2 |
| Changer le mot de passe avant de rouvrir le compte | 2 |
| Tunnel complet : les **deux** côtés, NAT compris, et la capture à zéro | 4 |
| Fermer le casier **sans** emporter la liste de révocation | 2 |

Plus de quinze ? Vous savez administrer un accès distant. Moins de dix ? Relisez l'exercice du chapitre 19 : tout le TP tient dans ses deux gestes.

::: summary
- Portable perdu : le **compte** d'abord, la **session** ensuite, la preuve enfin. Et une seule session, la bonne.
- Un compte par personne se ferme en dix secondes. Une clé partagée se change sur tous les portables.
- On ne révoque un certificat que s'il y avait une **clé privée** à voler.
- Rouvrir un accès, c'est avec un mot de passe **neuf**.
- **Tunnel complet** : une route côté client, une politique avec NAT côté passerelle. Il cache la destination au voisin, pas à tout le monde.
- Ce que l'on remplace, on le **ferme**. Un vieux service oublié garde ses vieux secrets.
:::

La partie s'achève. Nos deux commerciaux travaillent de n'importe où, chacun sous son nom, et le casier du premier chapitre a enfin fermé. Tout marche. C'est donc le moment idéal pour tout casser : la partie suivante commence.
