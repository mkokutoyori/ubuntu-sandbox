## Yannick, la chambre d'à côté

Chambre 14. Yannick, son verre de cidre, son portable sous Linux. Il a vu Solène saisir ses commandes au bord de la fenêtre, et il est un peu vexé. Il était le premier à demander.

Son cas a l'air plus simple que le précédent : vous connaissez strongSwan depuis le chapitre 11, le guichet de Tréval est ouvert, son compte existe. Il y a pourtant une question nouvelle, et elle est sérieuse : Solène est **déjà connectée**, depuis le **même hôtel**, derrière la **même adresse publique**.

```powershell
PS C:\Users\Administrator> rasdial Moulins solene Levain-Chef-7
Connecting to Moulins...
Verifying username and password...
Registering your computer on the network...
Successfully connected to Moulins.
Command completed successfully.
```

Tréval va-t-il les confondre ?

### Le même guichet, un autre client

D'abord, la confiance. Le certificat de l'autorité, et son empreinte, que Yannick compare avec celle que Solène a notée hier soir sur le menu du restaurant :

```console
root@nomade-lnx:~# curl -s ftp://yannick:Froment1902@203.0.113.22/moulins-ca.crt -o /etc/ipsec.d/cacerts/moulins-ca.crt
root@nomade-lnx:~# openssl x509 -in /etc/ipsec.d/cacerts/moulins-ca.crt -noout -fingerprint -sha1
sha1 Fingerprint=DE:0E:91:B6:C7:29:99:D7:CD:1D:63:50:82:D2:D4:C6:97:61:B9:77
```

Le dossier est celui du chapitre 18 : `/etc/ipsec.d/cacerts`. strongSwan y cherche les autorités auxquelles il a le droit de croire.

Ensuite, la connexion :

```console
root@nomade-lnx:~# cat > /etc/ipsec.conf <<'EOF'
conn moulins
    keyexchange=ikev2
    left=%defaultroute
    leftsourceip=%config
    leftauth=eap-mschapv2
    eap_identity=yannick
    right=203.0.113.2
    rightauth=pubkey
    rightid="C=FR, ST=*, L=*, O=Les Moulins de Treval, OU=*, CN=203.0.113.2"
    rightsubnet=10.10.0.0/24
    ike=aes256-sha256-modp2048!
    esp=aes256-sha256-modp2048!
    dpdaction=restart
    dpddelay=30s
    auto=add
EOF
root@nomade-lnx:~# echo 'yannick : EAP "Epeautre-2026"' > /etc/ipsec.secrets
root@nomade-lnx:~# chmod 600 /etc/ipsec.secrets
root@nomade-lnx:~# ipsec restart
Stopping strongSwan IPsec...
Starting strongSwan 5.9.5 IPsec [starter]...
```

Rapprochez-la de celle de Brézac, au chapitre 11. Voici ce qui change quand on passe d'un bâtiment à une personne :

| La ligne | Ce qu'elle dit | Pourquoi |
|---|---|---|
| `left=%defaultroute` | « mon adresse, c'est celle que j'ai en ce moment » | un nomade en change tous les soirs |
| `leftsourceip=%config` | « prêtez-moi une adresse » | le pendant du `mode-cfg` de Tréval |
| `leftauth=eap-mschapv2` | « moi, je me présente par mot de passe » | EAP, comme Solène |
| `eap_identity=yannick` | « et je m'appelle… » | le nom du compte |
| `rightauth=pubkey` | « vous, par certificat » | on ne donne pas son mot de passe à n'importe qui |
| `rightid="C=FR, … CN=203.0.113.2"` | « et précisément **ce** certificat-là » | sinon, celui de Kermaric ferait l'affaire |

::: warning
La dernière ligne est celle que tout le monde oublie. Le certificat de Kermaric est signé par la même autorité, il est parfaitement valable. Sans `rightid`, quiconque possède **un** certificat des Moulins pourrait se faire passer pour Tréval, et récolter les mots de passe.
:::

Le mot de passe est dans `/etc/ipsec.secrets`, lisible par `root` seul. Retenez bien qu'il est **là**, en clair, sur un portable qui voyage. Nous en reparlerons dans quinze jours, quand il aura pris le train.

