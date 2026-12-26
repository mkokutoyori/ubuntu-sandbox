## La taille compte

Un lundi, Kermaric appelle. « Le site des commandes marche très bien. Mais le catalogue, impossible de l'ouvrir. La page reste blanche. » Vous vérifiez : le tunnel est monté, les `ping` passent, la page d'accueil s'affiche. Seuls les **gros** documents ne viennent pas.

Bienvenue dans la panne la plus sournoise d'IPsec. Elle ne parle ni de clé, ni d'algorithme. Elle parle de centimètres : le paquet est trop grand pour la porte.

### Une histoire d'enveloppes

Sur un lien Ethernet, un paquet IP fait au plus 1 500 octets. C'est la **MTU** (*Maximum Transmission Unit*). Or mettre une lettre dans une enveloppe, l'enveloppe dans un sac et le sac dans une boîte prend de la place. Combien ?

```console
root@ecoute:~# tcpdump -i eth0 -n -w taille.pcap esp &
[1] 123
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
root@pc-ancelin:~# ping -c 1 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.
64 bytes from 10.20.0.10: icmp_seq=1 ttl=126 time=0.015 ms

--- 10.20.0.10 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.015/0.015/0.015/0.000 ms
```

`56(84) bytes` : un `ping` ordinaire, 84 octets, en-têtes compris. Sur Internet :

```console
root@ecoute:~# kill %1
root@ecoute:~# 2 packets captured
2 packets received by filter
0 packets dropped by kernel
tcpdump -n -v -c 1 -r taille.pcap
reading from file taille.pcap, link-type EN10MB (Ethernet), snapshot length 262144
12:54:51.492908 IP (tos 0x0, ttl 62, id 45844, offset 0, flags [DF], proto ESP (50), length 156)
    203.0.113.14 > 203.0.113.10: ESP(spi=0x243762e1,seq=0x4), length 136
[1]+  Done                    tcpdump -i eth0 -n -w taille.pcap esp
```

**156** octets. Presque le double ! Faisons les comptes, à la manière du chapitre 5 :

| Morceau | Octets |
|---|---|
| Nouvel en-tête IP | 20 |
| En-tête ESP : SPI et séquence | 8 |
| Vecteur d'initialisation (AES-CBC) | 16 |
| **Le paquet d'origine** | **84** |
| Remplissage, pour tomber sur un multiple de 16 | 10 |
| Longueur du remplissage, type du contenu | 2 |
| Sceau HMAC-SHA-256, tronqué | 16 |
| **Total** | **156** |

<figure><img src="figures/taille-esp.svg" alt="Le même ping, avant et après la passerelle."/><figcaption>Le même ping, avant et après la passerelle.</figcaption></figure>

Ce surpoids, une soixantaine d'octets, est à peu près constant. Pour un petit paquet, c'est énorme ; pour un gros, c'est 4 %.

### Le plus gros paquet possible

Prenons le problème à l'envers. Il faut que l'ensemble tienne dans 1 500 octets. On retire l'en-tête IP (20), l'en-tête ESP (8), le vecteur (16) et le sceau (16) : il reste 1 440 octets à chiffrer, qui est justement un multiple de 16. On enlève les deux octets de fin : **1 438**.

Cela ne vous rappelle rien ? `plaintext mtu 1438` : le chiffre que `show crypto ipsec sa` affiche depuis le chapitre 6. Vérifions-le. `-M do` interdit de découper le paquet en route, et `-s` donne la taille des données (ajoutez 28 pour les en-têtes) :

```console
root@pc-ancelin:~# ping -c 1 -M do -s 1410 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 1410(1438) bytes of data.
1418 bytes from 10.20.0.10: icmp_seq=1 ttl=126 time=0.145 ms

--- 10.20.0.10 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.145/0.145/0.145/0.000 ms
root@pc-ancelin:~# ping -c 1 -M do -s 1411 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 1411(1439) bytes of data.
From 10.30.0.1 icmp_seq=1 Frag needed and DF set (mtu = 1438)

--- 10.20.0.10 ping statistics ---
1 packets transmitted, 0 received, +1 errors, 100% packet loss, time 0ms
```

1 410 + 28 = **1 438** : il passe. Un seul octet de plus, et la passerelle refuse, en expliquant pourquoi : *Frag needed and DF set (mtu = 1438)*. « Il faudrait le découper, mais tu me l'as interdit. Ma limite est 1 438. »

