# Partie 3 : Les nomades et les certificats {.part}

::: part-intro
Jusqu'ici, nos tunnels reliaient des **bâtiments**. Un moulin ne se déplace pas, il a une adresse fixe, et l'on connaît la personne qui tient l'autre bout. Dans cette partie, nous relions des **gens**. Yannick et Solène dorment à l'hôtel, changent de réseau tous les soirs, et se cachent sans le vouloir derrière une box que personne aux Moulins n'administre. Il va falloir faire passer IPsec par cette box, puis remplacer nos clés pré-partagées par quelque chose de plus sérieux : des certificats. À la fin de la partie, les deux commerciaux travailleront depuis la même chambre d'hôtel comme s'ils étaient à Tréval, et le casier public du premier chapitre pourra enfin fermer.
:::

## Traverser la box de l'hôtel

Yannick est à l'hôtel, un verre de cidre à la main. Il a lu les quinze premiers chapitres, il est convaincu, et il pose la question qui fâche : « Et moi, je me connecte quand ? »

La réponse semble facile. Son portable est sous Linux, vous savez configurer strongSwan, vous savez configurer le FortiGate. On copie, on colle, on change trois adresses. Sauf qu'entre Yannick et Tréval, il y a une petite boîte en plastique, posée sur le comptoir de la réception, entre les clés et les prospectus de l'écomusée. Et cette boîte **modifie les paquets**.

Or tout ce que nous avons construit depuis le début du livre n'a qu'un but : que personne ne puisse modifier un paquet en chemin.

Vous voyez le problème.

### Ce que fait la box

Commençons par regarder la bête travailler. La box de l'hôtel a une seule adresse publique, `203.0.113.6`, et derrière elle tout un hôtel. Pour s'en sortir, elle pratique la **traduction d'adresses**, le **NAT** : à chaque paquet qui sort, elle remplace l'adresse privée de l'expéditeur par la sienne, et elle note dans un carnet à qui elle devra rendre la réponse.

Le carnet est vide, personne n'est encore levé :

```ios
BOX-HOTEL>enable
BOX-HOTEL#show ip nat translations
Pro  Inside global          Inside local           Outside local          Outside global
No NAT translations.
```

Yannick envoie un `ping` au pare-feu de Tréval :

```console
root@nomade-lnx:~# ping -c 1 203.0.113.2
PING 203.0.113.2 (203.0.113.2) 56(84) bytes of data.
64 bytes from 203.0.113.2: icmp_seq=1 ttl=61 time=0.018 ms

--- 203.0.113.2 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.018/0.018/0.018/0.000 ms
```

```ios
BOX-HOTEL#show ip nat translations
Pro  Inside global          Inside local           Outside local          Outside global
icmp 203.0.113.6:1          192.168.1.21:1         203.0.113.2:1          203.0.113.2:1
```

Une ligne est apparue. Lisez-la de droite à gauche, comme la box : « quand une réponse arrive de `203.0.113.2` pour moi, `203.0.113.6`, avec le numéro que voici, elle est pour `192.168.1.21` ». C'est tout le secret du NAT : un carnet, et un **numéro** pour distinguer les clients entre eux.

::: question
Un numéro ? Quel numéro ? Une adresse suffit, non ?
:::

Non, justement. Imaginez que Yannick et Solène appellent Tréval en même temps. Vues de Tréval, les deux conversations viennent de la même adresse, celle de la box. Quand la réponse revient, il faut bien un indice pour savoir à qui la donner. En TCP et en UDP, cet indice est le **port** : la box en attribue un différent à chaque conversation. Pour un `ping`, c'est l'identifiant ICMP.

C'est exactement le métier du concierge de l'hôtel. Le courrier arrive à l'adresse de l'hôtel, et sur l'enveloppe il y a un numéro de chambre. Sans le numéro de chambre, le concierge reste avec la lettre à la main.

### Le jour où l'enveloppe n'a pas de numéro

Reprenons un paquet ESP, celui que vous avez fabriqué à la main au chapitre 5. Un en-tête IP, un SPI, un numéro de séquence, et du charabia scellé. Cherchez le port.

Il n'y en a pas. ESP n'est ni TCP ni UDP : c'est un protocole à part entière, le numéro 50, posé directement sur IP. Les ports existent bien, mais ils sont **dans** le paquet d'origine, donc chiffrés. La box ne peut ni les lire, ni les changer. Voici notre concierge avec une enveloppe sans numéro de chambre.

::: info
AH, le cousin que nous avons laissé de côté au chapitre 5, est encore plus malheureux : son sceau couvre l'en-tête IP, adresses comprises. Dès que la box change l'adresse de l'expéditeur, le sceau est faux et le paquet est jeté à l'arrivée. AH et le NAT sont incompatibles par construction, et il n'existe aucun remède. C'est l'une des raisons pour lesquelles plus personne ne l'utilise.
:::

Je pourrais vous demander de me croire. Mais ce n'est pas le genre de la maison : montons un tunnel qui **ignore** le problème, et regardons-le échouer.

### Un tunnel d'essai

