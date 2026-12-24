# Partie 8 : Aller plus loin {.part}

::: part-intro
Le TP du vendredi soir a refermé le cours : vous savez fermer, surveiller et réparer. Cette partie ajoute les outils que l'on rencontre dès que l'entreprise grandit un peu : travailler de l'extérieur sans rien ouvrir, passer d'un serveur à l'autre sans y laisser ses clés, demander un code en plus de la clé, mettre les programmes en cage, et savoir en une minute si un fichier a changé. Puis quelqu'un volera un ordinateur dans un train.
:::

## Un VPN pour Camille

Trois semaines ont passé depuis le vendredi soir. La clinique tourne, Julien verrouille son écran, et Camille a une demande :

> « Le mercredi, je garde les enfants. Est-ce que je pourrais administrer le serveur depuis chez moi ? »

La réponse de beaucoup de petites entreprises est d'ouvrir le port 22 à Internet. Vous savez déjà ce qui arrive ensuite : le robot du chapitre 1 frappe à la porte dans l'heure. La bonne réponse s'appelle un **VPN**, et elle tient dans deux fichiers d'une dizaine de lignes.

### Le lab

Importez `labs/30-teletravail.json`. C'est la clinique du chapitre précédent, une fois nettoyée, avec un ordinateur de plus : `PORTABLE-CAMILLE`, branché chez elle, quelque part sur Internet (`203.0.113.50`), à côté de `PC-PIRATE`.

Voyons ce que Camille peut faire aujourd'hui depuis son salon :

```console
user@portable-camille:~$ curl -sko /dev/null -w "%{http_code}\n" https://192.168.20.10
200
user@portable-camille:~$ nc -zv -w 2 192.168.20.10 22
nc: connect to 192.168.20.10 port 22 (tcp) failed: No route to host
```

Le site répond (code `200`), comme pour n'importe quel visiteur. Le port 22, non. C'est normal : c'est nous qui l'avons fermé, au routeur d'abord, puis au pare-feu du serveur. Ne le rouvrons pas.

### Un tunnel, et rien d'autre

**VPN** veut dire *réseau privé virtuel* (*Virtual Private Network*). Le mot est usé par les publicités, qui vendent surtout le moyen de regarder les séries d'un autre pays. L'idée de départ est plus simple, et plus utile.

Imaginez un tuyau posé entre le salon de Camille et la clinique. Il traverse Internet, tout le monde peut le voir, mais ses parois sont opaques : personne ne sait ce qui circule dedans, et personne ne peut y glisser quoi que ce soit. À chaque bout, une nouvelle prise réseau : ce qui entre d'un côté ressort de l'autre. Pour les programmes, c'est comme si un câble reliait directement les deux machines.

```
  PORTABLE-CAMILLE                                      SRV-TILLEULS
  wg0 10.8.0.2  ====== tunnel chiffré (UDP 51820) ======  wg0 10.8.0.1
  eth0 203.0.113.50  ---- Internet ---- R-TILLEULS ----  eth0 192.168.20.10
```

Chaque machine a donc deux adresses : celle de la vraie carte, et celle du tunnel. Nous choisissons pour le tunnel un petit réseau qui ne sert nulle part ailleurs : `10.8.0.0/24`.

::: question
SSH chiffre déjà tout. Pourquoi l'enfermer dans un tunnel, qui chiffre aussi ?
:::

Parce que le but n'est pas de chiffrer deux fois, c'est de **ne pas montrer la porte**. Un serveur SSH ouvert sur Internet répond à tout le monde : « bonjour, je suis OpenSSH 8.9, tentez votre chance ». Le jour où une faille est découverte dans SSH, tous les serveurs qui répondent sont attaqués dans la nuit. Un VPN bien fait, lui, ne répond pas aux inconnus. Et derrière lui, on peut ranger bien d'autres choses que SSH.

### WireGuard

Il existe plusieurs logiciels de VPN. IPsec et OpenVPN sont anciens et puissants, avec des centaines de réglages, donc des centaines de façons de se tromper. **WireGuard** a pris le parti inverse : il est entré dans le noyau Linux en 2020, il tient en quelques milliers de lignes, et il n'a **presque rien à régler**. Pas de choix d'algorithme, donc pas de mauvais choix.

Il s'installe des deux côtés :