```console
root@nomade-lnx:~# ipsec up moulins
initiating IKE_SA moulins[1] to 203.0.113.2
selected proposal: IKE:AES_CBC_256/HMAC_SHA2_256_128/PRF_HMAC_SHA2_256/MODP_2048
received end entity cert "C=FR, ST=Bretagne, L=Treval, O=Les Moulins de Treval, OU=Informatique, CN=203.0.113.2"
  using certificate "C=FR, ST=Bretagne, L=Treval, O=Les Moulins de Treval, OU=Informatique, CN=203.0.113.2"
  using trusted ca certificate "C=FR, O=Les Moulins de Treval, CN=Moulins Root CA"
checking certificate status of "C=FR, ST=Bretagne, L=Treval, O=Les Moulins de Treval, OU=Informatique, CN=203.0.113.2"
certificate status is not available
  reached self-signed root ca with a path length of 0
authentication of 'C=FR, ST=Bretagne, L=Treval, O=Les Moulins de Treval, OU=Informatique, CN=203.0.113.2' with RSA signature successful
server requested EAP_IDENTITY (id 0x01), sending 'yannick'
server requested EAP_MSCHAPV2 authentication (id 0x02)
EAP-MS-CHAPv2 succeeded: 'Authentication'
EAP method EAP_MSCHAPV2 succeeded, MSK established
authentication of '192.168.1.21' (myself) with EAP
authentication of 'C=FR, ST=Bretagne, L=Treval, O=Les Moulins de Treval, OU=Informatique, CN=203.0.113.2' with EAP successful
IKE_SA moulins[1] established between 192.168.1.21[192.168.1.21]...203.0.113.2[C=FR, ST=Bretagne, L=Treval, O=Les Moulins de Treval, OU=Informatique, CN=203.0.113.2]
scheduling reauthentication in 10148s
maximum IKE_SA lifetime 10688s
installing DNS server 10.10.0.20 to /etc/resolv.conf
installing new virtual IP 10.99.0.11
selected proposal: ESP:AES_CBC_256/HMAC_SHA2_256_128/NO_EXT_SEQ
CHILD_SA moulins{1} established with SPIs eec58e82_i dd1a2544_o and TS 10.99.0.11/32 === 10.10.0.0/24
connection 'moulins' established successfully
```

Quelle bavarde, cette commande ! Relisons-la avec la figure du chapitre précédent en tête :

1. `received end entity cert` puis `using trusted ca certificate` : Tréval montre son certificat, Yannick remonte jusqu'à la racine.
2. `authentication of '… CN=203.0.113.2' with RSA signature successful` : Tréval possède bien la clé qui va avec. **Seulement maintenant**, Yannick accepte de parler.
3. `server requested EAP_IDENTITY`, `EAP_MSCHAPV2` : le nom, puis le défi.
4. `authentication … with EAP` : chacun des deux prouve qu'il est bien la personne de la conversation précédente, et pas quelqu'un qui se serait glissé au milieu.
5. `installing DNS server`, `installing new virtual IP 10.99.0.11` : les cadeaux de bienvenue.
6. `CHILD_SA … 10.99.0.11/32 === 10.10.0.0/24` : la phase 2. Elle ne transporte que **son** adresse à lui.

::: info
`certificate status is not available` : strongSwan aurait aimé consulter la liste de révocation, et n'y est pas parvenu : il lui faut pour cela un greffon capable de télécharger, qui n'est pas toujours installé. Il continue quand même. Pour qu'il s'arrête, il existe un réglage, `strictcrlpolicy=yes`. À n'activer que si votre liste est publiée de façon irréprochable, sinon plus personne ne rentre.
:::

```console
root@nomade-lnx:~# curl -s http://10.10.0.20/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
```

*Moulins de Tréval, commandes de farine.* Yannick commande une seconde bolée.

### Deux derrière la même box

Et Solène ?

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

Toujours là. Personne n'a été éjecté. Demandons au FortiGate comment il s'y retrouve :