Sous Windows, les options sont `-f` et `-l` :

```powershell
PS C:\Users\User> ping -n 1 -f -l 1410 10.30.0.10
Pinging 10.30.0.10 with 1410 bytes of data:
Reply from 10.30.0.10: bytes=1410 time<1ms TTL=62

Ping statistics for 10.30.0.10:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
PS C:\Users\User> ping -n 1 -f -l 1411 10.30.0.10
Pinging 10.30.0.10 with 1411 bytes of data:
Reply from 10.20.0.1: Packet needs to be fragmented but DF set.

Ping statistics for 10.30.0.10:
    Packets: Sent = 1, Received = 0, Lost = 1 (100% loss),
```

Et vers Tréval, dont le tunnel utilise GCM :

```console
root@srv-erp:~# ping -c 1 -M do -s 1418 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 1418(1446) bytes of data.
1426 bytes from 10.20.0.10: icmp_seq=1 ttl=126 time=0.168 ms

--- 10.20.0.10 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.168/0.168/0.168/0.000 ms
root@srv-erp:~# ping -c 1 -M do -s 1419 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 1419(1447) bytes of data.
From 10.10.0.1 icmp_seq=1 Frag needed and DF set (mtu = 1446)

--- 10.20.0.10 ping statistics ---
1 packets transmitted, 0 received, +1 errors, 100% packet loss, time 0ms
```

**1 446** : huit octets de mieux, la promesse du chapitre 9.

### Mesurer sans rien savoir

Le calcul est joli, mais il suppose que l'on connaisse la recette, et que rien d'autre ne mange des octets en chemin : un accès par fibre qui en retient huit, un second tunnel dont personne ne vous a parlé. Dans la vraie vie, on mesure. Et l'on ne mesure pas en essayant 1 500 valeurs : on joue au « plus grand, plus petit ».

La méthode tient en trois phrases. On part d'une taille qui passe à coup sûr, 1 300, et d'une qui ne passera pas, 1 472, le maximum d'un lien ordinaire. On essaie le milieu. Selon la réponse, on garde la moitié du haut ou celle du bas, et l'on recommence :

```console
root@pc-ancelin:~# ip route flush cache
root@pc-ancelin:~# for s in 1300 1472 1386 1429 1407 1418 1412 1409 1410 1411; do ping -c 1 -M do -s $s 10.20.0.10 > /dev/null 2>&1 && echo "$s passe" || echo "$s trop gros"; done
1300 passe
1472 trop gros
1386 passe
1429 trop gros
1407 passe
1418 trop gros
1412 trop gros
1409 passe
1410 passe
1411 trop gros
```

(`ip route flush cache` commence par faire oublier au poste ce qu'il vient d'apprendre ; sans cela, il refuserait de lui-même, et vous mesureriez sa mémoire.)

Dix essais, et la réponse est exacte à l'octet près : 1 410 passe, 1 411 non. Ajoutez 28, et vous avez la MTU du tunnel, sans avoir rien demandé à personne, ni à la passerelle, ni à l'opérateur. Cette mesure a une valeur particulière quand elle **contredit** le calcul. Si vous attendiez 1 410 et que vous trouvez 1 394, il manque seize octets : quelqu'un, sur le chemin, prend de la place. Huit suffisent, car AES-CBC ne travaille que par blocs de seize, et tout bloc entamé est perdu. Or huit octets, c'est justement ce que retient le PPPoE d'un accès par fibre ou ADSL, et ce que coûte l'encapsulation dans UDP 4500 pour traverser un NAT.

::: info
Mesurez toujours **dans les deux sens**. Les deux directions n'empruntent pas forcément le même chemin, ni la même recette. Et partez d'un **poste**, pas de la passerelle : celle-ci connaît son propre tunnel et triche sans le vouloir.
:::

### Comment tout cela marche tout seul

::: question
Mes navigateurs n'ont jamais entendu parler de 1 438. Comment font-ils ?
:::