Côté Tréval, nous avons besoin d'une nouveauté. Toutes nos phases 1 avaient un `remote-gw`, l'adresse du correspondant. Yannick n'en a pas : ce soir l'hôtel, demain un autre. Le FortiGate propose pour cela un type de tunnel **dynamique** (`set type dynamic`), que l'on appelle aussi *dial-up*, en souvenir de l'époque où les nomades se connectaient par le téléphone. Il ne compose jamais le numéro de personne : il attend qu'on l'appelle.

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-ESSAI"
new entry 'VPN-ESSAI' added
FGT-TREVAL (VPN-ESSAI) # set type dynamic
FGT-TREVAL (VPN-ESSAI) # set interface "wan1"
FGT-TREVAL (VPN-ESSAI) # set ike-version 2
FGT-TREVAL (VPN-ESSAI) # set peertype any
FGT-TREVAL (VPN-ESSAI) # set net-device disable
FGT-TREVAL (VPN-ESSAI) # set proposal aes256-sha256
FGT-TREVAL (VPN-ESSAI) # set dhgrp 14
FGT-TREVAL (VPN-ESSAI) # set nattraversal disable
FGT-TREVAL (VPN-ESSAI) # set mode-cfg enable
FGT-TREVAL (VPN-ESSAI) # set ipv4-start-ip 10.99.0.10
FGT-TREVAL (VPN-ESSAI) # set ipv4-end-ip 10.99.0.50
FGT-TREVAL (VPN-ESSAI) # set ipv4-netmask 255.255.255.0
FGT-TREVAL (VPN-ESSAI) # set psksecret "Biscotte-Molle-1111"
FGT-TREVAL (VPN-ESSAI) # next
FGT-TREVAL (phase1-interface) # end
```

Trois choses méritent un arrêt :

- `mode-cfg enable`, avec une plage `ipv4-start-ip` – `ipv4-end-ip` : le FortiGate va **prêter une adresse** à chaque nomade. Son adresse d'hôtel, `192.168.1.21`, est la même que celle d'un million d'autres personnes dans le monde ; impossible de s'en servir chez nous. Il en recevra donc une de chez nous, prise dans `10.99.0.0/24` ;
- `net-device disable` : une seule interface de tunnel pour tous les nomades, au lieu d'une par personne ;
- `nattraversal disable` : c'est notre sabotage volontaire. Par défaut, cette option est activée ; nous l'éteignons pour voir à quoi elle sert.

La phase 2 et deux politiques, une par sens :

```fortios
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # edit "VPN-ESSAI-P2"
new entry 'VPN-ESSAI-P2' added
FGT-TREVAL (VPN-ESSAI-P2) # set phase1name "VPN-ESSAI"
FGT-TREVAL (VPN-ESSAI-P2) # set proposal aes256-sha256
FGT-TREVAL (VPN-ESSAI-P2) # set pfs disable
FGT-TREVAL (VPN-ESSAI-P2) # next
FGT-TREVAL (phase2-interface) # end
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 30
new entry '30' added
FGT-TREVAL (30) # set name "Essai-vers-Treval"
FGT-TREVAL (30) # set srcintf "VPN-ESSAI"
FGT-TREVAL (30) # set dstintf "port1"
FGT-TREVAL (30) # set srcaddr "all"
FGT-TREVAL (30) # set dstaddr "NET-TREVAL"
FGT-TREVAL (30) # set action accept
FGT-TREVAL (30) # set schedule "always"
FGT-TREVAL (30) # set service "ALL"
FGT-TREVAL (30) # next
FGT-TREVAL (policy) # edit 31
new entry '31' added
FGT-TREVAL (31) # set name "Treval-vers-Essai"
FGT-TREVAL (31) # set srcintf "port1"
FGT-TREVAL (31) # set dstintf "VPN-ESSAI"
FGT-TREVAL (31) # set srcaddr "NET-TREVAL"
FGT-TREVAL (31) # set dstaddr "all"
FGT-TREVAL (31) # set action accept
FGT-TREVAL (31) # set schedule "always"
FGT-TREVAL (31) # set service "ALL"
FGT-TREVAL (31) # next
FGT-TREVAL (policy) # end
```

Vous remarquerez qu'il n'y a pas de `src-subnet` : quand le correspondant est dynamique, on laisse le sélecteur ouvert, et l'adresse prêtée s'y inscrira d'elle-même. Pas de route non plus ! Le FortiGate en ajoutera une à chaque arrivée, et la retirera à chaque départ.

Du côté de Yannick, une vieille connaissance :

```console
root@nomade-lnx:~# apt install -y strongswan
Reading package lists... Done
Building dependency tree... Done
Reading state information... Done
The following NEW packages will be installed:
  strongswan
0 upgraded, 1 newly installed, 0 to remove and 76 not upgraded.
Selecting previously unselected package strongswan.
Preparing to unpack .../strongswan_5.9.5-2ubuntu2.8_amd64.deb ...
Unpacking strongswan (5.9.5-2ubuntu2.8) ...
Setting up strongswan (5.9.5-2ubuntu2.8) ...
```

```console
root@nomade-lnx:~# cat > /etc/ipsec.conf <<'EOF'
conn moulins
    keyexchange=ikev2
    left=%defaultroute
    leftsourceip=%config
    right=203.0.113.2
    rightsubnet=10.10.0.0/24
    authby=secret
    ike=aes256-sha256-modp2048!
    esp=aes256-sha256!
    auto=add