```fortios
FGT-TREVAL # diagnose vpn ike gateway list
vd: root/0
name: VPN-KERMARIC
version: 2
interface: wan1 8
addr: 203.0.113.2:500 -> 203.0.113.10:500
created: 983s ago
IKE SA: created 1/1
IPsec SA: created 1/2
------------------------------------------------------
vd: root/0
name: VPN-BREZAC
version: 2
interface: wan1 8
addr: 203.0.113.2:500 -> 203.0.113.18:500
created: 762s ago
IKE SA: created 1/1
IPsec SA: created 1/1
------------------------------------------------------
vd: root/0
name: VPN-ANCELIN
version: 2
interface: wan1 8
addr: 203.0.113.2:500 -> 203.0.113.14:500
created: 0s ago
IKE SA: created 0/0
IPsec SA: created 0/1
------------------------------------------------------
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
------------------------------------------------------
vd: root/0
name: VPN-NOMADES_1
version: 2
interface: wan1 8
addr: 203.0.113.2:4500 -> 203.0.113.6:1025
created: 60s ago
eap-user: yannick
assigned IPv4 address: 10.99.0.11/255.255.255.0
IKE SA: created 1/1
IPsec SA: created 1/1
```

Lisez les deux dernières fiches. `VPN-NOMADES_0` et `VPN-NOMADES_1`. **La même** adresse, `203.0.113.6`, mais deux ports : `4500` pour Solène, `1025` pour Yannick. D'où sort ce `1025` ? Du carnet de la box :

```ios
BOX-HOTEL#show ip nat translations
Pro  Inside global          Inside local           Outside local          Outside global
udp  203.0.113.6:500        192.168.1.20:500       203.0.113.2:500        203.0.113.2:500
udp  203.0.113.6:4500       192.168.1.20:4500      203.0.113.2:4500       203.0.113.2:4500
udp  203.0.113.6:1          192.168.1.21:500       203.0.113.2:500        203.0.113.2:500
udp  203.0.113.6:1025       192.168.1.21:4500      203.0.113.2:4500       203.0.113.2:4500
```

Les deux portables sont partis du port 4500. La box a laissé le sien à Solène, arrivée la première, et en a trouvé un autre pour Yannick. C'est le mécanisme du chapitre 16, avec un locataire de plus.

::: remember
Derrière un NAT, un nomade n'est pas une adresse : c'est une adresse **et un port**. Voilà pourquoi NAT-T était indispensable. Avec de l'ESP nu, sans ports, un seul client par hôtel aurait pu travailler. Le deuxième aurait décroché le téléphone du premier.
:::

### Où vont mes paquets ?

```console
root@nomade-lnx:~# ip -br address
lo               UNKNOWN        127.0.0.1/8 ::1/128
eth0             UP             192.168.1.21/24 10.99.0.11/32 fe80::ff:fe00:63/64
eth1             DOWN
eth2             DOWN
eth3             DOWN
root@nomade-lnx:~# ip route show table 220
10.10.0.0/24 via 192.168.1.1 dev eth0 proto static src 10.99.0.11
root@nomade-lnx:~# cat /etc/resolv.conf
nameserver 10.10.0.20   # by strongSwan
# This is /run/systemd/resolve/stub-resolv.conf managed by man:systemd-resolved(8).
# Do not edit.
#
# This file might be symlinked as /etc/resolv.conf. If you're looking at
# /etc/resolv.conf and seeing this text, you have followed the symlink.
#
# This is a dynamic resolv.conf file for connecting local clients to the
# internal DNS stub resolver of systemd-resolved. This file lists all
# configured search domains.
#
# Run "resolvectl status" to see details about the uplink DNS servers
# currently in use.
#
# Third party programs should typically not access this file directly, but only
# through the symlink at /etc/resolv.conf. To manage man:resolv.conf(5) in a
# different way, replace this symlink by a static file or a different symlink.
#
# See man:systemd-resolved.service(8) for details about the supported modes of
# operation for /etc/resolv.conf.

nameserver 127.0.0.53
options edns0 trust-ad
search .
```

L'adresse prêtée, `10.99.0.11`, est posée sur `eth0`, à côté de celle de l'hôtel. La route vers Tréval est dans la fameuse table **220**. Et `resolv.conf` a changé, avec un petit mot de l'auteur : `# by strongSwan`.

