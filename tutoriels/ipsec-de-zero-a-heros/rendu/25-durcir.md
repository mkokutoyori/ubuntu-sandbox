## Durcir

Tous les tunnels sont debout. Les quatre moulins se parlent, et depuis une semaine, personne ne vous a téléphoné. C'est le moment le plus dangereux : celui où l'on range la documentation et où l'on passe à autre chose.

Car « ça marche » et « c'est sûr » sont deux phrases différentes. Un tunnel qui accepte encore une recette de 1998 marche très bien. Une passerelle dont la page d'administration est ouverte au monde entier marche très bien aussi. Elle marche même pour des gens que vous ne connaissez pas.

**Durcir** (*hardening*), c'est passer derrière soi et retirer. On n'ajoute presque rien dans ce chapitre. On enlève ce qui ne sert plus, ce qui n'a jamais servi, et ce qui pourrait servir à quelqu'un d'autre.

### Trois surfaces

Une passerelle IPsec présente au monde trois faces. Nous allons les prendre dans l'ordre.

| La surface | La question | Ce que l'on retire |
|---|---|---|
| **la négociation** | que suis-je prêt à accepter ? | versions, modes, algorithmes et clés dépassés |
| **la porte** | de qui j'écoute les demandes ? | tout ce qui n'est pas un correspondant connu |
| **la gestion** | qui peut me configurer, et d'où ? | les accès ouverts, les protocoles en clair |

::: warning
Durcir, c'est aussi la meilleure façon de couper le réseau un mardi à 11 heures. Trois précautions, sans exception : une **sauvegarde** de la configuration avant, un accès de **secours** qui ne passe pas par le tunnel que l'on modifie, et **un changement à la fois**, vérifié avant le suivant.
:::

### La négociation : adieu, IKEv1

Au chapitre 8, je vous avais dit que le tunnel de Kermaric à Ancelin resterait en IKEv1 « quelque temps encore ». Le temps est écoulé. Il a bien rempli son rôle d'auto-école ; en 2023, la RFC 9395 a officiellement déclaré IKEv1 obsolète, et aucun auditeur ne vous en fera compliment.

On en profite pour changer sa clé. `Meule-Bise-1187` est jolie, elle se dicte au téléphone, et c'est bien le problème : elle est faite de deux mots du dictionnaire et d'un nombre. Une clé pré-partagée n'a pas besoin d'être jolie. Personne ne la tapera jamais de mémoire. Laissons une machine la tirer au sort :

```console
root@gw-brezac:~# openssl rand -base64 24
jEFsuUsK6PlvaqC5AP0bH702zus9isYP
```

Vingt-quatre octets de hasard, écrits en trente-deux caractères. Elle n'est dans aucun dictionnaire, et elle ne ressemble à rien. Votre tirage sera évidemment différent du mien.

::: remember
Une clé pré-partagée se **génère**, elle ne s'invente pas. Trente-deux caractères au hasard, une clé différente par tunnel, rangée dans un coffre. Jamais dans un courriel, jamais dans le tableur « mots_de_passe_final_v3 ».
:::

À Kermaric, vous connaissez toutes les pièces depuis le chapitre 8 :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#crypto ikev2 proposal PROP-ANCELIN
R-KERMARIC(config-ikev2-proposal)#encryption aes-cbc-256
R-KERMARIC(config-ikev2-proposal)#integrity sha256
R-KERMARIC(config-ikev2-proposal)#group 19
R-KERMARIC(config-ikev2-proposal)#exit
R-KERMARIC(config)#crypto ikev2 policy POL-MOULINS
R-KERMARIC(config-ikev2-policy)#proposal PROP-ANCELIN
R-KERMARIC(config-ikev2-policy)#exit
R-KERMARIC(config)#crypto ikev2 keyring CLES
R-KERMARIC(config-ikev2-keyring)#peer ANCELIN
R-KERMARIC(config-ikev2-keyring-peer)#address 203.0.113.14
R-KERMARIC(config-ikev2-keyring-peer)#pre-shared-key jEFsuUsK6PlvaqC5AP0bH702zus9isYP
R-KERMARIC(config-ikev2-keyring-peer)#exit
R-KERMARIC(config-ikev2-keyring)#exit
R-KERMARIC(config)#crypto ikev2 profile PROFIL-ANCELIN
R-KERMARIC(config-ikev2-profile)#match identity remote address 203.0.113.14 255.255.255.255
R-KERMARIC(config-ikev2-profile)#authentication remote pre-share
R-KERMARIC(config-ikev2-profile)#authentication local pre-share
R-KERMARIC(config-ikev2-profile)#keyring local CLES
R-KERMARIC(config-ikev2-profile)#lifetime 28800
R-KERMARIC(config-ikev2-profile)#dpd 10 3 periodic
R-KERMARIC(config-ikev2-profile)#exit
R-KERMARIC(config)#crypto map MOULINS 10 ipsec-isakmp
R-KERMARIC(config-crypto-map)#set ikev2-profile PROFIL-ANCELIN
R-KERMARIC(config-crypto-map)#set pfs group19
R-KERMARIC(config-crypto-map)#end
*Dec 28 15:21:35.819: %SYS-5-CONFIG_I: Configured from console by console
```

Trois lignes méritent un arrêt. `group 19` et `set pfs group19` : tant qu'à changer, on prend une courbe elliptique partout. `lifetime 28800` : huit heures, au lieu des vingt-quatre par défaut. Et `dpd 10 3 periodic`, cette fois **dans** le profil : la détection du correspondant mort, promise au chapitre 10.

Remarquez aussi que la carte `MOULINS` n'a pas bougé. On a seulement accroché un profil à sa ligne 10, et c'est lui qui la fait changer de siècle.

À Ancelin, on fait passer le correspondant de l'autre côté :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike peer KERMARIC
[R-ANCELIN-ike-peer-KERMARIC]version 2
[R-ANCELIN-ike-peer-KERMARIC]undo version 1
[R-ANCELIN-ike-peer-KERMARIC]ike-proposal 20
[R-ANCELIN-ike-peer-KERMARIC]pre-shared-key cipher jEFsuUsK6PlvaqC5AP0bH702zus9isYP
[R-ANCELIN-ike-peer-KERMARIC]quit
[R-ANCELIN]ipsec policy MOULINS 10 isakmp
[R-ANCELIN-ipsec-policy-MOULINS-10]pfs dh-group19
[R-ANCELIN-ipsec-policy-MOULINS-10]quit
[R-ANCELIN]quit
<R-ANCELIN>display ike peer brief
Current ike peer number: 2
---------------------------------------------------------------------------
Peer name        Version  Exchange-mode   Proposal   Id-type   RemoteAddr
---------------------------------------------------------------------------
KERMARIC         v2       main            20         IP        203.0.113.10
TREVAL           v2       main            20         IP        203.0.113.2
<R-ANCELIN>reset ike sa
```