EOF
root@nomade-lnx:~# echo '203.0.113.2 : PSK "Biscotte-Molle-1111"' >> /etc/ipsec.secrets
root@nomade-lnx:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
```

Le fichier ressemble à celui de Brézac, à deux lignes près. `left=%defaultroute` signifie « mon adresse, quelle qu'elle soit ce soir » ; `leftsourceip=%config` signifie « et je demande qu'on m'en prête une ».

### Tout va bien, donc rien ne marche

`ECOUTE` tend l'oreille, comme toujours sur le trajet entre l'hôtel et le siège.

```console
root@ecoute:~# tcpdump -i eth0 -n -w sans-natt.pcap host 203.0.113.6 &
[1] 61
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
root@nomade-lnx:~# ipsec up moulins
initiating IKE_SA moulins[1] to 203.0.113.2
selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048
authentication of '192.168.1.21' (myself) with pre-shared key
establishing CHILD_SA moulins{1}
authentication of '203.0.113.2' with pre-shared key successful
IKE_SA moulins[1] established between 192.168.1.21[192.168.1.21]...203.0.113.2[203.0.113.2]
scheduling reauthentication in 10078s
maximum IKE_SA lifetime 10618s
installing new virtual IP 10.99.0.10
selected proposal: ESP:AES_CBC_256/HMAC_SHA2_256_128/NO_EXT_SEQ
CHILD_SA moulins{1} established with SPIs 9614e3e8_i 6360f483_o and TS 10.99.0.10/32 === 10.10.0.0/24
connection 'moulins' established successfully
```

*Established successfully* ! L'adresse `10.99.0.10` est prêtée, la CHILD_SA est installée. Yannick lève son verre, ouvre l'application de commandes…

```console
root@nomade-lnx:~# ping -c 3 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
3 packets transmitted, 0 received, 100% packet loss, time 2000ms
```

… et repose son verre.

::: question
Le tunnel est monté, et rien ne passe. On a déjà vu cela dix fois. C'est la route ? La politique ?
:::

C'est le réflexe que je vous ai donné, et il est bon. Mais cette fois, regardez d'abord le fil :

```console
root@ecoute:~# kill %1
root@ecoute:~# 10 packets captured
10 packets received by filter
0 packets dropped by kernel
tcpdump -n -r sans-natt.pcap
reading from file sans-natt.pcap, link-type EN10MB (Ethernet), snapshot length 262144
13:19:18.594200 IP 203.0.113.6.500 > 203.0.113.2.500: isakmp: parent_sa ikev2_init[I]
13:19:18.594216 IP 203.0.113.2.500 > 203.0.113.6.500: isakmp: parent_sa ikev2_init[R]
13:19:18.594238 IP 203.0.113.6.500 > 203.0.113.2.500: isakmp: child_sa  ikev2_auth[I]
13:19:18.594247 IP 203.0.113.2.500 > 203.0.113.6.500: isakmp: child_sa  ikev2_auth[R]
13:19:38.594271 IP 203.0.113.6 > 203.0.113.2: ESP(spi=0x6360f483,seq=0x1), length 136
13:19:38.594280 IP 203.0.113.2 > 203.0.113.6: ESP(spi=0x9614e3e8,seq=0x1), length 136
13:19:39.594289 IP 203.0.113.6 > 203.0.113.2: ESP(spi=0x6360f483,seq=0x2), length 136
13:19:39.594298 IP 203.0.113.2 > 203.0.113.6: ESP(spi=0x9614e3e8,seq=0x2), length 136
13:19:40.594307 IP 203.0.113.6 > 203.0.113.2: ESP(spi=0x6360f483,seq=0x3), length 136
13:19:40.594316 IP 203.0.113.2 > 203.0.113.6: ESP(spi=0x9614e3e8,seq=0x3), length 136
[1]+  Done                    tcpdump -i eth0 -n -w sans-natt.pcap host 203.0.113.6
```

Tout est là. Les quatre messages d'IKEv2 sont passés : IKE voyage dans UDP, il a des ports, la box sait faire. Ensuite viennent les paquets `ESP`, et ils vont **dans les deux sens**. Tréval a donc reçu la question, l'a déchiffrée, et a envoyé la réponse à `203.0.113.6`. La réponse est arrivée à l'hôtel… et n'est jamais montée dans la chambre.

Vu du portable de Yannick, cela donne :

```console
root@nomade-lnx:~# ipsec statusall | grep bytes_i
  moulins{1}:  AES_CBC_256/HMAC_SHA2_256_128, 0 bytes_i, 252 bytes_o (3 pkts, 40s ago), rekeying in 44 minutes
```

`0 bytes_i`, `252 bytes_o` : trois paquets sortis, aucun rentré. Et dans le carnet de la box :

```ios
BOX-HOTEL#show ip nat translations
Pro  Inside global          Inside local           Outside local          Outside global
udp  203.0.113.6:500        192.168.1.21:500       203.0.113.2:500        203.0.113.2:500
50   203.0.113.6:1024       192.168.1.21:0         203.0.113.2:0          203.0.113.2:0
```

La dernière ligne est touchante. La box a vu passer un protocole `50`, elle l'a noté de son mieux, avec un port inventé. Mais la réponse, elle, ne porte aucun port, donc rien qui corresponde à ce qu'elle a écrit. Elle la jette.

::: info
Certaines box ont un bricolage pour ce cas, le *VPN passthrough* : elles laissent passer l'ESP de **un** client, en supposant que toutes les réponses sont pour lui. Cela marche jusqu'à ce qu'une deuxième personne de l'hôtel ouvre son VPN. Deux commerciaux dans le même hôtel, vous m'avez compris. Ne comptez jamais dessus.
:::

### L'idée : glisser ESP dans une enveloppe UDP

La solution tient en une phrase, et elle est d'une simplicité désarmante : puisque la box a besoin d'un port, **donnons-lui un port**. On prend le paquet ESP, on le met dans un paquet UDP, et on envoie le tout. La box voit de l'UDP, elle connaît, elle traduit, elle note. À l'arrivée, on ouvre l'enveloppe UDP et on retrouve l'ESP intact.

<figure><img src="figures/nat-t.svg" alt="Avec NAT-T, l'ESP voyage dans un paquet UDP, sur le port 4500 : la box a enfin un numéro à noter"/><figcaption>Avec NAT-T, l'ESP voyage dans un paquet UDP, sur le port 4500 : la box a enfin un numéro à noter</figcaption></figure>

Cela s'appelle **NAT-T**, pour *NAT Traversal*, la traversée du NAT. La RFC 3948 décrit l'enveloppe ; le port choisi est le **4500**. Retenez-le : UDP **500** pour commencer à négocier, UDP **4500** dès que l'on a découvert un NAT sur le chemin.

::: question
Dès que l'on a *découvert* ? Mais comment fait-on ? La box ne se présente pas, elle change l'adresse en silence.
:::

Belle question, et la réponse est une des plus jolies ruses d'IKE. Au premier message, chaque côté écrit **à l'intérieur** une empreinte de ce qu'il croit être l'adresse et le port de l'expéditeur, et une autre pour le destinataire. À la réception, l'autre côté calcule les mêmes empreintes, mais avec les adresses qu'il lit **à l'extérieur**, sur l'enveloppe.

- Les empreintes sont égales ? Personne n'a touché au paquet. On reste sur le port 500, et ESP voyage tout nu.
- Elles diffèrent ? Quelqu'un, en chemin, a changé l'adresse. Il y a un NAT, et l'on sait même de quel côté il se trouve.

C'étaient les deux `pay20` du chapitre 7, et les deux `nat_detection` du chapitre 8. Je vous avais promis qu'ils auraient leur heure de gloire.

### On recommence, avec la bonne enveloppe

Yannick raccroche, et Tréval retrouve la raison :

```console
root@nomade-lnx:~# ipsec down moulins
deleting IKE_SA moulins[1] between 192.168.1.21[192.168.1.21]...203.0.113.2[203.0.113.2]
sending DELETE for IKE_SA moulins[1]
IKE_SA deleted
IKE_SA [1] closed successfully
```

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-ESSAI"
FGT-TREVAL (VPN-ESSAI) # set nattraversal enable
FGT-TREVAL (VPN-ESSAI) # next
FGT-TREVAL (phase1-interface) # end
```

