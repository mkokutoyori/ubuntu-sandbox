## La taille compte

Un lundi, Kermaric appelle. « Le site des commandes marche très bien. Mais le catalogue, impossible de l'ouvrir. La page reste blanche. » Vous vérifiez : le tunnel est monté, les `ping` passent, la page d'accueil s'affiche. Seuls les **gros** documents ne viennent pas.

Bienvenue dans la panne la plus sournoise d'IPsec. Elle ne parle ni de clé, ni d'algorithme. Elle parle de centimètres : le paquet est trop grand pour la porte.

### Une histoire d'enveloppes

Sur un lien Ethernet, un paquet IP fait au plus 1 500 octets. C'est la **MTU** (*Maximum Transmission Unit*). Or mettre une lettre dans une enveloppe, l'enveloppe dans un sac et le sac dans une boîte prend de la place. Combien ?

```console
root@ecoute:~# tcpdump -i eth0 -n -w taille.pcap esp &
[1] 108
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
10:42:01.719367 IP (tos 0x0, ttl 62, id 44983, offset 0, flags [DF], proto ESP (50), length 156)
    203.0.113.14 > 203.0.113.10: ESP(spi=0x0f4b2ed1,seq=0x4), length 136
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
-rw-r--r-- 1 root root 20000 Dec 28 10:44 /var/www/site/catalogue.txt
```

```powershell
PS C:\Users\User> curl.exe -s -m 5 -o NUL -w "%{http_code} %{size_download} octets\n" http://10.10.0.20/catalogue.txt
200 20000 octets
```

`200`, 20 000 octets. L'apprentissage s'est fait en une fraction de seconde, sans que personne ne s'en rende compte. Tout va bien dans le meilleur des mondes.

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

### Le remède : MSS

La bonne réponse est de ne pas jeter les messages `fragmentation-needed`. Mais le filtre fautif peut être chez un client, chez un opérateur, quelque part où vous n'avez pas la main. Il existe une parade, qui ne dépend de personne.

Quand deux machines ouvrent une connexion TCP, chacune annonce la taille du plus gros morceau qu'elle accepte : c'est le **MSS** (*Maximum Segment Size*), d'ordinaire 1 460, soit 1 500 moins deux en-têtes de 20. Votre passerelle voit passer cette annonce. Il lui suffit de la **corriger au vol** :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#interface GigabitEthernet0/1
R-KERMARIC(config-if)#ip tcp adjust-mss 1360
R-KERMARIC(config-if)#end
*Dec 28 10:45:26.820: %SYS-5-CONFIG_I: Configured from console by console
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
[1] 101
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
10:46:06.721089 IP 10.20.0.10.49156 > 10.10.0.20.80: Flags [S], seq 1118511977, win 65535, options [mss 1360,sackOK,TS val 11763800 ecr 0,nop,wscale 7], length 0
10:46:06.721089 IP 10.10.0.20.80 > 10.20.0.10.49156: Flags [S.], seq 1422573620, ack 1118511978, win 65535, options [mss 1460,sackOK,TS val 11763800 ecr 11763800,nop,wscale 7], length 0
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

Et sur un FortiGate, cela se règle politique par politique, avec `tcp-mss-sender` et `tcp-mss-receiver`.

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

Quand un paquet n'a **pas** le drapeau DF, la passerelle a le droit de le découper. Cela fonctionne, et c'est à éviter : deux paquets au lieu d'un, donc deux enveloppes et deux sceaux ; et si l'un des deux morceaux se perd, tout est à refaire. Beaucoup d'opérateurs et de pare-feu traitent d'ailleurs les fragments avec méfiance. Un réseau bien réglé n'en produit presque pas.

### Exercice : la calculette

*Sans terminal.*

1. Combien d'octets fait sur Internet un paquet de 40 octets (un simple accusé de réception TCP), en AES-CBC-256 avec HMAC-SHA-256 ?
2. Et en AES-GCM ? (Vecteur de 8 octets, sceau de 16, remplissage à un multiple de **4**.)
3. Un opérateur n'offre que 1 492 octets. Quel est le plus gros paquet que peut transporter le tunnel en AES-CBC ? Le réglage à 1 360 suffit-il ?

#### Correction

**1.** À chiffrer : 40 + 2 = 42, arrondi à 48 (multiple de 16). Total : 20 + 8 + 16 + 48 + 16 = **108** octets.

**2.** 40 + 2 = 42, arrondi à 44. Total : 20 + 8 + 8 + 44 + 16 = **96** octets.

**3.** 1 492 − 20 − 8 − 16 − 16 = 1 432, ramené au multiple de 16 inférieur : 1 424. Moins 2 : **1 422**. Le MSS maximal est donc 1 422 − 40 = 1 382 : 1 360 passe encore. Voilà à quoi sert une marge.

::: summary
- ESP ajoute une soixantaine d'octets : un `ping` de 84 en fait **156** sur Internet.
- Le plus gros paquet possible dans le tunnel : **1 438** octets en AES-CBC et SHA-256, **1 446** en AES-GCM.
- `ping -M do -s 1410` (Linux) et `ping -f -l 1410` (Windows) mesurent la limite.
- La découverte de la MTU repose sur un message ICMP. Le filtrer crée un **trou noir** : les petits paquets passent, les gros se figent.
- La parade : `ip tcp adjust-mss 1360` (Cisco), `tcp adjust-mss 1360` (Huawei), `tcp-mss-sender` et `tcp-mss-receiver` (FortiGate).
- L'ICMP n'est pas un ennemi. Certains messages sont indispensables.
:::