L'ordre compte : `version 2` d'abord, `undo version 1` ensuite. Un correspondant doit toujours parler au moins une langue, et VRP refuse qu'on lui retire la dernière. Il réutilise la proposition 20, celle de Tréval. Une recette de moins à surveiller.

```ios
R-KERMARIC#clear crypto session
*Dec 28 15:22:15.819: %CRYPTO-5-SESSION_STATUS: Crypto tunnel is DOWN.  Peer 203.0.113.2:500       Id: 203.0.113.2
```

```powershell
PS C:\Users\Administrator> ping -n 2 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62

Ping statistics for 10.30.0.10:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

```ios
R-KERMARIC#show crypto ikev2 sa
 IPv4 Crypto IKEv2  SA

Tunnel-id Local                 Remote                fvrf/ivrf            Status
1         203.0.113.10/500      203.0.113.14/500      none/none            READY
      Encr: AES-CBC, keysize: 256, PRF: SHA256, Hash: SHA256, DH Grp:19, Auth sign: PSK, Auth verify: PSK
      Life/Active Time: 28800/20 sec

 IPv6 Crypto IKEv2  SA
R-KERMARIC#show crypto isakmp sa
IPv4 Crypto ISAKMP SA
dst             src             state          conn-id status

IPv6 Crypto ISAKMP SA
```

`READY`, groupe 19. Et `show crypto isakmp sa`, qui ne parle que d'IKEv1, est vide. Pour toujours. L'autre sens, silo compris :

```console
root@pc-ancelin:~# ping -c 2 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.
64 bytes from 10.20.0.10: icmp_seq=1 ttl=126 time=0.015 ms
64 bytes from 10.20.0.10: icmp_seq=2 ttl=126 time=0.015 ms

--- 10.20.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.015/0.015/0.015/0.000 ms
root@pc-ancelin:~# ping -c 2 10.21.0.1
PING 10.21.0.1 (10.21.0.1) 56(84) bytes of data.
64 bytes from 10.21.0.1: icmp_seq=1 ttl=254 time=0.034 ms
64 bytes from 10.21.0.1: icmp_seq=2 ttl=254 time=0.013 ms

--- 10.21.0.1 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.013/0.023/0.034/0.010 ms
```

### Le double fond du placard

Il reste à jeter les anciennes pièces. Une configuration que l'on n'utilise plus n'est pas neutre : c'est une porte dont on a oublié l'existence.

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#no crypto isakmp key Meule-Bise-1187 address 203.0.113.14
R-KERMARIC(config)#no crypto isakmp policy 10
R-KERMARIC(config)#end
*Dec 28 15:23:37.820: %SYS-5-CONFIG_I: Configured from console by console
```

Plus de clé, plus de politique. Vérifions que le placard est vide :

```ios
R-KERMARIC#show crypto isakmp policy
Global IKE policy
Default protection suite of priority 65507
	encryption algorithm:   AES - Advanced Encryption Standard (128 bit keys).
	hash algorithm:         Secure Hash Standard
	authentication method:  Rivest-Shamir-Adleman Signature
	Diffie-Hellman group:   #5 (1536 bit)
	lifetime:               86400 seconds, no volume limit
[... 36 lignes omises ...]
Default protection suite of priority 65514
	encryption algorithm:   Three key triple DES
	hash algorithm:         Message Digest 5
	authentication method:  Pre-Shared Key
	Diffie-Hellman group:   #2 (1024 bit)
	lifetime:               86400 seconds, no volume limit
```