Le reste du monde, lui, n'est pas concerné :

```console
root@nomade-lnx:~# traceroute -n -q 1 203.0.113.22
traceroute to 203.0.113.22 (203.0.113.22), 30 hops max, 60 byte packets
 1  192.168.1.1  0.003 ms
 2  203.0.113.5  0.004 ms
 3  198.18.0.1  0.007 ms
 4  203.0.113.22  0.010 ms
```

```console
root@nomade-lnx:~# ping -c 1 10.20.0.10
PING 10.20.0.10 (10.20.0.10) 56(84) bytes of data.
From 203.0.113.5 icmp_seq=1 Destination Net Unreachable

--- 10.20.0.10 ping statistics ---
1 packets transmitted, 0 received, +1 errors, 100% packet loss, time 0ms
```

Le premier est un tunnel partagé, comme chez Solène. Le second est plus intéressant. Yannick essaie de joindre le bureau de Kermaric, `10.20.0.10`, et l'opérateur lui répond qu'il ne connaît pas. Pourtant Tréval, lui, sait aller à Kermaric !

::: question
Pourquoi Yannick ne peut-il pas y aller **à travers** Tréval ?
:::

Parce que rien ne l'y autorise, à trois endroits. `rightsubnet=10.10.0.0/24` dit à son portable de n'envoyer que Tréval dans le tunnel. La politique 60 ne laisse passer que vers `NET-TREVAL`. Et le tunnel de Kermaric ne transporte pas `10.99.0.0/24`. Il faudrait ouvrir les trois. On appelle ce montage *hub and spoke* (« moyeu et rayons »), et c'est une bonne chose qu'il ne se produise pas tout seul.

### Des noms plutôt que des numéros

`http://10.10.0.20/`, c'est bien. `http://commandes.moulins.example/`, c'est mieux : Solène peut le lire à voix haute. Le FortiGate annonce déjà un serveur de noms à ses nomades, `10.10.0.20`. Encore faut-il qu'il existe. Installons-le :

```console
root@srv-erp:~/pki# apt install -y bind9 > /dev/null 2>&1
root@srv-erp:~/pki# cat >> /etc/bind/named.conf.local <<'EOF'
zone "moulins.example" {
    type master;
    file "/etc/bind/db.moulins.example";
};
EOF
root@srv-erp:~/pki# cat > /etc/bind/db.moulins.example <<'EOF'
$TTL 3600
@          IN SOA srv-erp.moulins.example. admin.moulins.example. ( 1 3600 600 604800 3600 )
           IN NS  srv-erp.moulins.example.
srv-erp    IN A   10.10.0.20
commandes  IN A   10.10.0.20
compta     IN A   10.10.0.20
EOF
root@srv-erp:~/pki# named-checkzone moulins.example /etc/bind/db.moulins.example
zone moulins.example/IN: loaded serial 1
OK
root@srv-erp:~/pki# systemctl restart bind9
root@srv-erp:~/pki# dig +short @10.10.0.20 commandes.moulins.example
10.10.0.20
```

Trois noms, une adresse. Aucun changement sur les portables :

```console
root@nomade-lnx:~# curl -s http://commandes.moulins.example/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
```

```powershell
PS C:\Users\Administrator> curl.exe -s http://commandes.moulins.example/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
```

::: info
Un détail à surveiller : pendant que le tunnel est monté, le portable de Yannick pose **toutes** ses questions de noms à Tréval, même « où est mon site de cinéma ? ». Notre petit serveur ne connaît que les Moulins. En vrai, on lui apprend à transmettre les autres questions (un *forwarder*), ou l'on configure le portable pour ne lui demander que `moulins.example`. Et si le tunnel tombe brutalement, vérifiez que l'ancien `resolv.conf` est revenu : « le Wi-Fi est en panne » cache souvent cela.
:::

### À chacun ses portes

La comptabilité s'installe sur le serveur, sur le port 8080 :