```console
root@ecoute:~# tcpdump -i eth0 -n -w avec-natt.pcap host 203.0.113.6 &
[1] 62
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
root@nomade-lnx:~# ipsec up moulins
initiating IKE_SA moulins[2] to 203.0.113.2
selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048
authentication of '192.168.1.21' (myself) with pre-shared key
establishing CHILD_SA moulins{2}
authentication of '203.0.113.2' with pre-shared key successful
IKE_SA moulins[2] established between 192.168.1.21[192.168.1.21]...203.0.113.2[203.0.113.2]
scheduling reauthentication in 10233s
maximum IKE_SA lifetime 10773s
installing new virtual IP 10.99.0.10
selected proposal: ESP:AES_CBC_256/HMAC_SHA2_256_128/NO_EXT_SEQ
CHILD_SA moulins{2} established with SPIs 680f8605_i f7d76179_o and TS 10.99.0.10/32 === 10.10.0.0/24
connection 'moulins' established successfully
root@nomade-lnx:~# ping -c 3 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=63 time=0.022 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=63 time=0.022 ms
64 bytes from 10.10.0.20: icmp_seq=3 ttl=63 time=0.022 ms

--- 10.10.0.20 ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.022/0.022/0.022/0.000 ms
```

Trois réponses sur trois. Buvez, Yannick. Et comparons les deux captures :

```console
root@ecoute:~# kill %1
root@ecoute:~# 11 packets captured
11 packets received by filter
0 packets dropped by kernel
tcpdump -n -r avec-natt.pcap
reading from file avec-natt.pcap, link-type EN10MB (Ethernet), snapshot length 262144
13:22:01.094391 IP 203.0.113.6.500 > 203.0.113.2.500: isakmp: parent_sa ikev2_init[I]
13:22:01.094406 IP 203.0.113.2.500 > 203.0.113.6.500: isakmp: parent_sa ikev2_init[R]
13:22:01.094429 IP 203.0.113.6.4500 > 203.0.113.2.4500: NONESP-encap: isakmp: child_sa  ikev2_auth[I]
13:22:01.094438 IP 203.0.113.2.4500 > 203.0.113.6.4500: NONESP-encap: isakmp: child_sa  ikev2_auth[R]
13:22:01.094453 IP 203.0.113.6.4500 > 203.0.113.2.4500: UDP-encap: ESP(spi=0xf7d76179,seq=0x1), length 136
13:22:01.094463 IP 203.0.113.2.4500 > 203.0.113.6.4500: UDP-encap: ESP(spi=0x680f8605,seq=0x1), length 136
13:22:02.094475 IP 203.0.113.6.4500 > 203.0.113.2.4500: UDP-encap: ESP(spi=0xf7d76179,seq=0x2), length 136
13:22:02.094484 IP 203.0.113.2.4500 > 203.0.113.6.4500: UDP-encap: ESP(spi=0x680f8605,seq=0x2), length 136
13:22:03.094496 IP 203.0.113.6.4500 > 203.0.113.2.4500: UDP-encap: ESP(spi=0xf7d76179,seq=0x3), length 136
13:22:03.094506 IP 203.0.113.2.4500 > 203.0.113.6.4500: UDP-encap: ESP(spi=0x680f8605,seq=0x3), length 136
13:22:23.094537 IP 203.0.113.6.4500 > 203.0.113.2.4500: isakmp-nat-keep-alive
[1]+  Done                    tcpdump -i eth0 -n -w avec-natt.pcap host 203.0.113.6
```

Les deux premiers messages sont toujours sur le port 500 : au moment de les écrire, personne ne sait encore qu'il y a un NAT. Puis, au troisième, **les deux côtés déménagent ensemble** vers le port 4500, et n'en bougeront plus.

Sur ce port 4500 cohabitent désormais deux sortes de paquets, et `tcpdump` les distingue :