::: question
Mais… d'où sortent-elles, celles-là ? Je viens de tout supprimer !
:::

Justement. Quand il n'y a **aucune** politique ISAKMP configurée, IOS en propose huit de lui-même, les politiques **par défaut**. Et regardez ce qu'il a sorti de la cave : triple DES, MD5, groupe 2. Tant que votre politique 10 existait, elles restaient cachées. En la supprimant, vous venez de rendre le routeur **moins** sûr qu'avant.

C'est la grande leçon du durcissement : on ne vérifie pas ce que l'on a tapé, on vérifie **ce qui reste**.

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#no crypto isakmp default policy
R-KERMARIC(config)#end
*Dec 28 15:24:17.820: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#show crypto isakmp policy
Global IKE policy
R-KERMARIC#write memory
Building configuration...
[OK]
```

`no crypto isakmp default policy`, et la liste est enfin vide. Le mode agressif, lui, est déjà refusé depuis le chapitre 23. Côté Ancelin :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]undo ike proposal 10
[R-ANCELIN]quit
<R-ANCELIN>display ike proposal
Number of IKE Proposals: 1

-------------------------------------------
 IKE Proposal: 20
  Authentication method      : pre-shared
  Authentication algorithm   : SHA2-256
  Encryption algorithm       : AES-CBC-256
  DH group                   : ECP-256
  SA duration                : 86400
  PRF                        : PRF-HMAC-SHA2-256
-------------------------------------------
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

Une seule proposition, la bonne.

### La porte : à qui répond-on ?

Une passerelle IPsec écoute sur UDP 500 et 4500, face à Internet, jour et nuit. N'importe qui peut lui envoyer un premier message, et elle fera l'effort d'y réfléchir. C'est une invitation à la faire réfléchir **beaucoup**. Et le jour où l'on trouvera une faille dans la façon dont elle lit ce premier message, tout le monde aura son adresse.

Or, combien de gens ont une raison légitime de parler IKE à Kermaric ? Deux. Nous avons leurs adresses.

La liste de Gaspard fonctionne, mais elle dit `any any` à chaque ligne. En voici une digne de ce nom :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip access-list extended PORTE-INTERNET
R-KERMARIC(config-ext-nacl)#remark Les passerelles des moulins, et elles seules
R-KERMARIC(config-ext-nacl)#permit udp host 203.0.113.2 host 203.0.113.10 eq isakmp
R-KERMARIC(config-ext-nacl)#permit udp host 203.0.113.14 host 203.0.113.10 eq isakmp
R-KERMARIC(config-ext-nacl)#permit udp host 203.0.113.2 host 203.0.113.10 eq non500-isakmp
R-KERMARIC(config-ext-nacl)#permit udp host 203.0.113.14 host 203.0.113.10 eq non500-isakmp
R-KERMARIC(config-ext-nacl)#permit esp host 203.0.113.2 host 203.0.113.10
R-KERMARIC(config-ext-nacl)#permit esp host 203.0.113.14 host 203.0.113.10
R-KERMARIC(config-ext-nacl)#remark Ce que le reseau doit pouvoir nous dire
R-KERMARIC(config-ext-nacl)#permit icmp any host 203.0.113.10 echo
R-KERMARIC(config-ext-nacl)#permit icmp any any echo-reply
R-KERMARIC(config-ext-nacl)#permit icmp any any unreachable
R-KERMARIC(config-ext-nacl)#permit icmp any any time-exceeded
R-KERMARIC(config-ext-nacl)#remark Les reponses a nos postes
R-KERMARIC(config-ext-nacl)#permit tcp any any established
R-KERMARIC(config-ext-nacl)#deny ip any any log
R-KERMARIC(config-ext-nacl)#exit
R-KERMARIC(config)#interface GigabitEthernet0/0
R-KERMARIC(config-if)#ip access-group PORTE-INTERNET in
R-KERMARIC(config-if)#exit
R-KERMARIC(config)#no ip access-list extended FILTRE-INTERNET
R-KERMARIC(config)#end
*Dec 28 15:24:57.820: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#clear crypto session
*Dec 28 15:24:57.820: %CRYPTO-5-SESSION_STATUS: Crypto tunnel is DOWN.  Peer 203.0.113.14:500       Id: 203.0.113.14
R-KERMARIC#write memory
Building configuration...
[OK]
```

Lisez-la comme un videur lit sa feuille. Les **passerelles**, nommément, pour UDP 500, UDP 4500 et le protocole 50. Puis les messages **ICMP utiles** : on répond au `ping`, et surtout on laisse entrer les `unreachable`, dont fait partie le précieux « paquet trop gros » du chapitre 14. Puis les réponses aux connexions que nos postes ont ouvertes. Et `deny ip any any log` : tout le reste dehors, en prenant le nom.