```console
root@srv-erp:~/pki# mkdir -p /var/www/compta
root@srv-erp:~/pki# echo 'Moulins de Treval - comptabilite' > /var/www/compta/index.html
root@srv-erp:~/pki# cat > /etc/nginx/conf.d/compta.conf <<'EOF'
server {
    listen 8080;
    root /var/www/compta;
}
EOF
root@srv-erp:~/pki# nginx -t
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
root@srv-erp:~/pki# systemctl reload nginx
root@srv-erp:~/pki# curl -s http://127.0.0.1:8080/
Moulins de Treval - comptabilite
```

Solène en a besoin. Yannick, non. Or les deux arrivent par la même interface, avec des adresses tirées au sort. Comment les distinguer ? Par leur **nom**, puisque le FortiGate le connaît :

```fortios
FGT-TREVAL # config firewall service custom
FGT-TREVAL (custom) # edit "COMPTA"
new entry 'COMPTA' added
FGT-TREVAL (COMPTA) # set tcp-portrange 8080
FGT-TREVAL (COMPTA) # next
FGT-TREVAL (custom) # end
FGT-TREVAL # config user group
FGT-TREVAL (group) # edit "GRP-COMPTA"
new entry 'GRP-COMPTA' added
FGT-TREVAL (GRP-COMPTA) # set member "solene"
FGT-TREVAL (GRP-COMPTA) # next
FGT-TREVAL (group) # end
FGT-TREVAL # config firewall policy
FGT-TREVAL (policy) # edit 61
new entry '61' added
FGT-TREVAL (61) # set name "Compta-vers-Treval"
FGT-TREVAL (61) # set srcintf "VPN-NOMADES"
FGT-TREVAL (61) # set dstintf "port1"
FGT-TREVAL (61) # set srcaddr "NET-NOMADES"
FGT-TREVAL (61) # set dstaddr "SRV-ERP"
FGT-TREVAL (61) # set groups "GRP-COMPTA"
FGT-TREVAL (61) # set action accept
FGT-TREVAL (61) # set schedule "always"
FGT-TREVAL (61) # set service "COMPTA"
FGT-TREVAL (61) # next
FGT-TREVAL (policy) # end
```

La politique 61 porte une ligne que nous n'avions jamais utilisée : `set groups "GRP-COMPTA"`. Elle ne s'applique qu'aux membres de ce groupe, quelle que soit leur adresse du jour.

```powershell
PS C:\Users\Administrator> curl.exe -s -m 5 http://compta.moulins.example:8080/
PS C:\Users\Administrator> rasdial Moulins /disconnect
Command completed successfully.
PS C:\Users\Administrator> rasdial Moulins solene Levain-Chef-7
Connecting to Moulins...
Verifying username and password...
Registering your computer on the network...
Successfully connected to Moulins.
Command completed successfully.
PS C:\Users\Administrator> curl.exe -s http://compta.moulins.example:8080/
Moulins de Treval - comptabilite
```

Regardez bien : le premier essai **échoue**. Solène est membre du groupe depuis dix secondes, mais le FortiGate a noté ses groupes au moment où elle est **entrée**. Elle raccroche, elle recompose, et la porte s'ouvre.

```console
root@nomade-lnx:~# curl -s -m 5 http://compta.moulins.example:8080/ || echo 'refuse'
refuse
```

`refuse`. Même hôtel, même tunnel, même serveur, et pas les mêmes droits.

::: remember
Un VPN d'accès distant répond à deux questions distinctes. « Qui êtes-vous ? » se règle à l'entrée, avec EAP. « Où avez-vous le droit d'aller ? » se règle dans les **politiques**, par groupe. Beaucoup d'entreprises soignent la première et oublient la seconde : tous les nomades voient alors tout le réseau.
:::

### Exercice : « ça marche pour elle, pas pour moi »

Yannick raccroche pour la nuit :

```console
root@nomade-lnx:~# ipsec down moulins
deleting IKE_SA moulins[1] between 192.168.1.21[192.168.1.21]...203.0.113.2[C=FR, ST=Bretagne, L=Treval, O=Les Moulins de Treval, OU=Informatique, CN=203.0.113.2]
sending DELETE for IKE_SA moulins[1]
IKE_SA deleted
IKE_SA [1] closed successfully
```