Ils apprennent. Par défaut, un poste envoie ses paquets TCP avec un drapeau **DF** (*Don't Fragment*, « ne pas découper »). Si une passerelle, en chemin, ne peut pas les faire passer, elle répond par ce message ICMP que vous venez de voir, avec la bonne taille. Le poste en prend note et recommence plus petit. C'est la **découverte de la MTU du chemin** (*Path MTU Discovery*). La note se lit :

```console
root@pc-ancelin:~# ip route get 10.20.0.10
10.20.0.10 via 10.30.0.1 dev eth0 src 10.30.0.10 uid 0
    cache expires 580sec mtu 1438
```

`mtu 1438`, avec une date de péremption. Le poste d'Ancelin s'en souvient, et n'enverra plus rien de trop gros vers Kermaric.

Essayons avec un vrai fichier. Sur le serveur de Tréval, un catalogue de 20 000 octets :

```console
root@srv-erp:~# head -c 20000 /dev/zero | tr '\0' 'b' > /var/www/site/catalogue.txt
root@srv-erp:~# ls -l /var/www/site/catalogue.txt
-rw-r--r-- 1 root root 20000 Dec 28 12:57 /var/www/site/catalogue.txt
```

```powershell
PS C:\Users\User> curl.exe -s -m 5 -o NUL -w "%{http_code} %{size_download} octets\n" http://10.10.0.20/catalogue.txt
200 20000 octets
```

`200`, 20 000 octets. L'apprentissage s'est fait en une fraction de seconde, sans que personne ne s'en rende compte. Recommençons, en le prenant sur le fait. Sur le serveur, on efface la mémoire et l'on n'écoute que l'ICMP :

```console
root@srv-erp:~# ip route flush cache
root@srv-erp:~# tcpdump -i eth0 -n -w icmp.pcap icmp &
[1] 115
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> curl.exe -s -m 5 -o NUL -w "%{http_code} %{size_download} octets\n" http://10.10.0.20/catalogue.txt
200 20000 octets
```

```console
root@srv-erp:~# kill %1
root@srv-erp:~# 1 packet captured
1 packet received by filter
0 packets dropped by kernel
tcpdump -n -r icmp.pcap
reading from file icmp.pcap, link-type EN10MB (Ethernet), snapshot length 262144
12:58:11.844981 IP 10.10.0.1 > 10.10.0.20: ICMP 10.20.0.10 unreachable - need to frag (mtu 1446), length 36
[1]+  Done                    tcpdump -i eth0 -n -w icmp.pcap icmp
```

Un message. **Un seul**, de 36 octets, pour un fichier de 20 000. Lisez qui parle : `10.10.0.1`, le FortiGate de Tréval, l'adresse *intérieure* de la passerelle. Il ne vient ni d'Internet, ni de l'autre bout : c'est la porte de la maison elle-même qui dit que le colis est trop large. Et il cite la mesure à respecter, 1 446. Tout repose sur ces 36 octets.

### Le trou noir

Puis Gaspard a lu, sur un forum, que « l'ICMP, c'est dangereux ». Il a protégé le serveur :

```console
root@srv-erp:~# iptables -A INPUT -p icmp --icmp-type fragmentation-needed -j DROP
root@srv-erp:~# ip route flush cache
```

Le lundi matin, à Kermaric :

```powershell
PS C:\Users\User> curl.exe -s http://10.10.0.20/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
PS C:\Users\User> curl.exe -s -m 5 -o NUL -w "%{http_code} %{size_download} octets\n" http://10.10.0.20/catalogue.txt
000 0 octets
```

La page d'accueil arrive. Le catalogue : `000`, zéro octet.

Que se passe-t-il ? Le serveur envoie un gros paquet. La passerelle de Tréval répond « trop grand, 1 446 maximum ». Mais le message ICMP est **jeté** par le filtre de Gaspard. Le serveur, sans nouvelles, renvoie le même gros paquet. Encore. Et encore. Jusqu'à ce que quelqu'un se lasse. Les petits paquets, eux, passent toujours : la connexion s'ouvre, la page d'accueil s'affiche, les `ping` répondent, et l'administrateur jure que « le réseau va très bien ».

<figure><img src="figures/trou-noir-mtu.svg" alt="Le message qui aurait tout arrangé n'arrive jamais."/><figcaption>Le message qui aurait tout arrangé n'arrive jamais.</figcaption></figure>

::: remember
Petit : ça passe. Gros : ça se fige. Si vous lisez un jour « la page se charge à moitié », « le partage de fichiers s'ouvre mais la copie se bloque », « le bureau à distance reste noir », pensez **MTU** avant toute autre chose. La preuve se fait en deux `ping` : un petit, puis un gros avec DF.
:::

### L'autopsie

Une panne muette se comprend en écoutant. Mettons-nous sur le serveur, et redemandons le catalogue :

```console
root@srv-erp:~# tcpdump -i eth0 -n -w muet.pcap host 10.20.0.10 &
[1] 116
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> curl.exe -s -m 5 -o NUL -w "%{http_code} %{size_download} octets\n" http://10.10.0.20/catalogue.txt
000 0 octets
```

```console
root@srv-erp:~# kill %1
root@srv-erp:~# 18 packets captured
18 packets received by filter
0 packets dropped by kernel
tcpdump -n -r muet.pcap | grep "seq 1:"
reading from file muet.pcap, link-type EN10MB (Ethernet), snapshot length 262144
12:59:56.745720 IP 10.20.0.10.49157 > 10.10.0.20.80: Flags [P.], seq 1:87, ack 1, win 511, options [nop,nop,TS val 19793800 ecr 19793800], length 86: HTTP: GET /catalogue.txt HTTP/1.1
12:59:56.745720 IP 10.10.0.20.80 > 10.20.0.10.49157: Flags [.], seq 1:1449, ack 87, win 511, options [nop,nop,TS val 19793800 ecr 19793800], length 1448: HTTP: HTTP/1.1 200 OK
12:59:57.045752 IP 10.10.0.20.80 > 10.20.0.10.49157: Flags [.], seq 1:1449, ack 87, win 511, options [nop,nop,TS val 19794000 ecr 19793800], length 1448: HTTP: HTTP/1.1 200 OK
12:59:57.445777 IP 10.10.0.20.80 > 10.20.0.10.49157: Flags [.], seq 1:1449, ack 87, win 511, options [nop,nop,TS val 19794400 ecr 19793800], length 1448: HTTP: HTTP/1.1 200 OK
12:59:58.245812 IP 10.10.0.20.80 > 10.20.0.10.49157: Flags [.], seq 1:1449, ack 87, win 511, options [nop,nop,TS val 19795200 ecr 19793800], length 1448: HTTP: HTTP/1.1 200 OK
12:59:59.845840 IP 10.10.0.20.80 > 10.20.0.10.49157: Flags [.], seq 1:1449, ack 87, win 511, options [nop,nop,TS val 19796800 ecr 19793800], length 1448: HTTP: HTTP/1.1 200 OK
[1]+  Done                    tcpdump -i eth0 -n -w muet.pcap host 10.20.0.10
root@srv-erp:~# iptables -L INPUT -v -n
Chain INPUT (policy ACCEPT 125 packets, 17526 bytes)
 pkts bytes target     prot opt in     out     source               destination
   16   896 DROP       icmp --  *      *       0.0.0.0/0            0.0.0.0/0            icmptype 3 code 4
```

Regardez les heures. Toujours le même morceau, `seq 1:1449`, le tout premier du fichier : envoyé, puis renvoyé après 0,2 seconde, 0,4, 0,8, 1,6… TCP double son attente à chaque fois, poliment, comme quelqu'un qui frappe à une porte de plus en plus rarement. En cinq secondes, le navigateur a renoncé. Sans cette limite, il aurait tourné pendant des minutes : la fameuse page blanche.

La dernière ligne est l'arme du crime. Le compteur `pkts` de la règle `DROP` : voilà combien de fois la passerelle a donné la bonne réponse, et combien de fois on l'a jetée sans la lire.

::: info
Notez que `tcpdump` voit arriver un paquet **avant** qu'`iptables` ne le jette. Un message ICMP visible dans une capture n'est donc pas la preuve que le serveur l'a entendu. Quand les deux se contredisent, ce sont les compteurs du filtre qu'il faut croire.
:::

### Le remède : MSS

La bonne réponse est de ne pas jeter les messages `fragmentation-needed`. Mais le filtre fautif peut être chez un client, chez un opérateur, quelque part où vous n'avez pas la main. Il existe une parade, qui ne dépend de personne.

Quand deux machines ouvrent une connexion TCP, chacune annonce la taille du plus gros morceau qu'elle accepte : c'est le **MSS** (*Maximum Segment Size*), d'ordinaire 1 460, soit 1 500 moins deux en-têtes de 20. Votre passerelle voit passer cette annonce. Il lui suffit de la **corriger au vol** :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#interface GigabitEthernet0/1
R-KERMARIC(config-if)#ip tcp adjust-mss 1360
R-KERMARIC(config-if)#end
*Dec 28 13:00:41.846: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
```

::: question
Pourquoi 1 360 ?
:::

Le maximum théorique serait 1 438 − 40 = 1 398. On prend de la marge pour les surprises : un NAT en chemin ajoute 8 octets, un lien d'opérateur en mange 8 autres, un tunnel dans un tunnel davantage. 1 360 est la valeur prudente, celle que tout le monde utilise ; les 38 octets perdus ne manqueront à personne.

Écoutons l'annonce, telle que le serveur la reçoit :

```console
root@srv-erp:~# tcpdump -i eth0 -n -c 2 -w syn.pcap tcp port 80 &
[1] 117
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\User> curl.exe -s -m 5 -o NUL -w "%{http_code} %{size_download} octets\n" http://10.10.0.20/catalogue.txt
200 20000 octets
```

```console
root@srv-erp:~# 2 packets captured
2 packets received by filter
0 packets dropped by kernel
tcpdump -n -r syn.pcap
reading from file syn.pcap, link-type EN10MB (Ethernet), snapshot length 262144
13:01:21.846134 IP 10.20.0.10.49158 > 10.10.0.20.80: Flags [S], seq 3747466061, win 65535, options [mss 1360,sackOK,TS val 19878800 ecr 0,nop,wscale 7], length 0
13:01:21.846134 IP 10.10.0.20.80 > 10.20.0.10.49158: Flags [S.], seq 3341959902, ack 3747466062, win 65535, options [mss 1460,sackOK,TS val 19878800 ecr 19878800,nop,wscale 7], length 0
[1]+  Done                    tcpdump -i eth0 -n -c 2 -w syn.pcap tcp port 80
```

Le catalogue est là, 20 000 octets, **sans avoir touché au filtre de Gaspard**. Dans la capture, le premier paquet, celui de Kermaric, annonce `mss 1360`. Le poste avait écrit 1 460 ; le routeur a corrigé. Le serveur croit parler à une machine qui n'aime que les petits morceaux, et n'envoie plus jamais rien de trop gros.

La même chose à Ancelin :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]interface GigabitEthernet0/0/1
[R-ANCELIN-GigabitEthernet0/0/1]tcp adjust-mss 1360
[R-ANCELIN-GigabitEthernet0/0/1]quit
[R-ANCELIN]quit
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

::: question
Le poste de Kermaric annonce, d'accord. Mais le serveur annonce aussi ! Faut-il corriger de l'autre côté ?
:::

Bonne question. Chaque côté dit ce qu'il est capable de **recevoir** : le `SYN` limite donc les paquets qui vont vers le poste, et le `SYN, ACK` ceux qui vont vers le serveur. Si l'on n'en corrige qu'un, les téléchargements marchent et les **envois** se bloquent. Écoutons, sur le poste d'Ancelin cette fois :

```console
root@pc-ancelin:~# tcpdump -i eth0 -n -c 2 -w deux.pcap tcp port 80 &
[1] 117
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
root@pc-ancelin:~# curl -s http://10.10.0.20/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
2 packets captured
2 packets received by filter
0 packets dropped by kernel
root@pc-ancelin:~# tcpdump -n -r deux.pcap
reading from file deux.pcap, link-type EN10MB (Ethernet), snapshot length 262144
13:02:21.846473 IP 10.30.0.10.34462 > 10.10.0.20.80: Flags [S], seq 4117314495, win 65535, options [mss 1460,sackOK,TS val 19938800 ecr 0,nop,wscale 7], length 0
13:02:21.846487 IP 10.10.0.20.80 > 10.30.0.10.34462: Flags [S.], seq 2431437732, ack 4117314496, win 65535, options [mss 1360,sackOK,TS val 19938800 ecr 19938800,nop,wscale 7], length 0
[1]+  Done                    tcpdump -i eth0 -n -c 2 -w deux.pcap tcp port 80
```

Le poste envoie `mss 1460` ; il reçoit du serveur `mss 1360`, alors que celui-ci avait écrit 1 460 lui aussi. Le Huawei corrige **les deux annonces**, celle qui sort et celle qui rentre. Une seule passerelle réglée suffit pour les deux sens ; on règle pourtant les deux bouts, pour le jour où l'un des équipements sera remplacé.

Sur un FortiGate, cela se règle politique par politique, un mot pour chaque sens. Prenons 1 300, pour le reconnaître entre mille :

```fortios
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 21
FGT-TREVAL (21) # set tcp-mss-sender 1300
FGT-TREVAL (21) # set tcp-mss-receiver 1300
FGT-TREVAL (21) # next
FGT-TREVAL (policy) # end
```

```console
root@pc-ancelin:~# tcpdump -i eth0 -n -c 2 -w fgt.pcap tcp port 80 &
[1] 119
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
root@pc-ancelin:~# curl -s http://10.10.0.20/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
2 packets captured
2 packets received by filter
0 packets dropped by kernel
root@pc-ancelin:~# tcpdump -n -r fgt.pcap
reading from file fgt.pcap, link-type EN10MB (Ethernet), snapshot length 262144
13:03:01.846696 IP 10.30.0.10.46520 > 10.10.0.20.80: Flags [S], seq 4147080454, win 65535, options [mss 1460,sackOK,TS val 19978800 ecr 0,nop,wscale 7], length 0
13:03:01.846709 IP 10.10.0.20.80 > 10.30.0.10.46520: Flags [S.], seq 2166782058, ack 4147080455, win 65535, options [mss 1300,sackOK,TS val 19978800 ecr 19978800,nop,wscale 7], length 0
[1]+  Done                    tcpdump -i eth0 -n -c 2 -w fgt.pcap tcp port 80
```

`mss 1300`. Deux passerelles ont corrigé la même annonce l'une après l'autre, et la plus **petite** valeur a gagné : on ne remonte jamais une taille, on ne fait que la baisser. Le Huawei suffit ici ; on retire celle du FortiGate :

```fortios
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 21
FGT-TREVAL (21) # unset tcp-mss-sender
FGT-TREVAL (21) # unset tcp-mss-receiver
FGT-TREVAL (21) # next
FGT-TREVAL (policy) # end
```

::: warning
Cette parade ne vaut que pour **TCP**. Un gros paquet UDP, une visioconférence, un autre tunnel, devront toujours compter sur l'ICMP ou sur la fragmentation. Raison de plus pour réparer la vraie cause.
:::

Ce que nous faisons, en rendant au serveur ses messages ICMP :

```console
root@srv-erp:~# iptables -D INPUT -p icmp --icmp-type fragmentation-needed -j DROP
root@srv-erp:~# iptables -S INPUT
-P INPUT ACCEPT
```

### Et la fragmentation ?

Reste le cas du paquet qui n'a **pas** le drapeau DF : la passerelle a le droit de le découper. Trois `ping` pour comparer, un avec DF, un sans, et un beaucoup trop gros, sans DF :

```console
root@ecoute:~# tcpdump -i eth0 -n -w df.pcap esp &
[1] 124
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
root@pc-ancelin:~# ping -c 1 -q -M do -s 1000 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 1000(1028) bytes of data.

--- 10.20.0.10 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.107/0.107/0.107/0.000 ms
root@pc-ancelin:~# ping -c 1 -q -M dont -s 1000 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 1000(1028) bytes of data.

--- 10.20.0.10 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.106/0.106/0.106/0.000 ms
root@pc-ancelin:~# ping -c 1 -q -M dont -s 1800 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 1800(1828) bytes of data.

--- 10.20.0.10 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.168/0.168/0.168/0.000 ms
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 8 packets captured
8 packets received by filter
0 packets dropped by kernel
tcpdump -n -v -r df.pcap src 203.0.113.14
reading from file df.pcap, link-type EN10MB (Ethernet), snapshot length 262144
13:04:21.847067 IP (tos 0x0, ttl 62, id 45998, offset 0, flags [DF], proto ESP (50), length 1100)
    203.0.113.14 > 203.0.113.10: ESP(spi=0x243762e1,seq=0xc), length 1080
13:04:21.847173 IP (tos 0x0, ttl 62, id 46000, offset 0, flags [none], proto ESP (50), length 1100)
    203.0.113.14 > 203.0.113.10: ESP(spi=0x243762e1,seq=0xd), length 1080
13:04:21.847291 IP (tos 0x0, ttl 62, id 46002, offset 0, flags [none], proto ESP (50), length 1500)
    203.0.113.14 > 203.0.113.10: ESP(spi=0x243762e1,seq=0xe), length 1480
13:04:21.847331 IP (tos 0x0, ttl 62, id 46004, offset 0, flags [none], proto ESP (50), length 476)
    203.0.113.14 > 203.0.113.10: ESP(spi=0x243762e1,seq=0xf), length 456
[1]+  Done                    tcpdump -i eth0 -n -w df.pcap esp
```

Les trois ont reçu leur réponse. Les deux premiers font la même taille, mais pas le même drapeau : `[DF]`, puis `[none]`. La passerelle **recopie** sur l'enveloppe extérieure le drapeau de la lettre. C'est important : un routeur d'Internet, qui ne voit que l'enveloppe, respectera ainsi la volonté de l'expéditeur.

Le troisième est parti en **deux** paquets, 1 500 et 476 octets. Regardez leurs numéros : deux `seq` différents. Ce ne sont pas deux morceaux d'une même enveloppe, mais deux enveloppes complètes, chacune avec son sceau. Le routeur a découpé **avant** de chiffrer. Il aurait pu faire l'inverse, et l'autre passerelle aurait alors dû recoller les morceaux avant de vérifier quoi que ce soit : un travail lent, et une aubaine pour qui voudrait l'épuiser.

Cela fonctionne, donc, et c'est tout de même à éviter : deux paquets au lieu d'un, deux enveloppes, deux sceaux ; et si l'un des deux se perd, tout est à refaire. Beaucoup d'opérateurs et de pare-feu traitent d'ailleurs les fragments avec méfiance. Un réseau bien réglé n'en produit presque pas.

### Exercice : la calculette

*Sans terminal.*

1. Combien d'octets fait sur Internet un paquet de 40 octets (un simple accusé de réception TCP), en AES-CBC-256 avec HMAC-SHA-256 ?
2. Et en AES-GCM ? (Vecteur de 8 octets, sceau de 16, remplissage à un multiple de **4**.)
3. Un opérateur n'offre que 1 492 octets. Quel est le plus gros paquet que peut transporter le tunnel en AES-CBC ? Le réglage à 1 360 suffit-il ?
4. Un utilisateur **télécharge** très bien des fichiers à travers le tunnel, mais n'arrive pas à en **envoyer**. Quelle annonce manque-t-il de corriger ?

#### Correction

**1.** À chiffrer : 40 + 2 = 42, arrondi à 48 (multiple de 16). Total : 20 + 8 + 16 + 48 + 16 = **108** octets.

**2.** 40 + 2 = 42, arrondi à 44. Total : 20 + 8 + 8 + 44 + 16 = **96** octets.

**3.** 1 492 − 20 − 8 − 16 − 16 = 1 432, ramené au multiple de 16 inférieur : 1 424. Moins 2 : **1 422**. Le MSS maximal est donc 1 422 − 40 = 1 382 : 1 360 passe encore. Voilà à quoi sert une marge.

**4.** Les envois vont vers le serveur : c'est donc l'annonce **du serveur**, dans le `SYN, ACK`, qui n'a pas été corrigée. Ou bien un filtre jette l'ICMP du côté du poste, et non du serveur.

::: summary
- ESP ajoute une soixantaine d'octets : un `ping` de 84 en fait **156** sur Internet.
- Le plus gros paquet possible dans le tunnel : **1 438** octets en AES-CBC et SHA-256, **1 446** en AES-GCM.
- `ping -M do -s 1410` (Linux) et `ping -f -l 1410` (Windows) mesurent la limite.
- Sans rien connaître du chemin, dix `ping` suffisent, en coupant l'intervalle en deux à chaque fois.
- La découverte de la MTU repose sur un message ICMP. Le filtrer crée un **trou noir** : les petits paquets passent, les gros se figent.
- La parade : `ip tcp adjust-mss 1360` (Cisco), `tcp adjust-mss 1360` (Huawei), `tcp-mss-sender` et `tcp-mss-receiver` (FortiGate). Les **deux** annonces doivent être corrigées, `SYN` et `SYN, ACK`.
- La passerelle recopie le drapeau **DF** sur l'enveloppe ; sans lui, elle découpe.
- L'ICMP n'est pas un ennemi. Certains messages sont indispensables.
:::