Une astuce de méthode : la nouvelle liste porte un **nouveau nom**. On l'écrit tranquillement, puis on bascule l'interface en une seule ligne, et l'on jette l'ancienne après. L'interface n'est jamais restée sans gardien, et le retour en arrière aurait tenu en une ligne aussi.

```powershell
PS C:\Users\Administrator> ping -n 1 10.30.0.10
Pinging 10.30.0.10 with 32 bytes of data:
Reply from 10.30.0.10: bytes=32 time<1ms TTL=62

Ping statistics for 10.30.0.10:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
PS C:\Users\Administrator> ping -n 1 10.10.0.20
Pinging 10.10.0.20 with 32 bytes of data:
Reply from 10.10.0.20: bytes=32 time<1ms TTL=62

Ping statistics for 10.10.0.20:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
PS C:\Users\Administrator> ping -n 1 203.0.113.22
Pinging 203.0.113.22 with 32 bytes of data:
Reply from 203.0.113.22: bytes=32 time<1ms TTL=61

Ping statistics for 203.0.113.22:
    Packets: Sent = 1, Received = 1, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
```

Ancelin, Tréval, Internet : les trois passent. Et un curieux, que voit-il ?

```console
root@ecoute:~# nmap -sU -p 500 203.0.113.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-28 15:25 UTC
Nmap scan report for 203.0.113.10
Host is up (0.0000090s latency).
PORT    STATE         SERVICE
500/udp open|filtered isakmp

Nmap done: 1 IP address (1 host up) scanned in 0.20 seconds
root@ecoute:~# nmap -p 22,23 203.0.113.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-28 15:25 UTC
Nmap scan report for 203.0.113.10
Host is up (0.0000050s latency).
PORT   STATE    SERVICE
22/tcp filtered ssh
23/tcp filtered telnet

Nmap done: 1 IP address (1 host up) scanned in 1.20 seconds
```

`filtered` : ni « ouvert », ni « fermé », pas même une réponse. Pour le port 500, `nmap` avoue son ignorance (`open|filtered`) : en UDP, un silence peut tout vouloir dire. Le routeur, lui, sait ce qu'il a fait :

```ios
R-KERMARIC#show ip access-lists PORTE-INTERNET
Extended IP access list PORTE-INTERNET
    remark Les passerelles des moulins, et elles seules
    10 permit udp host 203.0.113.2 host 203.0.113.10 eq isakmp (2 matches)
    20 permit udp host 203.0.113.14 host 203.0.113.10 eq isakmp (9 matches)
    30 permit udp host 203.0.113.2 host 203.0.113.10 eq non500-isakmp
    40 permit udp host 203.0.113.14 host 203.0.113.10 eq non500-isakmp
    50 permit esp host 203.0.113.2 host 203.0.113.10 (1 match)
    60 permit esp host 203.0.113.14 host 203.0.113.10 (1 match)
    remark Ce que le reseau doit pouvoir nous dire
    70 permit icmp any host 203.0.113.10 echo (2 matches)
    80 permit icmp any any echo-reply (1 match)
    90 permit icmp any any unreachable
    100 permit icmp any any time-exceeded
    remark Les reponses a nos postes
    110 permit tcp any any established (2 matches)
    120 deny ip any any log (10 matches)
```

Des correspondances sur les lignes des passerelles, et des curieux dans la dernière. Une liste d'accès dont **aucun** compteur ne bouge est une liste qui n'est posée nulle part ; vous savez maintenant le repérer.

La même porte, à Ancelin :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]acl number 3100
[R-ANCELIN-acl-adv-3100]rule 5 permit udp source 203.0.113.2 0 destination 203.0.113.14 0 destination-port eq 500
[R-ANCELIN-acl-adv-3100]rule 10 permit udp source 203.0.113.10 0 destination 203.0.113.14 0 destination-port eq 500
[R-ANCELIN-acl-adv-3100]rule 15 permit udp source 203.0.113.2 0 destination 203.0.113.14 0 destination-port eq 4500
[R-ANCELIN-acl-adv-3100]rule 20 permit udp source 203.0.113.10 0 destination 203.0.113.14 0 destination-port eq 4500
[R-ANCELIN-acl-adv-3100]rule 25 permit 50 source 203.0.113.2 0 destination 203.0.113.14 0
[R-ANCELIN-acl-adv-3100]rule 30 permit 50 source 203.0.113.10 0 destination 203.0.113.14 0
[R-ANCELIN-acl-adv-3100]rule 35 permit icmp
[R-ANCELIN-acl-adv-3100]rule 40 permit tcp tcp-flag established
[R-ANCELIN-acl-adv-3100]rule 45 deny ip
[R-ANCELIN-acl-adv-3100]quit
[R-ANCELIN]interface GigabitEthernet0/0/0
[R-ANCELIN-GigabitEthernet0/0/0]traffic-filter inbound acl 3100
[R-ANCELIN-GigabitEthernet0/0/0]quit
[R-ANCELIN]quit
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

`traffic-filter inbound` pose la liste sur l'interface. Le protocole s'écrit par son numéro, `permit 50`. Et à Brézac :

