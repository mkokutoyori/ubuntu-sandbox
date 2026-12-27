## Solène à l'hôtel

Solène est dans la chambre 12. Elle a un portable sous Windows, un Wi-Fi capricieux, et une commande de quarante sacs à saisir avant le dîner. Elle n'a aucune envie d'apprendre strongSwan, et elle a bien raison.

Bonne nouvelle : elle n'aura **rien à installer**. Windows contient un client VPN IPsec depuis des années. Il parle IKEv2, il sait vérifier un certificat, il sait demander un mot de passe. Il lui manque trois réglages, et c'est tout l'objet de ce chapitre.

Pour l'instant, voici où elle en est :

```powershell
PS C:\Users\User> ping -n 2 10.10.0.20
Pinging 10.10.0.20 with 32 bytes of data:
Reply from 203.0.113.5: Destination net unreachable.
Reply from 203.0.113.5: Destination net unreachable.

Ping statistics for 10.10.0.20:
    Packets: Sent = 2, Received = 0, Lost = 2 (100% loss),
```

L'opérateur de l'hôtel ne connaît pas `10.10.0.20`. Rien d'étonnant, vous ne le connaissiez pas non plus au chapitre 1.

### Qui prouve quoi, et comment ?

Au chapitre 18, deux passerelles se reconnaissaient par certificat, chacune le sien. Faut-il donc un certificat pour Solène ?

On pourrait. C'est même ce qui se fait de plus solide. Mais il faudrait en fabriquer un par personne, le déposer sur chaque portable, le renouveler tous les ans, le révoquer à chaque départ. Pour deux commerciaux, passe encore. Pour deux cents…

IKEv2 autorise quelque chose de très commode : **les deux côtés ne sont pas obligés de se présenter de la même façon**.

- **Tréval** prouve son identité avec son **certificat**. Solène vérifie qu'elle parle bien aux Moulins, et pas au voisin de palier.
- **Solène** prouve la sienne avec un **nom et un mot de passe**.