Pendant la soirée, Gaspard a « fait un peu de ménage » à Tréval :

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-NOMADES"
FGT-TREVAL (VPN-NOMADES) # set ipv4-end-ip 10.99.0.10
FGT-TREVAL (VPN-NOMADES) # next
FGT-TREVAL (phase1-interface) # end
```

Au matin, Solène travaille déjà. Et Yannick :

```console
root@nomade-lnx:~# ipsec up moulins | tail -n 4
server requested EAP_MSCHAPV2 authentication (id 0x02)
EAP-MS-CHAPv2 succeeded: 'Authentication'
received INTERNAL_ADDRESS_FAILURE notify, no CHILD_SA built
establishing connection 'moulins' failed
```

1. Le mot de passe est-il en cause ? Justifiez avec une ligne de la sortie.
2. Traduisez `INTERNAL_ADDRESS_FAILURE`. Que cherche-t-on, et chez qui ?
3. Pourquoi Solène n'est-elle pas gênée ?
4. Réparez, vérifiez, et assurez-vous de n'avoir dérangé personne.

#### Correction

**1.** Non : `EAP-MS-CHAPv2 succeeded`. L'authentification est passée. La panne vient **après**.

**2.** « Échec d'adresse interne » : Yannick demande une adresse, et le guichet n'en a plus à prêter. On regarde donc la **plage**, à Tréval :

```fortios
FGT-TREVAL # show vpn ipsec phase1-interface VPN-NOMADES | grep ipv4
        set ipv4-start-ip 10.99.0.10
        set ipv4-end-ip 10.99.0.10
        set ipv4-netmask 255.255.255.0
        set ipv4-dns-server1 10.10.0.20
FGT-TREVAL # diagnose vpn ike gateway list name VPN-NOMADES
vd: root/0
name: VPN-NOMADES_0
version: 2
interface: wan1 8
addr: 203.0.113.2:4500 -> 203.0.113.6:4500
created: 105s ago
eap-user: solene
assigned IPv4 address: 10.99.0.10/255.255.255.0
IKE SA: created 1/1
IPsec SA: created 1/1
```

De `10.99.0.10` à `10.99.0.10`. Une plage d'une seule adresse, et Solène l'occupe. Gaspard a confondu la fin avec le début.

**3.** Elle est arrivée la première. C'est d'ailleurs la signature de cette panne : elle frappe les **derniers** arrivés, et elle guérit toute seule quand quelqu'un s'en va. On la voit surtout le lundi matin, dans les entreprises qui ont embauché sans agrandir la plage.

**4.**

```fortios
FGT-TREVAL # config vpn ipsec phase1-interface
FGT-TREVAL (phase1-interface) # edit "VPN-NOMADES"
FGT-TREVAL (VPN-NOMADES) # set ipv4-end-ip 10.99.0.50
FGT-TREVAL (VPN-NOMADES) # next
FGT-TREVAL (phase1-interface) # end
```

```console
root@nomade-lnx:~# ipsec up moulins | tail -n 1
connection 'moulins' established successfully
root@nomade-lnx:~# curl -s http://commandes.moulins.example/
<html><body><h1>Moulins de Treval - commandes de farine</h1></body></html>
```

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

Solène n'a rien remarqué : modifier la plage ne coupe pas ceux qui ont déjà leur adresse.

::: summary
- Un client strongSwan nomade : `left=%defaultroute`, `leftsourceip=%config`, `leftauth=eap-mschapv2`, `rightauth=pubkey`.
- **`rightid`** n'est pas facultatif : sans lui, tout certificat de votre autorité peut se faire passer pour la passerelle.
- Derrière un NAT, deux clients se distinguent par le **port** : c'est NAT-T qui rend la chose possible.
- La passerelle prête l'adresse et annonce le **serveur de noms**. Surveillez `/etc/resolv.conf`.
- Atteindre un autre site **à travers** la passerelle demande trois autorisations : le sélecteur du client, la politique, et l'autre tunnel.
- Les **droits** se règlent par groupe, dans les politiques. Un changement de groupe ne vaut qu'à la prochaine connexion.
- `INTERNAL_ADDRESS_FAILURE` : la plage est épuisée. Les derniers arrivés trinquent.
:::