```console
root@gw-brezac:~# iptables -A INPUT -i lo -j ACCEPT
root@gw-brezac:~# iptables -A INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
root@gw-brezac:~# iptables -A INPUT -s 203.0.113.2 -p udp -m multiport --dports 500,4500 -j ACCEPT
root@gw-brezac:~# iptables -A INPUT -s 203.0.113.2 -p esp -j ACCEPT
root@gw-brezac:~# iptables -A INPUT -p icmp -j ACCEPT
root@gw-brezac:~# iptables -A INPUT -s 10.10.0.0/24 -p tcp --dport 22 -m policy --dir in --pol ipsec -j ACCEPT
root@gw-brezac:~# iptables -P INPUT DROP
root@gw-brezac:~# apt install -y iptables-persistent | tail -n 1
Setting up iptables-persistent (1.0.16) ...
root@gw-brezac:~# netfilter-persistent save
run-parts: executing /usr/share/netfilter-persistent/plugins.d/15-ip4tables save
run-parts: executing /usr/share/netfilter-persistent/plugins.d/25-ip6tables save
root@gw-brezac:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
```

Trois remarques sur celle-ci :

- la politique `DROP` est posée **en dernier**. Dans l'autre ordre, à distance, vous vous seriez enfermé dehors à la première ligne ;
- `-m policy --dir in --pol ipsec` veut dire « seulement si ce paquet **sort du tunnel** ». Quelqu'un qui se ferait passer pour `10.10.0.0/24` depuis Internet resterait à la porte ;
- `netfilter-persistent save` écrit les règles sur le disque. Sans lui, le premier redémarrage effacerait tout.

```console
root@srv-erp:~# for ip in 10.20.0.10 10.30.0.10 10.40.0.10; do ping -c 3 -q $ip | grep packets; done
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
```

```console
root@ecoute:~# nmap -p 22 203.0.113.18
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-28 15:27 UTC
Nmap scan report for 203.0.113.18
Host is up (0.0000070s latency).
PORT   STATE    SERVICE
22/tcp filtered ssh

Nmap done: 1 IP address (1 host up) scanned in 0.20 seconds
```

::: question
Et Tréval ? Vous l'avez oublié !
:::

Non. Tréval attend aussi les **nomades** de la partie 3. Solène appellera d'un hôtel que ni vous ni elle ne connaissez encore : impossible de filtrer sur son adresse. Tréval doit donc rester à l'écoute du monde entier, sur UDP 500 et 4500. C'est un choix, et il a un prix : c'est **cette** passerelle qu'il faut mettre à jour la première, et dont il faut lire le journal. Un choix assumé, écrit quelque part, n'est pas un oubli.

::: info
Contre ceux qui voudraient noyer une passerelle sous les demandes, IKEv2 a prévu une parade, le **cookie** : au-delà d'un certain nombre de négociations commencées, la passerelle exige que l'appelant prouve qu'il existe vraiment à l'adresse indiquée, avant de faire le moindre calcul. Chez Cisco, `crypto ikev2 cookie-challenge` règle ce seuil.
:::

### La gestion : qui tient les clés du camion ?

Vous pouvez avoir les plus beaux tunnels du pays. Si l'on peut se connecter à la passerelle elle-même avec un mot de passe d'usine, tout le reste est de la décoration.

Trois principes : jamais depuis Internet, jamais en clair, et chacun sous son nom. À Kermaric :

```ios
R-KERMARIC#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-KERMARIC(config)#ip domain-name moulins.example
R-KERMARIC(config)#crypto key generate rsa modulus 2048
The name for the keys will be: R-KERMARIC.moulins.example
% The key modulus size is 2048 bits
% Generating 2048 bit RSA keys, keys will be non-exportable...
[OK] (elapsed time was 2 seconds)
R-KERMARIC(config)#ip ssh version 2
R-KERMARIC(config)#username gerant privilege 15 secret Tamis-Fin-7719-Bluteau
R-KERMARIC(config)#ip access-list standard GESTION
R-KERMARIC(config-std-nacl)#permit 10.10.0.0 0.0.0.255
R-KERMARIC(config-std-nacl)#exit
R-KERMARIC(config)#line vty 0 4
R-KERMARIC(config-line)#login local
R-KERMARIC(config-line)#transport input ssh
R-KERMARIC(config-line)#access-class GESTION in
R-KERMARIC(config-line)#exec-timeout 5 0
R-KERMARIC(config-line)#end
*Dec 28 15:27:44.421: %SYS-5-CONFIG_I: Configured from console by console
R-KERMARIC#write memory
Building configuration...
[OK]
```