Cette deuxième partie porte un nom : **EAP** (*Extensible Authentication Protocol*, « protocole d'authentification extensible »). C'est une petite conversation dans la conversation, où l'on peut glisser la méthode de son choix. La nôtre s'appelle **MSCHAPv2**. Le mot de passe n'y circule jamais : le serveur envoie un défi au hasard, et le client répond par un calcul que seul quelqu'un qui connaît le mot de passe pouvait faire.

<figure><img src="figures/ike-eap.svg" alt="Le serveur montre son certificat, puis demande un nom et une réponse à son défi"/><figcaption>D'abord le serveur se présente, ensuite seulement il interroge</figcaption></figure>

::: remember
L'ordre compte. Tréval se présente **en premier**, et Solène vérifie **avant** de répondre au défi. MSCHAPv2 est une vieille méthode, et quelqu'un qui capturerait le défi et la réponse pourrait chercher le mot de passe à loisir. Ici, personne ne les voit : ils voyagent dans l'IKE SA déjà chiffrée, et vers un serveur déjà identifié. C'est le certificat qui protège le mot de passe.
:::

### Côté Tréval : deux personnes et un guichet

D'abord, les personnes. Un compte chacun, et un groupe :

```fortios
FGT-TREVAL # config user local
FGT-TREVAL (local) # edit "solene"
new entry 'solene' added
FGT-TREVAL (solene) # set type password
FGT-TREVAL (solene) # set passwd "Sarrasin-2026"
FGT-TREVAL (solene) # next
FGT-TREVAL (local) # edit "yannick"
new entry 'yannick' added
FGT-TREVAL (yannick) # set type password
FGT-TREVAL (yannick) # set passwd "Epeautre-2026"
FGT-TREVAL (yannick) # next
FGT-TREVAL (local) # end
FGT-TREVAL # config user group
FGT-TREVAL (group) # edit "GRP-NOMADES"
new entry 'GRP-NOMADES' added
FGT-TREVAL (GRP-NOMADES) # set member "solene" "yannick"
FGT-TREVAL (GRP-NOMADES) # next
FGT-TREVAL (group) # end
```

Un compte **par personne**. Le jour où l'une d'elles s'en va, on en ferme un seul. Retenez ce détail, il aura son heure de gloire à la fin du chapitre.

Ensuite, le tunnel. Il ressemble à `VPN-ESSAI`, celui du chapitre 16, avec quelques lignes nouvelles :

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-NOMADES"
new entry 'VPN-NOMADES' added
FGT-TREVAL (VPN-NOMADES) # set type dynamic
FGT-TREVAL (VPN-NOMADES) # set interface "wan1"
FGT-TREVAL (VPN-NOMADES) # set ike-version 2
FGT-TREVAL (VPN-NOMADES) # set authmethod signature
FGT-TREVAL (VPN-NOMADES) # set certificate "FGT-VPN-2"
FGT-TREVAL (VPN-NOMADES) # set peertype any
FGT-TREVAL (VPN-NOMADES) # set net-device disable
FGT-TREVAL (VPN-NOMADES) # set proposal aes256-sha256
FGT-TREVAL (VPN-NOMADES) # set dhgrp 14
FGT-TREVAL (VPN-NOMADES) # set eap enable
FGT-TREVAL (VPN-NOMADES) # set eap-identity send-request
FGT-TREVAL (VPN-NOMADES) # set authusrgrp "GRP-NOMADES"
FGT-TREVAL (VPN-NOMADES) # set mode-cfg enable
FGT-TREVAL (VPN-NOMADES) # set ipv4-start-ip 10.99.0.10
FGT-TREVAL (VPN-NOMADES) # set ipv4-end-ip 10.99.0.50
FGT-TREVAL (VPN-NOMADES) # set ipv4-netmask 255.255.255.0
FGT-TREVAL (VPN-NOMADES) # set ipv4-dns-server1 10.10.0.20
FGT-TREVAL (VPN-NOMADES) # set dpd on-idle
FGT-TREVAL (VPN-NOMADES) # set dpd-retryinterval 20
FGT-TREVAL (VPN-NOMADES) # next
FGT-TREVAL (phase1-interface) # end
FGT-TREVAL # config vpn ipsec phase2-interface
FGT-TREVAL (phase2-interface) # edit "VPN-NOMADES-P2"
new entry 'VPN-NOMADES-P2' added
FGT-TREVAL (VPN-NOMADES-P2) # set phase1name "VPN-NOMADES"
FGT-TREVAL (VPN-NOMADES-P2) # set proposal aes256-sha256
FGT-TREVAL (VPN-NOMADES-P2) # set pfs enable
FGT-TREVAL (VPN-NOMADES-P2) # set dhgrp 14
FGT-TREVAL (VPN-NOMADES-P2) # next
FGT-TREVAL (phase2-interface) # end
```

Lisons les nouveautés, dans l'ordre :

- `authmethod signature` et `certificate "FGT-VPN-2"` : c'est ainsi que **Tréval** se présente. Le certificat est celui que nous avons renouvelé au chapitre 18 ;
- `eap enable` et `eap-identity send-request` : c'est ainsi que l'on interroge **le client**. « Votre nom, s'il vous plaît ? » ;
- `authusrgrp "GRP-NOMADES"` : seuls les membres de ce groupe ont le droit d'entrer ;
- `mode-cfg`, de `10.99.0.10` à `10.99.0.50` : l'adresse prêtée, comme au chapitre 16. Quarante et une places, de quoi voir venir ;
- `ipv4-dns-server1` : on leur indique aussi un serveur de noms. Nous nous en servirons au prochain chapitre ;
- `net-device disable` : tous les nomades partagent une seule interface, `VPN-NOMADES`. On écrira les politiques une fois pour toutes.

Et la politique, justement :

```fortios
FGT-TREVAL # config firewall address
FGT-TREVAL (address) # edit "NET-NOMADES"
new entry 'NET-NOMADES' added
FGT-TREVAL (NET-NOMADES) # set subnet 10.99.0.0 255.255.255.0
FGT-TREVAL (NET-NOMADES) # next
FGT-TREVAL (address) # end
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 60
new entry '60' added
FGT-TREVAL (60) # set name "Nomades-vers-Treval"
FGT-TREVAL (60) # set srcintf "VPN-NOMADES"
FGT-TREVAL (60) # set dstintf "port1"
FGT-TREVAL (60) # set srcaddr "NET-NOMADES"
FGT-TREVAL (60) # set dstaddr "NET-TREVAL"
FGT-TREVAL (60) # set action accept
FGT-TREVAL (60) # set schedule "always"
FGT-TREVAL (60) # set service "HTTP" "PING" "DNS"
FGT-TREVAL (60) # next
FGT-TREVAL (policy) # end
```

Trois services, un seul réseau. Un portable qui dort à l'hôtel n'a pas à explorer le moulin.

### Côté Windows : une ligne

Au clavier de Solène, maintenant. On peut passer par les fenêtres de Windows, *Paramètres*, *Réseau*, *VPN*. En PowerShell, c'est une ligne, et une ligne se recopie sur deux cents portables :

```powershell
PS C:\Users\Administrator> Add-VpnConnection -Name "Moulins" -ServerAddress "203.0.113.2" -TunnelType Ikev2 -AuthenticationMethod Eap -SplitTunneling -AllUserConnection
PS C:\Users\Administrator> Get-VpnConnection -Name "Moulins" -AllUserConnection
Name                  : Moulins
ServerAddress         : 203.0.113.2
AllUserConnection     : True
Guid                  : {B8E88132-962A-1755-6F75-1B3546BF7584}
TunnelType            : Ikev2
AuthenticationMethod  : {Eap}
EncryptionLevel       : Required
L2tpIPsecAuth         :
UseWinlogonCredential : False
EapConfigXmlStream    : #document
ConnectionStatus      : Disconnected
NapState              : NotConnected
RememberCredential    : False
SplitTunneling        : True
DnsSuffix             :
IdleDisconnectSeconds : 0
```

`-TunnelType Ikev2` parce que Windows connaît d'autres familles de VPN, `-AuthenticationMethod Eap` pour le nom et le mot de passe. Quant à `-SplitTunneling`, je vous le garde pour tout à l'heure.

On se lance ? `rasdial` est la commande qui compose, du temps où un ordinateur *composait* vraiment un numéro :

```powershell
PS C:\Users\Administrator> rasdial Moulins solene Sarrasin-2026
Connecting to Moulins...
Remote Access error 13868 - Policy match error.

For more help on this error:
        Type 'hh netcfg.chm'
        In help, click Troubleshooting, then Error Messages, then 13868
```

::: error
`Remote Access error 13868 - Policy match error` : les deux machines n'ont aucune recette en commun. C'est le `NO_PROPOSAL_CHOSEN` du chapitre 8, en version Windows.
:::

Les trois lignes d'aide qui suivent l'erreur sont un souvenir : elles renvoient à `netcfg.chm`, un fichier d'aide que les Windows récents n'ouvrent plus. Retenez seulement le **numéro** ; c'est lui que l'on cherche, et l'annexe des messages d'erreur le connaît.

Par défaut, le client de Windows propose encore 3DES, SHA-1 et le groupe 2. Vous avez bien lu. Ce sont des réglages d'un autre âge, conservés pour les vieilles passerelles, et Tréval a refusé poliment. Donnons-lui de quoi tenir son rang :

```powershell
PS C:\Users\Administrator> Set-VpnConnectionIPsecConfiguration -ConnectionName "Moulins" -AllUserConnection -EncryptionMethod AES256 -IntegrityCheckMethod SHA256 -DHGroup Group14 -CipherTransformConstants AES256 -AuthenticationTransformConstants SHA256128 -PfsGroup PFS2048 -Force
```

Six valeurs, que vous savez toutes lire depuis le chapitre 9 : trois pour la phase 1 (`EncryptionMethod`, `IntegrityCheckMethod`, `DHGroup`), trois pour la phase 2 (`CipherTransformConstants`, `AuthenticationTransformConstants`, `PfsGroup`).

```powershell
PS C:\Users\Administrator> rasdial Moulins solene Sarrasin-2026
Connecting to Moulins...
Verifying username and password...
Remote Access error 13801 - IKE authentication credentials are unacceptable.

For more help on this error:
        Type 'hh netcfg.chm'
        In help, click Troubleshooting, then Error Messages, then 13801
```

Nouvelle erreur : c'est un progrès ! `13801`, *IKE authentication credentials are unacceptable*. Attention au faux ami : ce n'est **pas** le mot de passe de Solène qui est refusé.

::: question
Alors, quelles « informations d'identification » sont inacceptables ?
:::

Celles de **Tréval**. Le FortiGate a montré son certificat, signé par `Moulins Root CA`. Windows a cherché cette autorité dans sa liste, ne l'a pas trouvée, et a raccroché sans même donner le nom de Solène. Il a eu raison : c'est exactement ce que l'on attend de lui face à un imposteur.

### Donner confiance, prudemment

Il faut donc installer le certificat de l'autorité. Il est dans le casier, qui est un endroit public et mal famé. Vous connaissez la procédure depuis le chapitre 17 : on prend, puis on **compare l'empreinte**.

```powershell
PS C:\Users\Administrator> curl.exe -s ftp://yannick:Froment1902@203.0.113.22/moulins-ca.crt -o C:\moulins-ca.crt
PS C:\Users\Administrator> Import-Certificate -FilePath C:\moulins-ca.crt -CertStoreLocation Cert:\LocalMachine\Root
   PSParentPath: Microsoft.PowerShell.Security\Certificate::LocalMachine\Root

Thumbprint                                Subject              EnhancedKeyUsageList
----------                                -------              --------------------
A8D7C5B7662A2CAD9CDDDD69A74A4D501096AFC9  CN=Moulins Root CA,…
```

Solène téléphone au moulin et lit la suite de caractères. À l'autre bout, on regarde l'original :

```console
root@srv-erp:~/pki# openssl x509 -in /root/pki/moulins-ca.crt -noout -fingerprint -sha1
sha1 Fingerprint=A8:D7:C5:B7:66:2A:2C:AD:9C:DD:DD:69:A7:4A:4D:50:10:96:AF:C9
```

Quarante caractères d'un côté, les mêmes de l'autre : seuls les deux-points changent. (Chez vous, la valeur sera différente, mais égale **des deux côtés** : c'est tout ce qui compte.)

::: warning
`Cert:\LocalMachine\Root` est le magasin des **autorités de confiance** de Windows. Ce que l'on y dépose peut signer n'importe quel site, n'importe quel serveur, et Windows y croira. N'y mettez jamais un certificat trouvé dans un courriel, et comparez toujours l'empreinte par un autre canal. Le téléphone fait très bien l'affaire.
:::

### Décrocher

Une dernière chose. On indique à Windows ce qui doit passer par le tunnel :

```powershell
PS C:\Users\Administrator> Add-VpnConnectionRoute -ConnectionName "Moulins" -AllUserConnection -DestinationPrefix 10.10.0.0/24
```

`ECOUTE` tend l'oreille, et l'on compose :

```console
root@ecoute:~# tcpdump -i eth0 -n -w solene.pcap host 203.0.113.6 &
[1] 79
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```powershell
PS C:\Users\Administrator> rasdial Moulins solene Sarrasin-2026
Connecting to Moulins...
Verifying username and password...
Registering your computer on the network...
Successfully connected to Moulins.
Command completed successfully.
```

*Successfully connected to Moulins.* Au travail :

```powershell
PS C:\Users\Administrator> ping -n 2 10.10.0.20
Pinging 10.10.0.20 with 32 bytes of data:
Reply from 10.10.0.20: bytes=32 time<1ms TTL=63
Reply from 10.10.0.20: bytes=32 time<1ms TTL=63

Ping statistics for 10.10.0.20:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
PS C:\Users\Administrator> curl.exe -s http://10.10.0.20/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
```

Solène peut saisir ses quarante sacs. Pendant ce temps, voyons ce que l'espion a récolté :

```console
root@ecoute:~# kill %1
root@ecoute:~# 31 packets captured
31 packets received by filter
0 packets dropped by kernel
tcpdump -n -r solene.pcap | head -n 14
reading from file solene.pcap, link-type EN10MB (Ethernet), snapshot length 262144
14:02:43.857063 IP 203.0.113.6.500 > 203.0.113.2.500: isakmp: parent_sa ikev2_init[I]
14:02:43.857078 IP 203.0.113.2.500 > 203.0.113.6.500: isakmp: parent_sa ikev2_init[R]
14:02:43.857099 IP 203.0.113.6.4500 > 203.0.113.2.4500: NONESP-encap: isakmp: child_sa  ikev2_auth[I]
14:02:43.857130 IP 203.0.113.2.4500 > 203.0.113.6.4500: NONESP-encap: isakmp: child_sa  ikev2_auth[R]
14:02:43.857163 IP 203.0.113.6.4500 > 203.0.113.2.4500: NONESP-encap: isakmp: child_sa  ikev2_auth[I]
14:02:43.857169 IP 203.0.113.2.4500 > 203.0.113.6.4500: NONESP-encap: isakmp: child_sa  ikev2_auth[R]
14:02:43.857181 IP 203.0.113.6.4500 > 203.0.113.2.4500: NONESP-encap: isakmp: child_sa  ikev2_auth[I]
14:02:43.857188 IP 203.0.113.2.4500 > 203.0.113.6.4500: NONESP-encap: isakmp: child_sa  ikev2_auth[R]
14:02:43.857198 IP 203.0.113.6.4500 > 203.0.113.2.4500: NONESP-encap: isakmp: child_sa  ikev2_auth[I]
14:02:43.857203 IP 203.0.113.2.4500 > 203.0.113.6.4500: NONESP-encap: isakmp: child_sa  ikev2_auth[R]
14:02:43.857215 IP 203.0.113.6.4500 > 203.0.113.2.4500: NONESP-encap: isakmp: child_sa  ikev2_auth[I]
14:02:43.857224 IP 203.0.113.2.4500 > 203.0.113.6.4500: NONESP-encap: isakmp: child_sa  ikev2_auth[R]
14:03:03.857252 IP 203.0.113.6.4500 > 203.0.113.2.4500: isakmp-nat-keep-alive
14:03:03.857259 IP 203.0.113.6.4500 > 203.0.113.2.4500: UDP-encap: ESP(spi=0xb9de24b8,seq=0x1), length 104
[1]+  Done                    tcpdump -i eth0 -n -w solene.pcap host 203.0.113.6
```

Deux messages `ikev2_init` sur le port 500, puis le déménagement sur 4500 : le NAT de l'hôtel a été détecté, comme au chapitre 16. Mais au lieu des deux `ikev2_auth` habituels, il y en a **dix**. Ce sont les questions et réponses d'EAP : « voici mon certificat », « votre nom ? », « solene », « voici un défi », « voici ma réponse », « et voici la preuve que je connais aussi votre mot de passe », « parfait ». L'espion en compte dix. Il n'en lit aucun.

### Une adresse prêtée, et une fourche

```powershell
PS C:\Users\Administrator> ipconfig
Windows IP Configuration

Ethernet adapter Ethernet 0:

   Connection-specific DNS Suffix  . :
   Link-local IPv6 Address. . . . . . : fe80::ff:fe00:5f%2
   IPv4 Address. . . . . . . . . . . : 192.168.1.20
   Subnet Mask . . . . . . . . . . . : 255.255.255.0
   Default Gateway . . . . . . . . . : 192.168.1.1

Ethernet adapter Ethernet 1:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected

Ethernet adapter Ethernet 2:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected

Ethernet adapter Ethernet 3:

   Connection-specific DNS Suffix  . :
   Media State . . . . . . . . . . . : Media disconnected

PPP adapter Moulins:

   Connection-specific DNS Suffix  . :
   IPv4 Address. . . . . . . . . . . : 10.99.0.10
   Subnet Mask . . . . . . . . . . . : 255.255.255.255
   Default Gateway . . . . . . . . . :
```

Un adaptateur de plus, `PPP adapter Moulins`, avec l'adresse `10.99.0.10`. Pour le moulin, Solène n'est plus dans une chambre d'hôtel : elle est `10.99.0.10`.

Reste cette histoire de *split tunneling*. Regardez les routes :

```powershell
PS C:\Users\Administrator> Get-NetRoute -AddressFamily IPv4 | Where-Object DestinationPrefix -in "0.0.0.0/0","10.10.0.0/24" | Format-Table DestinationPrefix, NextHop, InterfaceAlias
DestinationPrefix NextHop     InterfaceAlias
----------------- -------     --------------
10.10.0.0/24      0.0.0.0     Moulins
0.0.0.0/0         192.168.1.1 Ethernet 0
```

Deux chemins. Ce qui va vers `10.10.0.0/24` prend `Moulins`, donc le tunnel. Tout le reste, `0.0.0.0/0`, sort par `Ethernet 0`, directement chez l'opérateur de l'hôtel :

```powershell
PS C:\Users\Administrator> tracert -d 203.0.113.22
Tracing route to 203.0.113.22 over a maximum of 30 hops

  1    <1 ms    <1 ms    <1 ms  192.168.1.1
  2    <1 ms    <1 ms    <1 ms  203.0.113.5
  3    <1 ms    <1 ms    <1 ms  198.18.0.1
  4    <1 ms    <1 ms    <1 ms  203.0.113.22

Trace complete.
```

On appelle cela le **tunnel partagé** (*split tunneling*). Le contraire est le **tunnel complet** (*full tunnel*) : tout passe par Tréval, même la météo.

<figure><img src="figures/partage-ou-complet.svg" alt="En tunnel partagé, le trafic d'Internet sort directement ; en tunnel complet, il passe par Tréval"/><figcaption>Une fourche, ou un seul chemin</figcaption></figure>

| | Tunnel partagé | Tunnel complet |
|---|---|---|
| La ligne de Tréval | ne porte que le travail | porte aussi les vidéos du soir |
| Le reste du trafic | visible de l'hôtel, comme avant | protégé jusqu'à Tréval |
| Le filtrage de l'entreprise | ne voit que le travail | voit tout |
| Le portable | a un pied dans chaque réseau | n'en a qu'un |

Aucun des deux n'est « le bon ». Le premier est économe, le second est prudent. Nous les essaierons tous les deux d'ici la fin de la partie.

### Vu de Tréval : enfin des noms

Souvenez-vous de la fin du chapitre 16. Avec une clé partagée, tout le monde avait le même visage. Et maintenant ?

```fortios
FGT-TREVAL # diagnose vpn ike gateway list name VPN-NOMADES
vd: root/0
name: VPN-NOMADES_0
version: 2
interface: wan1 8
addr: 203.0.113.2:4500 -> 203.0.113.6:4500
created: 120s ago
eap-user: solene
assigned IPv4 address: 10.99.0.10/255.255.255.0
IKE SA: created 1/1
IPsec SA: created 1/1
```

`eap-user: solene`. Et le journal en garde la trace :

```fortios
FGT-TREVAL # execute log filter reset
FGT-TREVAL # execute log filter category event
FGT-TREVAL # execute log filter field subtype vpn
FGT-TREVAL # execute log filter view-lines 100
FGT-TREVAL # execute log filter field action tunnel-up
FGT-TREVAL # execute log display | grep NOMADES
36: date=2026-12-28 time=15:02:43 eventtime=1798466563857217300 logid="0101037138" type="event" subtype="vpn" level="notice" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec connection status changed" msg="IPsec connection status change" action="tunnel-up" remip=203.0.113.6 locip=203.0.113.2 remport=4500 locport=4500 outintf="wan1" cookies="04c543b28ad11ac1/f19e55bab18b490a" user="solene" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=10.99.0.10 vpntunnel="VPN-NOMADES" tunnelip=N/A tunneltype="ipsec" duration=0 sentbyte=0 rcvdbyte=0 nextstat=0
```

Une seule ligne, mais quelle ligne ! **Qui** : `user="solene"`. **D'où** : `remip=203.0.113.6`, l'hôtel. **Quand** : la date et l'heure. **Avec quelle adresse** : `assignip=10.99.0.10`.

::: info
Ce dernier champ est précieux. Dans tous les autres journaux du moulin, celui du serveur Web par exemple, Solène s'appellera `10.99.0.10`. Sans cette ligne, impossible de remonter de l'adresse à la personne. Si votre métier est l'audit, vous venez de trouver l'une des premières choses à demander.
:::

Et quand on se trompe de mot de passe ?

```powershell
PS C:\Users\Administrator> rasdial Moulins /disconnect
Command completed successfully.
```

```powershell
PS C:\Users\Administrator> rasdial Moulins solene Sarrasin-2025
Connecting to Moulins...
Verifying username and password...
Remote Access error 691 - Access denied because the user name, password, or both is not valid on the domain.

For more help on this error:
        Type 'hh netcfg.chm'
        In help, click Troubleshooting, then Error Messages, then 691
```

`691` : cette fois, c'est bien le mot de passe. À Tréval :

```fortios
FGT-TREVAL # execute log filter reset
FGT-TREVAL # execute log filter category event
FGT-TREVAL # execute log filter field subtype vpn
FGT-TREVAL # execute log filter view-lines 100
FGT-TREVAL # execute log filter field level error
FGT-TREVAL # execute log display | grep NOMADES
20: date=2026-12-28 time=15:00:23 eventtime=1798466423856526000 logid="0101037124" type="event" subtype="vpn" level="error" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec phase 1 error" msg="IPsec phase 1 error" action="negotiate" remip=203.0.113.6 locip=203.0.113.2 remport=4500 locport=4500 outintf="wan1" cookies="3ffe211f10f15b62/f1e9f870a718c645" user="N/A" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=N/A vpntunnel="VPN-NOMADES" status="negotiate_error" reason="peer SA proposal not match local policy"
21: date=2026-12-28 time=15:05:43 eventtime=1798466743857953300 logid="0101037124" type="event" subtype="vpn" level="error" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec phase 1 error" msg="IPsec phase 1 error" action="negotiate" remip=203.0.113.6 locip=203.0.113.2 remport=4500 locport=4500 outintf="wan1" cookies="54560fb839e4d57b/1abe7e63994459bd" user="N/A" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=N/A vpntunnel="VPN-NOMADES" status="negotiate_error" reason="EAP authentication failed" eapuser="solene"
```

Deux refus venus de l'hôtel. Le premier est notre tout premier essai, celui des recettes (`peer SA proposal not match local policy`). Le second dit `EAP authentication failed`, et il donne un nom : `eapuser="solene"`. Un refus isolé, c'est une faute de frappe. Deux cents refus en une nuit, avec deux cents noms différents, c'est quelqu'un qui essaie les poignées de porte.

### Exercice : « je ne travaille plus ici »

Une rumeur circule : Solène aurait démissionné ce matin. Vous n'avez pas le temps de vérifier, il faut fermer son accès **maintenant**. Elle est connectée en ce moment même :

```powershell
PS C:\Users\Administrator> rasdial Moulins solene Sarrasin-2026
Connecting to Moulins...
Verifying username and password...
Registering your computer on the network...
Successfully connected to Moulins.
Command completed successfully.
```

Gaspard vous a devancé, tout fier :

```fortios
FGT-TREVAL # config user local
FGT-TREVAL (local) # edit "solene"
FGT-TREVAL (solene) # set status disable
FGT-TREVAL (solene) # next
FGT-TREVAL (local) # end
```

1. « Voilà, c'est fermé ! » Est-ce exact ? Comment le vérifiez-vous, depuis le portable ?
2. Expliquez ce que vous observez.
3. Terminez le travail, et prouvez-le.
4. Combien de temps a-t-elle été connectée cette fois-ci, et combien d'octets ont circulé ? Trouvez la ligne du journal qui répond.
5. La rumeur était fausse : Solène a simplement changé de coiffure. Rendez-lui son accès, avec un mot de passe neuf.

#### Correction

**1.** Non :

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

**2.** Le compte ne sert qu'à **entrer**. Une fois la porte franchie, plus personne ne redemande le mot de passe : la phase 1 est montée, les clés sont là, et elles vivent leur vie. C'est la même leçon qu'au chapitre 18, où la révocation d'un certificat ne coupait pas un tunnel déjà debout. Sans autre geste, Solène serait restée connectée jusqu'à l'expiration de la phase 1, c'est-à-dire une journée.

**3.** On regarde qui est là, et l'on coupe **sa** ligne, `VPN-NOMADES_0`, et pas celle des autres :

```fortios
FGT-TREVAL # diagnose vpn ike gateway list name VPN-NOMADES
vd: root/0
name: VPN-NOMADES_0
version: 2
interface: wan1 8
addr: 203.0.113.2:4500 -> 203.0.113.6:4500
created: 60s ago
eap-user: solene
assigned IPv4 address: 10.99.0.10/255.255.255.0
IKE SA: created 1/1
IPsec SA: created 1/1
FGT-TREVAL # diagnose vpn ike gateway clear name VPN-NOMADES_0
FGT-TREVAL # diagnose vpn ike gateway list name VPN-NOMADES
```

La seconde liste est vide. Et du côté du portable :

```powershell
PS C:\Users\Administrator> ping -n 2 10.10.0.20
Pinging 10.10.0.20 with 32 bytes of data:
Reply from 203.0.113.5: Destination net unreachable.
Reply from 203.0.113.5: Destination net unreachable.

Ping statistics for 10.10.0.20:
    Packets: Sent = 2, Received = 0, Lost = 2 (100% loss),
PS C:\Users\Administrator> rasdial Moulins solene Sarrasin-2026
Connecting to Moulins...
Verifying username and password...
Remote Access error 691 - Access denied because the user name, password, or both is not valid on the domain.

For more help on this error:
        Type 'hh netcfg.chm'
        In help, click Troubleshooting, then Error Messages, then 691
```

Le `ping` ne passe plus, et l'on ne revient pas : `691`.

::: remember
Fermer un accès, c'est **deux** gestes : désactiver le compte, **puis** couper les sessions ouvertes. Dans cet ordre. L'inverse laisse au client le temps de se reconnecter entre les deux.
:::

**4.** On cherche les `tunnel-down` :

```fortios
FGT-TREVAL # execute log filter reset
FGT-TREVAL # execute log filter category event
FGT-TREVAL # execute log filter field subtype vpn
FGT-TREVAL # execute log filter view-lines 100
FGT-TREVAL # execute log filter field action tunnel-down
FGT-TREVAL # execute log display | grep NOMADES
30: date=2026-12-28 time=15:05:23 eventtime=1798466723857795600 logid="0101037138" type="event" subtype="vpn" level="notice" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec connection status changed" msg="IPsec connection status change" action="tunnel-down" remip=203.0.113.6 locip=203.0.113.2 remport=4500 locport=4500 outintf="wan1" cookies="04c543b28ad11ac1/f19e55bab18b490a" user="solene" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=10.99.0.10 vpntunnel="VPN-NOMADES" tunnelip=N/A tunneltype="ipsec" duration=160 sentbyte=699 rcvdbyte=513 nextstat=0
31: date=2026-12-28 time=15:07:23 eventtime=1798466843858380300 logid="0101037138" type="event" subtype="vpn" level="notice" vd="root" devname="FGT-TREVAL" devid="FGVMEV0000278553" logdesc="IPsec connection status changed" msg="IPsec connection status change" action="tunnel-down" remip=203.0.113.6 locip=203.0.113.2 remport=4500 locport=4500 outintf="wan1" cookies="c2d3576abcd5a972/c005094b1f50ebd5" user="solene" group="N/A" xauthuser="N/A" xauthgroup="N/A" assignip=10.99.0.10 vpntunnel="VPN-NOMADES" tunnelip=N/A tunneltype="ipsec" duration=60 sentbyte=120 rcvdbyte=120 nextstat=0
```

La dernière ligne : `duration=60`, soixante secondes, et `sentbyte`, `rcvdbyte` pour les octets. La ligne du dessus est la fin de la première session, celle des quarante sacs.

**5.** Un mot de passe neuf, puis le compte rouvert :

```fortios
FGT-TREVAL # config user local
FGT-TREVAL (local) # edit "solene"
FGT-TREVAL (solene) # set passwd "Levain-Chef-7"
FGT-TREVAL (solene) # set status enable
FGT-TREVAL (solene) # next
FGT-TREVAL (local) # end
```

```powershell
PS C:\Users\Administrator> rasdial Moulins solene Levain-Chef-7
Connecting to Moulins...
Verifying username and password...
Registering your computer on the network...
Successfully connected to Moulins.
Command completed successfully.
PS C:\Users\Administrator> ping -n 2 10.10.0.20
Pinging 10.10.0.20 with 32 bytes of data:
Reply from 10.10.0.20: bytes=32 time<1ms TTL=63
Reply from 10.10.0.20: bytes=32 time<1ms TTL=63

Ping statistics for 10.10.0.20:
    Packets: Sent = 2, Received = 2, Lost = 0 (0% loss),
Approximate round trip times in milli-seconds:
    Minimum = 0ms, Maximum = 0ms, Average = 0ms
PS C:\Users\Administrator> rasdial Moulins /disconnect
Command completed successfully.
```

::: summary
- Windows a un client IKEv2 **intégré** : `Add-VpnConnection`, puis `rasdial`. Rien à installer.
- En IKEv2, chacun se présente à sa façon : la passerelle par **certificat**, la personne par **EAP** (nom et mot de passe).
- La passerelle se présente en premier : c'est son certificat qui protège le mot de passe.
- `13868` : pas de recette commune. `13801` : le certificat de la passerelle n'inspire pas confiance. `691` : le nom ou le mot de passe.
- Les réglages par défaut de Windows sont anciens : fixez les vôtres avec `Set-VpnConnectionIPsecConfiguration`.
- L'autorité va dans le magasin `Root` de la **machine**, après comparaison de l'empreinte.
- **Tunnel partagé** ou **tunnel complet** : un choix entre l'économie et la prudence.
- Un compte par personne : le journal dit qui, d'où, quand, et avec quelle adresse.
- Désactiver un compte ne coupe pas une session ouverte. Deux gestes : le compte, puis la session.
:::