```console
root@srv-tilleuls:~# apt-get install -y wireguard | tail -n 2
Unpacking wireguard (1.0.20210914-1ubuntu2) ...
Setting up wireguard (1.0.20210914-1ubuntu2) ...
```

```console
root@portable-camille:~# apt-get install -y wireguard | tail -n 2
Unpacking wireguard (1.0.20210914-1ubuntu2) ...
Setting up wireguard (1.0.20210914-1ubuntu2) ...
```

### Deux clés chacun

WireGuard fonctionne comme les clés SSH du chapitre 11, en plus court : chaque machine a une clé **privée**, qui ne la quitte jamais, et une clé **publique**, que l'on donne à l'autre. Pas de mot de passe, pas de certificat, pas de compte.

Sur le serveur :

```console
root@srv-tilleuls:~# cd /etc/wireguard
root@srv-tilleuls:/etc/wireguard# umask 077
root@srv-tilleuls:/etc/wireguard# wg genkey > serveur.key
root@srv-tilleuls:/etc/wireguard# wg pubkey < serveur.key > serveur.pub
root@srv-tilleuls:/etc/wireguard# ls -l
total 8
-rw------- 1 root root 45 Dec 24 00:39 serveur.key
-rw------- 1 root root 45 Dec 24 00:39 serveur.pub
root@srv-tilleuls:/etc/wireguard# cat serveur.pub
2Kiet1+zEriEsJ5sDF+bavNE3pMDtHv/TUChqC3EJAI=
```

Prenons les lignes dans l'ordre. `umask 077`, vu au chapitre 7, retire tous les droits au groupe et aux autres : les fichiers créés ensuite ne seront lisibles que par `root`. `wg genkey` tire une clé privée au hasard. `wg pubkey` lit une clé privée et en déduit la publique : c'est à sens unique, comme toujours en cryptographie asymétrique. Une clé tient en 44 caractères, assez peu pour être dictée au téléphone.

Même chose sur l'ordinateur de Camille :

```console
root@portable-camille:~# cd /etc/wireguard
root@portable-camille:/etc/wireguard# umask 077
root@portable-camille:/etc/wireguard# wg genkey > portable.key
root@portable-camille:/etc/wireguard# wg pubkey < portable.key > portable.pub
root@portable-camille:/etc/wireguard# cat portable.pub
iUA5NOU6bFtCkf7zHMngm8kxsMAajAvdgLUuqVtQWgg=
```

::: info
Vos clés seront différentes des miennes, et de celles de tous les autres lecteurs : c'est tout l'intérêt. Dans les commandes qui suivent, remplacez les miennes par les vôtres.
:::

### Le côté serveur

La configuration d'un tunnel tient dans un fichier, `/etc/wireguard/wg0.conf`. Le nom du fichier donne le nom de l'interface : `wg0`. On y colle la clé **publique** du portable :

```console
root@srv-tilleuls:/etc/wireguard# cat > wg0.conf <<FIN
[Interface]
Address = 10.8.0.1/24
ListenPort = 51820
PrivateKey = $(cat serveur.key)

[Peer]
# Portable de Camille
PublicKey = iUA5NOU6bFtCkf7zHMngm8kxsMAajAvdgLUuqVtQWgg=
AllowedIPs = 10.8.0.2/32
FIN
root@srv-tilleuls:/etc/wireguard# ls -l wg0.conf
-rw------- 1 root root 223 Dec 24 00:39 wg0.conf
```

`$(cat serveur.key)` est remplacé par la clé privée du serveur au moment d'écrire le fichier. Il y a deux sortes de sections :

| Section | Ce qu'elle décrit |
|---------|-------------------|
| `[Interface]` | **moi** : mon adresse dans le tunnel, mon port, ma clé privée |
| `[Peer]` | **l'autre** : sa clé publique, et les adresses qu'il a le droit d'utiliser |

On écrit une section `[Peer]` par machine autorisée. La ligne la plus importante est `AllowedIPs`, et elle mérite qu'on s'arrête. Elle sert **dans les deux sens** :

- en réception, un paquet sorti du tunnel n'est accepté que si son adresse d'origine figure dans la liste. Le portable de Camille est `10.8.0.2`, point final : il ne peut pas se faire passer pour quelqu'un d'autre ;
- en émission, elle dit dans quel tunnel jeter un paquet : pour parler à `10.8.0.2`, chiffre avec **cette** clé.