`transport input ssh` ferme la porte à Telnet, qui envoie le mot de passe en clair. `access-class GESTION in` n'accepte que le réseau de Tréval. `exec-timeout 5 0` raccroche après cinq minutes d'inactivité, parce que vous finirez par partir déjeuner. À Ancelin, les mêmes idées :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]rsa local-key-pair create
Info: The name of the key pair will be: R-ANCELIN_Host
The range of public key size is (512 ~ 2048).
Input the bits in the modulus[default = 2048]: 2048
Info: Keys are generated. Fingerprint: 90:c8:f3:f7:e3:58:0d:d5:b8:9d:c6:4f:ef:5f:2e:5d
[R-ANCELIN]stelnet server enable
[R-ANCELIN]aaa
[R-ANCELIN-aaa]local-user gerant password irreversible-cipher Tamis-Fin-7719-Bluteau
[R-ANCELIN-aaa]local-user gerant privilege level 15
[R-ANCELIN-aaa]local-user gerant service-type ssh
[R-ANCELIN-aaa]quit
[R-ANCELIN]ssh user gerant authentication-type password
[R-ANCELIN]ssh user gerant service-type stelnet
[R-ANCELIN]acl number 2001
[R-ANCELIN-acl-basic-2001]rule 5 permit source 10.10.0.0 0.0.0.255
[R-ANCELIN-acl-basic-2001]quit
[R-ANCELIN]user-interface vty 0 4
[R-ANCELIN-ui-vty0 4]authentication-mode aaa
[R-ANCELIN-ui-vty0 4]protocol inbound ssh
[R-ANCELIN-ui-vty0 4]acl 2001 inbound
[R-ANCELIN-ui-vty0 4]quit
[R-ANCELIN]quit
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

Et à Tréval :

```fortios
FGT-TREVAL # show system interface wan1 | grep allowaccess
        set allowaccess ping
FGT-TREVAL # config system admin
FGT-TREVAL (admin) # edit "admin"
FGT-TREVAL (admin) # set password Tamis-Fin-7719-Bluteau
FGT-TREVAL (admin) # set trusthost1 10.10.0.0 255.255.255.0
FGT-TREVAL (admin) # next
FGT-TREVAL (admin) # end
```

`allowaccess ping` sur la patte Internet : pas de page d'administration dehors, c'était fait depuis le chapitre 2. Il manquait un mot de passe, et `trusthost1`, qui dit d'où l'administrateur a le droit de se connecter.

Essayons, depuis le serveur de Tréval, à travers le tunnel :

```console
root@srv-erp:~# apt install -y sshpass > /dev/null 2>&1
root@srv-erp:~# sshpass -p Tamis-Fin-7719-Bluteau ssh -o StrictHostKeyChecking=accept-new gerant@10.30.0.1 "display ike peer brief"
Current ike peer number: 2
---------------------------------------------------------------------------
Peer name        Version  Exchange-mode   Proposal   Id-type   RemoteAddr
---------------------------------------------------------------------------
KERMARIC         v2       main            20         IP        203.0.113.10
TREVAL           v2       main            20         IP        203.0.113.2
```

Puis Kermaric :

```console
root@srv-erp:~# sshpass -p Tamis-Fin-7719-Bluteau ssh -o StrictHostKeyChecking=accept-new gerant@10.20.0.1 "show crypto session brief"
Unable to negotiate with 10.20.0.1 port 22: no matching key exchange method found. Their offer: diffie-hellman-group-exchange-sha1,diffie-hellman-group14-sha1
```

Refusé, mais pas par le mot de passe. Le client et le routeur ne sont pas d'accord sur les **algorithmes** ! Eh oui, SSH aussi a sa négociation. Ce vieil IOS ne sait faire que du Diffie-Hellman avec SHA-1, dont les clients modernes ne veulent plus. On peut l'accepter exprès, pour cette connexion-là :

```console
root@srv-erp:~# sshpass -p Tamis-Fin-7719-Bluteau ssh -o KexAlgorithms=+diffie-hellman-group14-sha1 -o HostKeyAlgorithms=+ssh-rsa -o StrictHostKeyChecking=accept-new gerant@10.20.0.1 "show crypto session brief"
(gerant@10.20.0.1) Password:
Status: A- Active, U - Up, D - Down, I - Idle, S - Standby, N - Negotiating
        K - No IKE
ivrf = (none)
Peer                I/F          Username         Group/Phase1_id          Uptime   Status
203.0.113.14        Gi0/0        -                203.0.113.14             00:04:06 UA
203.0.113.2         Gi0/0        -                203.0.113.2              00:04:06 UA
```

::: warning
Le `+` ajoute l'algorithme **pour cette commande seulement**. Ne l'écrivez pas dans la configuration générale du client. Et notez le problème quelque part : un routeur qui ne sait plus parler aux outils d'aujourd'hui arrive en fin de carrière. C'est un constat, il a sa place dans un rapport. Nous en écrirons un au prochain chapitre.
:::

Enfin, depuis un poste qui n'a rien à faire là :

```console
root@pc-ancelin:~# ssh -o StrictHostKeyChecking=accept-new gerant@10.20.0.1 "show clock"
ssh: connect to host 10.20.0.1 port 22: Connection refused
root@pc-ancelin:~# ssh -o StrictHostKeyChecking=accept-new admin@10.10.0.1 "get system status"
ssh: connect to host 10.10.0.1 port 22: Connection timed out
```

Deux portes closes. Le poste d'Ancelin peut utiliser le tunnel, il ne peut pas toucher à la passerelle.