- `NONESP-encap: isakmp` : un message IKE. Il commence par quatre octets à zéro, le **marqueur non-ESP** (*non-ESP marker*) ;
- `UDP-encap: ESP(…)` : un paquet ESP. Il commence par son SPI, et un SPI ne vaut jamais zéro.

Quatre octets, et l'on sait à qui l'on parle. Du beau travail d'ingénieur. Quant à la dernière ligne, `isakmp-nat-keep-alive`, gardez-la dans un coin de votre tête, nous y venons.

Les fameuses empreintes, dans les deux messages du port 500 :

```console
root@ecoute:~# tcpdump -n -v -r avec-natt.pcap udp port 500 | grep -E 'isakmp|nat_detection'
reading from file avec-natt.pcap, link-type EN10MB (Ethernet), snapshot length 262144
    203.0.113.6.500 > 203.0.113.2.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[I]:
        (p: #1 protoid=isakmp transform=4 len=44
    (n: prot_id=#0 type=16388(nat_detection_source_ip))
    (n: prot_id=#0 type=16389(nat_detection_destination_ip))
    203.0.113.2.500 > 203.0.113.6.500: isakmp 2.0 msgid 00000000: parent_sa ikev2_init[R]:
        (p: #1 protoid=isakmp transform=4 len=44
    (n: prot_id=#0 type=16388(nat_detection_source_ip))
    (n: prot_id=#0 type=16389(nat_detection_destination_ip))
```

Et le carnet de la box, qui a retrouvé le sourire :

```ios
BOX-HOTEL#show ip nat translations
Pro  Inside global          Inside local           Outside local          Outside global
udp  203.0.113.6:500        192.168.1.21:500       203.0.113.2:500        203.0.113.2:500
50   203.0.113.6:1024       192.168.1.21:0         203.0.113.2:0          203.0.113.2:0
udp  203.0.113.6:4500       192.168.1.21:4500      203.0.113.2:4500       203.0.113.2:4500
```

`203.0.113.6:4500` d'un côté, `192.168.1.21:4500` de l'autre. La box ne sait pas qu'elle transporte un tunnel. Elle croit porter de l'UDP ordinaire, et c'est très bien ainsi.

À Tréval, la passerelle sait parfaitement où elle en est :

```fortios
FGT-TREVAL # diagnose vpn ike gateway list name VPN-ESSAI
vd: root/0
name: VPN-ESSAI_0
version: 2
interface: wan1 8
addr: 203.0.113.2:4500 -> 203.0.113.6:4500
created: 102s ago
assigned IPv4 address: 10.99.0.10/255.255.255.0
IKE SA: created 1/1
IPsec SA: created 1/1
```

Trois informations dans cet écran. Le nom, `VPN-ESSAI_0` : le tunnel dynamique donne naissance à une copie numérotée par client. L'adresse `203.0.113.6:4500` : c'est la box que Tréval voit, avec son port. Et l'adresse prêtée, `10.99.0.10`.

### Combien coûte l'enveloppe ?

Un en-tête UDP fait **8 octets**. Vérifions, vous connaissez la chanson :

```console
root@ecoute:~# tcpdump -n -v -r avec-natt.pcap | grep 'length 164' | head -n 1
reading from file avec-natt.pcap, link-type EN10MB (Ethernet), snapshot length 262144
13:22:01.094453 IP (tos 0x0, ttl 62, id 8463, offset 0, flags [DF], proto UDP (17), length 164)
```

**164** octets, là où le même `ping` en faisait 156 au chapitre 14. Huit de plus, au compte juste.

Ce n'est pas grand-chose, mais souvenez-vous du calcul du plus gros paquet possible : la place disponible diminue d'autant. Pour un nomade, on tombe à **1 422** octets en AES-CBC avec SHA-256, parce que le chiffrement travaille par blocs de 16. Notre `adjust-mss 1360` du chapitre 14, avec sa marge « pour les surprises », prenait déjà cette surprise-là en compte.

### Le silence, ennemi du nomade

Maintenant que tout marche, faisons quelque chose de très banal : rien. Yannick va dîner. Son portable reste ouvert, le tunnel aussi, et plus un paquet ne circule.

::: question
Et alors ? Une SA vit une heure. Il n'est parti que vingt minutes.
:::

La SA, oui. Mais elle n'est pas seule sur le chemin. Rappelez-vous le **carnet** de la box : pour ne pas le remplir à l'infini, elle efface les lignes qui ne servent plus. En TCP, elle attend la fin de la conversation. En UDP, il n'y a ni début ni fin ; elle efface donc au bout d'un certain temps de silence. Cinq minutes chez Cisco par défaut, souvent beaucoup moins sur les box de grande série : trente secondes, une minute.

Mettons celle de l'hôtel à une minute :

```ios
BOX-HOTEL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
BOX-HOTEL(config)#ip nat translation udp-timeout 60
BOX-HOTEL(config)#end
*Dec 28 13:24:03.094: %SYS-5-CONFIG_I: Configured from console by console
```

Et, pour les besoins de la démonstration, empêchons strongSwan de se défendre. Il a un réglage pour cela, que nous découvrons en le désactivant :

```console
root@nomade-lnx:~# grep 'keep_alive =' /etc/strongswan.d/charon.conf
    # keep_alive = 20s
root@nomade-lnx:~# sed -i 's/# keep_alive = 20s/keep_alive = 0/' /etc/strongswan.d/charon.conf
root@nomade-lnx:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
root@nomade-lnx:~# ipsec up moulins
initiating IKE_SA moulins[1] to 203.0.113.2
selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048
authentication of '192.168.1.21' (myself) with pre-shared key
establishing CHILD_SA moulins{1}
authentication of '203.0.113.2' with pre-shared key successful
IKE_SA moulins[1] established between 192.168.1.21[192.168.1.21]...203.0.113.2[203.0.113.2]
scheduling reauthentication in 9936s
maximum IKE_SA lifetime 10476s
installing new virtual IP 10.99.0.10
selected proposal: ESP:AES_CBC_256/HMAC_SHA2_256_128/NO_EXT_SEQ
CHILD_SA moulins{1} established with SPIs 7d8cb5a1_i 61d1bd61_o and TS 10.99.0.10/32 === 10.10.0.0/24
connection 'moulins' established successfully
```