L'adresse et la clé sont donc soudées ensemble. Dans un réseau ordinaire, une adresse IP ne prouve rien, puisque n'importe qui peut la prendre ; ici, l'adresse `10.8.0.2` **prouve** que l'on possède la clé de Camille. Gardez cette idée, nous allons nous en servir dans un instant.

On allume. Le paquet fournit un service modèle, `wg-quick@`, auquel on donne le nom de l'interface :

```console
root@srv-tilleuls:/etc/wireguard# umask 027
root@srv-tilleuls:/etc/wireguard# systemctl enable --now wg-quick@wg0
Created symlink /etc/systemd/system/multi-user.target.wants/wg-quick@wg0.service → /lib/systemd/system/wg-quick@.service.
root@srv-tilleuls:/etc/wireguard# ip -br address show wg0
wg0              UNKNOWN        10.8.0.1/24
root@srv-tilleuls:/etc/wireguard# wg
interface: wg0
  public key: 2Kiet1+zEriEsJ5sDF+bavNE3pMDtHv/TUChqC3EJAI=
  private key: (hidden)
  listening port: 51820

peer: iUA5NOU6bFtCkf7zHMngm8kxsMAajAvdgLUuqVtQWgg=
  allowed ips: 10.8.0.2/32
```

`umask 027` remet le réglage habituel de la clinique : sans cela, tous les fichiers que `root` créerait dans ce terminal resteraient invisibles aux autres. `wg`, tapé seul, affiche l'état des tunnels, en cachant la clé privée. La carte `wg0` existe, le serveur écoute sur le port `51820`, et il attend.

### Ouvrir juste ce qu'il faut

Il écoute, mais personne ne peut lui parler : le pare-feu et le routeur font leur travail. Il nous faut **deux** ouvertures sur le serveur :

```console
root@srv-tilleuls:/etc/wireguard# ufw allow 51820/udp comment 'WireGuard'
Rule added
Rule added (v6)
root@srv-tilleuls:/etc/wireguard# ufw allow in on wg0 from 10.8.0.2 to any port 22 proto tcp comment 'SSH par le tunnel'
Rule added
root@srv-tilleuls:/etc/wireguard# ufw status
Status: active

To                         Action      From
--                         ------      ----
22/tcp                     LIMIT       192.168.10.0/24
80/tcp                     ALLOW       Anywhere
443/tcp                    ALLOW       Anywhere
51820/udp                  ALLOW       Anywhere                   # WireGuard
22/tcp on wg0              ALLOW       10.8.0.2                   # SSH par le tunnel
80/tcp (v6)                ALLOW       Anywhere (v6)
443/tcp (v6)               ALLOW       Anywhere (v6)
51820/udp (v6)             ALLOW       Anywhere (v6)              # WireGuard
```

La première laisse arriver le tunnel lui-même : le port UDP 51820, depuis partout, car l'adresse de Camille change au gré de sa connexion. La seconde concerne ce qui **sort** du tunnel : `in on wg0`, c'est-à-dire « par la prise du tunnel », et seulement vers SSH. Un VPN n'est pas une raison de tout ouvrir : Camille a besoin du port 22, elle aura le port 22. Et comme le chapitre 17 l'a recommandé, chaque règle porte son commentaire.

Au routeur, une ligne de plus dans la liste `DEPUIS-INTERNET` du chapitre 18, glissée au bon endroit grâce à son numéro :

```ios
R-TILLEULS>enable
R-TILLEULS#configure terminal
Enter configuration commands, one per line.  End with CNTL/Z.
R-TILLEULS(config)#ip access-list extended DEPUIS-INTERNET
R-TILLEULS(config-ext-nacl)#27 permit udp any host 192.168.20.10 eq 51820
R-TILLEULS(config-ext-nacl)#end
*Dec 24 00:39:05.714: %SYS-5-CONFIG_I: Configured from console by console
R-TILLEULS#show access-lists DEPUIS-INTERNET
Extended IP access list DEPUIS-INTERNET
    remark Trafic qui arrive d Internet
    10 deny ip 192.168.0.0 0.0.255.255 any
    20 permit tcp any host 192.168.20.10 eq 80
    25 permit tcp any host 192.168.20.10 eq 443 (9 matches)
    27 permit udp any host 192.168.20.10 eq 51820
    30 permit icmp any host 192.168.20.10 echo
    40 permit tcp any 192.168.0.0 0.0.255.255 established
    50 permit icmp any 192.168.0.0 0.0.255.255 echo-reply
    60 deny ip any any log (3 matches)
R-TILLEULS#write memory
Building configuration...
[OK]
```