### Les durées, le DPD, la PFS

Les réglages du chapitre 10, relus avec un œil de contrôleur. À Tréval, la phase 2 était restée à la valeur d'usine, 43 200 secondes, soit douze heures. En face, on disait une heure. Pas de panne, la durée la plus courte l'emporte. Mais deux chiffres différents pour une même chose, c'est une question que l'on se posera un jour de panne :

```fortios
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # edit "VPN-ANCELIN-P2"
FGT-TREVAL (VPN-ANCELIN-P2) # set keylifeseconds 3600
FGT-TREVAL (VPN-ANCELIN-P2) # next
FGT-TREVAL (phase2-interface) # edit "VPN-BREZAC-P2"
FGT-TREVAL (VPN-BREZAC-P2) # set keylifeseconds 3600
FGT-TREVAL (VPN-BREZAC-P2) # next
FGT-TREVAL (phase2-interface) # end
FGT-TREVAL # diagnose vpn tunnel list name VPN-ANCELIN | grep -e dpd -e life
dpd: mode=on-demand on=1 idle=5000ms retry=3 count=0
  SA: life=3600 pfs=enabled dh=19 enc=aes256-sha256
```

| | Notre règle | Pourquoi |
|---|---|---|
| Phase 1 | 8 à 24 h | se ré-authentifier de temps en temps, sans excès |
| Phase 2 | 1 h | peu de données sous une même clé |
| PFS | toujours, groupe 19 ou mieux | un secret volé n'ouvre qu'une heure |
| DPD | des deux côtés | un correspondant mort ne reste pas une heure en vie |

### Changer une clé sans couper

Une clé vieillit. Des gens l'ont vue, certains sont partis. Il faut donc la **remplacer** de temps en temps : une fois par an, et le jour même où quelqu'un qui la connaissait quitte l'entreprise. Beaucoup de gens ne le font jamais, par peur de la coupure. Regardez comme c'est simple. Une clé neuve :

```console
root@gw-brezac:~# openssl rand -base64 24
ZO1wmO2YwRbdYljf/HqAlsDOdoYeFyyX
```

D'abord à Ancelin, et à Ancelin seulement :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike peer TREVAL
[R-ANCELIN-ike-peer-TREVAL]pre-shared-key cipher ZO1wmO2YwRbdYljf/HqAlsDOdoYeFyyX
[R-ANCELIN-ike-peer-TREVAL]quit
[R-ANCELIN]quit
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