Le support de Tréval a besoin de joindre le portable de Yannick, pour y installer une mise à jour. Tout de suite après la connexion, aucun problème :

```console
root@srv-erp:~# ping -c 2 10.99.0.10
PING 10.99.0.10 (10.99.0.10) 56(84) bytes of data.
64 bytes from 10.99.0.10: icmp_seq=1 ttl=63 time=0.022 ms
64 bytes from 10.99.0.10: icmp_seq=2 ttl=63 time=0.022 ms

--- 10.99.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.022/0.022/0.022/0.000 ms
```

Attendez une minute et demie, le temps du plat de résistance, et recommencez :

```console
root@srv-erp:~# ping -c 2 10.99.0.10
PING 10.99.0.10 (10.99.0.10) 56(84) bytes of data.

--- 10.99.0.10 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

```ios
BOX-HOTEL#show ip nat translations
Pro  Inside global          Inside local           Outside local          Outside global
No NAT translations.
```

Le carnet est vide. Un paquet arrive de Tréval pour `203.0.113.6`, port 4500, et la box ne se souvient plus de personne. Les deux extrémités du tunnel sont en parfaite santé, elles ont les bonnes clés, et elles ne peuvent plus se parler : c'est encore un trou noir, le troisième du livre, et cette fois le coupable est au milieu.

::: info
Remarquez l'asymétrie. Si c'est **Yannick** qui parle le premier, tout repart : son paquet sort, la box ouvre une nouvelle ligne, et la réponse la suit. C'est le trafic venant du siège qui est perdu. D'où ce symptôme célèbre au support : « Je n'arrive jamais à prendre la main sur son poste, sauf quand il est en train de s'en servir. »
:::

### Un octet pour dire « je suis là »

Le remède est d'une modestie admirable. Quand il se sait derrière un NAT, et qu'il n'a rien envoyé depuis un moment, le client envoie **un octet**. Un seul, toujours le même, `0xFF`, qui ne veut rien dire et n'attend aucune réponse. Tréval le jette sans même le regarder. Mais il est passé par la box, et la box a remis son compteur à zéro.

C'est le **maintien en vie du NAT** (*NAT keepalive*). strongSwan le fait toutes les 20 secondes, la valeur suggérée par la RFC 3948. Rendons-lui son réglage :

```console
root@nomade-lnx:~# sed -i 's/keep_alive = 0/keep_alive = 20s/' /etc/strongswan.d/charon.conf
root@nomade-lnx:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
root@nomade-lnx:~# ipsec up moulins
initiating IKE_SA moulins[1] to 203.0.113.2
selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048
authentication of '192.168.1.21' (myself) with pre-shared key
establishing CHILD_SA moulins{1}
authentication of '203.0.113.2' with pre-shared key successful
IKE_SA moulins[1] established between 192.168.1.21[192.168.1.21]...203.0.113.2[203.0.113.2]
scheduling reauthentication in 9771s
maximum IKE_SA lifetime 10311s
installing new virtual IP 10.99.0.10
selected proposal: ESP:AES_CBC_256/HMAC_SHA2_256_128/NO_EXT_SEQ
CHILD_SA moulins{1} established with SPIs e43e4318_i 79110d44_o and TS 10.99.0.10/32 === 10.10.0.0/24
connection 'moulins' established successfully
```

```console
root@ecoute:~# tcpdump -i eth0 -n -w vivant.pcap host 203.0.113.6 &
[1] 63
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

Une minute et demie de silence, de nouveau, puis le support essaie :

```console
root@srv-erp:~# ping -c 2 10.99.0.10
PING 10.99.0.10 (10.99.0.10) 56(84) bytes of data.
64 bytes from 10.99.0.10: icmp_seq=1 ttl=63 time=0.022 ms
64 bytes from 10.99.0.10: icmp_seq=2 ttl=63 time=0.022 ms

--- 10.99.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.022/0.022/0.022/0.000 ms
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 9 packets captured
9 packets received by filter
0 packets dropped by kernel
tcpdump -n -r vivant.pcap | head -n 4
reading from file vivant.pcap, link-type EN10MB (Ethernet), snapshot length 262144
13:27:35.594918 IP 203.0.113.6.4500 > 203.0.113.2.4500: isakmp-nat-keep-alive
13:27:55.594924 IP 203.0.113.6.4500 > 203.0.113.2.4500: isakmp-nat-keep-alive
13:28:15.594927 IP 203.0.113.6.4500 > 203.0.113.2.4500: isakmp-nat-keep-alive
13:28:35.594952 IP 203.0.113.6.4500 > 203.0.113.2.4500: isakmp-nat-keep-alive
[1]+  Done                    tcpdump -i eth0 -n -w vivant.pcap host 203.0.113.6
```

Toutes les vingt secondes, un petit paquet à sens unique. Vous entendez presque la box : « Ah oui, lui, il est encore là. » Le journal du portable tient le même décompte :