`27`, donc avant le `deny ip any any log` qui termine la liste. Si nous l'avions ajoutée sans numéro, elle serait passée après, et n'aurait jamais servi.

### Le côté portable

Le fichier de Camille est le miroir de celui du serveur, avec une ligne de plus :

```console
root@portable-camille:/etc/wireguard# cat > wg0.conf <<FIN
[Interface]
Address = 10.8.0.2/24
PrivateKey = $(cat portable.key)

[Peer]
# Clinique des Tilleuls
PublicKey = 2Kiet1+zEriEsJ5sDF+bavNE3pMDtHv/TUChqC3EJAI=
Endpoint = 192.168.20.10:51820
AllowedIPs = 10.8.0.0/24
FIN
root@portable-camille:/etc/wireguard# wg-quick up wg0
[#] ip link add wg0 type wireguard
[#] wg setconf wg0 /dev/fd/63
[#] ip -4 address add 10.8.0.2/24 dev wg0
[#] ip link set mtu 1420 up dev wg0
```

`Endpoint` donne l'adresse où trouver l'autre bout. Le serveur n'en a pas besoin : il apprendra celle de Camille quand elle appellera. Et `wg-quick up` montre, précédées de `[#]`, les commandes qu'il tape à votre place : créer la carte, y charger les clés, lui donner son adresse, l'allumer. Rien de magique.

Notez aussi ce que `AllowedIPs` veut dire de ce côté : seul le réseau `10.8.0.0/24` passe par le tunnel. Quand Camille regarde une vidéo, elle ne traverse pas la clinique. Avec `0.0.0.0/0`, **tout** son trafic y passerait : c'est ce que l'on fait dans un hôtel dont on se méfie.

L'instant de vérité :

```console
root@portable-camille:/etc/wireguard# ping -c 3 10.8.0.1
PING 10.8.0.1 (10.8.0.1) 56(84) bytes of data.
64 bytes from 10.8.0.1: icmp_seq=1 ttl=64 time=0.228 ms
64 bytes from 10.8.0.1: icmp_seq=2 ttl=64 time=0.117 ms
64 bytes from 10.8.0.1: icmp_seq=3 ttl=64 time=0.117 ms

--- 10.8.0.1 ping statistics ---
3 packets transmitted, 3 received, 0% packet loss, time 2000ms
rtt min/avg/max/mdev = 0.117/0.154/0.228/0.052 ms
root@portable-camille:/etc/wireguard# wg
interface: wg0
  public key: iUA5NOU6bFtCkf7zHMngm8kxsMAajAvdgLUuqVtQWgg=
  private key: (hidden)
  listening port: 48999

peer: 2Kiet1+zEriEsJ5sDF+bavNE3pMDtHv/TUChqC3EJAI=
  endpoint: 192.168.20.10:51820
  allowed ips: 10.8.0.0/24
  latest handshake: 2 seconds ago
  transfer: 1.68 KiB received, 1.77 KiB sent
```

`latest handshake: 2 seconds ago` : les deux machines se sont serré la main. Cette ligne est le premier endroit où regarder quand un tunnel ne marche pas. Si elle est absente, le tunnel ne s'est **jamais** établi : mauvaise clé, mauvais port, ou pare-feu.

### Que voit un curieux ?

Faisons parler `tcpdump`, notre vieil ami du chapitre 15. Il écoute la **vraie** carte du serveur, pendant que Camille envoie dans le tunnel un `ping` qui répète le mot « Moka » (`4d6f6b61` en hexadécimal) :

```console
root@srv-tilleuls:/etc/wireguard# cd
root@srv-tilleuls:~# tcpdump -nn -i eth0 udp port 51820 -c 4 -w /root/tunnel.pcap &
[1] 69
tcpdump: listening on eth0, link-type EN10MB (Ethernet), snapshot length 262144 bytes
```