Les deux côtés ne sont plus d'accord. Tout s'arrête ?

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=62 time=0.018 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.017/0.018/0.000 ms
```

Pas du tout. La clé pré-partagée ne chiffre **rien**. Elle ne sert qu'à se reconnaître, au moment des présentations, et ces présentations ont déjà eu lieu. Les clés du tunnel viennent de Diffie-Hellman. Vous avez donc tout le temps d'aller à Tréval :

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-ANCELIN"
FGT-TREVAL (VPN-ANCELIN) # set psksecret "ZO1wmO2YwRbdYljf/HqAlsDOdoYeFyyX"
FGT-TREVAL (VPN-ANCELIN) # next
FGT-TREVAL (phase1-interface) # end
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-ANCELIN
```

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=62 time=0.017 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
```

```console
root@srv-erp:~# ping -c 2 10.30.0.10
PING 10.30.0.10 (10.30.0.10) 56(84) bytes of data.
64 bytes from 10.30.0.10: icmp_seq=1 ttl=62 time=0.017 ms
64 bytes from 10.30.0.10: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.30.0.10 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
```

::: remember
Changer la clé d'un côté, puis de l'autre, puis **renégocier exprès**. Cette dernière étape est la plus importante : si vous vous êtes trompé, mieux vaut l'apprendre maintenant, devant votre clavier, que cette nuit, au renouvellement.
:::

### Avant, après

| | Au début du chapitre | Maintenant |
|---|---|---|
| **Kermaric** (Cisco) | IKEv1 vers Ancelin, groupe 14, clé en français, politiques par défaut en embuscade, liste `any any` | IKEv2 partout, groupe 19, clé tirée au sort, aucune politique IKEv1, liste nominative, SSH depuis Tréval |
| **Ancelin** (Huawei) | deux propositions, IKEv1, aucun filtre | une proposition, IKEv2 seul, `traffic-filter`, SSH depuis Tréval |
| **Tréval** (FortiGate) | mot de passe absent, administration depuis tout le moulin et ailleurs, durées d'usine | mot de passe, `trusthost`, une heure en phase 2 |
| **Brézac** (Linux) | tout ouvert, SSH compris | `DROP` par défaut, Tréval seul pour IKE et ESP, SSH par le tunnel seulement |

Comptez les lignes de configuration IPsec : il y en a **moins** qu'avant. C'est le signe d'un durcissement réussi.

### Exercice : le tunnel bien élevé

Un fournisseur a demandé à Gaspard « un peu de compatibilité, au cas où ». Gaspard est serviable. À Tréval :

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-ANCELIN"
FGT-TREVAL (VPN-ANCELIN) # set proposal aes256-sha256 3des-sha1
FGT-TREVAL (VPN-ANCELIN) # set dhgrp 19 2
FGT-TREVAL (VPN-ANCELIN) # next
FGT-TREVAL (phase1-interface) # end
```

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=62 time=0.017 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.017/0.017/0.000 ms
```

« Vous voyez, dit Gaspard, ça marche pareil ! »

1. Le tunnel est-il moins sûr qu'il y a cinq minutes ? Quel algorithme utilise-t-il en ce moment ?
2. Démontrez-lui le danger. Vous avez la main sur Ancelin : faites-en, pour deux minutes, un équipement de 2005.
3. Remettez tout en ordre, et prouvez que la vieille recette est désormais **refusée**.

#### Correction

**1.** En ce moment, il utilise la recette forte : les deux côtés la préfèrent. C'est ce qui rend la chose si trompeuse. Le danger n'est pas dans ce qui est négocié aujourd'hui, mais dans ce qui **pourrait** l'être. Tréval vient de déclarer qu'il accepterait 3DES, SHA-1 et le groupe 2.

**2.** Déguisons Ancelin :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike proposal 30
[R-ANCELIN-ike-proposal-30]encryption-algorithm 3des
[R-ANCELIN-ike-proposal-30]authentication-algorithm sha1
[R-ANCELIN-ike-proposal-30]integrity-algorithm hmac-sha1-96
[R-ANCELIN-ike-proposal-30]dh group2
[R-ANCELIN-ike-proposal-30]quit
[R-ANCELIN]ike peer TREVAL
[R-ANCELIN-ike-peer-TREVAL]ike-proposal 30
[R-ANCELIN-ike-peer-TREVAL]quit
[R-ANCELIN]quit
<R-ANCELIN>reset ike sa
```

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=62 time=0.058 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.037/0.058/0.020 ms
```

```vrp
<R-ANCELIN>display ike sa verbose remote 203.0.113.2 | include Version|Algorithm
Version        : v2
Encryption Algorithm    : 3DES
Authentication Algorithm: SHA1
```

`3DES`, `SHA1`. Pas une alerte, pas un avertissement, et le `ping` répond aussi vite. Voilà ce que signifie « au cas où » : le cas s'est présenté, et personne ne l'a su.

**3.** On retire, et on essaie de nouveau **avec** le vieil équipement :

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-ANCELIN"
FGT-TREVAL (VPN-ANCELIN) # set proposal aes256-sha256
FGT-TREVAL (VPN-ANCELIN) # set dhgrp 19
FGT-TREVAL (VPN-ANCELIN) # next
FGT-TREVAL (phase1-interface) # end
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-ANCELIN
```

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 0 received, 100% packet loss, time 1000ms
```

Cette panne-là, on la savoure : c'est la preuve que la porte est fermée. Ancelin peut redevenir moderne :

```vrp
<R-ANCELIN>system-view
Enter system view, return user view with return command.
[R-ANCELIN]ike peer TREVAL
[R-ANCELIN-ike-peer-TREVAL]ike-proposal 20
[R-ANCELIN-ike-peer-TREVAL]quit
[R-ANCELIN]undo ike proposal 30
[R-ANCELIN]quit
<R-ANCELIN>reset ike sa
<R-ANCELIN>save
The current configuration will be written to the device.
Info: Please input the file name ( *.cfg, *.zip ) [vrpcfg.zip]:vrpcfg.zip
Now saving the current configuration to the slot.
Save the configuration successfully.
```

```console
root@pc-ancelin:~# ping -c 2 10.10.0.20
PING 10.10.0.20 (10.10.0.20) 56(84) bytes of data.
64 bytes from 10.10.0.20: icmp_seq=1 ttl=62 time=0.054 ms
64 bytes from 10.10.0.20: icmp_seq=2 ttl=62 time=0.017 ms

--- 10.10.0.20 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.017/0.035/0.054/0.018 ms
```

::: remember
Un durcissement se teste **à l'envers**. Il ne suffit pas de montrer que le bon passe. Il faut montrer que le mauvais ne passe **pas**.
:::

::: summary
- Durcir, c'est **retirer** : trois surfaces, la négociation, la porte, la gestion.
- **Négociation** : IKEv2 seul, une seule recette, groupe 19 ou mieux, PFS, clés **générées** et propres à chaque tunnel.
- Chez Cisco, supprimer la dernière politique fait réapparaître celles d'usine : `no crypto isakmp default policy`. On vérifie toujours **ce qui reste**.
- **Porte** : UDP 500, UDP 4500 et protocole 50, seulement depuis les passerelles connues. Tréval fait exception, à cause des nomades, et c'est **écrit**.
- Un filtre neuf porte un nom neuf : on bascule en une ligne. Le `DROP` se pose en dernier.
- **Gestion** : SSH, depuis le réseau d'administration, sous un compte à soi.
- Changer une clé ne coupe rien : elle ne sert qu'aux présentations. Un côté, l'autre, puis une renégociation **volontaire**.
- Un durcissement se prouve en montrant que le mauvais est refusé.
:::