```console
root@nomade-lnx:~# grep 'keep alive' /var/log/syslog | tail -n 3
Dec 28 13:28:35 nomade-lnx charon: 03[IKE] sending keep alive to 203.0.113.2[4500]
Dec 28 13:29:06 nomade-lnx charon: 04[IKE] sending keep alive to 203.0.113.2[4500]
Dec 28 13:29:26 nomade-lnx charon: 05[IKE] sending keep alive to 203.0.113.2[4500]
```

::: warning
Ne confondez pas ce *keepalive* avec le **DPD** du chapitre 10. Le DPD demande « es-tu vivant ? » au **correspondant**, il est chiffré, et il attend une réponse. Le keepalive de NAT s'adresse en réalité à la **box**, il tient dans un octet en clair, et personne n'y répond. L'un surveille le tunnel, l'autre entretient le chemin. Un nomade a besoin des deux.
:::

### Ce qu'il faut demander au monde extérieur

Résumons ce qu'un nomade exige du réseau qui l'héberge :

| À laisser sortir | Pour |
|---|---|
| UDP **500** | ouvrir la négociation |
| UDP **4500** | tout le reste, dès qu'un NAT est détecté |
| Protocole **50** (ESP) | utile entre sites sans NAT ; inutile pour un nomade |

Deux ports UDP. C'est peu, et c'est parfois trop : certains réseaux d'invités n'autorisent que le Web, TCP 80 et 443. IPsec n'y passera pas, et aucun réglage de votre part n'y changera rien. On peut demander gentiment, changer de réseau, partager la connexion du téléphone, ou prévoir un VPN de secours qui se déguise en site Web. Mais il faut l'avoir prévu *avant* le lundi matin.

### Exercez-vous

L'hôtel a engagé un prestataire « spécialisé en sécurité ». Il est passé dans la nuit. Tapez sa contribution sur la box, sans la commenter :

```ios
BOX-HOTEL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
BOX-HOTEL(config)#ip access-list extended HOTEL
BOX-HOTEL(config-ext-nacl)#deny udp any any eq 4500
BOX-HOTEL(config-ext-nacl)#permit ip any any
BOX-HOTEL(config-ext-nacl)#exit
BOX-HOTEL(config)#interface GigabitEthernet0/1
BOX-HOTEL(config-if)#ip access-group HOTEL in
BOX-HOTEL(config-if)#end
*Dec 28 13:29:46.595: %SYS-5-CONFIG_I: Configured from console by console
```

Au réveil :

```console
root@nomade-lnx:~# ipsec down moulins
deleting IKE_SA moulins[1] between 192.168.1.21[192.168.1.21]...203.0.113.2[203.0.113.2]
sending DELETE for IKE_SA moulins[1]
IKE_SA deleted
IKE_SA [1] closed successfully
root@nomade-lnx:~# ipsec up moulins
initiating IKE_SA moulins[2] to 203.0.113.2
selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048
authentication of '192.168.1.21' (myself) with pre-shared key
establishing CHILD_SA moulins{2}
retransmit 1 of request with message ID 1
retransmit 2 of request with message ID 1
retransmit 3 of request with message ID 1
retransmit 4 of request with message ID 1
retransmit 5 of request with message ID 1
giving up after 5 retransmits
establishing IKE_SA failed, peer not responding
establishing connection 'moulins' failed
```

### Exercice : l'hôtel a fait des travaux

1. Avant de regarder quoi que ce soit : relisez le message d'erreur. Jusqu'où la négociation est-elle allée ? Quel port utilise-t-elle à ce moment-là ?
2. Prouvez-le avec `ECOUTE`, sans toucher à la box.
3. Un collègue propose : « Rouvrons le protocole ESP sur la box, c'est sûrement ça. » Que lui répondez-vous ?
4. Trouvez la ligne coupable, réparez, vérifiez.
5. Question subsidiaire : si l'hôtel avait bloqué UDP 500 et laissé 4500, qu'aurait dit strongSwan ?

#### Correction

**1.** « `retransmit … of request with message ID 1` ». Le message numéro **0**, `IKE_SA_INIT`, a donc reçu sa réponse. C'est le numéro **1**, `IKE_AUTH`, qui reste sans écho. Or c'est précisément à ce moment que l'on passe du port 500 au port 4500. Le diagnostic est presque fait, et nous n'avons encore rien tapé.

**2.** L'oreille, puis un essai, avec un `ping` pour vérifier que le chemin existe :

```console
root@ecoute:~# tcpdump -i eth0 -n -w hotel.pcap host 203.0.113.6 &
[1] 67
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
root@nomade-lnx:~# ping -c 1 203.0.113.2
PING 203.0.113.2 (203.0.113.2) 56(84) bytes of data.
64 bytes from 203.0.113.2: icmp_seq=1 ttl=61 time=0.011 ms

--- 203.0.113.2 ping statistics ---
1 packets transmitted, 1 received, 0% packet loss, time 0ms
rtt min/avg/max/mdev = 0.011/0.011/0.011/0.000 ms
root@nomade-lnx:~# ipsec up moulins | tail -n 3
giving up after 5 retransmits
establishing IKE_SA failed, peer not responding
establishing connection 'moulins' failed
```

```console
root@ecoute:~# kill %1
root@ecoute:~# 4 packets captured
4 packets received by filter
0 packets dropped by kernel
tcpdump -n -r hotel.pcap
reading from file hotel.pcap, link-type EN10MB (Ethernet), snapshot length 262144
13:30:46.595135 IP 203.0.113.6 > 203.0.113.2: ICMP echo request, id 4, seq 1, length 64
13:30:46.595139 IP 203.0.113.2 > 203.0.113.6: ICMP echo reply, id 4, seq 1, length 64
13:30:46.595161 IP 203.0.113.6.500 > 203.0.113.2.500: isakmp: parent_sa ikev2_init[I]
13:30:46.595176 IP 203.0.113.2.500 > 203.0.113.6.500: isakmp: parent_sa ikev2_init[R]
[1]+  Done                    tcpdump -i eth0 -n -w hotel.pcap host 203.0.113.6
```