```console
root@portable-camille:/etc/wireguard# ping -c 2 -p 4d6f6b61 10.8.0.1
PATTERN: 0x4d6f6b61
PING 10.8.0.1 (10.8.0.1) 56(84) bytes of data.
64 bytes from 10.8.0.1: icmp_seq=1 ttl=64 time=0.117 ms
64 bytes from 10.8.0.1: icmp_seq=2 ttl=64 time=0.117 ms

--- 10.8.0.1 ping statistics ---
2 packets transmitted, 2 received, 0% packet loss, time 1000ms
rtt min/avg/max/mdev = 0.117/0.117/0.117/0.000 ms
```

```console
root@srv-tilleuls:~# 4 packets captured
4 packets received by filter
0 packets dropped by kernel
tcpdump -nn -r /root/tunnel.pcap
reading from file /root/tunnel.pcap, link-type EN10MB (Ethernet), snapshot length 262144
00:39:07.714703 IP 203.0.113.50.48999 > 192.168.20.10.51820: UDP, length 128
00:39:07.714703 IP 192.168.20.10.51820 > 203.0.113.50.48999: UDP, length 128
00:39:08.714820 IP 203.0.113.50.48999 > 192.168.20.10.51820: UDP, length 128
00:39:08.714820 IP 192.168.20.10.51820 > 203.0.113.50.48999: UDP, length 128
[1]+  Done                    tcpdump -nn -i eth0 udp port 51820 -c 4 -w /root/tunnel.pcap
root@srv-tilleuls:~# tcpdump -nn -X -r /root/tunnel.pcap | grep -c Moka
reading from file /root/tunnel.pcap, link-type EN10MB (Ethernet), snapshot length 262144
0
root@srv-tilleuls:~# rm /root/tunnel.pcap
```

Un curieux placé sur le chemin sait que deux adresses se parlent, quand, et en quelle quantité. C'est tout. Il ne voit ni que ce sont des `ping`, ni les adresses `10.8.0.x`, et le mot « Moka » n'apparaît **zéro** fois.

Et le pirate, que voit-il s'il frappe à la porte ?

```console
root@pc-pirate:~# nmap -sU -p 51820 192.168.20.10
Starting Nmap 7.94 ( https://nmap.org ) at 2026-12-24 00:39 UTC
Nmap scan report for 192.168.20.10
Host is up (0.000093s latency).
PORT      STATE         SERVICE
51820/udp open|filtered unknown

Nmap done: 1 IP address (1 host up) scanned in 0.05 seconds
```

`open|filtered` : « soit c'est ouvert, soit c'est filtré, je n'en sais rien ». WireGuard ne répond qu'à ceux dont il connaît la clé. Aux autres, il n'envoie ni refus, ni message d'erreur, ni bonjour : rien. Vu d'Internet, cette porte **n'existe pas**. Comparez avec la bannière d'un serveur SSH.

### Entrer dans la clinique

Le tuyau est posé. Il reste à passer dedans avec SSH, et chacun de nos verrous précédents a son mot à dire. D'abord une clé SSH pour ce nouvel ordinateur. **Une clé par machine** : le jour où l'une est volée, on n'en change qu'une.

```console
user@portable-camille:~$ ssh-keygen -t ed25519 -C camille@portable -f ~/.ssh/id_ed25519
Generating public/private ed25519 key pair.
Created directory '/home/user/.ssh'.
Enter passphrase (empty for no passphrase):
Enter same passphrase again:
Your identification has been saved in /home/user/.ssh/id_ed25519
Your public key has been saved in /home/user/.ssh/id_ed25519.pub
The key fingerprint is:
SHA256:KYbLHQwaeloTgoWBns3JNU1ouTpjTPqTgy2qP/1IF/I camille@portable
The key's randomart image is:
+--[ED25519 256]--+
|oo.   =.         |
|+.   * .         |
|+ B = o          |
| = X =   .       |
|. O + * S        |
| = O * +         |
|. =.B E          |
| o.B.o           |
|=.o.+..          |
+----[SHA256]-----+
user@portable-camille:~$ cat ~/.ssh/id_ed25519.pub
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPRFMA9MXGRVAbBQpYnevCe4M7phzNMRQabsPcLjNQtD camille@portable
```

Camille l'autorise depuis son poste de la clinique, où elle a déjà accès :