Un `ping` qui passe, deux messages sur le port 500, et ensuite **rien** : les paquets du port 4500 n'ont jamais quitté l'hôtel. S'ils étaient sortis et restés sans réponse, nous les verrions ici. Le coupable est donc entre la chambre et `ECOUTE`.

**3.** Qu'il n'y a pas d'ESP nu dans cette histoire. Derrière un NAT, ESP voyage dans UDP 4500. Ouvrir le protocole 50 ne changerait rien : aucun paquet de ce genre n'est émis.

**4.** Le compteur accuse :

```ios
BOX-HOTEL#show access-lists HOTEL
Extended IP access list HOTEL
    10 deny udp any any eq 4500 (14 matches)
    20 permit ip any any (3 matches)
```

On retire la liste. Et tant qu'à faire, on rend à la box son délai d'origine :

```ios
BOX-HOTEL#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
BOX-HOTEL(config)#interface GigabitEthernet0/1
BOX-HOTEL(config-if)#no ip access-group HOTEL in
BOX-HOTEL(config-if)#exit
BOX-HOTEL(config)#no ip access-list extended HOTEL
BOX-HOTEL(config)#no ip nat translation udp-timeout
BOX-HOTEL(config)#end
*Dec 28 13:31:46.595: %SYS-5-CONFIG_I: Configured from console by console
BOX-HOTEL#write memory
Building configuration...
[OK]
```

```console
root@nomade-lnx:~# ipsec up moulins | tail -n 1
connection 'moulins' established successfully
root@nomade-lnx:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=63 time=0.022 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=63 time=0.022 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.022/0.022/0.022/0.000 ms
```

**5.** Il aurait répété le message numéro **0** : `retransmit 1 of request with message ID 0`, puis il aurait abandonné. Même famille de panne, un message plus tôt. Un seul chiffre dans une ligne de journal, et vous savez quel port réclamer à la réception.

### Une clé dans toutes les poches

Le tunnel d'essai marche. Pourquoi ne pas le garder ?

Parce que sa clé est **partagée**. Avec deux moulins, une clé pré-partagée est un secret entre deux passerelles, dans deux locaux fermés à clé. Avec des nomades, `Biscotte-Molle-1111` serait dans la configuration du portable de Yannick, dans celle de Solène, et bientôt dans celle de toute l'équipe commerciale. Et le jour où l'un de ces portables est oublié dans un train ?

- Il faut changer la clé, donc reconfigurer **tout le monde**, le même jour.
- En attendant, celui qui a ramassé le portable peut entrer. Pire : comme tout le monde a la même clé, il peut se faire passer pour **Tréval** auprès des autres.
- Et dans les journaux, tout le monde a le même visage. Qui s'est connecté à trois heures du matin ? « Quelqu'un qui connaît la clé. »

Un secret que tout le monde connaît porte un autre nom : une rumeur. Il nous faut autre chose, où chacun prouve **qui il est**, et où l'on peut mettre une seule personne dehors sans déranger les autres. Ce sera le sujet du prochain chapitre.

En attendant, on ne laisse pas traîner une porte d'essai :

```console
root@nomade-lnx:~# ipsec down moulins
deleting IKE_SA moulins[4] between 192.168.1.21[192.168.1.21]...203.0.113.2[203.0.113.2]
sending DELETE for IKE_SA moulins[4]
IKE_SA deleted
IKE_SA [4] closed successfully
root@nomade-lnx:~# sed -i '/Biscotte/d' /etc/ipsec.secrets
root@nomade-lnx:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
```

```fortios
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # delete 30
FGT-TREVAL (policy) # delete 31
FGT-TREVAL (policy) # end
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # delete "VPN-ESSAI-P2"
FGT-TREVAL (phase2-interface) # end
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # delete "VPN-ESSAI"
FGT-TREVAL (phase1-interface) # end
FGT-TREVAL # get vpn ipsec tunnel summary
'VPN-KERMARIC' 203.0.113.10:0  selectors(total,up): 2/0  rx(pkt,err): 0/0  tx(pkt,err): 0/0
'VPN-BREZAC' 203.0.113.18:0  selectors(total,up): 1/0  rx(pkt,err): 0/0  tx(pkt,err): 0/0
'VPN-ANCELIN' 203.0.113.14:0  selectors(total,up): 1/0  rx(pkt,err): 0/0  tx(pkt,err): 0/0
```

::: summary
- Une box **traduit** les adresses et distingue ses clients par un **port**. ESP n'a pas de port : la réponse se perd.
- **NAT-T** met l'ESP dans un paquet **UDP 4500**. IKE commence sur 500, détecte le NAT grâce à deux empreintes, puis déménage sur 4500.
- Sur 4500, quatre octets à zéro annoncent IKE ; sinon, c'est un SPI.
- L'enveloppe coûte **8 octets** : pensez à la MTU et au MSS.
- La box oublie une conversation UDP silencieuse : le **keepalive de NAT**, un octet toutes les 20 secondes, l'en empêche. Il ne remplace pas le DPD.
- Un nomade a besoin d'UDP **500** et **4500** en sortie. ESP nu ne lui sert à rien.
- `message ID 0` sans réponse : le port 500. `message ID 1` sans réponse : le port 4500, ou l'authentification.
- Côté FortiGate, un nomade est un tunnel `type dynamic`, à qui l'on **prête une adresse** (`mode-cfg`).
- Une clé partagée par tous les nomades n'identifie personne et ne se retire à personne.
:::