```console
user@pc-admin:~$ ssh camille@srv-tilleuls "echo 'from=\"10.8.0.2\" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPRFMA9MXGRVAbBQpYnevCe4M7phzNMRQabsPcLjNQtD camille@portable' >> .ssh/authorized_keys; cut -c 1-60 .ssh/authorized_keys"
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
Enter passphrase for key '/home/user/.ssh/id_ed25519':
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHSekq0YSXuAQBtoUPxCKoho
from="10.8.0.2" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPRFMA9M
```

Voici où sert l'idée de tout à l'heure. Le mot `from="10.8.0.2"`, devant la clé, ajoute une condition : cette clé n'est acceptée que si l'on arrive de l'adresse `10.8.0.2`. Or cette adresse ne s'obtient qu'avec la clé WireGuard. Voler la clé SSH ne suffit plus : il faut aussi le tunnel.

La liste `AllowUsers` du chapitre 14, elle, ne connaît encore que le réseau de la clinique :

```console
root@srv-tilleuls:~# sed -i 's/^AllowUsers .*/AllowUsers camille@192.168.10.* julien@192.168.10.* camille@10.8.0.2/' /etc/ssh/sshd_config.d/10-tilleuls.conf
root@srv-tilleuls:~# sshd -t && systemctl reload ssh
root@srv-tilleuls:~# sshd -T | grep -i allowusers
allowusers camille@192.168.10.*
allowusers julien@192.168.10.*
allowusers camille@10.8.0.2
```

Et maintenant :

```console
user@portable-camille:~$ ssh -o StrictHostKeyChecking=accept-new camille@10.8.0.1 'hostname; echo $SSH_CONNECTION'
Clinique veterinaire des Tilleuls : acces reserve au personnel.
Toute connexion est journalisee. Un acces non autorise est un delit
(article 323-1 du Code penal).
Enter passphrase for key '/home/user/.ssh/id_ed25519':
srv-tilleuls
10.8.0.2 47808 10.8.0.1 22
```

Camille est entrée. La variable `SSH_CONNECTION` raconte le voyage : de `10.8.0.2` vers `10.8.0.1`, par le tunnel. Et par la grande porte ?

```console
user@portable-camille:~$ nc -zv -w 2 192.168.20.10 22
nc: connect to 192.168.20.10 port 22 (tcp) failed: No route to host
```

Toujours rien. Nous avons donné un accès sans ouvrir SSH à qui que ce soit.

Dernier détail pratique : que le tunnel se rallume tout seul au démarrage de l'ordinateur.

```console
root@portable-camille:/etc/wireguard# systemctl enable wg-quick@wg0
Created symlink /etc/systemd/system/multi-user.target.wants/wg-quick@wg0.service → /lib/systemd/system/wg-quick@.service.
root@portable-camille:/etc/wireguard# wg-quick down wg0
[#] ip link delete dev wg0
root@portable-camille:/etc/wireguard# systemctl start wg-quick@wg0
root@portable-camille:/etc/wireguard# systemctl is-active wg-quick@wg0
active
```

::: warning
Un VPN prolonge votre réseau jusque chez quelqu'un. L'ordinateur qui se trouve au bout doit donc être aussi soigné que ceux de la clinique : disque chiffré, mises à jour, écran verrouillé. Le jour où cet ordinateur est perdu, il faut savoir couper son accès en une minute. Nous le ferons, au chapitre 35.
:::

::: summary
- N'ouvrez pas SSH sur Internet pour travailler de l'extérieur : montez un **VPN**, et faites passer SSH dedans.
- WireGuard : une paire de clés par machine, `wg genkey` et `wg pubkey` ; la clé privée ne quitte jamais sa machine.
- `/etc/wireguard/wg0.conf` : `[Interface]` me décrit, chaque `[Peer]` décrit un correspondant ; le service s'appelle `wg-quick@wg0`.
- `AllowedIPs` soude une adresse à une clé : dans le tunnel, l'adresse prouve l'identité.
- Aux inconnus, WireGuard ne répond rien ; à l'écoute, on ne voit que des paquets UDP opaques.
- `wg` montre `latest handshake` : absent, le tunnel n'a jamais fonctionné.
- N'autorisez dans le tunnel que ce qui sert (`ufw allow in on wg0 …`), et liez la clé SSH à l'adresse du tunnel avec `from="…"`.
:::
