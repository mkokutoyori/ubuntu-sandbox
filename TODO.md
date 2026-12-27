# TODO — manquements mesurés, non encore fermés

Un manquement n'entre ici que s'il a été **mesuré** : commande tapée,
état relu, écart constaté. Chaque entrée dit *ce qui est cassé*, *comment
on l'a vu*, et *pourquoi ce n'est pas fermé*. Une entrée fermée est
retirée d'ici et racontée dans son message de commit, jamais dans le
code (`CLAUDE.md` : le code ne porte pas de commentaire).

Format : `[famille] intitulé` puis constat / mesure / raison du report.

---

## Routeur Huawei AR (VRP), IPsec

### [ipsec] `tunnel local` d'une `ipsec policy` est range et rendu, jamais evalue
Lu le 2026-12-25 dans `HuaweiIPSecCommands.ts` : `tunnel local <ip>` ecrit
`tunnelLocal` sur l'entree, `display current-configuration` le rend, et
aucun chemin d'emission ne le lit. L'adresse source d'une negociation est
celle de `local-address` (dans l'`ike peer`), sinon celle de l'interface de
sortie. **Pourquoi** : la page du guide AR qui dit laquelle des deux
l'emporte quand elles different, et si la commande agit sur une politique
`isakmp` ou seulement `manual`, n'est pas joignable (voir l'entree suivante).

### [ike] vues non attestees : `display ike statistics`, `display ipsec profile`
Aucune sortie verbatim d'un AR n'est joignable. `display ike statistics`
n'existe donc pas et `display ipsec profile`, `display ipsec session`,
`display ike global-config`, `display ike pre-shared-key`,
`display ipsec dynamic-policy`, `display ikev2 proposal|policy|profile` et
`display ike v2 proposal|policy|profile|keyring` gardent leur texte d'avant,
dont une partie est celui d'IOS. Le journal emis par `reset ike sa`
(`%CRYPTO-5-IKMP_SA_NOT_AUTH`, `LoggingConfig.ts`) est aussi un mnemonique
IOS. Il faut une capture d'AR pour chacun.
Repris le 2026-12-25 avec un acces reseau complet : support.huawei.com et
info.support.huawei.com rendent 403 (« Access Denied ») a un navigateur
automatise et une coquille vide a `curl` ; ce refus n'a pas ete contourne.
Pages a ouvrir A LA MAIN, et dont le texte copie suffirait :
- `display ike statistics { all | msg | cert | v1 | v2 }`, AR500 V200R007 :
  support.huawei.com/enterprise/en/doc/EDOC1000097293/722b7c06/display-ike-statistics
- `display ipsec profile [ brief | name <nom> ]`, AR V200R007, chapitre
  « IPSec configuration commands » : .../zh/doc/EDOC1000097173/bbfcca36, et
  V200R010 : .../en/doc/EDOC1100207804/bbfcca36/ipsec-configuration-commands
La seule capture trouvee ailleurs, `display ike statistics v1` sur un AR
d'eNSP (blog Labnario « IPSec on Huawei AR router », copie silo.tips), donne
les libelles mais a perdu ses espaces, et ses compteurs voisins sont des
valeurs non initialisees (3435973836) : elle ne fixe ni l'alignement ni le
sens de « profile peers : 17 » sur un routeur qui n'a qu'un pair. Les
sorties H3C du meme nom ne valent pas pour VRP.

## Commutateur Huawei (VRP)

### [acl] VRP n'a pas d'ACL IPv6, et `acl ipv6` est refusee
`acl ipv6 name <nom>` rangeait la liste dans le magasin **IPv4** avec le
type `extended`, sous une invite annoncant `acl-adv-<nom>` — donc une
ACL IPv6 qui n'en etait pas une. Elle ne pouvait meme pas recevoir de
regle : l'analyseur de `rule` valide en IPv4 et refuse
`2001:db8::/64`. La commande est desormais REFUSEE en nommant ce qui
manque (`AUDIT-ACL-IPV6.md`, V-10).
**Mesure** : `acl ipv6 name V6` puis `rule 5 permit tcp source any …`
— la liste apparaissait dans `_aclFind('V6')` (magasin v4) et
`getIpv6AccessLists()` restait vide.
**Ce qui manque, dans cet ordre** : une liaison de plan de donnees
(`HuaweiRouter` ne surcharge pas `getIpv6TrafficFilter`), puis
`traffic-filter ipv6 inbound`, puis une table de regles ACL6 et son
analyseur d'operandes IPv6, puis l'invite `acl6-basic-`/`acl6-adv-` et
`display acl ipv6`. La liaison d'abord : construire la table en premier
donnerait un magasin que personne ne lit, ce qui est le defaut que les
cinq audits ACL referment.
**Nuance assumee** (`CLAUDE.md` §6) : une commande qu'une vraie machine
accepte peut etre STOCKEE plutot que refusee pour qu'un import de
topologie ne la perde pas. Ici elle est refusee, parce qu'aucune regle
ne pouvait etre stockee de toute facon — il n'y a donc pas de
configuration a perdre, et l'accepter reconduirait le mensonge.

### [acl] le drapeau `ipv6` de `analyserAcl` est supprime
Il etait pose par la grammaire et lu par PERSONNE, ce qui est
exactement comment `acl ipv6` a pu creer une liste IPv4 sans que rien
ne le signale. Retire avec la refutation ci-dessus.

## Routeur Cisco (IOS)

### [ios] `interface range loopback 1 - 3` ne cree pas les loopbacks absentes
La plage ouvre celles qui existent et refuse une borne inexistante (`% Invalid interface range.`). Les sous-interfaces, elles, sont creees, ce que
l'exemple `interface range fastethernet0/0.11 - fastethernet0/0.60` de la reference MPLS dit en toutes lettres.
**Bloque** : la reference du depot (Catalyst 9600) dit seulement « configure a range of loopback interfaces », sans dire si elle cree ;
`www.cisco.com` repond 403 a un acces automatise. Il faut une capture, ou le PDF « Interface and Hardware Component Command Reference » dans `official_docs/`.

### [ios] deux interfaces acceptent la meme adresse sans un mot
**Mesure** : `ip address 10.0.0.1 255.255.255.0` sur Gi0/0 puis Gi0/1 : les deux la portent. Un vrai IOS refuse un reseau deja porte par une autre interface.
**Bloque** : le texte exact, et surtout la regle quand l'autre interface est `shutdown` (refus a la frappe, ou au `no shutdown`), ne sont dans aucun
document de `official_docs/` ; meme blocage 403 que ci-dessus.

## Diagnostic reseau

## Pare-feu FortiGate

### [fortios] le classement FortiGuard est une table locale
Un profil web neuf porte les 34 filtres de categorie d'un FortiOS 7.6.2 et leurs actions (`block`, `warning`, `authenticate`, `monitor`) agissent.
Les identifiants et les noms de categorie sont ceux du boitier de reference (`set category ?`), mais le classement des SITES est une table
(`inspection/UrlCategories.ts`) : quelques noms d'exemple par categorie, les noms et adresses reserves aux laboratoires en 52. Le reste est « Unrated ».
**Bloque** : la base de Fortinet est un service sous abonnement, non redistribuable ; `www.fortiguard.com` est refuse par le proxy de cet environnement.
Non mesure faute de licence sur le boitier : la forme de l'adresse derriere `Proceed` (ici `https://<interface>:8020/<jeton>`, le port etant celui de
`ovrd-auth-port-warning`), et la page que recoit un client HTTPS en `certificate-inspection` (ici la connexion est refusee).

### [fortios] onze reponses du corpus 7.6.2 encore differentes, et ce qui les bloque
Chaque reponse reste listee avec sa raison dans `fixtures/fortios-7.6.2-*-known-divergences.json` ; les 109 reponses qui ne decrivent que l'etat du
boitier de reference (licence d'evaluation, port unique, compteurs, horloge) y sont ecartees, la reponse reelle gardee dans `captured`.
- `set type load-balance` d'un VIP (1) : le boitier l'accepte, mais ni la reference CLI ni le guide ne disent comment il choisit une adresse de `mappedip`.
- `resolve-ip` (2) : aucune capture ne montre le champ d'un enregistrement de trafic qui porte le nom resolu.
- le fuseau d'usine US/Pacific (3) : l'horloge simulee de toutes les machines part sur Europe/Paris.
- `address6 all6` (1) : absent du boitier, garde parce que des labs exportes le nomment.
- `get system performance firewall statistics` (1) : les ports de chaque categorie ne sont documentes sur aucune page atteignable.
- `diagnose firewall iprope6 list` (1) : la mise en page d'une politique NAT64 et d'une politique NAT46 compilees est vue (gardee dans `captured` du corpus nat46),
  mais elle repose sur des drapeaux hexadecimaux et des `uuid_idx` dont le sens n'est documente nulle part.
- `diagnose log kernel-stats` (1) : aucune file d'attente de journaux a compter.
- `diagnose sys ntp status` (1) : sens des champs `S:` et `T:` d'un serveur non resolu non documente.
Vues absentes, vues sur le boitier hors corpus : `diagnose sys sdwan sla-log <sonde> <n>` et `intf-sla-log <interface>` (l'historique des mesures n'est
pas garde). Le `neighbor` SD-WAN et le connecteur SDN `azure`/`aws` sont gardes et rendus sans effet, faute de plan de controle a interroger ;
`diagnose debug flow show iprope` est garde mais n'ajoute aucune ligne a la trace.

### [fortios] `diagnose debug flow` n'a pas la mise en page de 7.6.2
**Mesure** sur le boitier : `id=65308`, `trace_id=`, `func=print_pkt_detail line=5998`, l'adresse et le port avec `flag [S], seq, ack, win`, puis
`init_ip_session_common line=6198`, `get_new_addr line=1303` (`find DNAT: IP-…, port-…`), `get_vip46_addr line=1150` (`find DNAT46: IP-…, port-…`),
`fw_pre_route_handler line=192` (`VIP-…, outdev-…`), `__ip_session_run_tuple line=3538` (`DNAT a:p->b:q`), `__vf_ip_route_input_rcu line=2116`
(`find a route: flag=… gw-… via …`). Le simulateur garde les numeros de ligne et l'identifiant d'une version anterieure ; seule la ligne `find DNAT46` suit 7.6.2.
**Bloque** : la fin de la trace (politique qui accepte, SNAT, emission) n'est pas observable, le boitier sans licence jetant le paquet avant.

### [fortios] attributs acceptes, rendus et sans effet
Un vrai boitier les accepte et le moteur ne les honore pas ; ils sont gardes pour qu'une configuration importee ne perde rien :
- `config system link-monitor` : `update-cascade-interface`, `diffservcode`, `class-id`, `ha-priority` ;
- `config system dhcp server` : `timezone-option`, `auto-configuration`.
`probe-count` d'une sonde SD-WAN vaut 5 ici et 30 sur le boitier : la-bas c'est la fenetre des dernieres sondes sur laquelle la latence, la gigue et la
perte sont calculees, ici c'est le nombre de sondes d'une salve. Passer a une fenetre glissante change le moment ou un membre est declare mort dans les
laboratoires existants (livre, chapitre 18) : a faire avec eux.

### [fortios] un refus d'`allowaccess` route est BAVARD
Sous-produit du lot qui a ferme l'incoherence Windows/Linux. Sur le
segment propre de l'interface, un `ssh` vers une interface qui ne
l'autorise pas rend `Connection timed out` — un silence, la forme que
`fortios-acces-ssh-admin.test.ts` decrit comme juste (« il n'obtient
aucun refus, il n'obtient rien »). Le meme refus, atteint par ROUTAGE
depuis un autre segment, a longtemps rendu `No route to host`. Depuis
que le parcours d'accessibilite trouve les adresses de l'equipement
atteint, ce cas-la rend bien un silence ; reste a verifier qu'aucun
autre chemin ne produit encore un refus bavard.

### [windows] un poste Windows ne route pas quand sa passerelle est le pare-feu
MESURE :

    Linux,   defaut 192.168.1.99 (pare-feu)  -> ping 192.168.20.2  RECU
    Windows, defaut 192.168.1.99 (pare-feu)  -> ping 192.168.20.2  General failure

Meme maquette, meme passerelle, deux hotes, deux reponses. Avec un
ROUTEUR comme passerelle, les deux passent — `netsh interface ip set
address ... static <ip> <masque> <routeur>` installe bien la route. Le
cas fautif est donc etroit : la passerelle est le PARE-FEU.

### [fortios] phase1-interface : ce que FortiOS 7.6.2 n'offre que sous condition, et l'ordre de `show`
Mesure sur le boitier de reference (fg2, FortiOS 7.6.2 build3462) :
- `ike-version 2` : `set xauthtype` et `set mode` -> `command parse error`
  (`set mode ?` complete alors `mode-cfg`) ; `set authusrgrp` -> parse
  error tant que `set eap enable` n'est pas pose, puis offert ; `set
  eap-identity ?` -> `use-id-payload`, `send-request`.
- `ike-version 1`, `type dynamic` : `set authusrgrp` et `set eap` ->
  parse error ; `set xauthtype ?` -> `disable`, `pap`, `chap`, `auto`
  (pas de `client`, refuse en parse error sur une passerelle dynamique) ;
  `authusrgrp` n'est offert qu'apres un `xauthtype` serveur.
- `show` d'une phase 1 dial-up IKEv1 : ordre `type, interface, mode,
  peertype, net-device, mode-cfg, ipv4-dns-server1, proposal, dpd, dhgrp,
  xauthtype, authusrgrp, ipv4-start-ip, ipv4-end-ip, ipv4-netmask,
  ipv4-split-include, psksecret, dpd-retryinterval` ; `ike-version 1`
  (defaut) n'est pas rendu ; `dpd-retryinterval 60` l'est. L'ordre complet
  de `show full-configuration` a ete releve (90 attributs).
Ferme (sonde `probe-fortigate-phase1-offers-what-fortios-7-6-2-offers`) :
`mode` et `xauthtype` seulement en IKEv1, `authusrgrp` seulement apres un
`xauthtype` serveur, `xauthtype client` refuse sur une passerelle
dynamique, `chap` et `usrgrp` presents, `xauthtype` rendu avant
`authusrgrp`. Reste, mesure sur le simulateur le 2026-12-16 :
- `set xauthtype ?` sur une passerelle dynamique liste encore `client`, et
  dans l'ordre alphabetique (`auto, chap, client, disable, pap`) ou le
  boitier suit l'ordre du schema (`disable, pap, chap, auto`) : le schema
  n'a pas de filtre de valeurs par contexte pour l'aide `?`.
- `show` rend `interface, type, mode, peertype, psksecret, proposal,
  dhgrp, dpd, net-device, mode-cfg, xauthtype, authusrgrp, ipv4-*,
  ipv4-dns-server1` : `type` avant `interface`, `psksecret` en fin, `dpd`
  avant `dhgrp` et `ipv4-dns-server1` apres `mode-cfg` restent a aligner
  sur l'ordre releve, et `dpd-retryinterval 60` n'est pas rendu.
- `eap` (et donc `authusrgrp` en IKEv2) n'existe pas : il viendra avec
  l'EAP d'IKEv2 que le client Windows demande.

### [fortios] `diagnose vpn ike gateway list` rend le modele d'un tunnel dial-up, pas son instance
Un vrai FortiGate cree, pour chaque client d'une phase 1 `type dynamic`,
une instance (`VPN-Teletravail_0`) dont la ligne `addr:` porte l'adresse
locale et celle du client, et dont les compteurs `IKE SA`/`IPsec SA`
comptent la negociation. Le rendu actuel liste le modele : `addr:
0.0.0.0:500 -> 0.0.0.0:500`, `IKE SA: created 0/0`, meme quand un client
strongSwan est connecte (livre FortiGate, chapitre 16) ; la ligne `addr`
d'un tunnel statique porte aussi `0.0.0.0` au lieu de l'adresse de
l'interface.
**Mesure** : apres `ipsec up siege` sur PORTABLE, la vue nomme bien
`xauth-user: marie.durand` et l'adresse attribuee, mais pas le pair.
**Report** : le format exact d'une instance (nom suffixe, champs
`tun_id`, `remote_location`, temps d'etablissement, SPI par selecteur) n'a
pas ete capture sur le FortiOS 7.6.2 de reference ; il faut un client
dial-up branche sur ce boitier pour le relever avant de l'ecrire.

### [fortios] `diagnose vpn tunnel down` et `diagnose vpn ike gateway clear` ne defont pas un client dial-up
Avec un client strongSwan connecte au modele dial-up `VPN-T` (laboratoire
`strongswanDialupLab`), `diagnose vpn tunnel down VPN-T` ne rend rien,
remet les compteurs `IKE SA` de `diagnose vpn ike gateway list` a `0/0`
mais laisse `IPsec SA: created 0/1`, et n'emet aucun DELETE : le poste
reste `1 up` et son journal ne voit rien. `diagnose vpn ike gateway clear`
ne rend rien et ne change rien (`IKE SA: created 1/1`, poste `1 up`).
`diagnose vpn tunnel down VPN-T_0` repond `Unknown phase2: VPN-T_0`, faute
d'instance (entree precedente). Seul `IpsecEngine.clearSAsForPeer` defait
les SA des deux cotes, le DELETE passant sur le fil (sonde
`probe-charon-logs-through-sys-logger-like-strongswan-5-9-5.test.ts`).
**Report** : ce que FortiOS 7.6.2 envoie au pair sur ces deux commandes
(DELETE ou non) n'est pas atteste ; il faut d'abord l'instance dial-up de
l'entree precedente, puis une capture.

### [fortios] `session-ttl default never` : le rendu d'une session sans echeance n'est pas atteste
`set default never` est accepte et EVALUE : la session recoit une echeance
infinie et la minuterie de vieillissement ne l'arme pas. Ce que
`diagnose sys session list` affiche alors dans `timeout=` et `expire=`
n'a pas pu etre lu : docs.fortinet.com, community.fortinet.com et
help.fortinet.com sont refuses par le proxy de cet environnement. Le
simulateur ecrit `never` dans les deux champs ; c'est un choix, pas une
transcription.

### [fortios] sur un VIP qui traduit le port, la `service` d'une politique porte-t-elle le port d'origine ou le port traduit ?
MESURE : un VIP `extport 443 -> mappedport 80` avec une politique `set service "HTTPS"` ne laisse rien passer, alors que
`set service "HTTP"` laisse passer (le simulateur compare le port APRES la traduction). La meme chose pour un VIP
`server-load-balance` dont le serveur reel ecoute sur 80. Aucune source du depot ne dit lequel des deux ports la politique
FortiOS compare (docs.fortinet.com est refuse par le proxy de cet environnement) : le comportement actuel est conserve,
et le lab Meridian utilise `service "ALL"` sur cette politique pour n'enseigner ni l'un ni l'autre. A trancher des
qu'une transcription d'un `diagnose debug flow` sur un VIP a port traduit est disponible.

### [fortios] `config log syslogd setting` : `source-ip` et `enc-algorithm` sont refuses
Le collecteur emet maintenant l'enregistrement de journal lui-meme dans le `format` declare. Restent refuses, faute de brique :
une adresse source par collecteur (l'agent syslog estampille l'adresse de l'interface de sortie ou nommee, et le transport TCP
ne la controle pas) et le TLS (`enc-algorithm`, qui demande un ecouteur TLS cote collecteur, absent de `rsyslog` ici).

### [fortios] `config log syslogd setting` : la question du port n'est mesuree qu'en `mode udp`
En `mode udp`, quitter l'objet avec un port autre que 514 pose la question capturee sur 7.6.2 (« Port N is different from default
port 514. », « Port set to 514 » sur refus). En `legacy-reliable` et `reliable`, aucune capture ne dit si la question existe ni
quel port par defaut elle cite (514 ? 601 de la RFC 6587 ?) : le simulateur ne demande rien. A capturer avant d'etendre.

### [fortios] seul l'assistant de session `ftp` agit
`config system session-helper` porte la table d'usine de FortiOS (vingt
entrees, source : un `show full-configuration` FortiOS 5.04 publie dans
Azure/Azure-vpn-config-samples) et c'est elle qui dit ou l'assistant FTP
ecoute. Les dix-neuf autres noms (pptp, h323, ras, tns, tftp, rtsp, mms,
pmap, sip, dns-udp, rsh, dcerpc, mgcp, ...) sont acceptes et affiches
comme sur un vrai boitier, mais n'ouvrent aucune connexion attendue : un
flux TNS redirige, un canal TFTP de donnees ou une session SIP media
restent soumis a la politique comme n'importe quel flux. C'est le cote
sur (un assistant ELARGIT ce qui passe), mais une maquette qui compte sur
eux echouera.

## Pile TCP/IP

### [netfilter] la ligne LOG d'IPv6 et `--log-uid` ne suivent pas encore nf_log_syslog.c

Mesure en ecrivant le chapitre 16 du livre de securite Linux. La ligne IPv4
d'une regle LOG est portee de `net/netfilter/nf_log_syslog.c` (Linux 5.15) :
en-tete MAC, `LEN TOS PREC TTL ID`, `DF/MF/CE`, `FRAG`, champs TCP, UDP, ICMP
(avec le datagramme cite d'une erreur), AH/ESP, `MARK`. Deux morceaux restent :

- `ip6tables -j LOG` ecrit encore l'ancienne ligne courte
  (`IN= OUT= SRC= DST= PROTO= SPT= DPT=`) ; `dump_ipv6_packet` (`LEN TC
  HOPLIMIT FLOWLBL`, en-tetes d'extension, ICMPv6) n'est pas porte.
- `--log-uid` est accepte, liste (`uid`) et sauve, mais `UID= GID=` n'est
  jamais ecrit : le paquet ne porte pas la socket emettrice, donc pas son
  `fsuid`. C'est le meme manque que `-m owner` (voir plus bas) : il faut
  attacher l'identite du processus emetteur au datagramme sortant.


### [ios] le texte de `%SEC-6-IPACCESSLOG*` pour une entree `ip` n'est pas source

Mesure en ecrivant le chapitre 18 du livre de securite Linux. Une entree
`deny ip any any log` qui refuse un segment TCP ecrit
`%SEC-6-IPACCESSLOGP: list X denied ip 10.0.1.10(32768) -> 10.0.2.10(22), 1 packet`.
Des fils du forum Cisco disent qu'IOS ecrit alors le protocole du paquet et
des ports a 0, et la page « ACL logging » de Cisco associe IPACCESSLOGP au
TCP et a l'UDP, IPACCESSLOGDP a l'ICMP et IPACCESSLOGNP aux autres
protocoles. Ni la page ni le guide des messages systeme ne sont joignables
depuis cet environnement (www.cisco.com ne se resout pas) et `official_docs`
ne les contient pas : le texte n'est pas change tant qu'une capture ou la
documentation ne le donne pas. Le livre ne montre pas ces lignes.

### [ios] `logging host` n'annonce pas le debut de l'envoi vers le serveur

Mesure en ecrivant le chapitre 10 du livre Syslog. Sur `R-MIRABELLE`,
`logging host 192.168.50.10` puis `end` ne produit que
`%SYS-5-CONFIG_I`. Un IOS 15 reel annonce aussi l'ouverture de la
destination par un message `%SYS-6-LOGGINGHOST_STARTSTOP` (et sa
fermeture a `no logging host`), qui part lui-meme vers le serveur et
decale le compteur `Trap logging` et le compteur en tete des messages.
Son texte exact (port, transport, « CLI initiated ») et le moment ou il
est emis ne sont pas sources : le guide des messages systeme de Cisco
n'est pas joignable d'ici et `official_docs` ne le contient pas. Le
message n'est pas invente. Le chapitre 10 depend de son absence a deux
endroits, a revoir des que le texte est source : « le compteur de la
destination Trap a gagne un message » apres `logging host`, et les trois
messages comptes pour le serveur sur le port 10514 (etape
`ch10-compte-routeur`), contre deux lignes recues.

### [ios] une vty fermee par `access-class` : `nc` se connecte, `ssh` lit « Connection refused »

Mesure en ecrivant le chapitre 18. Depuis une adresse que l'`access-class`
de `line vty 0 4` refuse, `nc -zv 192.168.20.1 22` repond `succeeded`
(la poignee de main TCP aboutit, l'admission se joue apres), mais
`ssh admin@192.168.20.1` repond
`ssh: connect to host 192.168.20.1 port 22: Connection refused`, ce qui
suppose un RST a la SYN. Deux vues du meme port se contredisent. Ce que
fait IOS (RST a la SYN, ou fermeture juste apres l'acceptation, que
OpenSSH rend par `kex_exchange_identification: Connection closed by
remote host`) n'est pas source : la documentation Cisco n'est pas
joignable d'ici. Le livre ne montre pas ce refus.


### [dns] le stub de systemd-resolved : ce que la version 255 reelle fait encore en plus
Le stub relaie tous les types, tient le cache dans le `DnsCache` partage, passe le serveur suivant quand le courant se tait et s'y tient (`Current DNS Server`), recopie les sections authority et
additional que l'amont lui envoie (TTL intacts a la premiere reponse), sert la reponse suivante avec un seul TTL pour tous ses enregistrements (le plus petit de l'ensemble retenu), et est rejoue contre un
vrai systemd-resolved 255.4 (`resolved-stub-oracle`, 24 questions ; le basculement sur un second serveur a ete observe dans son journal de debogage). Restent : `resolvectl statistics` n'a pas ete rejoue
contre le vrai service (il passe par D-Bus, absent de l'environnement d'enregistrement) : le decompte de `Failure Transactions` pour un NODATA vient de la lecture des sources, pas d'une capture ; le
vrai resolved degrade aussi le niveau de fonctionnalites d'un serveur (UDP+EDNS0, puis UDP, puis TCP) apres des echecs, le simulateur ne garde que le serveur courant ; un lien retire de netplan garde ses
serveurs jusqu'au redemarrage du service (la couche declaree n'est effacee que lien par lien).

### [dig] ce que dig 9.18 fait encore et que le simulateur ne fait pas
Les options d'affichage (`+[no]all`, `+[no]cmd`, `+[no]comments`, `+[no]question`, `+[no]answer`, `+[no]authority`, `+[no]additional`, `+[no]stats`, `+short`), la banniere avec la version du paquet,
`(1 server found)`, la mise en page de BIND (colonnes 24/32/40/48, espace au-dela de la colonne), le EDNS0 de chaque question (`+bufsize=1232`, `+noedns`), la date et `(UDP)` des statistiques et
les messages d'echec (`;; communications error to ...: timed out` a chaque essai, banniere meme sous `+short`) sont rejoues contre un vrai dig 9.18.39 (`dig-display-oracle`, 133 cas). Restent, mesures :
`+tcp` vers un port ferme (le vrai dig ecrit `;; Connection to ...#PORT(...) for NOM failed: connection refused.` et `;; no servers could be reached` a chaque essai, sans banniere ; le transport
simule ne distingue pas un refus d'un silence en TCP) ; `+trace` garde l'ancien libelle `;; connection timed out; no servers could be reached` et sa propre banniere ; le code de sortie 9 d'un echec n'est pas rendu ; `+subnet` et les autres options sont acceptes et ignores (`+multiline` est porte pour SOA, DNSKEY, DS et RRSIG, d'apres masterdump.c et les totext de BIND 9.18.12 ; NSEC3, TLSA, CAA et `+rrcomments` restent) ; le COOKIE (RFC 7873) est porte des deux cotes (dig envoie un cookie client par defaut, `+cookie[=HEX]`, `+badcookie`, `+showbadcookie` ; named repond avec SipHash-2-4 ou AES, `answer-cookie`, `require-server-cookie`, `cookie-secret`, `cookie-algorithm`), mais le journal de requetes de named n'ecrit pas encore les drapeaux `K` (cookie client recu) et `V` (cookie serveur valide) de `+E(0)K`, et `nocookie-udp-size` n'est pas lu (refuse comme option inconnue) ; une reponse UDP tronquee du vrai named porte aussi le drapeau `ad` (`qr aa tc ad`, mesure sous `+ignore`), pas celle du simulateur ; un `REFUSED` du vrai named a un client que `allow-query` exclut porte l'option EDE `18 (Prohibited)` dans l'OPT (`; EDE: 18 (Prohibited)`), le simulateur n'ecrit pas d'option EDE ; `+search` lit la liste de `/etc/resolv.conf` (`search`, `domain`, `ndots`) et prend la reponse du premier candidat qui n'est pas NXDOMAIN, mais quand tous echouent le vrai dig imprime parfois deux fois les statistiques (`web.banquehorizon +search`), ce que le simulateur ne fait pas.

### [dns] DoT, DoH et XoT : ce que named, dig et Windows font encore et que le simulateur ne fait pas
Mesure contre named et dig 9.18.39 reels (`probe-bind9-dot-doh-listeners`, `probe-bind9-tls-http-options`, `probe-bind9-listen-addresses`, `probe-bind9-xot`) : `tls`, `http`, `listen-on ... tls ... http ...` (v4 et v6),
les options `ciphers`, `prefer-server-ciphers`, `session-tickets`, `dhparam-file`, `ca-file`, `listener-clients`, `streams-per-connection` agissent, le DoH ne parle que HTTP/2 (h2 sur TLS, h2c sur `tls none http`),
`dig +tls`, `+https`, `+http-plain` (et `-get`), `+tls-ca`, `+tls-hostname`, `+tls-certfile`, `+tls-keyfile` rendent les memes lignes, `primaries { ... tls NOM; }` transfere la zone par TLS (RFC 9103). Restent :
- `remote-hostname` d'un bloc `tls` ne sert qu'aux `primaries` ; named l'accepte sur un listener sans rien en faire, le simulateur aussi (mesure : aucune difference d'effet).
- `also-notify` et `primaries` : `dscp N` est accepte et n'est pas applique (le simulateur n'a pas de DSCP sur ses datagrammes DNS) ; une adresse IPv6 est refusee (« expected IP address ») alors que named l'accepte ; les listes nommees (`also-notify { liste; }`, `primaries liste { ... }` au niveau racine) ne sont pas lues. Le journal « zone Z/IN: sending notifies (serial N) » que named ecrit au chargement d'une zone primaire n'est pas ecrit (la condition exacte, avec `notify no` ou `explicit` sans cible, n'est pas mesuree). `also-notify` d'une zone secondaire n'envoie rien : seules les zones primaires notifient.
- Les delais TCP de named (`tcp-initial-timeout`, `tcp-idle-timeout`, `tcp-keepalive-timeout`, `tcp-advertised-timeout`) s'appliquent au 53 en TCP et au DoT, pas au DoH (le delai d'inactivite d'une connexion HTTP/2 n'est pas mesure) ; `tcp-clients` n'est pas lu. Les clients du simulateur (dig, XoT, resolvectl) ferment la connexion apres leur reponse et n'en gardent aucune ouverte ; seul `dig +keepalive` envoie l'option EDNS keepalive.
- L'IPv6 de named n'a pas pu etre mesure : le noyau du banc n'a pas d'interface IPv6 (named dit « no IPv6 interfaces found »). `listen-on-v6` suit les memes regles que `listen-on`, ce que dit le manuel de reference de BIND .
- `dig` : le journal horodate ecrit sur stderr avant `;; TLS context cannot be created` n'est pas rejoue, le code de sortie 9 n'est pas rendu.
- Windows : `certutil -addstore`, `-store` et `-delstore` ne sont pas implementes. Le texte de leurs sorties (ligne du magasin, « Signature matches Public Key », « added to store ») n'a pu etre ni mesure (pas de Windows) ni retrouve dans la documentation de Microsoft (elle ne donne que la syntaxe) ; ecrire un transcript de memoire serait deviner. `netsh dns add encryption`, `netsh dns show encryption` et le drapeau `DohFlags` du registre par interface sont dans le meme cas : syntaxe et valeurs non sourcables ici. `netsh dnsclient show encryption` rend maintenant l'etat de `Add-DnsClientDohServerAddress` (il rendait un texte fige).
- Windows : `Cert:` couvre `LocalMachine\My`, `LocalMachine\Root` et `LocalMachine\CA` en lecture, `Remove-Item` sur My et Root ; `CurrentUser\*` existe mais reste vide, il n'y a pas d'`Import-Certificate` vers My (une cle privee est necessaire), ni `Set-Location Cert:`, ni `Cert:\` en pipeline objet pour `CA`.
- Windows : le resolveur de `Resolve-DnsName -Server` n'accepte qu'un serveur IPv4 et la pile TCP IPv6 de Windows ne joint pas un voisin sur le lien (`Test-NetConnection fd00::20 -Port 443` echoue) ; le DoH en IPv6 est servi et interroge par `EndHost` (couvert par `dig @fd00:1::1 +https` depuis un Linux), mais pas encore depuis Windows.

### [host] ce que host 9.18 fait encore et que le simulateur ne fait pas
`host` est rejoue contre un vrai host 9.18.39 (`host-oracle`, 431 invocations dont 396 rejouees, les 35 autres ecartees avec leur raison dans le test) : le moteur de `dighost.c` (essais partages entre les
serveurs, liste de recherche et ndots, requetes AAAA et MX apres le A, repli TCP sur une reponse tronquee, SERVFAIL et absence de RA), `-v -d -a -A -t -c -C -l -T -U -r -s -w -W -R -p -N -4 -6 -V`, le serveur
donne par nom, les codes de sortie 1, 2 et 3. Restent, mesures :
- `-D` est accepte et n'ecrit pas la trace de debug du vrai host (adresses memoire et heures sur stderr, non rejouables).
- Un nom dont une etiquette porte un point ou un octet echappe (`web\.banquehorizon.com`, `web\046banquehorizon.com`) est lu comme le vrai host le lit, mais les noms du codec de fil sont des chaines : l'etiquette est
  coupee au point et le simulateur resout `web.banquehorizon.com`, le vrai resolveur repond NXDOMAIN.
- Le resolveur du simulateur rend le nom propriete d'une reponse avec la casse de la question (`host WEB.BanqueHorizon.COM` ecrit `WEB.BanqueHorizon.COM has address ...`), le vrai named repond depuis son cache,
  en minuscules.
- `formatRdata` presente A, AAAA, NS, CNAME, PTR, MX, TXT, SOA, SRV (partage avec `dig`) et, depuis `DnssecPresentation` (totext de BIND 9.18.12), DNSKEY, DS, RRSIG et NSEC ; HINFO, LOC, NAPTR et CAA n'ont pas de type de donnee dans le codec et ecrivent une donnee vide. Le rendu du fichier de zone (`renderZoneFile`) ne sait toujours pas ecrire ces quatre types DNSSEC faute d'analyseur correspondant : une zone signee et synchronisee perd ses signatures (sonde `probe-dns-dnssec-rdata-presentation-bind-9-18`).
- La taille d'un transfert de zone (`Received N bytes`) differe de celle du vrai named (511 octets contre 550 pour la zone de la banque) : le codec ne place pas les memes pointeurs de compression.
- `-C` envoie ses questions SOA l'une apres l'autre dans l'ordre de la reponse NS ; le vrai host les envoie en parallele et le bloc `Using domain server:` porte le nom du premier serveur qui repond.

### [rndc] `rndc zonestatus` : zones signees, fichiers inclus ; secondaires sans boucle d'evenements
`rndc zonestatus` d'une zone primaire ou secondaire est porte depuis `named_server_zonestatus` (bin/named/server.c, tag v9.18.12). Un secondaire suit les minuteries de son SOA (`refresh`, `retry`, `expire` :
`next refresh` et `expires` affiches, SERVFAIL et `zone ...: expired` a l'expiration, sonde `probe-bind-secondary-zone-timers`) ; le temps n'est evalue qu'a la requete suivante (une question ou un rndc), le simulateur
n'ayant pas de boucle d'evenements propre a named. Restent : les zones signees (`secure: yes`, `inline signing`, `key maintenance`, `next resign node/time`), `files:` avec les fichiers `$INCLUDE`, `files:` relatif au
`directory` (le simulateur ecrit le chemin tel qu'il est declare dans `file`), l'etat d'une zone expiree dans `zonestatus` (`not found` ici), le premier transfert qui echoue (aucune minuterie de reprise).

### [rndc] `rndc trace N` : le niveau est stocke et rendu par `rndc status`, aucun message de debug n'existe
Le vrai named emet des messages `debug N` (categories queries, resolver, update...) des que le niveau les atteint ; le simulateur n'en emet aucun, donc le niveau change `rndc status` et le journal (`debug level is now N`) et rien d'autre. Meme chose pour `named -d N`.

### [bind9] sans stanza `logging`, `rndc querylog on` ecrit un fichier, le vrai named ecrit dans syslog
Le vrai named range la categorie `queries` dans le canal par defaut `default_syslog` (facility daemon : le journal, `journalctl -u named`, `/var/log/syslog`) tant qu'aucune stanza `logging` ne la deplace ; le simulateur
ecrit `/var/log/named/query.log` (`DEFAULT_QUERY_LOG_PATH`, lu par `bind9-rndc` et `probe-a-parent-zone-refers-ns-queries-at-a-delegation`). Une ligne du journal de requetes ne porte pas non plus l'adresse du client
(`@0x7f...`) : le simulateur ecrit `@0x0`. Le tutoriel DNS passe donc par une stanza `logging` explicite, ce qui est aussi la pratique.

### [dns] `rndc dumpdb -cache` et le resolveur BIND : ce que BIND 9.18 fait en plus et que le simulateur ne fait pas
Le fichier est ecrit dans la mise en page de `masterdump` (confiances `authanswer`, `authauthority`, `glue`, `answer`, `additional`, SOA sur plusieurs lignes, entrees negatives plafonnees par
`max-ncache-ttl`, TTL positifs plafonnes par `max-cache-ttl`, amorcage `. NS`, lignes du cache SERVFAIL) et rejoue contre un vrai BIND (`bind-cache-dump-oracle`), de meme que ce que le resolveur
repond a ses clients (`bind-recursive-response-oracle` : authority, glue et OPT, quatre valeurs de `minimal-responses`, a froid, au chaud, sans recursion, sans EDNS) et ce que les serveurs faisant autorite
ecrivent a cote de leur reponse (`bind-minimal-responses-oracle`). Restent, mesures : la base d'adresses (ADB) est ecrite sans ses entrees (srtt, compteurs edns/plain, cookie : des mesures du fil que le
simulateur ne tient pas) ; BIND 9.18 minimise le nom des questions (`_tcp.banquehorizon.com` NS, `arpa.`... : les entrees `\-NS` du vrai cache), pas le simulateur, ce qui change aussi les questions vues sur le
fil par la racine et le TLD ; les questions `com NS`, `a.nic.com A` et `. NS` ne sont pas rejouees contre le resolveur recursif parce que le TLD du lab est un serveur Windows et non un BIND.

### [windows] `ipconfig /displaydns` : seule l'entree `Name does not exist.` est rendue comme Windows
Un NXDOMAIN retenu par le client s'affiche `Name does not exist.` sous le nom (Microsoft Learn, « Troubleshooting DNS clients »). L'entree NODATA (`Status: NoRecords`) garde la mise en page
d'un enregistrement faute d'un libelle atteste. Recherche refaite : ni la page Microsoft Learn ni le fil de la communaute Cisco (le seul resultat qui cite une ligne « Negative cache entry for no
records ») ne sont joignables depuis cet environnement (`getaddrinfo EAI_AGAIN`), et aucun autre resultat ne reproduit la sortie de `ipconfig /displaydns` pour une reponse sans enregistrement du type
demande ; le libelle n'est donc ni implemente ni devine. A reprendre des qu'une capture d'une vraie sortie ou la page Microsoft est lisible.

### [horloge] des piles de protocole lisent l'heure globale, pas celle de leur machine
**Mesure** : les lecteurs bruts `Date.now()` / `new Date()` ont ete remplaces
par `simulationNowMs()` / `simulationDate()` (une seule lecture : l'heure de
l'ordonnanceur et le temps passe sur le fil), mais une machine dont on a pose
l'horloge (`date -s`, `Set-Date`, `clock set`) n'est lue par sa propre pile
que pour Kerberos (KDC, client, verification d'AP-REQ), TCP (`TcpStack.nowMs`),
le systeme de fichiers, le journal, les processus, les services, les comptes,
l'audit et l'agent NTP (qui lit ET discipline l'horloge de sa machine). La verification de certificat de `curl`, d'`openssl s_client`, du
moteur `openssl` (delivrance, `verify`, `-checkend`, `s_server -Verify`), de
rsyslog (gtls/ossl), de `ldapsearch`, du DNS sur TLS et de NTS pour chronyd
suit maintenant l'horloge de sa machine, comme l'authentification IKE par
certificat de Cisco et l'inspection SSL du pare-feu. Le verificateur de certificats clients de nginx/Apache et leur journal d'acces aussi. Les caches DNS du poste Windows, de BIND et de `systemd-resolved` vieillissent sur
l'horloge de leur machine. Les fenetres de signature DNSSEC de BIND, de `systemd-resolved` et de Windows
Server, la validite des certificats utilisateur de sshd et `ssh-keygen` aussi.
Les sessions SSH suivent aussi l'horloge de leur machine : `who`, `last`, `lastlog`,
la pile PAM (`chage -E`, vieillissement des mots de passe), les comptes des
routeurs/switchs/pare-feu, les comptes Windows, le registre VTY, la comptabilite
d'exec et les timers systemd. Les evenements du bus de sshd (`timestamp`) suivent la machine aussi ; la duree
d'`SshShellSession` reste sur l'heure globale (un ecart, donc monotone, a juste titre). Le `START` de `ps` des processus de demarrage et les dates de
`last` / `who` (enregistrements utmp) gardent l'heure reelle apres `date -s` ;
sur un vrai noyau `ps` suit (btime recalcule), `last` non.
**Pourquoi ce n'est pas ferme** : chaque pile prend l'horloge de sa machine par
un port etroit (`TcpStack.nowMs` est celui que Kerberos a pris) ; TLS,
DNSSEC et PKI construisent leurs sessions loin de la machine (configuration
passee de proche en proche) et demandent le meme port.

### [ntp] seuils de panique des agents ntpd et `clock datetime` Huawei
**Mesure** (lab NTP, horloges decalees apres synchronisation) : l'agent lit
l'horloge de la machine et la discipline ; chronyd glisse en continu a
`maxslewrate` et oublie ses echantillons sur un saut externe. Restent deux
ecarts connus, tous deux mesures sur le laboratoire :
1. Les agents Cisco et Huawei gardent le seuil de panique de ntpd (1000 s) et
   W32Time celui de `MaxPosPhaseCorrection` (54000 s) : une machine decalee
   de plusieurs annees reste non synchronisee, avec `loopfilter state is
   'PANIC'`. Que IOS et VRP appliquent le seuil de ntpd n'est pas atteste
   depuis ce reseau (`cisco.com` et `support.huawei.com` sont bloques).
2. `clock datetime HH:MM:SS YYYY-MM-DD` est interprete comme de l'UTC
   (`vrpDatetimeToEpochMs`), alors que VRP lit l'heure dans le fuseau
   configure (le mot-cle `utc` existe pour l'UTC). Non corrige faute de
   documentation joignable ; une sonde existante (`probe-horloge-suit-son-equipement`)
   pose le comportement actuel en contrat.
**Pourquoi ce n'est pas ferme** : les deux demandent une source que ce
reseau ne joint pas, et la regle est de ne pas implementer plutot que de
deviner.

### [windows] libelles d'erreur de `tzutil` et `eventcreate` non attestes
**Mesure** : `tzutil /g|/l|/s` et
`eventcreate` existent, sur le fuseau de l'identite (celui de `Set-TimeZone`) et sur le journal
que lisent `Get-EventLog` et `wevtutil`.
**Pourquoi ce n'est pas ferme** : les phrases `TZUTIL: Invalid time zone X.` et `TZUTIL: Invalid number of arguments for /s.` viennent d'un
compte rendu secondaire, pas d'une transcription ; les refus d'`eventcreate` (`Invalid Argument/Option`,
`option is required`) suivent la famille des messages `ERROR:` de Windows sans transcription non plus ;
`Write-EventLog` dans un journal inconnu garde le libelle du fournisseur (`Cannot open log`), la vraie
machine dit que le nom de source n'existe pas. `tzutil /s` n'accepte pas le suffixe `_dstoff`, `tzutil /?`
et `eventcreate /?` ne sont pas ecrits (texte d'aide non source ; `eventcreate /?` repond meme par un refus d'argument), `eventcreate /s` (journal distant) est
refuse, et ni `tzutil /s` ni `eventcreate` ne
verifient l'elevation.

### [persistance] ce que la sauvegarde ne sait toujours pas ecrire, et une configuration modifiee ecrite en entier
**Mesure** : (1) un `CiscoRouter` modifie ecrit tout son `running-config` (environ 600 octets) au lieu des
lignes qui different du jumeau d'usine ; les MAC des ports sont ecrites pour chaque equipement (65 octets par
port). (2) Oracle : voyagent les comptes, roles, profils, privileges (systeme, objet, role, colonne), tablespaces,
parametres, tables (Data Pump) et vues, sequences, index, synonymes, triggers, procedures, fonctions, paquetages ;
ne voyagent pas les vues materialisees, liens de base, repertoires, types objet, taches DBMS_SCHEDULER,
commentaires, politiques d'audit, VPD/RLS, TDE, Data Vault, partitions de tables (Data Pump ne les porte pas),
ni les donnees d'une table temporaire. (3) Windows Server : seuls les roles installes, les zones DNS et les
etendues DHCP IPv4 voyagent, ainsi que l'annuaire de chaque controleur de domaine (racine de foret, domaine
enfant, controleur supplementaire : la promotion est rejouee en local, puis le delta de l'annuaire contre un
jumeau promu ou, pour un controleur supplementaire, contre l'annuaire vivant de son controleur principal ; objets,
mots de passe, GPO, schema, ACL, sites, fonctionnalites optionnelles, proprietaires FSMO de foret ; les approbations sont des
entrees des deux annuaires) ; voyagent aussi les postes joints (appartenance, comptes de service, etat client de la
strategie de groupe) et la politique locale de comptes et d'audit ; ne voyagent pas la session de logon de domaine
ni le cache de tickets Kerberos (transitoires) ; voyage l'etat de replication (identite d'invocation, vecteur de
hauts niveaux, options NTDS, journal et compteurs) ainsi que le niveau fonctionnel de domaine (attribut
msDS-Behavior-Version de la racine du domaine, replique) ; voyagent aussi IIS (sites, pools d'applications,
liaisons HTTPS) et les certificats d'une machine Windows (magasin personnel avec cle privee, ancres de confiance,
identites TLS RDP et LDAP, en PEM via les codecs de pki/pem.ts) ; l'autorite ADCS d'entreprise et ce qu'elle a emis (PEM, adoptee par
CertificateAuthority.fromKeyPair) ; la revocation n'est pas ecrite, le role n'en expose aucune ; NPS (clients RADIUS et secret partage, strategies
reseau et de demande de connexion, comptabilite SQL avec ses enregistrements) et les mots de passe des comptes
locaux ; WSUS, impression,
cluster, Exchange, DHCP v6 et le vieillissement DNS n'ont aucun etat sauvegarde.
**Pourquoi ce n'est pas ferme** : (1) le texte de configuration est rejoue par la CLI dans l'ordre ; un extrait par
difference de lignes casserait les dependances (`interface` puis ses sous-commandes, negations) : il faut un diff
par bloc de mode. (2) Chaque famille d'objets Oracle demande une section dans `OracleStateDelta.ts` (une entree,
un enumerateur sur le catalogue et sa restitution). (3) Chaque role Windows demande un `RolePersister`
(`src/store/windowsServerRoles.ts`).

### [oracle] Une piece de sauvegarde est ecrite deux fois : catalogue RMAN et enregistrements de l'instance
Chaque piece vit dans le catalogue RMAN (`InMemoryRmanCatalog`, via DeviceCatalogRegistry) ET
dans les enregistrements de l'instance (`OracleRuntimeState.backups`, que lisent V$BACKUP_PIECE, V$BACKUP_SET, V$BACKUP_DATAFILE et la
zone de recuperation). Les deux ne restent d'accord que par des signaux poses a la main : `oracle.backup.recorded`, `oracle.backup.deleted`
et `oracle.backup.expired`. Un changement d'etat qui oublie son signal les fait diverger. La fermeture naturelle : faire des
enregistrements de l'instance (le fichier de controle) l'unique registre, le catalogue RMAN n'en etant plus qu'une lecture. Les deux sont
desormais exportes et relus ensemble (`oracleControlFile`), ce qui ne ferme pas la duplication. Chantier de sous-systeme.

### [persistance] Oracle : ce qu'un lab rouvert ne retrouve pas encore
Mesure (livre RMAN rejoue puis rouvert) : le journal d'alerte et les traces (`diag/`) repartent de zero ; les journaux flashback ne sont
pas exportes (`fast_recovery_area/*/flashback`), donc `FLASHBACK DATABASE` ne remonte pas avant la reouverture ; une base arretee ou
seulement montee revient ouverte. Releves en fermant la persistance du referentiel RMAN ; chacun demande sa propre forme d'export.

### [oracle] impdp : l'attente reprenable (`ORA-39171`) n'est pas rejouee

Mesure sur 19.9 (import d'un schema vers un compte au quota de 64 K) : le job suspend l'instruction refusee par le quota, ecrit toutes les six
minutes environ le bloc `ORA-39171: Job is experiencing a resumable wait.` / `Resumable error: ORA-01536: ...` / `Resumable stmt: ` /
`Resumable stmt status: SUSPENDED` / `Resumable stmt start: MM/JJ/AA HH:MI:SS stmt suspend: MM/JJ/AA HH:MI:SS`, et abandonne au bout de 7200 s par
`ORA-39083`, puis `ORA-30032: the suspended (resumable) statement has timed out`, puis `ORA-01536` (21 blocs, « completed with 23 error(s) », `elapsed 0
02:00:16`). Le simulateur echoue tout de suite avec `ORA-39083` et `ORA-01536`. Bloque par la chaine d'execution, qui est synchrone, comme pour les verrous de
ligne : une instruction ne peut pas attendre qu'un administrateur agrandisse le quota. Il y faut `ALTER SESSION ENABLE RESUMABLE`, `DBA_RESUMABLE` et une
instruction que l'on puisse suspendre.

### [oracle] RMAN : V$SESSION_LONGOPS reste vide, et V$RMAN_OUTPUT donne la sortie d'un bloc RUN a sa derniere commande
**Mesure** : les canaux ouvrent maintenant de vraies sessions du serveur (SID, CLIENT_INFO), mais aucune ligne `RMAN: full datafile
backup` / `RMAN: aggregate input|output` n'est ecrite dans V$SESSION_LONGOPS, et le terminal imprime la sortie d'un bloc RUN d'un
seul tenant apres le bloc : toutes ses lignes vont a la derniere commande journalisee du bloc.
**Pourquoi ce n'est pas ferme** : une sauvegarde du simulateur se termine dans la commande qui la lance, il n'y a pas de duree a
montrer ; les lignes d'une operation terminee sont a relever sur la 19.9 de reference avant d'etre ecrites.

### [oracle] RMAN : DUPLICATE sans cible (BACKUP LOCATION) et ses clauses non mesurees sont refusees
**Mesure** (19.3, captures p48 a p50) : `DUPLICATE DATABASE TO x BACKUP LOCATION '...'` marche sans base cible, a partir des seules
pieces. Ici la commande est refusee en erreur de syntaxe, comme SKIP TABLESPACE, TABLESPACE, LOGFILE, SPFILE SET, PFILE,
PASSWORD FILE, OPEN RESTRICTED et SECTION SIZE.
**Pourquoi ce n'est pas ferme** : une piece ne contient pas le dictionnaire (les comptes, les vues, les droits vivent dans le
catalogue de la cible, lu ici par la session cible) ; il faut l'ecrire dans l'image du tablespace SYSTEM, un chantier de la taille
d'un sous-systeme. Les autres clauses n'ont aucune capture : leurs scripts memoire ne sont pas documentes ligne a ligne.

### [oracle] RMAN : la ligne RECURSIVE OPERATION de la sauvegarde automatique n'est pas ecrite
**Mesure** : sous une commande BACKUP, la vraie V$RMAN_STATUS porte une ligne de niveau 2 (`ROW_TYPE` RECURSIVE OPERATION)
pour la sauvegarde automatique du fichier de controle et du SPFILE ; le simulateur compte ses octets dans la ligne de la
commande et la compte dans AUTOBACKUP_COUNT, sans ligne propre.
**Pourquoi ce n'est pas ferme** : le libelle de sa colonne OPERATION n'apparait que dans des extraits de recherche ; aucune
page de reference ni capture joignable depuis cet environnement ne le donne (regle 8).

### [oracle] RMAN : RESTORE et RECOVER ne comptent ni INPUT_BYTES ni OUTPUT_BYTES dans V$RMAN_STATUS
**Mesure** : une ligne RESTORE de V$RMAN_STATUS garde INPUT_BYTES et OUTPUT_BYTES a 0 ; seules les pieces que BACKUP ecrit
sont rattachees a leur commande (V$BACKUP_PIECE.RMAN_STATUS_RECID).
**Pourquoi ce n'est pas ferme** : les chemins de restauration de `RmanJobEngine` sont cinq (jeu de sauvegarde, copie,
SECTION SIZE, journal archive, sauvegarde automatique) ; chacun doit dire les octets de pieces lus et de fichiers ecrits.
A fermer avec la partie 3 du livre, qui enseigne la restauration.

### [oracle] RMAN : des commandes que la 19.3 accepte repondent encore « unknown command »
**Mesure** (automate de grammaire 19.3, `scripts/oracle/rman-grammar/`) : l'analyseur accepte la phrase, puis le repartiteur ne la
reconnait pas et imprime un texte invente (`RMAN_01009_UNKNOWN_COMMAND`). Formes courtes, avant les derniers correctifs :
`docs/captures-rman-19.3/formes-non-executees.txt` (premiere ligne : acceptees, inconnues, par verbe). Les plus touches :
RESTORE, RECOVER, LIST, DELETE, CROSSCHECK, BACKUP, SET. Familles absentes : FOREIGN ARCHIVELOG, `DELETE FORCE` devant l'objet, options
avant l'objet dans BACKUP/RESTORE/RECOVER, TRANSPORT, IMPORT CATALOG, une partie de CONVERT, COPY et DUPLICATE FOR STANDBY,
RECOVER ... UNDO, SETLIMIT, DEBUG, `SET INCARNATION`, `BACKUP VALIDATE CONSISTENT` (RMAN-06964).
**Pourquoi ce n'est pas ferme** : chantier arrete a la demande de l'utilisateur. La methode est au point : VALIDATE a remplace ses
expressions regulieres par un analyseur (`commands/validateStatement.ts`) ; faire de meme verbe par verbe, puis supprimer le texte
invente (environ 80 fichiers de tests le citent par `not.toContain('unknown command')`).

### [oracle] RMAN : journaux archives designes par cle ou par nom
**Mesure** (19.3, `docs/captures-rman-19.3/p120.txt`, `p121.txt`, `journaux-par-cle-1.txt` et `-2.txt`) : `CROSSCHECK`, `DELETE`,
`LIST` et `CHANGE ARCHIVELOG 238`, `238, 239`, `'/chemin'` marchent ; cle inconnue : RMAN-20240 puis RMAN-06125, nom inconnu :
RMAN-20240 puis RMAN-06046 ; `CHANGE ... KEEP` : RMAN-06529. Particularite : dans p121 et p122, `DELETE ARCHIVELOG` de la cle d'un
journal deja supprime arrete RMAN (RMAN-00601, RMAN-00600 [8196]). Ici ces formes sont refusees.
**Pourquoi ce n'est pas ferme** : chantier arrete. Une ebauche existe, `docs/captures-rman-19.3/journaux-par-cle-non-teste.patch`
(12 fichiers, ecrite sur le commit 4653a63b) : JAMAIS testee ni compilee, a relire avant tout usage, et elle recouvre en partie
l'analyseur de VALIDATE deja livre.

### [oracle] RMAN : plusieurs perimetres dans un BACKUP, options de RESTORE ignorees
**Mesure** (19.3) : `BACKUP (DATAFILE 7) (DATAFILE 6)` ou `DATAFILE 7 SPFILE` ecrit un jeu par perimetre dans un seul travail ; ici non.
`RESTORE ... SKIP READONLY` laisse le fichier de cote et `FROM BACKUPSET` echoue (RMAN-06026, RMAN-06023) quand seule une copie
existe ; ici les deux options semblent acceptees puis ignorees (lu dans le code, commande non tapee), ce que la regle 6 interdit.
`CONFIGURE COMPRESSION ... AS OF RELEASE` est toujours rendu DEFAULT. `CHANGE DATAFILECOPY ... AVAILABLE` sur deux copies : la capture
donne deux `Changed 1 objects`, des rejeux un seul `Changed 2 objects` ; le decompte n'est pas compris.
**Pourquoi ce n'est pas ferme** : chantier arrete a la demande de l'utilisateur.

### [oracle] RMAN : `HOST` passe par bash
**Mesure** : `HOST 'nosuchcmd'` imprime `bash: line 1: ...` ; RMAN execute `/bin/sh`, soit `/bin/sh: 1: nosuchcmd: not found` sous
le dash d'Ubuntu (forme de dash, pas une capture de RMAN sur Ubuntu : ora19 tourne sous une autre distribution).
**Pourquoi ce n'est pas ferme** : ecart releve en fin de chantier, `commands/HostCommand.ts` non modifie.

### [oracle] RMAN : 108 sondes portent encore `rman-23` dans leur nom
**Mesure** : comptage des fichiers `probe-rman-*-rman-23.test.ts`. La reference du projet est la 19.3 ; ces sondes n'ont pas ete
rejouees une a une contre elle. Les sondes realignees n'ont pas non plus ete repassees toutes ensemble apres le dernier correctif, et la
liste complete (525 fichiers RMAN) reste a relancer par lots.
**Pourquoi ce n'est pas ferme** : chantier arrete. Deux points a savoir : une date vide repond ORA-01858 ou ORA-01801 sur la meme 19.3
selon que RMAN lit un tube ou un fichier ; et la grammaire commitee (`rmanGrammarTable.ts`) est plus complete que le modele regenerable, ne pas
la regenerer sans controle.

### [oracle] RMAN : autres manques releves, non mesures en detail
Bibliotheque de test `oracle.disksbt`, `RECOVER TABLE`, `RESTORE ... FROM SERVICE`, sauvegarde a froid en NOARCHIVELOG, REPORT
OBSOLETE face aux branches abandonnees, `CONNECT CATALOG user/pwd` sans `@`, `RENAME FILE` sur un membre de journal, completion des noms de
la base au prompt RMAN, NOREDO apres restauration du fichier de controle. **Pourquoi ce n'est pas ferme** : idees notees en chemin ; chacune est a mesurer
sur la 19.3 avant d'etre ecrite, une partie est peut-etre deja correcte.

### [oracle] ANALYZE TABLE ... VALIDATE STRUCTURE CASCADE devant un index inutilisable
**Mesure** (19.3) : la phrase reussit sur une table du tablespace USERS (gestion automatique des segments), et rend ORA-01502 sur une table de SYS dans le tablespace SYSTEM.
Le simulateur reussit dans les deux cas. **Pourquoi ce n'est pas ferme** : deux points de mesure ne disent pas si la cause est le tablespace, le mode de gestion ou le proprietaire.

### [oracle] erreurs de PL/SQL et de SQL differentes de la 19.3
**Mesure** : NULL passe a un parametre NOT
NULL donne ORA-06502 au lieu de PLS-00567 ; `SCN_TO_TIMESTAMP(NULL)`
rend NULL au lieu de ORA-01405 ; `(select ...) VERSIONS BETWEEN` n'est pas analyse (lu dans le code). Apres RENAME d'une table, son historique
VERSIONS repart de zero, comportement reel non mesure ; la limite de 100 000 changements par table avant ORA-01555 est un choix, pas une
mesure. L'alignement des erreurs de syntaxe SQL 23ai vers 19.3 (ORA-00920, 00933, 00905) n'a pas ete verifie en entier.
**Pourquoi ce n'est pas ferme** : chantier arrete a la demande de l'utilisateur.

### [oracle] les listes de membres de 284 packages fournis manquent
`packages/builtinPackageSpecs.json` (31 packages, arguments compris) et `packages/builtinPackageMembers.json` (287 packages, noms seuls) viennent du
dictionnaire du conteneur 19.3. Les 281 packages dont la specification est livree chiffree (`wrapped`) et trois tres gros (`DBMS_BACKUP_RESTORE`, `DBMS_RCVMAN`,
`DBMS_STATS_INTERNAL`) n'y sont pas : un membre inexistant de ceux-la est execute sans erreur. **Bloque par** : une specification chiffree ne montre
ni ses constantes ni ses types, et refuser sur la seule liste des sous-programmes refuserait des noms valides.

### [oracle] SQL*Plus : `SET MARKUP HTML ON` est refuse, et `CURSOR(...)` dans une liste SELECT aussi

Vu en ecrivant le chapitre 45 du livre d'administration. `SET MARKUP CSV` est evalue (mesure sur la 19.3, sonde
`probe-sqlplus-set-markup-csv-measured-on-19-3`). `SET MARKUP HTML ON` repond `SP2-0306` alors que la vraie rend chaque
rapport en tableau HTML : le rendu (HEAD, BODY, TABLE, SPOOL, ENTMAP, PREFORMAT) n'est pas encore mesure, et c'est un second
moteur de rendu a part entiere. `SELECT 1, CURSOR(SELECT ...) FROM DUAL` repond `ORA-00907` ; la vraie imprime
`CURSOR STATEMENT : 2` puis le resultat imbrique : il manque une valeur « curseur » dans une ligne de resultat, a porter aussi
par Oracle Net.

### [tests] regression Oracle non RMAN : 470 fichiers sur 816 non repasses
**Mesure** : apres l'alignement 23ai vers 19.3, 346 fichiers ont ete rejoues (une vraie regression trouvee et corrigee) ; la liste des
470 restants est `docs/captures-rman-19.3/regression-oracle-non-passee.txt`. D'autres tests touches peuvent se trouver hors de cette
liste. Un lancement a atteint 5,8 Go sans que le fichier soit identifie (soupcon : `oracle-access-management-comprehensive`, 3 Go).
**Pourquoi ce n'est pas ferme** : chantier arrete a la demande de l'utilisateur.

### [persistance] PkiCaRegistry : un singleton de processus que ni la sauvegarde ni l'import ne touchent
**Mesure** : lecture du code, effet non mesure. `getOrCreateCA(cle)` (trustpoints Cisco, DNS sur TLS, EAP-TLS) range
les autorites par cle dans une table de module : une reouverture dans un meme processus reutilise l'autorite
precedente, un chargement de page neuf en fabrique une autre avec une autre cle, sans que les certificats deja
emis a des routeurs (enrolement) cessent d'exister dans leur configuration. Un routeur qui s'enrole de nouveau
aupres de « la meme » AC obtiendrait un certificat d'un emetteur different de celui de ses voisins.
**Pourquoi ce n'est pas ferme** : il faut d'abord mesurer ce que la configuration d'un routeur ecrit de son
enrolement, puis decider si l'autorite se sauvegarde avec le premier appareil qui l'a creee (comme l'ADCS) ou
dans une section de topologie propre ; le choix change le format du fichier.

### [oracle] le calendrier du Scheduler ne couvre que FREQ, INTERVAL et les BY* courants
**Mesure** : `repeat_interval` evalue FREQ, INTERVAL, BYMONTH, BYMONTHDAY, BYDAY (avec rang : `-1FRI`), BYHOUR,
BYMINUTE et BYSECOND dans le fuseau du serveur. `BYSETPOS`, `BYWEEKNO`, `BYYEARDAY`, `BYDATE`, `INCLUDE` /
`EXCLUDE`, `SCHEDULE_NAME` (calendriers enregistres) et les `*` composes sont refuses avec ORA-27419, faute de
pouvoir les evaluer.
**Pourquoi ce n'est pas ferme** : le texte exact de l'erreur de syntaxe d'un `repeat_interval` n'est pas
atteignable ici (ORA-27419 dit « impossible de determiner une date d'execution valide » et sert aux deux cas) ;
les cles restantes demandent chacune un evaluateur de plus dans `CalendarExpression`.

### [oracle] `CAST` vers INTERVAL / RAW / LOB et `TO_TIMESTAMP_TZ`
**Mesure** : `CAST(x AS DATE|TIMESTAMP|TIMESTAMP WITH TIME ZONE|NUMBER|VARCHAR2)` s'evalue maintenant ;
`CAST(x AS INTERVAL DAY TO SECOND)` et vers `RAW` / `CLOB` repondent ORA-00902, et `TO_TIMESTAMP_TZ`,
`TO_DSINTERVAL`, `AT TIME ZONE` sont inconnus.
**Pourquoi ce n'est pas ferme** : le moteur n'a pas de type intervalle (une chaine `n UNIT`) ni de TIMESTAMP
WITH TIME ZONE autrement que comme chaine `... +hh:mm`.

### [oracle] statistiques : un ROLLBACK n'ecrit pas de redo, et V$STATNAME n'a que les statistiques evaluees
**Mesure** (Oracle Free 23.26) : `redo size` passe de 14032 a 14820 sur le ROLLBACK d'un INSERT d'une ligne (le
redo des enregistrements de compensation) ; le simulateur n'ecrit le redo qu'au COMMIT (`noteCommittedRedo`), un
ROLLBACK laisse `redo size`, `redo entries` et `db block changes` ou ils etaient. V$STATNAME compte 3052 lignes sur
23.26 ; le simulateur liste les 28 statistiques qu'il evalue (`STATISTICS` et `CLUSTER_STATISTICS` de
`statistics/SystemStatistics.ts`), si bien que `opened cursors current` ou `physical writes` n'ont pas de ligne.
**Pourquoi ce n'est pas ferme** : la taille du redo de compensation n'est pas derivable des enregistrements que
l'executeur garde (il faudrait le rendu des vecteurs d'annulation appliques, que `renderRedoStream` ne produit pas) ;
chaque statistique ajoutee demande l'evenement qui la fait bouger.

### [oracle] `ALTER SYSTEM FLUSH REDO TO <standby>` : la reponse d'un envoi reussi n'est pas mesuree
**Mesure** (19.3, p79 et p80) : ORA-16445 base ouverte, ORA-16474 quand aucune destination ne nomme la base cible. Avec une destination
configuree, le simulateur archive le journal courant, ce qui l'envoie, puis repond `System altered.`.
**Pourquoi ce n'est pas ferme** : il faudrait deux bases 19.3 en Data Guard ; un seul conteneur est disponible.

### [oracle] langue des messages : seul le catalogue francais est livre
**Mesure** (19.9.1, sonde `probe-sqlplus-session-language-measured-on-19c`) : `NLS_LANG` et `ALTER SESSION SET NLS_LANGUAGE`
changent la langue de SQL*Plus et des textes ORA-/PLS-. Le simulateur livre l'americain et le francais ; une session dans une
autre langue garde les textes americains, et une erreur ORA- absente du catalogue du simulateur reste en anglais.
**Pourquoi ce n'est pas ferme** : chaque langue est un catalogue a extraire d'une base (UTL_LMS.GET_MESSAGE) et de SQL*Plus. Les
messages propres de RMAN, `sqlldr`, `expdp`/`impdp` et `lsnrctl` en francais n'ont pas ete captures : ils restent en anglais.

### [sqlplus] SET SERVEROUTPUT ON : les appels caches de DBMS_OUTPUT ne sont pas des curseurs
**Mesure** (23.26, captures `hidden.sql` du carnet de la session #88) : sous `SET SERVEROUTPUT ON`, SQL*Plus envoie
`BEGIN DBMS_OUTPUT.ENABLE(NULL); END;` (`5t10uu7v11s5t`) au SET, `BEGIN DBMS_OUTPUT.GET_LINES(:LINES, :NUMLINES); END;`
(`9babjv8yq8ru3`) apres chaque appel, et `BEGIN DBMS_OUTPUT.DISABLE; END;` (`5qgz1p0cut7mx`) au SET OFF ; apres un bloc,
V$SESSION.PREV_SQL_ID est donc l'appel GET_LINES et non le bloc, et V$SQL liste ces trois textes. Le simulateur n'en emet
aucun : la sortie DBMS_OUTPUT voyage dans le resultat du bloc.
**Pourquoi ce n'est pas ferme** : il faut que le client SQL*Plus lise le tampon par un appel distinct (un aller-retour de
plus sur Oracle Net) au lieu de le recevoir avec le resultat ; la sonde `probe-oracle-plsql-static-sql-measured-on-23-26`
travaille sans SERVEROUTPUT pour cette raison.

### [sqlplus] un bind SQL*Plus dans un bloc : le client envoie le bloc sans les deux-points
**Mesure** (23.26, capture `blk.sql` du carnet de la session #88) : `variable x88h varchar2(10)` puis
`begin :x88h := 'z'; end;` est range dans V$SQL sous `begin :x88h := 'z'; end;` (`bm08pqvhq4ssp`) ; le simulateur le range
sous `begin x88h := 'z'; end;` (`fhjjx4mkxdsvw`) parce que `SQLPlusSession.withBinds` retire les deux-points d'un bloc (et
d'un CALL) avant de l'envoyer, le bind etant ensuite lu comme une variable de la portee racine.
**Pourquoi ce n'est pas ferme** : le lexeur et le parseur PL/SQL ne connaissent pas `:nom` ; envoyer le texte intact demande
qu'ils acceptent un bind hote partout ou une variable est permise (affectation, expression, cible INTO) et que le serveur le
lie. Le SQL statique d'un tel bloc, lui, numerote deja ces binds comme Oracle (#88b).

### [oracle] curseurs fils : un meme texte statique execute avec des binds de longueurs differentes
**Mesure** (23.26, capture `text.sql` du carnet de la session #88, premiere version) : le SELECT INTO
`... where s = v` (v VARCHAR2(10)) et le curseur `cursor k(p varchar2) is select count(*) ... where s = p`, ouvert avec `v`
puis parcouru avec `'b'`, partagent le texte `SELECT COUNT(*) FROM T88 WHERE S = :B1 ` mais V$SQL en montre deux lignes
(`3wncrh5u77q5r`, EXECUTIONS 2 et 1). Le simulateur garde une ligne par SQL_ID.
**Pourquoi ce n'est pas ferme** : la classe de longueur des binds (V$SQL_SHARED_CURSOR.BIND_LENGTH_UPGRADEABLE) n'est pas
modelisee et la capture ne dit pas quelle execution est allee a quel fils ; la sonde #88b lit V$SQL par `distinct`.

### [oracle] un mot-cle non reserve comme alias de table dans FROM
**Mesure** (23.26, capture `ret.sql` du carnet de la session #88) : `select n return from t88r return` rend la colonne RETURN
(`return` alias de colonne puis alias de table) ; le simulateur accepte l'alias de colonne mais refuse l'alias de table par
`ORA-03049: SQL keyword 'RETURN' is not syntactically valid following ...`. Avant #88b il refusait deja ainsi.
**Pourquoi ce n'est pas ferme** : l'alias d'une table de FROM n'accepte qu'un jeton IDENTIFIER ; l'ouvrir aux mots-cles non
reserves demande la meme liste d'exclusion que l'alias d'un element du SELECT (`WORDS_THAT_FOLLOW_A_SELECT_ITEM`), a mesurer
mot par mot (WHERE, JOIN, PIVOT, MODEL... suivent une table).

### [oracle] MERGE dans un bloc PL/SQL : une variable homonyme d'une colonne de la cible
**Mesure** (23.26, capture `mscope.sql` du carnet de la session #88) : avec `n number := 7; s varchar2(10) := 'b'`,
`merge into t88 d using dual on (n = 1) when matched then update set s = s || 'x'` lit `n` et `s` comme les colonnes de la
cible (la ligne N=1 passe de `a` a `ax`), et `when not matched then insert (n, s) values (5, s)` refuse le bloc a la
compilation : `PL/SQL: ORA-38101: Invalid column in the INSERT VALUES Clause: "D"."S"` sous `ORA-06550: line 4, column 3:`.
Le simulateur remplace `n` et `s` par les valeurs des variables dans ON, SET et VALUES (ORA-00900 pour le premier bloc,
insertion de `b` pour le second). La liste de colonnes de l'INSERT, elle, est protegee (#88a).
**Pourquoi ce n'est pas ferme** : `statementColumns` donne une portee unique a toute l'instruction ; ajouter les colonnes de la
cible ferait lire comme colonnes les variables de la sous-requete USING, ou la cible n'est pas visible (la capture
`columns.sql` le mesure : `using (select n + 10 as k from dual)` lit la variable). Il faut une resolution des noms par portee,
sur l'arbre de l'instruction plutot que sur son texte.

### [oracle] INSERT multi-tables : caret d'une valeur qui ne rentre pas
**Mesure** (23.26, capture `multi.sql` du carnet de la session #88) : `insert all into t88 (s, n) values ('xxxxxxxxxxxxxxx', 1)
select 1 from dual` marque ORA-12899 sous la valeur (colonne 35), de meme sans liste de colonnes, dans la deuxieme clause INTO
d'une instruction qui en a deux, et pour ORA-01400 ; le simulateur marque la colonne 0.
**Pourquoi ce n'est pas ferme** : chaque clause INTO est rejouee comme un INSERT synthetique dont les valeurs sont des
litteraux sans position, et `ErrorPosition` ne sait pas, a partir du texte, quelle clause a echoue quand la meme table
revient deux fois ; il faut que l'executeur positionne lui-meme l'erreur sur l'expression de la clause en cours.

### [oracle] fonction stockee qualifiee par son schema et appelee sans parentheses dans une requete
**Mesure** (23.26, captures `names.sql` / `rights2.sql` du carnet de la session #86) : `select c##t86a.f from dual` renvoie
la valeur de la fonction (7) pour SYS comme pour un utilisateur qui a EXECUTE ; sans EXECUTE, `ORA-00904: "C##T86A"."F":
invalid identifier` avec l'etoile sous `f` (colonne 16, apres le qualificatif). Le simulateur repond ORA-00904 dans les
trois cas, etoile sous le debut du qualificatif : `hasStoredFunction` ne cherche un nom pointe que comme membre de paquetage,
et `schema.f` est lu comme une colonne. Avec des parentheses (`c##t86a.f()`) la fonction est deja trouvee.
**Pourquoi ce n'est pas ferme** : c'est la resolution des noms dans l'evaluateur d'expressions SQL (colonne d'abord, puis
fonction du schema), pas le chemin d'appel PL/SQL que #86 a aligne ; a reprendre avec la position de l'etoile.

### [horloge] un `sleep` dans une tache cron ne fait pas attendre les autres machines
**Mesure** : `/etc/cron.d/x` lance a 03:14 un script de 40 tours `sshpass … ssh admin@srv-web; sleep 5`. Sur la machine qui
l'execute, chaque commande est bien datee cinq secondes plus tard que la precedente ; sur SRV-WEB, les quarante refus de
sshd portent tous 03:14:00 a 03:14:03.
**Pourquoi ce n'est pas ferme** : une tache sans terminal (cron, at, unite) compte ses pauses dans sa propre portee
(`LinuxCommandExecutor.waitScopes`, lue par `pendingWaitMs`), pour ne pas figer le shell du premier plan, qui partage le meme
executeur. Faire vraiment attendre la tache sur l'ordonnanceur demande un executeur par processus ; c'est un chantier du modele
de temps, pas un correctif. Le livre Syslog s'en passe : sa tache cron revient chaque minute au lieu de dormir.

### [horloge] le temps de vol des trames s'ajoute a l'horloge de simulation
**Mesure** : `PathClock.horizon()` est le maximum des arrivees et ne redescend
jamais ; `schedulerWallClock` et `simulationNowMs` l'ajoutent a l'heure de
l'ordonnanceur. Pendant un `SimulationClock.advance(45 min)` sur un lot de cinq
equipements, l'horloge du Windows a avance de 45 min + 35 ms : le bavardage
STP/ARP fait croitre l'horizon de quelques dizaines de µs par trame.
**Pourquoi ce n'est pas ferme** : l'horizon est ce qui donne des RTT non nuls
sans file d'attente. Essai mesure : le faire decroitre de ce que l'ordonnanceur
avance entre deux lectures (temps de vol « absorbe ») fait que `advance(1 h)`
apres un echange vaut exactement 1 h, mais 9 sondes d'age de route
(`probe-route-ages-device-clock`) tombent : une route apprise a l'arrivee de la
trame, 25 s avant, affiche 00:00:24. Les echanges etant synchrones et finis
avant l'appel a `advance`, le temps de vol precede causalement l'attente : le
modele additif est le bon pour une trame DEJA livree, et l'absorption ne serait
juste que pour une trame encore en vol PENDANT l'avance, ce que la livraison
synchrone ne produit pas. L'ecart de 35 ms sur 45 min est donc cause, pas
defaut ; ne ferme que si la livraison devient asynchrone.

### [ip] l'option Timestamp : ce que les extremites non Linux ecrivent n'est pas atteste
L'option est maintenant reelle de bout en bout : `Ipv4Options` la construit
(`buildTimestampOption`, drapeaux 0/1/3), l'ecrit (`recordTimestamp`,
compteur de depassement, prespecifie) et la lit (`readTimestamp`) ;
`Router`, `SwitchSvi` et `Firewall` l'ecrivent a chaque saut sur LEUR horloge,
`buildEchoReply` la reflechit, `ping -R` / `ping -T` d'iputils (rendu de
`pr_options`) et `ping -r` / `-s` de Windows la construisent et relisent celle de
la reponse. Une machine Linux ecrit comme le noyau (l'emetteur a l'emission et
a la reception, la cible a l'arrivee puis dans la reponse : `ip_options_compile`
+ `ip_options_echo`, net/ipv4/ip_options.c v5.15).

**Ce qui reste, et pourquoi.**
1. Les extremites Windows, Cisco et Huawei gardent la regle de la RFC 1122
   §3.2.2.6 (la cible s'ecrit UNE fois, l'emetteur jamais). Ce qui est atteste
   pour Windows (MicrosoftDocs/windowsserverdocs, ping.md, lu sur
   raw.githubusercontent.com) : `-r` enregistre le chemin de la requete ET de la
   reponse, `-s` l'heure d'arrivee de l'une et de l'autre, de 1 a 9 et de 1 a 4
   sauts ; le texte ne dit pas si l'emetteur ou la cible s'ecrivent deux fois,
   et ne donne aucune sortie. Pour IOS et VRP rien n'est joignable. Une
   transcription de `ping -r` sous Windows ou d'un `ping` etendu IOS avec
   `Record` la trancherait.
2. Le `ping` etendu de Cisco collecte toujours `Loose, Strict, Record,
   Timestamp` sans les construire (entree suivante) : le rendu IOS n'est pas
   attestable.

### [ip] le `ping` etendu : `Record` est pose dans le paquet, le rendu de la route et Loose / Strict / Timestamp / Verbose restent
La reponse `Record` au prompt `Loose, Strict, Record, Timestamp, Verbose[none]:` pose une option Record Route (9 emplacements) dans chaque echo request, sur le
routeur et sur le commutateur de niveau 3 (`ExtendedPingParams.routeOptions` → `routeOptionsOf` → `executePingSequence`, sonde `probe-cisco-ping-etendu-record`).
Ce qui reste, et que la session dit toujours (`% Reply data and IP header options were not verified on this run.`) : (1) le RENDU de la route collectee sous le
resultat du ping, dont ni la largeur des colonnes ni le libelle ne sont attestables depuis ce reseau (le §8 du CLAUDE.md : quand la source est injoignable, on le
dit et on n'implante pas) ; (2) `Loose` et `Strict`, dont les sous-questions d'IOS (adresses du chemin) ne sont pas attestees non plus ; (3) `Timestamp` et `Verbose`.
La taille du datagramme garde la charge ICMP constante : l'en-tete passe a 60 octets, la longueur totale a 140 pour `Datagram size [100]`, comme le ping Linux avec `-R`.
A rouvrir avec une capture de `ping` etendu reel.

### [ip] le pare-feu n'honore pas le routage par la source, et l'ouvrir le rendrait PLUS permissif
Le commutateur de niveau 3 est FERME (`probe-options-ipv4-commutateur-l3
.test.ts`) : `SwitchSvi` appelle desormais `layers/internet/Ipv4Options
.ts`, note la route, honore les source routes lache et stricte, et
`no ip source-route` y decide par le port etroit
`SviHost.acceptsSourceRouting`. Le pare-feu, lui, reste dehors, et le
laisser dehors est une DECISION plutot qu'un reste :

`Firewall` a son propre pipeline (`classifyIpv4` → `processPipeline` →
`forward`) et achemine aujourd'hui sur le champ destination, en ignorant
l'option. Lui faire honorer une source route le rendrait PLUS permissif
qu'aujourd'hui : un paquet vise sur l'adresse du pare-feu lui-meme
repartirait vers l'interieur au lieu d'etre livre localement. C'est
exactement le contournement que la RFC 1812 §5.3.13.4 decrit — « source
routing may be used to bypass administrative and security controls
within a network [...] Packet filtering can be defeated by source
routing ». La reponse juste est d'implanter le comportement AVEC le
bouton qui le refuse, et le bouton FortiOS correspondant n'est pas
attestable depuis ce reseau : on ne l'invente pas (§8).

L'insertion Record Route, elle, est FERMEE
(`probe-record-route-pare-feu.test.ts`) : elle n'ouvre aucun
contournement — elle ecrit une adresse dans une zone que l'emetteur a
lui-meme reservee — et la RFC 1812 §5.3.13.5 l'exige des routeurs. Le
pare-feu inscrit desormais l'adresse de l'interface par laquelle il EMET,
sur le chemin de TRANSIT seul, ce que la RFC dit (« in forwarded
packets ») : ni les erreurs ICMP qu'il emet, ni les paquets qu'il origine
ne passent par la.

Reste donc UNIQUEMENT le routage par la source, pour la raison ci-dessus.
Aucune sonde n'epingle cette limite comme un contrat : ce serait fermer
la porte au correctif du jour ou la documentation FortiOS sera
atteignable.

## Routeur Cisco (IOS)

### [logging] `%SYS-5-RESTART` : le bandeau n'a pas sa ligne « Compiled … by prod_rel_team »
**Constat.** Le RESTART porte desormais le descripteur du logiciel, la ligne
`Technical Support:` et le copyright, comme la capture 3 de ntc-templates
(c2900 15.2(1)T1). La quatrieme ligne du bandeau reel, `Compiled Mon
19-Sep-11 17:41 by prod_rel_team`, manque : le simulateur annonce
15.7(3)M5 et aucune sortie de `show version` de cette version n'a ete
trouvee (ni dans ntc-templates, ni par recherche). `show version` du
routeur n'a pas non plus cette ligne, ni `Technical Support:`.
**Pourquoi ce n'est pas ferme.** Une date de compilation ne s'invente pas
(regle 8). A fermer avec une capture de 15.7(3)M5, pour le RESTART et
`show version` ensemble, via `ciscoSoftwareBanner`.

### [logging] `show logging` : la ligne sous « Logging Source-Interface:       VRF Name: »
**Constat.** L'en-tete de colonnes est rendu (captures ntc-templates,
exemples IOS XE 17.15), mais avec `logging source-interface Gi0/0` la
ligne qui devrait nommer l'interface et sa VRF sous cet en-tete n'est
pas rendue : toutes les sorties trouvees ont l'en-tete vide. L'ancienne
ligne `Source interface: X`, inventee, a ete retiree.
**Pourquoi ce n'est pas ferme.** Sans capture d'un routeur configure,
l'alignement de la ligne serait devine.

### [logging] `send log`, `clear logging [confirm]`, `terminal monitor` sur la console, `show users` sans la console
**Mesure** (lab 00 du livre Syslog, routeur R-MIRABELLE, console) :
- `send log 6 texte` : `% Invalid input detected at '^' marker.` ; la
  commande n'est dans aucune reference de `official_docs/` et aucune
  sortie reelle n'a pu etre lue ;
- `clear logging` vide le tampon sans demander `Clear logging buffer
  [confirm]` ; texte non atteste ;
- `terminal monitor` tape sur la console ne dit rien ; ce qu'IOS 15
  repond sur la console n'est pas atteste (IOS XE ecrit `% Console
  already monitors`, non verifie) ;
- `show users` tape sur la console n'a pas la ligne `*  0 con 0 … idle`
  que montre la reference de securite IOS : la console n'est pas une
  session du `SshSessionRegistry`, seules les vty le sont.
**Pourquoi ce n'est pas ferme.** Les trois premiers faute de source ; le
quatrieme demande de faire de la console une session du registre
(ouverture a l'import et au `reload`, temps d'inactivite, marque `*`),
chantier distinct du livre qui l'a mesure.

## Moteur L2 partagé (`Switch.ts`)

### [stp] `display stp brief` liste-t-il les ports sans câble ?
Un port administrativement actif mais sans lien apparaît dans le tableau
avec un rôle et un état (`DISA DISCARDING` depuis que le vocabulaire
MSTP est respecté), ce qui noie les deux lignes utiles.
**Mesure** : maquette à 12 ports, 10 lignes pour des ports sans câble.
**Ce qui a été cherché** : le jeu de références `ntc-templates` ne porte
AUCUNE capture STP pour Huawei VRP (vérifié dans
`tests/huawei_vrp/`, qui n'a pas de répertoire `display_stp*`), et
`support.huawei.com` comme `info.support.huawei.com` sont bloqués par le
proxy de sortie.
**Report** : trancher demande une transcription de vraie machine.
Affirmer que VRP les masque — ou qu'il les liste — sans capture serait
inventer, et l'état rendu est désormais correct dans les deux cas.

### [stp] les MSTI ne sont pas encore INONDEES par un pont de frontière
Une région est désormais identifiée par son condensé (nom / révision /
digest HMAC-MD5 de la table VLAN→instance), et un port qui entend une
autre région écarte ses BPDU de MSTI en ne gardant que le CIST — la
règle de l'IEEE 802.1Q §13.8. Ce qui reste : un vrai pont de frontière
représente la région voisine tout entière comme un seul segment du CIST
et propage l'information reçue vers ses propres MSTI ; ici les MSTI de
part et d'autre s'ignorent simplement.
**Mesure** : deux régions reliées convergent chacune de son côté ; le
CIST traverse, les MSTI non.
**Report** : la représentation d'une région comme segment du CIST demande
le rôle de « Master Port » et le compte de sauts interne (`remainingHops`),
que ce moteur ne porte pas — un chantier à part, et sans effet visible
tant qu'un laboratoire n'a pas deux régions ET un chemin redondant entre
elles.

---

## Commutateur Cisco

### [plateforme] `router bgp` est accepte sur tout `switch-cisco`, y compris celui dont la flash est celle d'un 2960
Depuis 46b2323fd (BGP L2VPN EVPN du Catalyst), `router bgp 65000` entre en mode BGP sur n'importe quel `CiscoSwitch`. Le cas 154 de
`other-commands.test.ts` (« Layer 2 Switch Restrictions ») attend un refus et echoue depuis, sur la base f56eb85d9 comme apres. Un 2960
(LAN Base, `switch-c2960` est sa flash) ne connait pas `router bgp` ; un Catalyst 9600 (IOS XE, `official_docs/cisco/ios-xe-catalyst-9600`)
le connait. Le simulateur n'a pas de notion de modele qui decide du vocabulaire d'un `switch-cisco`.
**Pourquoi ce n'est pas ferme** : il faut d'abord fixer quel modele est le `switch-cisco` de la palette (sa flash dit 2960, son EVPN dit 9600)
et faire porter le vocabulaire par ce modele ; trancher l'un ou l'autre a l'aveugle casserait soit le test, soit les labs EVPN.

### [linux] un espace de noms reseau ne bascule que la table de routage, la table ARP et la passerelle
Mesure (sonde probe-ip-netns-exec-runs-the-command) : `ip netns exec ns1 …` execute la commande avec les routes, les voisins et la
passerelle de `ns1`, mais un espace neuf voit encore toutes les interfaces de la machine (`ip netns exec ns1 ip link` liste `eth0`),
ses sockets, son netfilter et ses sysctl ; un vrai n'a que `lo`, eteinte, et `ip route add … via` y repond `Error: Nexthop has invalid
gateway.` tant qu'aucune interface n'y est deplacee. `ip link set dev X netns NOM`, `ip netns set|identify|pids|monitor|attach|list-id`
n'existent pas (refuses comme verbes inconnus). **Pourquoi ce n'est pas ferme** : c'est un sous-systeme, il faut une pile reseau par
espace (interfaces, `lo`, tables de sockets, netfilter, `/proc/sys/net`) et l'appartenance d'un processus a un espace ; les
tests de linux-ip-netns.test.ts ajoutent une route via `eth0` dans un espace neuf et devront alors deplacer l'interface d'abord.

### [vacl] `match ipv6 address` : refus CORRECT, entree gardee comme garde-fou
Cette entree ne demande RIEN. Elle est ecrite pour empecher qu'on
« corrige » un refus qui est juste.

Les deux plateformes modelisees ici sont un C2960 sous 15.0(2)SE11 et
un C3560 sous 12.2(55)SE12 (`CiscoPlatform.ts`). Le guide de cette
version le dit sans ambiguite :

  « You can configure VLAN maps to match Layer 3 addresses for IPv4
    traffic. »
    (Cisco, 3750-X/3560-X Software Configuration Guide, 12.2(55)SE,
     Configuring Network Security with ACLs)

La clause `match` y prend `ip address` et `mac address`, et rien
d'autre. Le support des cartes de VLAN pour IPv6 apparait sur d'AUTRES
modeles — 3560-CX / 2960-CX sous 15.2(7)E — et est explicitement ABSENT
des 2960-X et 2960-L. L'implanter ici ferait diverger le simulateur du
materiel qu'il declare etre.

**Consequence, correcte elle aussi** : une trame IPv6 traversant un VLAN
filtre n'est evaluee par aucune clause et passe. `vaclPermits` la classe
IP — donc aucune clause MAC ne la regarde, la reference de
`MacAccessList.ts` l'exigeant — puis la transmet, ce qu'une carte ne
sachant matcher que l'IPv4 fait aussi. Le seul changement qui rendrait
cela faux serait de la classer non-IP pour la soumettre aux clauses MAC.

### [vacl] `action` : `capture` et `log` refuses, et c'est VERSION-DEPENDANT
Entree gardee comme garde-fou. La reference de commandes du
3750-X/3560-X en 12.2(55)SE — l'une des deux versions modelisees — donne
a `action` exactement deux mots-cles, `drop` et `forward` : « Neither
`capture` nor `log` are among the accepted keywords ».

**Nuance a ne pas aplatir** : `action drop log` EXISTE sur des versions
Catalyst PLUS RECENTES (2960-XR sous 15.2(6)E le documente, pour la
journalisation des paquets rejetes). Le refus est donc lie a la VERSION
modelisee (`CiscoPlatform.ts` : C2960 en 15.0(2)SE11, C3560 en
12.2(55)SE12) et non a une absence universelle. Si un jour ce fichier
declare une version plus recente, `drop log` devra suivre — et
`capture`, lui, reste un mecanisme de 6500/7600 qui n'a pas de port de
capture ici.
### [vacl] `vlan filter ... interface` : ABSENT du Catalyst, garde-fou
Entree gardee comme garde-fou : elle ne demande rien. J'avais d'abord
ecrit que cette forme « n'etait pas modelisee », en la tirant d'une page
d'IR8340 sous IOS-XE 17. Les guides Catalyst ne connaissent qu'une
forme :

  « vlan filter mapname vlan-list list »
    (Cisco, Catalyst 2960-XR, Configuring VLAN Access Control Lists)

La forme par interface appartient aux routeurs 7600/6500, ou une carte
d'acces peut se poser sur une interface WAN. L'ajouter ici donnerait au
commutateur une commande que son materiel n'a pas.

## Postes Linux

### [bash] une connexion `/dev/tcp` ne coule pas dans une commande qui tourne

`cat <&3` sur une connexion `/dev/tcp` lit tout ce que le pair envoie jusqu'a la fin, au delai de `timeout` ou a Ctrl-C, puis l'affiche d'un coup : un vrai `cat` l'affiche au
fur et a mesure. De meme `cat <&3 &` ne recoit que ce qui est deja arrive au moment ou il est lance, `commande > /dev/tcp/H/P &` n'envoie rien, et `bash -i >& /dev/tcp/H/P 0>&1`
(un shell interactif dont le clavier est la connexion) ne lit pas ses lignes sur elle. Vu en ecrivant `ShellNetworkPort`. Pourquoi ouvert : une commande recoit aujourd'hui son
entree entiere et rend sa sortie entiere ; la faire lire et ecrire pendant qu'elle tourne demande que chaque commande qui lit son entree devienne un processus a flux (un chantier
sur toutes les coreutils), pas un ajout a la redirection.

### [bash] ce qui suit `su` ou `sudo su` sur la meme ligne tourne tout de suite

`sudo su; whoami` : bash attend la fin du shell root avant d'executer `whoami`, qui repond alors `user`. Ici le shell ouvert est un cadre
empile par l'executeur (`LinuxCommandExecutor.pushSuFrame`), la commande rend la main aussitot et le reste de la ligne tourne sous la
nouvelle identite ; `sudo su; exit` laisse donc dans le shell root (`leaveTerminalShell` ignore une sortie quand la ligne a empile un cadre).
Non ferme : il faut suspendre l'interpreteur au milieu d'une ligne et le reprendre quand le cadre est depile, alors que
`executeCommandInSession` rend une chaine a la fin de la ligne ; terminal, SSH, telnet et tutoriels lisent tous ce contrat.

### [linux] les comptes de demonstration alice, bob, carl et dave existent sur chaque machine
Chaque poste et serveur Linux nait avec quatre comptes (UID 1000 a 1003, membres de `sudo`) qu'aucune installation d'Ubuntu ne cree. Une
grande partie des tests s'en sert ; les labs des livres les suppriment (`userdel -r`). Les retirer de l'image demande de faire creer
ces comptes par les tests qui en ont besoin.

### [journal] ce qu'un vrai Ubuntu 22.04 ecrit encore et que le journal du simulateur n'ecrit pas, ou ecrit autrement
Les lignes inventees de `PortActivityLogProjection` et de `LinuxNetworkConfigManager` sont retirees ; restent des ecarts mesures sur deux
`linux-server` cables (sonde `probe-linux-journal-writes-ubuntu-lines.test.ts`) et non fermes :
- **Amorcage d'une machine posee sur le canevas** : une machine importee demarre une fois depuis son disque restaure
  (`LinuxMachine.bootFromRestoredDisk`, sonde `probe-linux-import-boots-once-from-the-restored-disk.test.ts`) ; une machine construite dans
  le canevas, elle, ecrit encore ses lignes d'amorcage du noyau et de systemd sous `localhost` (le journal est seme dans le constructeur de
  `LinuxLogManager`, avant que `LinuxMachine` ne lie le nom d'hote), et la creation du compte `syslog` par le paquet rsyslog
  (`configureRsyslogPackage` : `groupadd`, `useradd`, `chage`, `usermod`) y figure comme un evenement de cet amorcage, alors qu'elle date de
  l'installation du paquet. Sur une machine importee, les unites ecrivent leurs `Starting`/`Started` et les cibles leurs `Reached target`
  (sonde `probe-linux-boot-journals-units-like-systemd-249.test.ts`) ; sur une machine construite dans le canevas, les unites demarrees dans
  le constructeur ne laissent ni `Starting ...` ni `Started ...` (le bus n'est pas encore rattache) : seule une liste fixe de lignes est
  semee par `populateBootMessages`, sans rapport avec les unites reellement activees.
- **systemd-networkd 249** : `Gained IPv6LL` (networkd-link.c) n'est pas ecrit ; un redemarrage du service n'ecrit ni `Link UP` /
  `Gained carrier` des liens enumeres ni `Enumeration completed` ; `netplan apply` n'ecrit pas la sequence d'arret/demarrage de networkd ;
  les lignes de networkd portent `_TRANSPORT=syslog` la ou le vrai ecrit par le protocole natif (`journal`).
- **ifup** (`ifupdown`) ecrit encore une ligne `... applied from configuration file` qu'aucun ifup n'ecrit, et ne fait rien d'une interface `inet dhcp`. La source d'ifupdown 0.8.36 se lit dans
  `archive.ubuntu.com/ubuntu/pool/universe/i/ifupdown/` : il faut porter `config.c`, `execute.c`, `main.c` et les commandes d'`inet.defn`, ce qui demande d'abord que `ip addr add` accepte
  `broadcast`, `peer`, `scope` et `label` (aujourd'hui `Error: garbage instead of arguments`, avec un code 0) et les mots de `ipaddr_modify()` (iproute2 `ip/ipaddress.c`).
- **charon** (strongSwan 5.9.5) : ses lignes d'etat passent par les journaliseurs `sys_logger.c` par defaut (sonde
  `probe-charon-logs-through-sys-logger-like-strongswan-5-9-5.test.ts`). Restent non ecrits : les lignes de demarrage et d'arret du
  demon (`Starting IKE charon daemon`, `loaded plugins:`, `received stroke: add connection`, `added configuration`, la sequence de
  SIGINT) ; `creating acquire job for policy %R === %R with reqid {%u}` (kernel_handler.c) quand une politique `auto=route` declenche
  l'initiation, faute d'un format `%R` porte (selecteur et protocole) ; les retransmissions et l'abandon d'un pair muet en DPD ou a
  l'expiration d'une duree de vie (`retransmit %d of request with message ID %d`, `giving up after`), le moteur ne tenant pas les
  identifiants de message ; un DELETE recu d'un pair IKEv1 n'ecrit que les lignes de l'IKE_SA (le moteur envoie un seul
  `isakmp-delete`, pas un DELETE de mode rapide par CHILD_SA) ; l'initiateur IKEv2 d'un `ipsec down` n'ecrit pas `IKE_SA deleted`, le
  DELETE du moteur restant sans reponse INFORMATIONAL. Le numero de fil `NN` est tire a tour de role sur les seize travailleurs de
  `DEFAULT_THREADS`, la ou le vrai depend de l'ordonnanceur. dhclient, dhcpd et le DHCP de networkd sont portes (sonde
  `probe-dhcp-journal-speaks-like-dhcpd-dhclient-and-networkd.test.ts`).
- **dhclient** (isc-dhcp 4.4.1, `client/dhclient.c`) : le delai de renouvellement n'est pas tire au hasard. `dhcpack()` prend T1 de
  l'option 58, a defaut `expiry / 2 + 1`, puis le place entre `(T1*3+3)/4` et `(T1*3+3)/4 + (T1+2)/4` ; le simulateur renouvelle a T1
  exact et ecrit `bound to ... -- renewal in 300 seconds.` pour chaque bail de 600 s. Et toutes ses lignes sont attribuees au processus
  `dhclient <iface>` qui reste apres l'echange, alors que le vrai ecrit la premiere sequence (DISCOVER .. `bound to`) sous le pid du
  processus de premier plan, puis forke.
- **dhcpd** (`server/dhcp.c`, `dhcprequest`) : un DHCPREQUEST auquel le moteur ne repond pas n'ecrit rien ; isc ecrit la ligne de la
  requete suivie de sa raison (`: ignored (not authoritative).`, `: unknown lease X.`, et au niveau debug `: not our server id`). Le moteur
  ne distingue pas ces raisons (`processRequestWithNak` rend `null`).
- **DHCP de networkd** : le serveur DHCP integre (`[Network] DHCPServer=`) n'existe pas, si bien que `networkctl forcerenew` n'a aucun
  client a qui envoyer un FORCERENEW ; le client n'envoie pas son identifiant (option 61, un DUID chez networkd 249), donc `networkctl
  status` n'ecrit pas `DHCP4 Client ID:` ; netplan n'ecrit pas ses fichiers generes, donc `Network File:` nomme le YAML la ou jammy nomme
  `/run/systemd/network/10-netplan-eth0.network` (demande que `netplan generate` soit porte et que networkd ne lise plus le YAML) ;
  `ip addr` montre `valid_lft forever preferred_lft forever` pour une adresse `dynamic` obtenue
  par DHCP (mesure : bail de 600 s), la ou le noyau decompte la duree du bail.
- **systemd-hostnamed** : sa propre activation par D-Bus (`Starting Hostname Service...`, `Started Hostname Service.`) n'est pas ecrite.
- **DHCP de systemd-networkd** : `netplan apply` ou un demarrage de `systemd-networkd` lance `DHCPClient.requestLease`, synchrone, sur
  chaque interface en `dhcp4: true` ; sur un lien cable sans serveur, l'horloge simulee avance de tout le budget DISCOVER d'isc
  (`ISC_DISCOVER_INTERVALS_SECONDS`, 60 s par interface ; 240 s mesurees au demarrage d'un `linux-server`). Le vrai networkd ne bloque
  rien : son client DHCP est asynchrone. C'est aussi pourquoi l'import garde `systemd-networkd` en marche pendant son amorcage (les
  interfaces sont celles de l'export, qui enregistre l'etat vivant).
**Pourquoi ce n'est pas ferme** : chaque point demande sa source (le pilote, ifupdown, strongSwan) ou une brique du moteur DHCP, ou un changement du chemin
d'import ; ils sont independants du defaut ferme (des lignes inventees).

### [systemd] ce que `systemctl status` de jammy montre encore et que le simulateur ne montre pas
`systemctl status` est porte de `print_status_info` (systemd 249.11, sonde `probe-systemctl-status-249.test.ts`) : date et age de la
ligne `Active:`, `Docs:`, chemin de recherche de jammy, fin de journal depuis la sortie d'inactivite. Restent, mesures sur le lab de la
Brulerie (`linux-server`) :
- **Plafonds autres que `MemoryMax=`** : `TasksMax=`, `CPUQuota=`, `CPUWeight=`, `IO*=` et les `IPAddress*=` sont acceptes, ecrits en
  drop-in et relus par `show`/`status` comme sur la vraie machine, mais rien ne les applique : le simulateur n'a ni ordonnanceur ni
  controleur de cgroup. La memoire des unites est la somme des RSS de leurs processus, le temps CPU celui que le simulateur leur compte.
- **Scripts SysV sans leur unite** : les scripts de `dnsmasq`, `sysstat`, `ntpsec`, `lm-sensors` et `nfs-common` ne sont pas poses, parce que le
  simulateur n'a pas l'unite native de ces paquets et que systemd-sysv-generator en ferait des unites `generated` qu'un vrai jammy n'a pas.
- **Programmes sans moteur derriere une unite posee** : `lvm2-lvmpolld.service` et `apache-htcacheclean.service` lancent un processus qui ne fait rien
  (ni file de `pvmove`, ni cache disque d'Apache a nettoyer).
- **`systemd-run --shell` au terminal** : l'interpreteur tourne dans l'unite (cgroup, compte, environnement), mais il garde le terminal de
  l'appelant (`tty` rend le sien, l'unite n'a pas de `TTYPath=`), `^]` trois fois ne detache pas, et `systemctl stop` lance d'un autre terminal
  arrete l'unite sans fermer l'interpreteur ouvert ici : il faut un second pseudo-terminal relie au premier, comme `ptyfwd.c`. Meme commande pour un
  programme interactif qui n'est pas un shell (`-t vim`, `-t python3`) : il recoit une entree vide.
- **La session de la console (`tty1`) n'a pas de `.scope`** : celles d'ssh ont la leur (`session-N.scope`), mais la console est inscrite dans la
  table des sessions sans passer par pam_loginuid (`auditId` 0), et ses processus restent dans `/system.slice`. `loginctl session-status` nomme
  donc une unite que `systemctl status` ne connait pas. Lui donner un identifiant d'audit change celui de tous les enregistrements d'audit de la
  console (`auid`, `ses`), que des livres et des laboratoires impriment.
- **`systemd-ask-password-console.path` et `systemd-ask-password-wall.path`** : jammy les livre actives (`systemctl list-units --type=path`) ; ici
  `paths.target` existe et les unites `.path` tournent, mais ces deux-la ne sont pas posees : leur service lance `systemd-tty-ask-password-agent`,
  et le simulateur n'a pas de demande de mot de passe sous `/run/systemd/ask-password` a transmettre.
- **`busctl` : ce que les services ne servent pas encore** : `systemd1`, `hostname1`, `timedate1`, `locale1`, `login1`, `network1` et
  `resolve1` ont les signatures et les drapeaux des vtables de la v249, mais `busctl introspect` ne montre que les membres que le simulateur
  sait servir. Manquent `PowerOff`/`Reboot`/`Inhibit`/`ScheduleShutdown` de login1, `ResolveHostname` et les liens de resolve1, `Renew` et
  `Reconfigure` de network1, `EnableUnitFiles` et les proprietes a structures (`Conditions`, `SystemCallFilter`...) de systemd1.
  `busctl monitor` et `capture` sont refuses : le simulateur appelle les services sans file de messages a observer.
**Pourquoi ce n'est pas ferme** : chaque unite manquante demande que son programme tourne vraiment.

### [systemd] montages reseau a l'amorcage : seules les lignes de l'unite `.mount` sont ecrites
Mesure (sonde `probe-a-reopened-machine-mounts-its-network-filesystems.test.ts`) : une machine rouverte monte les lignes reseau de
/etc/fstab et l'unite ecrit `Mounting %s...` / `Mounted %s.`, ou, en cas d'echec, `Mount process exited, code=exited, status=N/n/a`,
`Failed with result 'exit-code'.` et `Failed to mount %s.`. Manquent : la ligne que le programme `mount` ecrit lui-meme dans le journal
(`mount[PID]: mount.nfs: ...`, sa sortie d'erreur), et, pour une ligne sans `nofail`, `Dependency failed for Remote File Systems.` sur
remote-fs.target, que fstab-generator rend dependante du montage. Les lignes locales de /etc/fstab ne sont pas montees par un
amorcage (local-fs.target), et `reboot` ne demonte ni ne remonte rien. Non ferme : l'amorcage du simulateur ne modelise ni le
processus `mount` ni les dependances entre cibles ; le correctif s'en est tenu a remote-fs.target, que le lab Oracle de reference
utilise.

### [ssh] `sshpass` devant une cle d'hote inconnue
**`sshpass` devant une cle d'hote inconnue** : sshpass 1.09 (`handleoutput()`, main.c) rend 6 (`RETURN_HOST_KEY_UNKNOWN`) sans rien
  afficher des que ssh demande `The authenticity of host ...` sur le terminal, puisque `StrictHostKeyChecking` vaut `ask` par defaut. Le
  chemin `executeCommand` de `ssh` garde `accept-new` faute de terminal (voir les limites connues de CLAUDE.md), si bien que
  `sshpass -p x ssh hote` sans `-o StrictHostKeyChecking=no` entre au lieu de sortir en 6. Le mauvais mot de passe, lui, est porte
  (sonde `probe-sshpass-wrong-password-gives-up-at-the-second-prompt.test.ts`).
**Pourquoi ce n'est pas ferme** : il faut que le chemin d'exec sache s'il a un terminal (celui de sshpass) et lise `StrictHostKeyChecking`
de `ssh_config` avant de choisir `accept-new`.

### [labs] labs exportes avant le fichier netplan d'usine
- **Labs exportes avec `01-lab.yaml`** : `configureLinuxAddressing` (`src/labs/hostAddressing.ts`) ecrivait `/etc/netplan/01-lab.yaml` a
  cote du fichier d'usine `01-netcfg.yaml` (`dhcp4: true`) ; netplan fusionne les deux dans l'ordre lexical, si bien que l'interface etait
  en DHCP en plus de son adresse fixe (`networkctl status` : `Network File: /etc/netplan/01-netcfg.yaml`, `routable (configuring)`, et
  240 s d'horloge a chaque `netplan apply`). L'aide ecrit maintenant `NETPLAN_PATH` ; les labs deja exportes des livres FortiGate, RMAN,
  DNS de l'agence bancaire, Meridian et Lumiere portent encore `01-lab.yaml` tant qu'ils ne sont pas reexportes (`UPDATE_LABS=1`), ce
  qui demande de relancer leurs controles de sante.

### [do-release-upgrade] la mise a niveau elle-meme n'est pas modelisee
`do-release-upgrade` lit `meta-release-lts` par HTTP, annonce la version suivante et refuse tant que des mises a jour attendent ; une fois la
machine a jour, il devrait telecharger l'archive `UpgradeTool` et l'executer (`DistUpgradeFetcherCore.py`), ce qui installe une autre
distribution : il s'arrete la sans rien faire. **Pourquoi ce n'est pas ferme** : une seule distribution (22.04) est modelisee.

### [chrony-log-files] `log tracking measurements statistics` n'ecrit aucun fichier
Mesure en portant `conf.c` de chrony 4.5 : la directive `log` est lue et validee comme `parse_log` (un nom inconnu arrete chronyd
avec `Invalid log parameter`), mais `ChronyConf.logs` n'a aucun lecteur, et rien n'ecrit `tracking.log`, `measurements.log` ni
`statistics.log` dans `logdir` (aucune occurrence de ces noms dans `src/network`). Un vrai chronyd y ecrit une ligne par mise a jour,
avec l'en-tete que `LOG_FileWrite` repete toutes les `logbanner` lignes (32 par defaut). **Pourquoi ce n'est pas ferme** : les
colonnes viennent de `reference.c` (tracking), `ntp_core.c` (measurements) et `sourcestats.c` (statistics) ; il faut les porter de
la source 4.5 et les brancher sur l'agent NTP, ce que le portage du lecteur de configuration ne couvrait pas.

### [chrony-names-at-start] un nom d'hote dans `allow`/`deny`/`initstepslew` n'est pas resolu au demarrage
Mesure en portant `CPS_ParseAllowDeny` (chrony 4.5 `cmdparse.c`) : un mot qui n'est ni une adresse ni une notation IPv4 courte est
un nom que chronyd resout pendant la lecture du fichier (`DNS_Name2IPAddress`), un nom introuvable etant fatal (`Could not parse
allow directive ...`). Le demarrage du demon du simulateur est synchrone (`registerConfigCheck`) et le resolveur de la machine est
asynchrone (`resolveHostnameFor`) : le nom est donc garde dans `ChronyConf.access` (famille `name`) sans etre applique, si bien
qu'un `allow ntp.lan` n'admet personne et qu'un `deny ntp.lan` ne refuse personne. Meme brique manquante que les sources par nom
(`pool 2.debian.pool.ntp.org`, ecartees par `appliquer`). `chronyc allow <nom>` resout deja, par le resolveur de chronyc.
**Pourquoi ce n'est pas ferme** : il faut un point d'entree asynchrone au demarrage de chronyd qui resolve les noms de la
configuration par le resolveur de la machine avant `start()`.

### [chrony] ce que chronyd 4.5 ecrit encore a l'amorcage et que le simulateur n'ecrit pas
Les lignes de chronyd sont portees de chrony 4.5 (`main.c`, `sources.c`, `reference.c`, `local.c`, sonde
`probe-chronyd-writes-chrony-4-5-lines.test.ts`). Restent, mesures sur un `linux-pc` :
- **`leapsectz right/UTC`** (dans le `chrony.conf` d'Ubuntu) n'ecrit ni `Using right/UTC timezone to obtain leap second data` ni,
  une fois synchronise, `System clock TAI offset set to 37 seconds` : le VFS n'a pas les fichiers TZif de `tzdata` (`right/UTC`), et
  `REF_Initialise` ne l'annonce qu'apres avoir verifie le saut de 2012 dans ces donnees ; l'ecrire sans les avoir serait un faux.
- **Options de chronyd** : `Loaded seccomp filter (level 1)` n'est pas ecrit, et `-x` (pas de controle de l'horloge, pilote nul de
  `sys_null.c` : `Disabled control of system clock`, `makestep` en `500 Failure` et `Could not step system clock`) n'existe pas. Les deux
  viennent de `DAEMON_OPTS` de `/etc/default/chrony`, que l'unite d'Ubuntu passe a `/usr/lib/systemd/scripts/chronyd-starter.sh` ; le
  simulateur lance `/usr/sbin/chronyd -F 1` en dur et ne lit ni le fichier d'environnement ni les options. C'est pourquoi
  `chronyc-oracle.test.ts`, enregistre contre un chronyd `-x`, ne compare pas `chronyc makestep`.
- **Erreur fatale** : `go_daemon` renvoie le message au processus de depart, qui le recopie sur sa sortie d'erreur ; le journal d'une vraie
  machine porte donc la ligne une seconde fois, au nom du script de demarrage. Elle n'est pas ecrite, faute de modeliser ce script.
- **Port 123** : chronyd 4.5 n'ouvre sa socket serveur UDP 123 que lorsqu'un `allow` admet une adresse (`ntp_core.c`
  NCR_AddAccessRestriction, `ntp_io.c` : `acquisitionport` vaut -1, donc pas de socket serveur permanente) et interroge ses sources
  depuis des sockets connectees a port ephemere. Le simulateur lie 123 des le demarrage et emet depuis 123 : `ss -ulnp` montre
  `0.0.0.0:123` sur une machine sans `allow`, ce qu'une vraie Ubuntu ne montre pas. Corriger demande de changer le port source
  des requetes client de `NtpAgent`, partage avec ntpd, IOS et w32time.
- **Version** : jammy livre chrony 4.2-2ubuntu2 ; le simulateur annonce 4.5, la version dont `chronyc` et `chronyd` sont portes.
**Pourquoi ce n'est pas ferme** : les trois premiers points demandent des briques absentes (les donnees TZif, le fichier d'environnement
d'une unite, le script de demarrage) ; aligner la version demanderait de reporter `chronyc` sur `client.c` 4.2.

### [pcap] types de liaison que le simulateur n'imprime pas
pcapng est lu (`PcapNgFile.ts`, port de `sf-pcapng.c` libpcap 1.10.4 : sections, interfaces, `if_tsresol` decimale et binaire, `if_tsoffset`, blocs EPB/SPB/PB, erreurs d'ouverture et de lecture avec les textes de libpcap ; les 32 fichiers pcapng de tests/TESTLIST 4.99.4 sont rejoues, 32 identiques ; le type de liaison PPP et ses variantes sont lus, `-T rtp`, `-T rtcp` et `-T vat` aussi). Les types de liaison Ethernet, Linux cooked v1 et v2, NULL, LOOP, RAW, IPV4, IPV6 et ceux portes un par un depuis (NFLOG, C_HDLC, FRELAY, MFR, ATM_RFC1483, ATM_CLIP, SUNATM, LTALK, FDDI, IEEE802 (Token Ring), ARCNET, ARCNET_LINUX, IPOIB, SLIP, DSA, symantec, ipnet, enc, pflog, ap1394, 802.15.4, bluetooth, usb, vsock) sont imprimes ; un type absent de la table de `print.c` s'imprime `UNSUPPORTED`. IEEE802_11, IEEE802_11_RADIO, IEEE802_11_RADIO_AVS et PRISM_HEADER sont imprimes (`Tcpdump80211.ts`, print-802_11.c, sonde `probe-tcpdump-ieee802-11-printer-measured-on-4.99.4.test.ts`). Restent refuses, honnetement, ceux que tcpdump imprime et que le simulateur ne porte pas : `TcpdumpPrinterTable.ts` les nomme. NETANALYZER et NETANALYZER_TRANSPARENT sont imprimes (sonde `netanalyzer-print.test.ts` contre un vrai tcpdump 4.99.4). PPP_ETHER (PPPoE) est imprime (`pppEtherFrame` : l'enregistrement est l'en-tete PPPoE sans en-tete Ethernet, sonde `ppp-ether-print.test.ts` contre un vrai tcpdump 4.99.4). NULL et LOOP portent une famille que print-null.c imprime avec d'autres imprimeurs : AF_ISO (isoclns), AF_APPLETALK (16, atalk) et AF_IPX (23, ipx) sont imprimes. **Pourquoi ce n'est pas ferme** : chaque type de liaison restant demande son imprimeur d'en-tete, et fddi, token, arcnet, atm, lane, ipfc, sunatm demandent d'abord un imprimeur LLC general (voir l'entree [tcpdump] juste au-dessus de la liste RESTE).

### [capture] ce que la trame du simulateur ne porte pas en octets
La trame est un objet, les octets de `CaptureFrame.raw` sont synthetises : une option TCP inconnue est perdue
a l'ecriture, les fragments IP portent un marqueur (`ipv4-fragment-data`) et non leurs octets, la citation
d'un message ICMP d'erreur est reconstruite et non copiee, et une charge utile `string` est encodee en UTF-8
la ou un client reel enverrait ses octets. **Pourquoi ce n'est pas ferme** : il faut des charges
utiles en octets de bout en bout, ce que seuls TCP et UDP portent deja. Exception posee par `tcpreplay` : une
trame injectee depuis un fichier garde ses octets d'origine (`core/WireImage.ts`), que la vue de capture lit a la
place de la reconstruction ; le paquet structure que la pile voit reste, lui, sans les octets.

### [tcpreplay] ce que le port de tcpreplay 4.4.4 ne couvre pas, et les ecarts acceptes
Le port suit `tcpreplay.c`, `tcpreplay_api.c`, `replay.c`, `send_packets.c`, `common/{flows,utils,sendpacket,interface,cache,get}.c`
et libopts (deux passes, groupes de drapeaux, abreviations, controle de coherence dans l'ordre de la table) ; 143 lignes de commande
enregistrees chez l'outil reel (`tcpreplay-oracle`), plus 3718 vecteurs de l'arithmetique de `--unique-ip` compilee depuis la source
(`tcpreplay-unique-ip-arithmetic`). Mesure et non ferme :
- Les freres ne sont pas livres : `tcpprep`, `tcprewrite`, `tcpbridge`, `tcpcapinfo`, `tcpliveplay` et `tcpreplay-edit` (donc ni
  `--mac`, ni `--seed`, ni la reecriture de paquets). `-c` lit un fichier de cache `tcpprep` version 04 et route comme l'outil, mais
  rien dans le simulateur n'en fabrique un.
- `-d` : seuls les deux sites de niveau 1 qui s'executent sur le chemin nominal impriment (`sendpacket_open_pf`, `our_safe_pcap_next`) ;
  les traces des niveaux 2 a 5 ne sont pas portees. Le niveau 5 ecrit aussi un fichier de debogage tcpdump que le port ne cree pas.
- Un rejeu fini est synchrone : `timeout N tcpreplay ...` ne le coupe pas en route et `SIGUSR1`/`SIGCONT` (suspension) n'existent pas.
  Une boucle infinie (`-l 0` sans `-L` ni `--duration`) s'arrete sur `Ctrl+C`/`kill` comme l'outil (` User interrupt...`,
  `sendpacket_abort`, puis les statistiques), ou, sans terminal qui la supervise, apres 200 ms reelles.
- `-i lo` : les trames sont comptees envoyees mais ne rentrent pas dans la pile de l'hote (la ou `PF_PACKET` sur `lo` les lui rend).
- `-o` ne lit que l'entree redirigee ou en tube ; il n'y a pas de lecture interactive sur le clavier pour une commande du registre.
- `--more-help` n'imprime pas les trois lignes d'en-tete du pager (`::::::::::::::`, nom du fichier temporaire).
- `-v` : l'outil reel lit la sortie de son fils `tcpdump` avec un seul `poll()` et perd ou coupe la ligne du dernier paquet (la premiere
  mesure en avait quatre, les suivantes trois et demie) ; le simulateur imprime toutes les lignes. `-A` decoupe sur l'espace ET le tiret
  comme `OPT_DELIM`, donc `-A '-nn -e'` donne `-nn -e -n -l -r -`.
- Un repertoire est parcouru dans l'ordre du nom ; `fts` donne l'ordre de `readdir`, propre au systeme de fichiers. Un fichier qui
  n'est pas une capture, ouvert avant une capture valide, est silencieux (le code de retour du dernier fichier ecrase l'erreur) :
  reproduit tel quel, `directory-with-text` le mesure.
- `--dualfile` avec `--unique-ip` et un paquet que l'edition refuse (ARP) : `send_dual_packets` fait `continue` avant de relire un paquet et
  l'outil reel ne rend jamais la main (mesure : 120 s de delai sans fin). Le simulateur passe au paquet suivant et compte l'echec.
- `--pktlen` envoie `len` octets d'un paquet de `caplen` coupe : l'outil reel envoie des octets de tas non initialises, le simulateur des zeros.
- Une trame au `DLT_JUNIPER_ETHER` sans le nombre magique `MGC` n'imprime pas l'avertissement de `get_l2len_protocol`.
- Le temps est celui du simulateur : un rejeu `-t` mesure le debit de la liaison (la serialisation de chaque trame sur le cable, comme
  `Cable.transitDelayMs`), pas le processeur de l'hote ; les pauses (`-x`, `-p`, `-M`, `--maxsleep`, `--duration`, `--loopdelay-ms`)
  font avancer l'horloge commune (`PathClock.wait`) et le test les compare au centieme de seconde. Le sommeil `nano` est tronque a la microseconde.
- Les fichiers de preselection : seuls `/usr/bin/.tcpreplayrc` et `--load-opts` sont lus (lignes `nom`, `nom valeur`, `nom = valeur`,
  `nom: valeur`, guillemets retires, `#` en commentaire, noms inconnus ignores comme l'outil) ; les sections et valeurs imbriquees de
  libopts ne le sont pas. Le numero de version du paquet (`4.4.4-1`) est la version amont de l'outil mesure, pas une revision Ubuntu attestee.

### [veth] `ip link add A type veth peer name B` numerote A avant B, le noyau numerote B avant A
**Mesure** : `unshare -n` puis `ip link add veth0 type veth peer name veth1; ip -o link` repond `2: veth1@veth0` puis `3: veth0@veth1` (le
pair est enregistre le premier) ; le simulateur repond `veth0` (6) puis `veth1` (7), sans le suffixe `@pair`. Vu par `tcpreplay --listnics`
(l'ordre de `pcap_findalldevs` suit l'indice) et par les alias `%N` ; `tcpreplay-oracle` ne compare donc que l'ensemble des noms `veth*`.
**Pourquoi ce n'est pas ferme** : plusieurs suites epinglent les indices et les lignes de `ip link` d'une paire.

### [zip] `zip` ecrit une enveloppe maison que `file` presente comme une archive Zip
**Mesure** : `zip /tmp/z.zip /tmp/a` ecrit `!<simzip>\n{"v":1,"members":[...]}` (129 octets, JSON en clair) et `file /tmp/z.zip` repond
`Zip archive data, at least v2.0 to extract` : la reponse vient de l'enveloppe, pas d'un en-tete `PK\x03\x04`. Un `.zip` copie par `scp`
vers une vraie machine n'est lisible par aucun `unzip`. `tar` a la meme limite, deja notee (lot 23, `!<simtar>`).
**Pourquoi ce n'est pas ferme** : ecrire les en-tetes locaux et le repertoire central (APPNOTE de PKWARE) demande un port de `zip`/`unzip`
d'Info-ZIP, et `zipinfo`, `unzip -l` et leurs sondes lisent aujourd'hui l'enveloppe.

### [curl] `-v` sur une operation qui expire n'imprime que `* Trying`
**Mesure** : vers `nc -l -p 8080` qui ne repond jamais, `curl -v -m 1 -d 'a=b' http://10.0.0.2:8080/` imprime `*   Trying 10.0.0.2:8080...`
puis `curl: (28) Operation timed out after 1009 milliseconds with 0 bytes received` ; la requete est pourtant partie (le fichier de `nc` la
contient en entier). Les lignes `* Connected to`, `> POST`, les en-tetes et `> ` ne sont pas imprimees : la trace accumulee n'est rendue que
sur une reponse.
**Pourquoi ce n'est pas ferme** : l'ordre exact des lignes de trace de curl 8.5.0 sur une expiration (et l'ordre `Content-Length` /
`Content-Type` qu'il ecrit pour `-d`, que le simulateur inverse peut-etre) doit venir de `lib/http.c` et `lib/multi.c` a l'etiquette
`curl-8_5_0`, non lus.

### [windows-audit] `scenario-20-lateral-compromise` : les 4688/4689 de la ligne de base chassent le 4624 de `/c:5`
**Mesure** : rouge sur la base (`git stash push -- src/network src/crypto`, 21/12/2026) comme apres le lot des octets du VFS. Le cas
« WKS wevtutil qe Security remonte au moins un evenement 4624 apres logon » lit `wevtutil qe Security /c:5 /rd:true /f:text` et n'y
trouve que des 4688 (Process Creation) et 4689 (Process Termination) du `pwsh.exe` qui vient de tourner : la ligne de base cliente de
`WindowsAuditPolicy.ts` (`CLIENT_SERVER_BASELINE`) active ces deux sous-categories en succes.
**Pourquoi ce n'est pas ferme** : il faut savoir si un Windows client livre Process Creation et Process Termination actives (alors le
test a une fenetre trop etroite) ou a `No Auditing` (alors la ligne de base invente des evenements) ; la page de Microsoft sur la
politique d'audit par defaut n'a pas ete lue.

### [transfert] ce que la conversion fichier -> octets ne couvre pas encore
Les deux adaptateurs de `ISftpFileSystem` pour Linux (`LinuxSftpFSAdapter` cote serveur, `VfsSftpFileSystem`
cote local de `scp`/`sftp`) sont deux ecritures du meme contrat, avec des messages d'erreur differents ; seule
leur conversion est maintenant commune (`wireStringOfFileText`). Restent : les appelants TFTP de FortiOS
(`FortiShell`), que cette conversion n'a pas touches, le systeme de fichiers Windows derriere le meme
contrat, `curl -d @fichier` (l'arobase n'est pas lue), et `wget` : `wget -O /tmp/f http://10.0.1.10/` repond
`Connection refused` sur un nginx qui repond a `curl`, et sort avec le code 0.
Cote Windows, `WindowsFileSystem.writeFile` compte la taille en unites UTF-16 (`entry.size = content.length`) et
`WindowsSftpFSAdapter` remet le texte au fil sans conversion : un `é` ecrit sur un poste Windows part en un seul
caractere tronque a l'octet. Le VFS Linux et l'adaptateur SFTP des routeurs (`RouterSftpFileSystem`) convertissent
depuis le lot des octets du VFS (21/12/2026).
**Pourquoi ce n'est pas ferme** : fusionner les deux adaptateurs change les messages que les suites SFTP/SCP
affirment ; `wget` et FortiOS demandent leur propre sonde. Pour Windows, les octets d'un fichier dependent de
celui qui l'ecrit (`echo >` de cmd ecrit la page de code OEM, `Out-File` de PowerShell 7 de l'UTF-8 sans BOM) :
il faut decider ce que le magasin garde avant de convertir, sur la documentation de chaque commande.

### [dhcp] `dhclient` : options acceptees qu'aucun moteur ne lit
Mesure sur le source d'isc-dhcp 4.4.1 (`client/dhclient.c`, boucle d'arguments ; la version annoncee par le paquet `isc-dhcp-server` du simulateur) : la ligne de commande est portee telle quelle
(banniere + `Unknown command: -t` + bloc `Usage:` + avis de log_fatal pour une option inconnue, `--version`, `--help`, arguments manquants, valeurs invalides de `-p`, `-D`,
`--dad-wait-time` et consorts, `-4`/`-6` incompatibles, `-n` avec une interface, `-P` avec autre chose qu'une interface, `<iface>: not found`). `-t N` n'existe pas chez ISC :
le delai vient de `timeout N;` dans `dhclient.conf` (`-cf` ou `/etc/dhcp/dhclient.conf`) et c'est ce que la commande lit. **Restent acceptees et sans effet**, parce qu'un vrai
`dhclient` les accepte et que le moteur n'a pas la brique : `-1` (une seule tentative), `-nw`, `-w`, `-d`, `-q`, `-i`, `-I`, `-p`, `-pf`, `--no-pid`, `-lf`, `-df`, `-sf`,
`-e`, `-g`, `-D`, `--prefix-len-hint`, `--address-prefix-len`, `--decline-wait-time`, `--dad-wait-time` et, dans `dhclient.conf`, tout enonce autre que `timeout`.

### [sysctl] `/etc/sysctl.conf` n'est pas livre, et les projections de `/proc/sys` sont en lecture seule
Depuis le lot « `sysctl` lit `/proc/sys` », un reste MESURE (le fichier `/etc/sysctl.conf` est livre, copie de celui d'une Ubuntu 24.04 reelle).

**Une projection de `/proc/sys` ne se laisse pas ecrire.** Les pseudo-fichiers generes sont en lecture seule par decision du
VFS (`writeFile` les jette en silence) ; `arp_announce` et `proxy_arp` rendent une CONSTANTE `0` que
personne ne lit — verifie : `Port.isProxyArpEnabled` n'a d'appelants que `Router` et les CLI Cisco/Huawei, un hote Linux ne fait
pas de proxy ARP ici. `sysctl -w` les refuse donc par la branche EPERM de procps plutot que de les accepter sans effet.
**`arp_ignore`, `arp_accept` et `arp_notify` sont faits** (sondes `probe-linux-arp-ignore`, `probe-linux-arp-notify`,
`linux-arp-gratuitous-symmetry`) : inscriptibles par interface, `all` et `default` compris, dans `Ipv4DeviceConf` (maximum
des deux, comme `IN_DEV_MAXCONF`). `arp_ignore` : modes 0, 1, 2, 3 et 8 de `Documentation/networking/ip-sysctl.rst` et de
`net/ipv4/arp.c` (noyau 6.8, lus sur GitHub) ; le 3 cherche l'adresse sur TOUTES les interfaces (`in_dev = NULL`) et ne
refuse que la portee « host » ; 4 a 7, « reserved », se comportent comme 0. `arp_notify` : une requete ARP gratuite par adresse
de l'interface, secondaires comprises, a la mise en service et au changement de MAC. **`arp_announce` reste ferme** : il choisit
l'adresse source d'une requete ARP parmi celles de l'hote, or un hote du simulateur n'a qu'une adresse principale par interface
(les secondaires existent mais l'adresse source du paquet IP n'atteint pas l'emission ARP) ; ses trois niveaux ne se
distingueraient pas. `proxy_arp` pour un hote est sans objet (un hote ne transmet pas).
**Les fichiers du paquet procps sont attestes** (machine de reference, Ubuntu 24.04, procps 4.0.4) et sont livres, sauf trois :
`10-bufferbloat`, `10-console-messages`, `10-kernel-hardening`, `10-magic-sysrq`, `10-map-count`, `10-ptrace`, `10-zeropage` et
`/usr/lib/sysctl.d/50-pid-max.conf` (`SysctlPackageFiles.ts`). Cles qui ont un LECTEUR : `net.core.default_qdisc` (`ip link`, `tc qdisc
show`), `kernel.printk` (`dmesg -n`), `kernel.dmesg_restrict` (`dmesg`), `kernel.pid_max` (allocation, `ps`). Cles STOCKEES ET RENDUES sans
lecteur, reserve assumee (la machine accepte le reglage, le moteur n'a pas la fonction qu'il gouverne) : `kernel.kptr_restrict` (pas de
`/proc/kallsyms`), `kernel.sysrq` (pas de clavier ; `/proc/sysrq-trigger` ignore d'ailleurs le masque), `kernel.yama.ptrace_scope` (pas de
`ptrace`), `vm.max_map_count` et `vm.mmap_min_addr` (pas de modele de memoire par processus) ; sonde `probe-sysctl-ubuntu-hardening`.
**`rp_filter` est ferme** (sonde `probe-rp-filter`) : Ipv4DeviceConf porte la cle (defaut 2 comme Ubuntu, maximum de `all` et de l'interface), `LinuxMachine` juge chaque
paquet IPv4 unicast recu (mode 1 : la meilleure route vers la source sort par l'interface d'arrivee ; mode 2 : une route quelconque, defaut comprise) et
`10-network-security.conf` est livre. Reserves : pas de compteur `IPReversePathFilter`, pas de `log_martians`, table principale seulement, diffusion, multicast et
source 0.0.0.0 exemptes, reponse DHCP a une carte sans adresse exemptee (le client lit les trames avant la pile IP). **Livre aussi** : `10-ipv6-privacy.conf` (`use_tempaddr = 2` sur `all` et `default`, `lo` reste a -1 comme le noyau) : les adresses SLAAC portent leurs durees de vie (`valid_lft` / `preferred_lft`
lues de l'annonce, remplacees a chaque annonce, `deprecated` a la fin de la duree preferee, retirees a la fin de la duree valide ; `dynamic mngtmpaddr` rendus par `ip -6 addr`) et un hote avec
`use_tempaddr > 0` cree une adresse temporaire (partie hote aleatoire, `temp_valid_lft` 604800, `temp_prefered_lft` 86400, `max_desync_factor` 600, `regen_max_retry` 3 : valeurs du CODE du noyau 5.15 et 6.8,
la documentation ip-sysctl.rst dit 172800 et se trompe), la regenere avant la fin de sa duree preferee et prefere la temporaire comme source si `use_tempaddr >= 2` (sonde `probe-linux-ipv6-adresses-temporaires`).
Reserves : un hote Linux avec `forwarding=1` TRANSFERE l'IPv6 (sonde `probe-linux-transfert-ipv6`, port de `ip6_forward` v6.8) mais n'emet pas le Redirect quand l'interface d'entree est celle de sortie, et `traceroute -6` reste refuse (« this simulator traces over IPv4 only »), pas de DAD (donc pas de `tentative`, `dad_transmits` n'entre que dans `regen_advance`), `ip -6 route get` est livre (sonde `probe-linux-ipv6-adresses-temporaires`; format d'iproute2 lu dans les sources, non compare a un vrai : pas d'iproute2 sur la machine de mesure), pas de `ip addr add ... valid_lft` ni de `ip token`, les RA du routeur simule ne sont pas
periodiques (une adresse publique non renouvelee atteint donc sa fin de vie), l'ordre des sources suit seulement « non deprecie » puis « temporaire ou publique » (pas les autres regles de la RFC 6724),
et seuls les hotes Linux portent ces durees : Windows garde des adresses SLAAC sans duree de vie. **Non livre** : `99-protect-links.conf` : `fs.protected_hardlinks` existe et `ln` le lit (sonde `probe-protected-hardlinks`), `fs.protected_regular` et `fs.protected_fifos` existent et l'ouverture avec creation les lit, chacun pour SON type d'objet (sonde `probe-protected-regular`) mais `protected_symlinks`
n'a pas de lecteur dans le VFS (`resolveInode` ne recoit pas l'identite de l'appelant) ; un critere de securite stocke sans effet echouerait ouvert. Un FIFO n'a toujours pas de semantique de lecture/ecriture (`cat` d'un FIFO repond « No such file »).

---

### [fortios] une entree refusee par `next` reste affichee
`config firewall policy` / `edit 62` sans `set service` : `next` repond
« Command fail. Return code -61 / entry not set for "service" », mais
`show firewall policy 62` affiche encore l'entree (sans effet sur le
trafic). Mesure en travaillant la batterie 02, test 94.

### [fortios] `diagnose log test` n'existe pas
La commande repond « unknown command » (batterie 02, test 98). Sur un vrai
FortiGate, elle genere un message de test par type de journal
(« generating a system event message with level - warning », puis virus,
URL, DLP, IPS, trafic, VPN, HA…) et les ecrit dans chaque destination de
journalisation. Seule la premiere ligne a pu etre confirmee (extrait de
recherche) : docs.fortinet.com, community.fortinet.com et les sites qui
citent la sortie complete sont bloques par le proxy de cet environnement.
Non implementee plutot que devinee.

### [fortios] pas de detection d'anomalie de fragments (teardrop)
Batterie 03, test 148 : `hping3 --frag --mtu 8 -1 203.0.113.10 -c 2` a
travers le pare-feu obtient une reponse (le serveur repond), alors qu'un
FortiGate rejette par defaut les fragments superposes/teardrop. Le
pare-feu simule a bien `drop-overlapped-fragment` (defaut disable, non
active par ce test) et `Ipv4Fragmentation.overlaps`, mais aucune detection
d'anomalie de fragments par defaut. Le test reste rouge.

### [apt] ce que l'etat de paquets par machine laisse encore ouvert
`/var/lib/dpkg/status` est desormais l'etat de CHAQUE machine (apt, apt-get,
dpkg -l, apt list, apt-cache le lisent), et `apt install` pose les unites du
paquet puis les demarre. Restent :
- l'unite `named` est livree par l'image de BASE (tous les postes), alors
  que bind9 n'est installe nulle part tant que `apt install bind9` n'a pas
  pose `/etc/bind/named.conf` : `systemctl start named` marche donc sans
  paquet. Une vingtaine de tests demarrent `named` sans `apt install` ;
  retirer l'unite de l'image demande de les faire installer d'abord ;
- l'archive n'est modelisee que par ses INDEX (`packages/JammyArchive.ts`,
  tire des Packages de jammy, jammy-updates et jammy-security, main et
  universe) : `apt update` ne fait que des `Hit:`, `apt install/upgrade`
  n'imprime aucune ligne de telechargement (« Need to get », « Get: »,
  « Fetched »), et un paquet ne pose que ses unites, ses fichiers de
  configuration connus et ses comptes ; jammy-backports est declare mais
  vide (son index n'a pas ete tire) ;
- `apt install` d'un paquet absent pose la version du CATALOGUE, pas le
  candidat des poches : un paquet installe apres `apt update` peut donc etre
  aussitot `upgradable` ;
- plusieurs versions du catalogue ne sont d'aucune poche jammy, parce que
  l'outil simule est porte d'une autre version : curl 8.5.0 (noble, et
  `curl -V` l'annonce), nginx 1.24.0 (depot nginx.org), iproute2 6.1,
  net-tools 2.10, psmisc 23.7, rsyslog, lldpd, radvd, tcpreplay,
  wireguard-tools, macchanger, tftpd-hpa : `apt list --installed` les montre
  `[installed,local]`. Les aligner demande de reporter chaque outil sur sa
  version jammy ;
- `/var/log/dpkg.log` ne porte ni les declencheurs (`trigproc man-db`,
  `triggers-pending`) ni les lignes `conffile` : apt ne les simule pas ;
- une mise a jour ne change que la version : le comportement de l'outil mis
  a jour reste celui de la version portee (seuls `systemctl --version`,
  `networkctl`, `resolvectl`, `ssh -V` et la banniere de sshd suivent le
  paquet installe).
- l'image serveur fait tourner d'office auditd, fail2ban, freeradius et
  oracle-ohasd, qu'un Ubuntu Server 22.04 n'installe pas ; une cinquantaine
  de tests les utilisent sans `apt install`. Depuis que `apt purge` retire
  vraiment l'unite, les binaires et la configuration d'auditd et de fail2ban,
  un lab peut repartir d'un serveur nu (le livre de securite Linux le fait) ;
- une commande dont le paquet a ete retire repond `bash: /sbin/auditctl: No
  such file or directory`, la ou Ubuntu (paquet command-not-found) repond
  `Command 'auditctl' not found, but can be installed with:` puis `apt
  install auditd` : le gestionnaire `command_not_found_handle` n'est pas
  simule.

### [apt] ce qu'unattended-upgrade laisse encore ouvert
`unattended-upgrade` (unattended-upgrades 2.8ubuntu1, porte du script de jammy) lit
`/etc/apt/apt.conf.d` (grammaire de `configuration.cc`), choisit les versions des
origines autorisees (`Allowed-Origins`, `Origins-Pattern`), respecte
`Package-Blacklist`, `Package-Whitelist-Strict`, `Update-Days`, journalise dans
`/var/log/unattended-upgrades/` et `history.log`, ecrit `kept-back` et l'horodatage
de `/var/lib/apt/periodic`. Restent, mesures en le portant :
- `-d` imprime les lignes INFO de `-v`, pas les lignes DEBUG (« Checking: ... »,
  « adjusting candidate version », « InstCount=... ») : elles reprennent la
  representation python-apt des origines et l'etat du depcache, non modelises ;
- `--dry-run` n'imprime pas sur stderr les invocations de dpkg qu'apt ecrit en mode
  `Debug::pkgDPkgPM` (`/usr/bin/dpkg --status-fd N --no-triggers --unpack ...`) : le
  numero de descripteur et l'ordre des arguments demandent de porter `pkgDPkgPM::Go` ;
- les pas minimaux regroupent un paquet et ses dependances ; le catalogue n'en a pas,
  donc chaque paquet est son propre pas (une strophe d'historique chacun), dans
  l'ordre alphabetique (l'ordre reel suit l'iteration d'un `set` Python, donc le
  hachage du processus) ;
- non evalues parce que la brique manque : `Mail`/`MailReport` (pas de MTA local branche),
  `Remove-Unused-Dependencies` et les noyaux inutilises (pas d'autoremove),
  `apt-mark hold`, `InstallOnShutdown`, `OnlyOnACPower` (powermgmt-base est absent
  de l'image, d'ou la ligne « Checking if system is running on battery is skipped »),
  les verrous `/var/run/unattended-upgrades.lock` et le fichier de progression ;
- l'unite `unattended-upgrades.service` (`unattended-upgrade-shutdown
  --wait-for-signal`, active sur un vrai serveur) n'est pas livree : l'ajouter change
  le compte de `systemctl list-units` que plusieurs tests et le livre Linux citent ;
- `apt-daily-upgrade.timer` declenche son service, mais le service ne lance pas
  `/usr/lib/apt/apt.systemd.daily install` : les mises a jour automatiques ne se font
  qu'a la main (`unattended-upgrade`) ;
- un `Origins-Pattern` avec un critere inconnu, ou une erreur de syntaxe d'apt.conf,
  termine sur la derniere ligne de l'exception, la ou Python imprime la trace complete
  (`Traceback (most recent call last): ...`), dont les numeros de ligne ne se
  deduisent pas du source sans l'executer ; les fichiers ignores d'apt.conf.d ne
  donnent pas la notice `N: Ignoring file ...` ; `apt` et `apt-get` ne lisent pas
  encore apt.conf (seul unattended-upgrade le fait).

### [linux] des limites de ressources lues partout, appliquees par personne
Chaque processus porte ses seize limites : `ulimit`, `prlimit`, `/proc/<pid>/limits`, `pam_limits` et `Limit*=` d'une unite les lisent et les
changent (sonde `probe-resource-limits-belong-to-each-process`). `nofile`, `nproc`, `nice` et `rtprio` decident ; `fsize` arrete la redirection
du shell, `cp`, `dd`, `tee`, `truncate` et `fallocate` (sonde `probe-the-file-size-limit-stops-the-writer`). Les autres limites sont acceptees
et affichees comme sur la vraie machine, sans effet.
`fsize` n'arrete pas encore les programmes qui ecrivent eux-memes un autre fichier (`sort -o`, `split`, `tar`, `gzip`, `curl -o`, `sed -i`...) :
le systeme de fichiers virtuel ne sait pas distinguer leur ecriture de celle d'un demon qu'ils font travailler (`logger` et rsyslogd, `systemctl`
et un service), et il faut d'abord que chaque ecriture nomme son processus. Quand le DERNIER maillon d'un tube est tue, le vrai bash decrit
tout le tube, une ligne par maillon avec son PID ; le simulateur n'ecrit que la ligne du programme tue.
**Pourquoi ce n'est pas ferme** : `cpu` et `rttime` demandent un ordonnanceur qui consomme du temps processeur ; `as`, `data`, `stack`, `memlock`
et `rss` un modele de la memoire demandee par chaque programme ; `core` des images memoire ; `msgqueue` les files POSIX ; `sigpending` des
signaux temps reel en file.
`cat` sous `ulimit -n 3` n'echoue pas non plus au chargement de sa libc (`error while loading shared libraries`).

### [linux] le contenu brut d'un disque
`/dev/sda`, `/dev/sda1`... sont de vrais noeuds bloc (`stat`, `find -type b`, `mountpoint -x`, `tune2fs`, `e2fsck`), mais ils n'ont pas d'octets : `dd if=/dev/sda bs=512 count=1` et
`cat /dev/sda1` repondent `No such file or directory`, et ecrire dessus `No space left on device`. `mkfs*` et `fdisk` en ecriture restent des reponses sans effet pour la meme raison.
**Pourquoi ce n'est pas ferme** : il faut un ecrivain de table de partitions et d'image ext4 (super-bloc, descripteurs, tables d'inodes, extents) derive du systeme de fichiers virtuel, et un
lecteur qui en refasse un systeme de fichiers : un sous-systeme entier.

### [linux] reglages du noyau encore absents ou partiels
Les reglages que le chapitre 22 du livre de securite Linux avait trouves absents
existent desormais avec leur effet (`icmp_echo_ignore_all`,
`icmp_ignore_bogus_error_responses`, `conf.*.log_martians`,
`conf.*.accept_source_route`, `fs.protected_symlinks`, `kernel.randomize_va_space`
avec `/proc/<pid>/maps`). Restent :
- `fs.suid_dumpable` : il decide si un programme setuid laisse un vidage memoire ;
  le simulateur ne sait ni terminer un processus par un signal de faute (`kill
  -SEGV` ne produit ni « Segmentation fault » ni « (core dumped) ») ni ecrire un
  vidage, et Ubuntu passe par apport (`/proc/sys/kernel/core_pattern` en tube).
  La cle n'est pas exposee tant que cette brique manque ;
- `/proc/kallsyms` n'existe pas, si bien que `kernel.kptr_restrict` (deja expose)
  n'a aucun lecteur : il faudrait une table de symboles du noyau, dont aucune
  source n'est disponible ici ;
- un hote Linux qui fait suivre les paquets (`ip_forward=1`) et accepte le routage
  par la source ne suit pas la route enregistree (`ip_options_rcv_srr`, puis
  `ip_forward_options`) : il relaie vers la destination de l'en-tete ;
- un lien refuse par `protected_symlinks` n'ecrit pas l'enregistrement d'audit
  `ANOM_LINK` (`audit_log_path_denied`), meme quand auditd tourne ;
- `kernel.randomize_va_space` refuse une valeur negative a l'ecriture, que le
  noyau accepte (`proc_dointvec`) ;
- la carte memoire de `/proc/<pid>/maps` et de `pmap` repartit la taille virtuelle
  du processus selon une disposition type (programme, tas, bibliotheque C, pile) :
  les bases et leur alea sont ceux du noyau x86_64, les tailles des regions non.

### [oracle] services : ce que le registre unique ne porte pas encore
Le registre `DatabaseServiceRegistry` (instance) est lu par `lsnrctl`,
V$SERVICES, V$ACTIVE_SERVICES, DBA_SERVICES, CDB_SERVICES et la session ;
`service_names` et `DBMS_SERVICE` l'alimentent. Mesure contre Oracle 19.3
(non-CDB) et 23ai Free (CDB), decembre 2026. Restent ouverts :
1. **Service XDB et dispatcher D000.** Le parametre `dispatchers` vaut
   `(PROTOCOL=TCP) (SERVICE=ORCLXDB)` et V$DISPATCHER rend une ligne D000,
   mais il n'y a ni processus `ora_d000`, ni point d'ecoute, ni service
   ORCLXDB (V$ACTIVE_SERVICES, DBA_SERVICES, `lsnrctl`). Le 19c reel liste
   `ORCLCDBXDB` avec un gestionnaire `"D000" established:0 refused:0
   current:0 max:1022 state:ready`, `DISPATCHER <machine: hote, pid: N>` et
   `(ADDRESS=(PROTOCOL=tcp)(HOST=hote)(PORT=port ephemere))`. Il faut un
   processus dispatcher qui ecoute vraiment et la redirection TNS.
2. **Delai de LREG.** Apres `lsnrctl start`, le 19c reel n'a aucun service
   dynamique au bout de 8 s et les retrouve vers 60 s ; juste apres
   `DBMS_SERVICE.STOP_SERVICE`, `lsnrctl status` le montrait encore. Le
   simulateur enregistre et retire a l'instant.
3. **Service GUID de PDB.** `lsnrctl status` de 23ai Free liste un service
   nomme par le GUID de la PDB en hexadecimal minuscule. Non mesure en 19c
   ici, et le service de session d'un client entre par ce nom non plus.
4. **NAME_HASH et CREATION_DATE_HASH** ne sont pas la fonction d'Oracle
   (ce n'est pas un mot du MD5 du nom) : valeur deterministe de remplacement.
5. **DBMS_SERVICE : ce que les attributs ne font pas encore.** GOAL,
   CLB_GOAL, DTP, AQ_HA_NOTIFICATIONS, FAILOVER_* et EDITION sont
   enregistres, valides et rendus par les vues, mais rien ne les applique :
   un client qui entre par un service `failover_type => 'SELECT'` n'a pas
   de TAF (seul le FAILOVER_MODE de tnsnames.ora en donne), EDITION ne
   devient pas l'edition de la session, AQ_HA_NOTIFICATIONS n'emet aucun
   evenement FAN, et GOAL/CLB_GOAL n'ont rien a repartir sur une instance
   unique. La surcharge `parameter_array` n'est pas portee : un appel qui la
   nomme recoit PLS-00306. Un appel depuis la racine sur le service d'une
   PDB n'a pas ete mesure : la recherche est limitee au conteneur de
   l'appelant.
**Pourquoi ce n'est pas ferme** : chaque point demande une brique (processus
dispatcher, horloge LREG, TAF pilote par le service, editions, FAN) ou une
mesure qui n'a pas pu etre faite sur le conteneur non jetable.

### [oracle] SQL*Plus apres une session tuee : ORA-01012 sans sa forme localisee
Mesure sur Oracle 19.3 (non-CDB, decembre 2026), en bequeath comme par le
listener : apres `ALTER SYSTEM KILL SESSION` (doux) ou `NOREPLAY`, le
premier appel de la victime recoit ORA-00028 ou ORA-00045, et le suivant
est rendu comme une erreur d'instruction, avec le processus serveur qui
repond encore :
`select 2 from dual` / `*` / `ERROR at line 1:` / `ORA-01012: not logged on`
/ `Process ID: 7800` / `Session ID: 398 Serial number: 49254`. Le simulateur
ecrit `ERROR:` puis `ORA-01012: not logged on`, sans les deux lignes.
**Pourquoi ce n'est pas ferme** : le client ne connait pas le pid du
processus serveur ; il faut que le serveur garde la connexion de la session
tuee et reponde lui-meme ORA-01012, par Oracle Net comme en bequeath.

### [oracle] arguments nommes acceptes sans effet
Le lieur `bindNamedArguments` refuse desormais un argument nomme inconnu
(PLS-00306, mesure). Pour ne pas refuser un appel reel valide, les listes de
parametres ont ete completees avec les noms de DBA_ARGUMENTS du 19c ; ces
noms-la sont acceptes et ignores : DBMS_SCHEDULER `credential_name`,
`destination_name`, `job_style`, `event_condition`, `queue_spec`,
`number_of_arguments` (CREATE_JOB), `defer`, `commit_semantics` (DROP_JOB,
ENABLE, DISABLE), `event_message` (RUN_JOB), `value2` (SET_ATTRIBUTE) ;
DBMS_RLS.ADD_GROUPED_POLICY `namespace`, `attribute` ; DBMS_STATS.SET_TABLE_STATS
`im_imcu_count`, `im_block_count`, `scanrate`. Aucun lab ne les emploie.
**Pourquoi ce n'est pas ferme** : chacun demande sa brique (jobs distants,
evenements, In-Memory) ; les refuser rendrait faux un appel que le vrai
serveur accepte.

### [oracle] connexion ordinaire a une instance arretee : le bloc ORA-27101 manque
Mesure sur Oracle 19.3 (non-CDB, decembre 2026), `sqlplus -L system/oracle`
contre une instance arretee, bon ou mauvais mot de passe :
`ORA-01034: ORACLE not available`, `ORA-27101: shared memory realm does not
exist`, `Linux-x86_64 Error: 2: No such file or directory`, `Additional
information: 4376`, `Additional information: 1135834575`, `Process ID: 0`,
`Session ID: 0 Serial number: 0`. Le simulateur ne rend que la ligne
ORA-01034 (instance montee ou demarree : ORA-01033 et les deux lignes
Process/Session sont rendus).
**Pourquoi ce n'est pas ferme** : le second nombre est une cle de segment
de memoire partagee derivee de l'instance par une fonction que rien ne
documente ; l'ecrire inventerait une valeur qu'un apprenant comparerait a
la sienne. Il faut une seconde mesure (autre ORACLE_SID, autre
ORACLE_HOME) pour savoir de quoi elle depend.

### [oracle] deux fiches par session
`SessionLimitTracker` (`ActiveSessionInfo`) et `OracleSession` portent
chacun le service, le module, l'action, le programme d'une meme session ;
V$SESSION lit l'un ou l'autre selon la colonne. `bindSessionToService`
ecrit les deux pour que V$SESSION et SYS_CONTEXT disent le meme service.
**Pourquoi ce n'est pas ferme** : fusionner les deux fiches touche tous les
lecteurs du traqueur (V$SESSION, profils, PMON, groupes de consommateurs).

### [oracle] contextes INITIALIZED EXTERNALLY / GLOBALLY sans source
`CREATE CONTEXT ... INITIALIZED EXTERNALLY|GLOBALLY` est enregistre et
DBA_CONTEXT l'affiche, et le paquet de confiance y ecrit comme dans tout
contexte ; mais aucune valeur n'y arrive a la connexion. Oracle les remplit
depuis les attributs OCI_ATTR_APPCTX_* que le client envoie a la connexion
(EXTERNALLY), ou depuis l'annuaire LDAP d'un utilisateur d'entreprise
(GLOBALLY).
**Pourquoi ce n'est pas ferme** : la session Oracle Net du simulateur ne
transporte aucun attribut de contexte applicatif, et il n'y a pas
d'annuaire OID/OUD ; il faut ajouter le premier au message de connexion
(et une option cote client pour le poser) avant de le lire.

### [oracle] ordre des lignes de V$CONTEXT
Sur le 19c, `select * from v$context` rend les espaces de noms dans l'ordre
ou ils ont recu leur premiere valeur, mais leurs attributs dans un ordre de
hachage : MM_CTX recoit ZETA, ALPHA, MID et rend ZETA, MID, ALPHA ; AA_CTX
recoit ZETA, ALPHA et rend ALPHA, ZETA. Le simulateur rend les attributs
dans l'ordre d'insertion.
**Pourquoi ce n'est pas ferme** : la fonction de hachage de la table de
contexte de la session n'est pas documentee ; une seule mesure ne permet
pas de la reconstituer.

### [oracle] SGA : ce que le modele unique ne reproduit pas encore
`memory/SystemGlobalArea.ts` porte une seule repartition, lue par SHOW SGA,
la banniere de STARTUP, V$SGA, V$SGAINFO, les vues de composants, de
redimensionnement et de conseil. Mesure sur un 19.3 (conteneur ora19x) :
(1) la repartition ASMM est ajustee sur deux cibles seulement (512M : pool
partage 192M, cache 300M ; 1536M : 400M, grand pool 16M, Shared IO 80M,
cache 1024M) ; (2) le spfile ecrit bien `<SID>.__shared_pool_size`,
`__db_cache_size`... apres chaque repartition, mais le demarrage ne les
relit pas : la repartition d'un vrai redemarrage depend de l'historique, le
simulateur repart toujours de la meme ; (3) au demarrage le
vrai 19c donne 176M/316M a 512M puis l'ASMM fait grandir le pool partage a
192M ; le simulateur montre l'etat stable d'emblee ; (4) `Fixed Size` est une
constante (8898616), le vrai varie de quelques kilo-octets avec
`sga_max_size` ; (5) V$SGASTAT n'a que sept allocations nommees du pool
partage sur les 1413 lignes du vrai ; (6) la croissance d'un `sga_target`
est rendue GROW DEFERRED, seul le retrecissement a ete mesure DEFERRED ;
(7) `inmemory_size`, `memoptimize_pool_size`, `data_transfer_cache_size` et
`memory_target` sont acceptes par ALTER SYSTEM sans rien allouer (AMM et
In-Memory ne sont pas modelises, V$MEMORY_TARGET_ADVICE n'a de lignes que
si `memory_target` est pose, forme non mesuree) ; (8) les colonnes ESTD_*
des conseillers sont estimees (facteur de lecture tire des blocs en cache,
cache de bibliotheque tire du nombre de curseurs a 42 Mo pour 2113 objets,
ESTD_BUFFER_CACHE_SIZE et ESTD_SHARED_POOL_SIZE de V$SGA_TARGET_ADVICE lus
sur les tailles courantes, la ou le vrai propose 1248/256 a 1536M) ; la
forme de V$SHARED_POOL_ADVICE a un granule de 4M, et celle des conseillers
du pool Java et du pool Streams, sont extrapolees de la mesure a 16M ; les
tampons par granule de 4M des tailles de bloc autres que 8K sont mis a
l'echelle des mesures a 16M.
**Pourquoi ce n'est pas ferme** : (1) a (4) demandent d'autres redemarrages
mesures (cibles 768M, 1G, 2G, 4G) et le modele des parametres `__` ; (7)
demande AMM et la zone In-Memory, deux sous-systemes absents.

### [oracle] spfile : ce que le magasin unique ne fait pas encore
`ServerParameterFile.ts` porte le spfile : ALTER SYSTEM SET/RESET, CREATE
PFILE/SPFILE, STARTUP, V$SPPARAMETER, SHOW SPPARAMETER et le fichier
`dbs/spfile<SID>.ora` lisent et ecrivent le meme. Mesure sur un 19.3
(conteneur ora19x, sorties sp-a, sp-b, sp-c du carnet de la session), il
reste : (1) `alter system set open_cursors=400 deferred scope=spfile` est
accepte par le vrai, le simulateur refuse DEFERRED (`ORA-00900`) ; (2) les
clauses `SID='x'` et `CONTAINER=` ne sont pas analysees, toute ecriture va
sous `*.` ; (3) une valeur identifiant non citee est mise en majuscules par
le vrai (`audit_trail=db` s'ecrit `*.audit_trail='DB'`), le simulateur la
garde telle que tapee ; (4) le spfile simule est du texte : `create pfile
from spfile='<pfile texte>'` lit le fichier la ou le vrai repond `ORA-01565`
+ `ORA-27046` ; (5) un spfile absent au demarrage ne fait ni repli sur
`init<SID>.ora` ni `ORA-01078` / `LRM-00109` : le magasin en memoire est
garde.
**Pourquoi ce n'est pas ferme** : (1) et (2) demandent la grammaire et la
semantique propres (DEFERRED ne touche que les sessions futures, SID= une
entree par instance) ; (4) et (5) demandent un format binaire du spfile et la
sequence de recherche du demarrage (spfile<SID>, spfile, init<SID>), mesures
a refaire sur ora19x avec des fichiers deplaces.

### [oracle] un outil client sur un poste provisionne une base locale
`tnsping` et `sqlplus user/pw@hote:port/service`, tapes sur un LinuxPC
(terminal comme `executeCommand`), passent par `getOracleDatabase(id)` du
POSTE : l'arborescence `/u01/app/oracle/...` y est creee et une instance
locale est construite, alors qu'un client Instant Client n'a ni l'une ni
l'autre. `handleTnsping` n'en a besoin que pour reconnaitre le SID local,
et `createSQLPlusSession` que lorsque l'identifiant ne designe pas une
base distante.
**Mesure** : `tnsping 10.0.0.2:1521/ORCL` sur un LinuxPC, puis `ls /u01`
sur ce PC : `app`.
**Pourquoi ce n'est pas ferme** : le correctif qui a relie `executeCommand`
au meme chemin que le terminal ne change pas ce chemin ; le rendre
paresseux touche `createSQLPlusSession`, `handleTnsping` et leurs lecteurs
du SID local.

### [sqlplus] une colonne NUMBER n'a pas la largeur `numwidth`, et FEEDBACK s'affiche des 1 ligne
`SELECT 1 FROM DUAL` rend `1` / `-` / `1` puis « 1 row selected. ». Un
vrai SQL*Plus cadre une colonne NUMBER a droite sur `NUMWIDTH` (10 par
defaut : `         1` sur `----------`), et n'ecrit la ligne de retour
qu'a partir de `SET FEEDBACK` lignes (6 par defaut).
**Mesure** : `echo "SELECT 1 FROM DUAL;" | sqlplus -S system/oracle@10.0.0.2:1521/ORCL`
depuis un LinuxPC.
**Pourquoi ce n'est pas ferme** : releve en passant ; le rendu des
colonnes est partage par tout le moteur SQL*Plus et merite sa propre
mesure.

### [sqlplus-logon-banner-rest]

The interactive logon banner follows the 19c captures (probe-sqlplus-login-banner-measured-on-the-19c-reference). What the same captures, or a reading of the code, show is still not aligned:

1. **An idle instance answers ORA-01034 alone.** Measured on the Oracle Free reference (SQL*Plus 23.26.4.0.0): a non-SYSDBA logon or a statement on a stopped instance prints `ORA-01034`, then `ORA-27101: shared memory realm does not exist`, `Linux-x86_64 Error: 2: No such file or directory`, two `Additional information:` lines, `Process ID: 0` and `Session ID: 0 Serial number: 0` (a SELECT adds the `*` marker and `ERROR at line 1:`); the simulator prints the ORA-01034 line alone. The two `Additional information` values are not reproducible from anything the simulator models, and no 19c capture gives their 19c wording. A remote `sqlplus sys/pw@host/service as sysdba` to a stopped instance gets ORA-01034 from the server handler; the real answer depends on how the service is registered with the listener (static: idle instance; dynamic: ORA-12514), not measured. A session that stayed connected across `SHUTDOWN IMMEDIATE`, or across a `STARTUP` refused with `ORA-19905`, still runs statements: `SELECT status FROM v$instance` answers a `SHUTDOWN` row where the reference answers `ORA-01034` (measured on Oracle Free 23.26 while writing chapter 4 of the RMAN tutorial).
2. **`sqlplus /` and `CONNECT /` without AS SYSDBA do not authenticate an OPS$ account.** `createSQLPlusSession` reads `/` as an empty user name and logs nobody on (now silently, formerly `Not connected.`); `CONNECT /` answers `SP2-0306: Invalid option.`. `OracleDatabase.connect` already checks an EXTERNAL account against `OPS$<os user>`; nothing reaches it from SQL*Plus.
3. **After a password change forced by ORA-28001 at logon**, the simulator prints `Password changed`, a blank line and `Connected.`; the 19c greeting there (`Connected to:` block, and whether a last logon time is printed) is not captured.
4. **The other utilities' banners carry no time of day.** `lsnrctl`, `tnsping`, `exp`, `imp` and `sqlldr` print their header date through `hostBannerDate` (`Dy Mon DD YYYY`); the real 19c headers carry the time (`lsnrctl`/`tnsping` in the form `10-DEC-2026 11:50:29`, the others like SQL*Plus). No 19c capture of these headers was taken, so they are left as they are.
5. **LAST_LOGIN is shown in the database host's time zone.** The value is stored to the second, as USER$.SPARE6 is; its rendering uses the host offset, which matches the capture (+00:00 in a UTC container). Whether 19c converts it to the session time zone when the session's zone differs is not measured.
6. **A statement given on the command line runs.** `sqlplus -s user/pw@id "SELECT 1 FROM DUAL"` executes the statement (`SQL_ARGUMENT` in `terminal/commands/database.ts`, relied on by three test files). Measured on SQL*Plus 23.26.4.0.0: any argument after the logon that is not a `@script` makes the real client print its whole usage text (`Usage 1: sqlplus -H | -V`, `Usage 2: sqlplus [ [<option>] [{logon | /nolog}] [<start>] ]`, the option list…) and exit 0 without connecting. The 19c usage text, whose option list differs from 23.26 (`-NOLOGINTIME`, `-P` …), was not captured, so the argument is still run.
7. **A hidden read from a pipe with a connect identifier.** Measured on SQL*Plus 23.26.4.0.0 without a tty: once a line has been read, `CONNECT system@host/service` and a user name `system@host/service` typed at `Enter user-name: ` print no `Enter password: ` and answer ORA-01017, where `CONNECT system` and a user name without `@` print `Enter password: ` and a newline and answer ORA-01005. The simulator prints the prompt and its newline in both cases (the empty value is the same). Not explained by anything measured, so not reproduced.
8. **`sqlplus user/pw` without a connect identifier on a host that has no database answers a text of its own.** `LinuxCommandExecutor` (case `sqlplus`) and `WindowsPC.runOracleClient` print, when the client hook declines (no `@`), a fixed `SQL*Plus: Release 19.0.0.0.0 - Production`, `ERROR:` / `ORA-12162` and SP2-0157 at once, with literal error texts outside the catalogue. The real client prints its banner with a date, `ORA-12162`, then re-reads a user name (`Enter user-name: `) from the terminal or the pipe like any refused logon. Closing it means routing that branch through `SqlPlusSubShell.runBatch` with a session that has no local instance to reach; not done in the batch change.

### [sqlplus-os-identity] two writings of the identity a SQL*Plus process inherits

`SqlPlusSubShell.captureOsContext` (interactive `sqlplus`: `whoami`, `id -Gn`, `hostname` run through the shell) and `LinuxCommandExecutor.oracleCaller` (batch `sqlplus`, `rman`, `dgmgrl`: read from the user manager) both build the `OsSecurityContext` that decides `/ AS SYSDBA`. They do not agree: `oracleCaller` admits uid 0 as OSDBA when `superuserAdmittedAsOsdba()` is set, `captureOsContext` only reads the groups (which `provisionOracleOsIdentity` fills with `dba` for root under the same switch, once `initOracleFilesystem` has run). Seen while routing batch `sqlplus` through the interactive engine (the batch keeps `oracleCaller`, because the batch runs inside the executor and cannot call back into the shell). Not closed in that change: making the interactive path read the user manager changes which tests' root sessions authenticate, and deserves its own measurement.

### [fortigate] l'assistant de session FTP ne reecrit pas le flux sous NAT
L'assistant `ftp` (lecture de `227`/`229` ET, desormais, de `PORT`/`EPRT` sur
une session vers le port 21, connexion de donnees admise dans le sens
correspondant et rattachee a la session de controle ;
`probe-fortigate-ftp-mode-actif.test.ts`) couvre le mode passif et le mode
actif sous une politique routee (pas de traduction du cote qui annonce
l'adresse). `config system session-helper` est deja une table CLI
(`SYSTEM_SESSION_HELPER`, probee par `fortigate-session-helper-table.test.ts`).
Il ne couvre pas encore, et ne peut pas sans reecrire les octets du flux
(ajuster les numeros de sequence TCP a une longueur de commande qui change) :
- une session de controle traduite en SOURCE (SNAT) : le client annonce par
  `PORT`/`EPRT` son adresse privee, que le serveur ne peut pas atteindre —
  l'assistant le detecte (`activeDataFlow` refuse si `translatedSource !==
  originalSource`) et n'admet rien plutot que d'admettre sur une mauvaise
  attente ; mesure par le cas « boundary » de la sonde ;
- une session de controle traduite en DESTINATION (VIP) : l'adresse privee
  annoncee par `227` devrait etre reecrite et le port de donnees traduit ;
  meme garde cote passif (`passiveDataFlow`), meme limite.
**Mesure** : batterie 1, test 28 (PASV sous politique `service "FTP"`), vert ;
batterie 2, test 547 (`curl --no-pasv`) non couvert.

### [ping] les mots de `ping.exe` pour le code 13 restent non attestés
Depuis le lot « le code ICMP decide de ce que ping ecrit », la moitie
Windows lit le code et distingue le RESEAU (code 0) de l'HOTE (code 1)
et la fragmentation (code 4). Il reste **un** code non rendu : le 13
(communication administrativement interdite), celui qu'un routeur emet
sous liste de controle. Il est rendu comme le code 1 — `Reply from
<ip>: Destination host unreachable.` — donc un refus par ACL et un hote
qui n'a pas repondu se ressemblent encore sur une machine Windows,
alors que Linux les separe (`Packet filtered` contre `Destination Host
Unreachable`).

**Ce qui bloque, et c'est une question de REFERENCE, pas de code.** La
recherche a etabli beaucoup, et pas cela. Sont ATTESTES : la forme
`Reply from <ip>: <message>` ; `Destination host unreachable.` ;
`Destination port unreachable.` et `Destination protocol unreachable.`
(transcriptions reelles retrouvees, meme si ce simulateur ne livre
jamais ces deux codes a un `ping`) ; `Packet needs to be fragmented but
DF set.` ; et la liste complete des `IP_STATUS` lue dans l'`ipexport.h`
du vrai SDK Windows — ou l'on decouvre que `IP_DEST_PROHIBITED` et
`IP_DEST_PROT_UNREACHABLE` sont **le meme nombre**, 11004. N'est PAS
atteste : ce que `ping.exe` imprime pour le code 13. Deux resumes de
recherche citant des fils Cisco disent « Destination net unreachable »,
sans transcription primaire ; `community.cisco.com`, `cisco.com` et
`sources.debian.org` sont bloques par le mandataire de sortie ; ReactOS
est une reimplementation dont la table ne contient meme pas ce cas et
qui ecrit « network » la ou Windows ecrit « net ». Ecrire la ligne de
memoire produirait le genre de sortie plausible-et-fausse que ce depot
passe son temps a refermer.

**Report.** A fermer le jour ou une capture reelle de `ping.exe` sous
ACL est disponible ; tout le reste est en place, il ne manque que le
libelle — une ligne dans `winUnreachText`.

---

### [netadapter] `Set-NetAdapter -VlanID` est REFUSE faute d'etiquetage sur une carte physique
Depuis le lot « une carte reseau est son PORT », `Set-NetAdapter` existe
et `-MacAddress` pose vraiment l'adresse par `Port.setMAC`, c'est-a-dire
le mecanisme que `ip link set … address` emprunte deja. `-VlanID`, lui,
est **refuse en nommant la brique qui manque** plutot que range sans
etre lu.

**Ce qui manque, mesure.** L'etiquetage 802.1Q existe sur cette machine,
mais seulement pour une SOUS-INTERFACE : `EndHost.sendFrame` etiquette
quand le port emetteur est enregistre dans `vlanSubInterfaces`, ce que
`Add-NetLbfoTeamNic` fait pour une interface d'agregation. Ce que
`Set-NetAdapter -VlanID` demande est autre chose : que la carte PHYSIQUE
elle-meme etiquette tout ce qu'elle emet, sans sous-interface. L'ecrire
en enregistrant le port comme sa propre sous-interface fonctionnerait
par accident — `sendFrame` appellerait `Equipment.sendFrame` sur le meme
port — mais compterait la trame deux fois dans la prise de capture, et
serait exactement la fausse reutilisation que ce depot refuse.

**Report.** A fermer avec un vrai etiquetage de port (un `Port.vlanTag`
lu a l'emission et a la reception), qui servirait aussi le pendant
Linux `ip link set eth0 type vlan …` sur une carte sans sous-interface.

---

### [netadapter] `Get-NetAdapter -IncludeHidden` ne rend rien de plus
Le filtre est REEL — `NetAdapterEntry.hidden` est lu par
`selectNetAdapters` — et aucune carte n'est cachee aujourd'hui, donc il
ne change rien de visible. C'est la meme limite que le PRD de la
boucle avait deja ecrite : `Loopback Pseudo-Interface 1` n'est pas un
`Port` de `WindowsPC`, donc l'ajouter ici serait une quatrieme copie
ecrite en dur d'une interface qui n'existe pas, exactement le defaut que
ce PRD venait de refermer. Le moteur historique, supprime, en fabriquait
justement une.

**Report.** A fermer le jour ou `WindowsPC` cree une vraie interface de
bouclage comme `LinuxMachine.createLoopbackPort()` le fait ; elle sera
alors `hidden` et le filtre la rendra sans une ligne de plus.

### [bash] ce que l'enfant de shell de `^T` (nano) laisse apres le re-mesurage
Re-mesure contre bash 5.2 et coreutils 9.4 : `printf abc | cat`, `tr a-z A-Z` et `sort -r` sur des lignes vides finales
sortent comme le vrai (le modele « la sortie perd son seul retour a la ligne final » est coherent partout) ; `od` existe
(`OdCommand.ts`) ; `{ cmd; } < f`, `( cmd ) < f`, `if ... fi < f`, une fonction et une boucle redirigees lisent bien le
fichier ; `$HOME` suit l'utilisateur courant. Reste, de l'entree d'origine :
- `ls` d'un enfant tient en une seule rangee de colonnes ; le vrai (sortie sur un tube) rend un nom par ligne — corrige
  pour l'enfant seulement (`ctx().isPiped`), pas pour un `ls` redirige vers un fichier.
- Un enfant sans terminal prefixe `command not found` par `bash: line 1: ` (`childShellRunning`) ; la ligne vaut toujours 1
  et les autres erreurs du shell (syntaxe, redirection) n'ont pas le prefixe.
**Report** : le modele « la sortie d'une commande est un texte sans terminateur » est partage par tout le simulateur ; le
remplacer par un flux d'octets avec un terminateur explicite est un lot en soi, et le corpus `exec` evite ces cas
(`EXEC_FILTERS`).

### [bash] `bind` et `suspend` : la commande repond, l'effet manque
Mesure contre bash 5.2.21 pour l'interpretation des options et les messages. `bind` dans un shell interactif est accepte (un `.bashrc` importe
en contient) mais aucune liaison de touches n'est appliquee ni listee (`bind -p`, `bind -l`, `bind '"\C-x": …'` ne disent rien) : la ligne de saisie du
terminal est celle de la page, pas une readline avec sa table de fonctions. `suspend` dans un shell non connecte qui a le controle des jobs devrait
rendre la main au shell parent avec `[1]+  Stopped`. **Non ferme** : il faut, pour le premier, une table des fonctions de readline que l'editeur de
ligne du terminal lirait (la liste fait 200 noms et chacun a son effet) ; pour le second, un shell fils qui survive arrete (`bash` tape seul n'ouvre
pas encore un shell imbrique).

### [bash] `coproc` n'existe pas
Mesure contre bash 5.2.21 : `coproc C { echo hi; }; read -u ${C[0]} x` rend `hi` sur le vrai, et une erreur de syntaxe (code 2) sur
le simulateur, ou `coproc` n'est qu'un mot reserve pour `type`/`compgen -k`. **Non ferme** : il faut deux tubes ouverts dans
`${C[@]}` entre deux processus qui avancent ensemble, et l'interpreteur execute un job d'arriere-plan d'une traite.

### [vim] Motifs : quelques manquements mesures apres le traducteur `VimRegex`
Mesure avec les labos `vim-pattern-oracle.test.ts` (7661 cas enregistres
sur un vrai vim 9.1) et `vim-pattern-commands-oracle.test.ts` (496) :
- **Retour arriere JavaScript** : les motifs dont la hauteur d'etoile est au moins 2 (quantificateur non borne imbrique dans un autre) passent par
  `VimLinearRegex.ts`, un simulateur de Thompson qui garde les atomes natifs de `RegExp` (classes, assertions, lookaround) et ne simule que
  l'enchainement ; le motif rnd22-202 (128 s avant) repond en 74 ms sans occurrence comme vim (`probe-vim-motifs-sans-retour-arriere`) et les trois
  corpus de motifs passent. Limite mesuree : force sur TOUS les motifs, le simulateur se trompe sur 3 cas des corpus (rnd1-529, rnd21-91,
  rnd5-368 : `\zs`/`\ze` combines a `\@!` et a un quantificateur borne) ; il n'est donc applique qu'au cas qui gelait. Les motifs a reference
  arriere restent sur `RegExp`, et un motif de hauteur 1 aussi (un `\(a*\)*` tres ambigu a hauteur 2 passe, lui, par le simulateur).
- Re-mesure sur vim 9.1 (21 motifs rejoues) : `\%V` en bloc, en caracteres et en lignes, `\@N<=` borne ou non et `[[=e=]]`
  (`e`, `E`, `é`, `[^...]`, `ignorecase`) sortent comme le vrai ; ces trois lignes de l'ancien constat etaient perimees.
  Les **caracteres combinants** existent (`probe-vim-caracteres-combinants`, 360 couples texte/motif rejoues sur vim 9.1) : un caractere est une
  base suivie de ses marques, `.` et les classes les prennent d'un bloc, une correspondance ne commence ni ne finit dans un tel bloc, un motif qui
  porte une marque prend toutes celles du texte, `\Z` les ignore. `[[=e=]]`, `\%d`, `\%u`, `\%x` et `\n` / `\_.` sont rejoues aussi (`probe-vim-caracteres-combinants`, 561 couples). Reste : un saut de ligne SUIVI d'une marque seule (vim refuse `\n` devant elle mais accepte `\_s`). `^`, `$`, `\_^` et `\_$` ne voient que le debut et la fin d'une chaine de `substitute()`/`match()` qui contient un saut de ligne (26 couples rejoues).

### [vim] Expressions `\=` : ce que `VimExpression` ne fait pas
Mesure avec `vim-substitute-oracle.test.ts` (3860 cas dont 1004 d'expressions) :
- **Fonctions absentes** : tout nom hors de la table repond `E117: Unknown
  function` meme quand vim le connait. Restent absentes (hors blobs) : `foreach` (inconnue de ce vim aussi). Existent, mesurees
  contre vim 9.1 (`probe-vim-fonctions-*`) : `glob`, `globpath`, `expand` (`$VAR`, `~`, jokers, `%`, `<cword>`, `<cWORD>` ; `<abuf>`, `<amatch>`, restent absents ; `#` existe (`probe-vim-fichier-alterne`, `:w nom`, `:r nom`) ; `<cfile>` et `mode()` existent (`probe-vim-cfile-et-mode`)), `resolve`, `mkdir` (`p` ; les drapeaux `D` et `R` de vim 9.1 ne sont pas
  portes), `writefile` (`b`, `a` ; `s`, `S`, `D`, `r` ne sont pas portes), `rename`, `delete`, `tempname`, `bufname` (tampon courant
  seulement), `wordcount`, `reltime`, `reltimestr`, `reltimefloat`, `strptime`, `fnamemodify` (`:h :t :r :e :p :. :~ :s :gs :S`) et
  toutes les fonctions de texte, de fichier et d'environnement des lots precedents.
- **Variables** : `:let` et `:unlet` existent pour les noms nus, `g:`, `b:`, `w:`, `t:`, les elements `l[i]` / `d.k` / `d['k']`,
  les tranches `l[a:b]` (affectation et suppression), `$ENV` (l'environnement de vim, que voient `getenv`, `environ`,
  `exists('$X')` et le shell de `system()`), les operateurs composes et la destructuration (`probe-vim-unlet-tranches-et-environnement`,
  `probe-vim-ordre-des-dictionnaires-suppressions`). Le script existe (`VimScript.ts`, `probe-vim-fonctions-utilisateur`, 70 scripts rejoues sur vim 9.1) : `:function[!]` (parametres, `...`, `abort`, `range`, `dict`, `d.name`, imbrication), `:delfunction`, `:call`, `:echo`/`:echon`/`:echomsg`, `:return`, `:if`/`:elseif`/`:else`, `:for` (listes, chaines, destructuration), `:while`, `:break`/`:continue`, `:execute`, `:let`/`:unlet`, `:source {fichier|%}` et `:@r`, les portees `l:`/`a:`/`s:`/`g:` et leurs dictionnaires, `self`, la fermeture d'une lambda sur les variables locales de la fonction et l'arret ou la poursuite apres une erreur (`abort`). `:try`/`:catch`/`:finally`/`:throw` (`v:exception`), `:echoerr` et `:const` (verrou profond) existent ; 106 scripts. `<sfile>` et `v:throwpoint` existent (numeros de ligne du script et des fonctions, chaine d'appel `chemin[ligne]..function F[ligne]..G`). Restent absents : un E741 de `add()` apres `:lockvar` que vim 9.1 ne laisse pas attraper par `:catch` (non reproduit), `:final` (vim9script seul), `:function /motif/`, `<SID>`/`<SNR>` (le numero de script du listage est fige a `1`), `:autocmd`, les fonctions `def` de vim9script et la capture d'une lambda sur les parametres d'une fonction par `function('f', [..], dict)`.
- **`CTRL-R =` et le registre `"=`** passent par l'evaluateur (`probe-vim-registre-expression`, 47 cas rejoues sur vim 9.1) :
  invite `=` en insertion et en normal, expression vide = la derniere, erreur sans effet sur le tampon, `CTRL-R {registre}` en
  insertion, `getreg`, `getregtype`, `setreg` (sans registre bloc), `let @=`. Restent : l'historique et l'edition de l'invite `=`
  (fleches, `CTRL-R CTRL-W`, completion), `CTRL-R CTRL-O` / `CTRL-P` (traites comme `CTRL-R`), les registres bloc (`CTRL-V`,
  refuses par `setreg`) et le comportement de `Esc` sous `:normal` (vim evalue, le moteur annule comme un vim interactif).
- **Options** : `VimOptionDefaults.ts` porte la valeur de depart des options
  que le moteur ne modelise pas, enregistree par
  `scripts/oracle/record_vim_option_defaults.py` sous `vim -u NONE -N` ; les
  options qui dependent de la machine (`columns`, `shell`, `runtimepath`,
  `viminfo`...) en sont exclues et repondent E113.

### [nano] le repeint incremental de nano 7.2 : des rangees que le tampon ne justifie pas
Mesure avec `nano-attributes-oracle.test.ts` (UNPORTED_CASES : atr3-21,
atr3-47, atr3-101, bar2-2, bar2-41), 5 cas sur 690 enregistres sur nano 7.2
dans tmux :
- **Ligne magique** : un caractere tape sur la derniere ligne (que `PageDown`
  atteint) cree une nouvelle ligne magique en dessous ; nano ne repeint que la
  rangee courante, la rangee de la nouvelle ligne magique reste vide, SANS le
  guide `-J` ni la barre `-q` que la machine y dessine. La machine repeint
  tout l'ecran a chaque touche (`NanoScreen` est sans etat) et ne peut donc pas
  dire quelle rangee nano a oublie de rafraichir.
- **`-S -l` sur une ligne de cinq tranches** : apres `M-\ PageDown C-d BSpace`
  le binaire laisse la rangee de la derniere tranche vide et le curseur colonne 0
  de la rangee suivante.
**Report** : reproduire ces cas demande de porter le suivi des rangees
sales de `edit_refresh` / `update_line` (nano 8.x `winio.c`) et de garder
l'ecran precedent dans le moteur ; le rendu actuel est le repeint complet que
nano ferait apres un `^L`.

### [nano] fichiers nanorc : commandes acceptees mais pas encore evaluees
`parse_rcfile` de nano 7.2 est porte pour `set` / `unset` (toutes les options de
`rcopts`), les emplacements (`/etc/nanorc`, `~/.nanorc`, `$XDG_CONFIG_HOME/nano/nanorc`,
`~/.config/nano/nanorc`, `-f`, `-I`), les textes d'erreur et la fusion avec la ligne
de commande (`nano-rc-oracle.test.ts`, `probe-nano-rc.test.ts`). La vraie machine
ACCEPTE les lignes suivantes ; le moteur les lit sans erreur et sans effet, ce qui
est l'etat intermediaire d'une campagne en cours et non un livrable :
- `bind`, `unbind` (raccourcis reconfigures) : lues sans effet (elles ferment bien une
  syntaxe ouverte, comme dans nano), les touches ne sont jamais reliees. Raccourcis :
  28d. Les douze `*color` d'interface (`nano-colors-oracle.test.ts`), la coloration
  syntaxique (`syntax`, `header`, `color`, `icolor`, `extendsyntax`, `include`, `comment`,
  `tabgives`, `-Y`, `M-Y` ; `nano-syntax-oracle.test.ts`, `probe-nano-syntax.test.ts`),
  `linter` et `formatter` (`^T ^Y`, `^T ^O`, `M-B`, `M-F` ; `probe-nano-lint.test.ts`)
  et `speller` (`-s`, `^T ^S` ; `probe-nano-spell.test.ts`) sont evaluees.
- `matchbrackets`, `whitespace` : valides et rangees dans `NanoSettings`, jamais lues
  parce que `M-]` (crochet correspondant) et `M-P` (blancs visibles) n'existent pas
  encore dans le moteur (28e) ; `magic` reste un mot-cle inconnu, comme dans le nano
  d'Ubuntu (sans libmagic) ; `multibuffer` (`-F`) et `rawsequences` (`-K`).
- `allow_insecure_backup` : n'a d'effet que si l'`unlink` de la sauvegarde existante
  echoue ; la procedure `make_backup_of` (unlink, creation exclusive, repli dans
  `$HOME` avec « Cannot make regular backup », « Trying again in your home directory »)
  n'est pas portee : le moteur ecrase la sauvegarde.

### [nano] linter : un message pour un fichier non ouvert, reponse « oui »
`do_linter` de nano 7.2 demande « This message is for unopened file F, open it in a new
buffer? » quand le linter parle d'un autre fichier existant. La reponse « non » et ^C sont
portees (`probe-nano-lint.test.ts`) ; « oui » ouvre un nouveau tampon, ce que le moteur ne sait
pas faire (tampons multiples, `-F`, `M-<` `M->`) : il agit alors comme « non ». Meme brique que
`^R` en mode vue (entree suivante).

### [nano] correcteur orthographique INTERNE (`^T ^S` sans `speller`)
Lu dans `do_int_speller` de nano 7.2 (text.c) : sans `speller`, nano lance `hunspell -l` (a defaut
`spell`) dont la sortie passe par `sort` puis `uniq`, lit la liste des mots inconnus et propose
chacun dans `fix_spello` (invite « Edit a replacement », « Replace with », remplacement de toutes
les occurrences, retour au mot suivant). Le moteur repond « Error invoking "spell" » (comme un
Ubuntu nu, le texte est le bon) parce que la machine simulee n'a ni `hunspell` ni `spell` ni
dictionnaire. Il manque deux briques : une commande `hunspell` / `spell` avec un dictionnaire (rien
dans le depot ne porte de liste de mots) et le dialogue `fix_spello`. Le correcteur ALTERNATIF
(`-s PROGRAMME`, `set speller`) est complet.

### [nano] tampons multiples : `-F`, plusieurs fichiers, `M-<` `M->`, `M-F`, `^R` en mode vue
Le moteur n'a qu'un tampon. Ce qui en depend, mesure sur nano 7.2 :
- `^R` sous `-v` ouvre un NOUVEAU tampon : invite « File to read into new buffer [from ./]: »
  (menu `^T Browse`, `M-N No Conversion`) au lieu de « Key is invalid in view mode » ; le moteur
  refuse la touche (`nano-colors-oracle.test.ts`, UNPORTED_CASES col1-67, col1-117, col1-138,
  col1-151, col1-153, col1-169, col2-6, col2-48, col2-58, col3-137, col3-170, col3-190 ; 7 cas
  de `nano-layout-oracle.test.ts`) ;
- `nano a b` : titre `[1/N]`, `M-<` / `M->` pour passer d'un tampon a l'autre, fermeture
  (« Close »), message `[ x -- N lines ]` ; `-F` (`multibuffer`) fait de `^R` une lecture dans
  un nouveau tampon, `M-F` aussi (menu Execute) ; `nano -` lit l'entree standard (« Reading data
  from keyboard ») ;
- le « oui » du linter pour un fichier non ouvert (entree suivante), et les clics de souris qui
  peuvent ouvrir un tampon (`nano-mouse-oracle.test.ts`) ;
- l'aide de l'invite « File to read into new buffer ».
Pas de liste de tampons ni de pile de tampons dans `NanoEngine` : `linesArr`, la marque, l'annulation,
les verrous et la position memorisee sont ceux d'un seul fichier. **Report** : sortir l'etat d'un
fichier dans un objet tampon (`openfile` de nano) que le moteur parcourt en cercle.

### [fortigate] couverture de la reference CLI (FortiOS 7.4.12, `official_docs/forti-cli-ref-7412.txt`)
Mesure (chemins `config ...` du sommaire de la reference confrontes a `FortiConfigTree.spec`) : 93 tables sur 1034 documentees existaient ; `firewall vipgrp`, `system arp-table` et `system proxy-arp` s'y ajoutent (`probe-fortigate-vipgrp`, `probe-fortigate-arp-table-et-proxy-arp`). Les plus grands
absents : `system` (135), `firewall` (69), `wireless-controller` (49), `switch-controller` (47), `log` (42), `vpn` (19), `router` (18), `user` (16), `webfilter`
(10), `web-proxy` (9), `dlp` (8), `emailfilter` (8). Regle 6 : une table n'entre que si le moteur honore ses criteres. Candidats dont un consommateur existe deja (le moteur `bgp/` porte desormais les crochets `inboundAllows`/`outboundAllows` par voisin, alimentes par `prefix-list-in`/`prefix-list-out` ; `router route-map` existe desormais avec match-ip-address / set-local-preference / set-metric / set-weight ; restent ses autres criteres ; `router aspath-list` existe aussi) :
`router community-list` / `community-list` / `key-chain` (le BGP FortiGate ne porte aujourd'hui que `as`, `router-id`, `remote-as`, `weight` ; le
moteur `bgp/` et `router/policy/RoutePolicy` sont a brancher), `shaping-policy` / `shaping-profile`, `ippool6`, `vip6`, `vpn ipsec concentrator`,
`user peer`. Chaque table demande de lire sa section dans la reference, de brancher l'evaluateur, et un probe.
`execute api-user generate-key <name>` existe (syntaxe de la reference 7.4.12 p.3733 ; 7.6.7 p.3882 y ajoute `<expiry>` reserve a l'utilisateur « Fortinet Support Tool »,
non porte) ; le LIBELLE de sortie « New API key: <cle> » n'est pas dans la reference (community.fortinet.com et docs.fortinet.com sont injoignables d'ici) : a
verifier des qu'une capture existe.

### [fortigate] SSL-VPN en mode tunnel et vues d'exploitation sans sortie attestee
Mesure (lab `labs/entreprise-meridian`, commandes d'un exploitant tapees sur le concentrateur) :
- `config vpn ssl web portal` / `set tunnel-mode enable` est refuse (« FortiClient ») ; `config vpn ssl settings` n'a ni `tunnel-ip-pools` ni `default-portal`. Un teletravailleur ne peut donc pas joindre le siege. La brique manquante est un client (`openfortivpn`/FortiClient sur LinuxPC et WindowsPC) plus un plan de donnees IP-sur-TLS (interface virtuelle `ssl.root`, pool d'adresses, politique `srcintf "ssl.root"`) ; le portail web, lui, repond pour de bon. Rien ne l'ecrit dans la reference : le protocole (`/remote/logincheck`, `/remote/fortisslvpn_xml`, `/remote/sslvpn-tunnel`) se decrit de memoire, pas par la documentation.
- Vues documentees dont la reference ne donne AUCUN exemple de sortie (libelle et colonnes non attestables sans capture, regle 8) et qui repondent « Unknown action 0 » : `diagnose firewall iprope lookup`, `diagnose firewall dnat list`, `diagnose firewall ippool list`, `diagnose vpn ike status`, `diagnose vpn ike stats`, `diagnose vpn tunnel stat`, `diagnose vpn tunnel dumpsa`, `diagnose sys vd list`, `diagnose sys last-reboot`, `diagnose sys logdisk status`, `diagnose ip rtcache list`, `diagnose sys mpstat`. Les moteurs sous-jacents existent (politiques, VIP, SA IPsec, journal) ; seule la mise en forme manque.
- `execute ssh` reste refuse (« console ») : une connexion interactive ne tient pas dans un `executeCommand` synchrone. `execute telnet <dest> [port]` (sonde TCP reelle) et `execute backup config flash [commentaire]` existent ; le libelle de sortie de telnet suit le client BSD, la reference n'en donne pas.

### [fortigate] ce que `?` et la tabulation ne couvrent pas encore
Mesure (parcours de `?` sous `diagnose`, `execute`, `get`, `fnsysctl` : 500 chemins, tous executables ;
`probe-fortigate-l-aide-couvre-ce-qui-s-execute`) : `execute` est un arbre a plusieurs niveaux, les queues de `diagnose`
annoncent leurs mots-cles, les noms vivants (interfaces, tunnels, moniteurs) et les champs de `execute log filter`.
`diagnose sys cmdb refcnt show` offre les chemins de datasource, `diagnose sys sdwan health-check` les controles de sante configures et `diagnose firewall iprope list` son groupe (un groupe inconnu est refuse ; `probe-fortigate-l-aide-des-queues-de-diagnose`). `diagnose netlink aggregate name` et `brctl name host` n'offrent que les agregats et les ponts qui existent : c'est ce que le FortiGate accepte, pas un manque. `execute time|date`
et `diagnose sys top <delai> <lignes>` prennent des VALEURS, pas des mots-cles : un gabarit est la bonne aide. Garde-fou : tous les
tables du schema sont offerts par `config ?` et tous leurs attributs disponibles par `set ?`. `diagnose sys top
<delai> <lignes>` ignore ses arguments (le gabarit est conserve). `config system api-user` existe (cle ENC, profil, trusthost,
`Authorization: Bearer` ou `access_token`, lecture seule de l'API) ; `execute api-user generate-key` n'est pas porte faute de sortie
attestee. Un FortiGate rejoue sa configuration ligne a ligne : les lignes refusees sont rapportees (`ImportResult.warnings`) mais
l'ordre de rejeu reste celui de `show`.

### [netstat] trois sockets UDP de `radtest`/`radclient` ouvertes des le demarrage de toute machine Linux
Mesure le 2026-12-11 avec `netcmds-oracle.test.ts` : 26 pas `netstat` echouent deja sur la base (`git stash`), parce que
`netstat -a`/`-l`/`-u` d'une machine neuve rend `udp 0.0.0.0:49997`, `49998` et `49999` que le vrai (espace de noms neuf)
n'a pas. `LinuxMachine` les lie au demarrage (`RADCLIENT_COA_SOURCE_PORT`, `RADCLIENT_ACCT_SOURCE_PORT`,
`RADTEST_SOURCE_PORT`, `udpBind`) pour recevoir les reponses RADIUS ; le vrai `radtest`/`radclient` ouvre sa socket le
temps de la requete. **Report** : lier la socket a l'envoi et la fermer a la reponse ou au delai demande de deplacer la
reception dans `RadiusClientAgent`, hors du sujet du changement qui l'a vu (bash).

### [nc] ce que le portage de `netcat.c` (Ubuntu 1.226-1ubuntu2) laisse
Mesure avec `netcmds-oracle.test.ts` (corpus `nc-1.226.json`, binaire reel dans un espace de noms) :
- `-x` / `-X` / `-P` (mandataires SOCKS4, SOCKS5, CONNECT) : `socks.c` est porte dans `src/network/proxy/ProxyHandshake.ts`
  (octets et messages releves contre le vrai nc 1.226 ; sonde `probe-nc-mandataires`). Reste : le mot de passe de `-P`
  est lu sur le terminal et une commande du simulateur n'en a pas, donc apres un 407 le moteur repond « Unable to read proxy
  passphrase », comme le vrai nc sans tty. `-F` (passage de descripteur), `-S` (signature MD5 :
  le vrai demande un mot de passe sur le tty, le moteur repond l'erreur sans tty), `-Z` (DCCP : la
  prise echoue en silence, comme sur le noyau d'enregistrement), `-V` (refuse comme sur Linux).
- Deux `nc -l 9000` TCP du meme uid coexistent (SO_REUSEPORT : `TcpStack` garde les pairs d'un groupe et choisit l'ecouteur d'un SYN
  par hachage de la source, `SocketTable` garde une ligne par ecouteur, la fermeture se fait par pid ; sonde `probe-nc-so-reuseport`).
  `nc -lu` suit le meme principe : `EndHost` garde les membres d'un groupe par port, choisit le destinataire d'un datagramme par le meme
  hachage de la source (`core/reusePortHash`) et ferme le membre du processus qui meurt.
- Les messages `-v` de l'ecoute (« Listening on 0.0.0.0 9000 ») dependent de la resolution inverse
  (`getnameinfo`) : sur la machine d'enregistrement le DNS injoignable donne « nc: getnameinfo:
  Temporary failure in name resolution » pour un joker, donc seul 127.0.0.1 (« localhost », via
  /etc/hosts) est dans le corpus.
- `ncat` est un alias de `nc` dans la declaration de la commande ; c'est l'outil de Nmap, pas
  `netcat-openbsd` (options, messages et `-e` differents).
- `-t` (negociation telnet) : la boucle `readwrite` est portee (`converse` dans `Nc.ts` : `-N -q -w -C -i -d -W`,
  connexion persistante, ecoute en service unique), pas celle-la. `-W n` arrete apres n arrivees de donnees (sonde
  `probe-nc-w-limite-de-reception`) ; le serveur `-l -i` envoie son entree ligne par ligne.
- Entree standard du TERMINAL : un `nc host port` tape seul lit le clavier dans un vrai terminal
  (il envoie ce qu'on tape jusqu'a Ctrl-D ou Ctrl-C) ; le terminal simule n'a pas d'entree
  interactive pour une commande, donc `nc` lit la salutation du serveur puis se comporte comme un
  Ctrl-C immediat (indicateur `terminal` de `converse`). Un `nc` en avant-plan alimente par un tube
  (`echo x | nc ...`) reste connecte jusqu'a la fermeture du pair, `-N`, `-q` ou `-w`, comme le vrai.
- Le test d'un `nc -u` vers un port qui ECOUTE mais ne repond jamais ne se termine pas sans `-w`,
  `-q` ou Ctrl-C : c'est la mesure (rc 124 sous `timeout`), pas un defaut.

### [ss] ce que le portage d'iproute2 6.1 laisse
Mesure avec `netcmds-oracle.test.ts` (corpus `ss-iproute2-6.1.json`, 10 labos, 520 des 531 sorties
identiques apres normalisation) :
- `ss -m` : `skmem` est exact au repos et pour les prises de `nc` ; la file d'emission (`w`, `o`) et
  le `tb` auto-regle apres un vrai transfert ne sont pas modelises au-dela des valeurs au repos.
- `net.ipv4.tcp_rmem` / `tcp_wmem` sont stockes, rendus par `sysctl` et lus par `ss -m` ; le
  reglage automatique de la fenetre de reception n'est pas modele.
- Identite de la machine simulee : `/etc/os-release` et `lsb_release` se declarent Ubuntu 22.04.4
  alors que les outils portes suivent les enregistrements d'Ubuntu 24.04 (iproute2 6.1.0, net-tools
  2.10, psmisc 23.7, netcat-openbsd 1.226, procps-ng 4.0.4). `PackageDatabase` et `SS_VERSION` /
  `NET_TOOLS_VERSION` disent deja 24.04 pour ces paquets ; l'identite du systeme, elle, reste a
  trancher (changer la version annoncee decale `uname -r`, apt et les captures existantes). Le
  controle de congestion par defaut est Reno ici, bbr sur la machine d'enregistrement (masque dans
  la comparaison).

### [fuser] ce que le portage de psmisc 23.7 laisse
Mesure avec `netcmds-oracle.test.ts` (corpus `fuser-psmisc-23.7.json`, 179 des 181 sorties identiques
et le labo `fuser-parsing`, 68 pas sur 68) :
- `fuser -k -SIGNAL` : les signaux que `LinuxProcessManager` sait delivrer sont les 12 de son union
  `Signal` ; les autres numeros (1 a 64) sont acceptes comme sur le vrai et recoivent l'action par
  defaut de leur classe (ignore : CHLD, URG, WINCH ; arret : TSTP, TTIN, TTOU ; sinon terminaison),
  pas le comportement propre a chacun (dump de memoire de QUIT/SEGV, par exemple).
- Les deux pas `fuser -vm / 2>&1 | head -3` (labos `fuser-files` et `fuser-files-none`) dependent de
  l'environnement : sur la machine d'enregistrement `/` liste les processus de l'espace de noms
  hote, ici ceux du simulateur. Ils sont declares non portes dans `UNPORTED_STEPS`.

### [UNIX] ce que la table des prises UNIX laisse
Mesure avec `netcmds-oracle.test.ts` (corpus `unix-sockets.json`, 8 labos : flux, ecoute seule, deux clients, datagramme,
datagramme seul, fermeture, machine vide, session `nc -U`) : `ss -x`, `netstat -x`, `/proc/net/unix`, `/proc/<pid>/fd`,
`fuser`, `nc -lU` / `-U` / `-luU` / `-uU` sortent identiques apres normalisation des inodes, sauf :
- `lsof -U`, `lsof <socket>`, `lsof -p` : `lsof` est un petit gabarit sans les colonnes ni les lignes du vrai (4.95) ;
  les pas lsof sont declares non portes dans `UNPORTED_STEPS`, sauf dans `unix-closed` et `unix-none`, ou aucune prise
  n'est ouverte et ou `lsof -p`, `lsof -U -a -p`, `lsof <socket>` et `lsof -a -U -c nc` sortent deja comme le vrai.
- `nc -l` AU PREMIER PLAN rend la main aussitot (TCP comme UNIX) au lieu de bloquer jusqu'a la fin de la connexion ;
  `timeout 1 nc -lU p; echo $?` rend donc 0 au lieu de 124. Le corriger ferait attendre tout test qui lance `nc -l`
  sans `&` puis se connecte depuis une autre machine.
- `ss -xaE` : refus explicite (« needs a stream of socket events ») ; le vrai n'affiche rien et rend la main.
- `ss -e` d'une prise UNIX dont le pair est parti : la fleche `<->` ne devient pas `<--` / `-->` (aucune mesure faite).
  Mesure faite pour un proprietaire non root : `ss -xlpe` n'affiche pas `uid:` pour une prise UNIX, ce que fait le simulateur.
- Les prises UNIX que posent rsyslog (`/dev/log`, imptcp) et auditd n'ont pas de porteur : elles figurent dans
  `/proc/net/unix` et `ss -x` sans `users:` ni descripteur, parce que leur donner un pid decalerait les numeros de
  descripteur que les tests rsyslog lisent deja.
- `nc -U` tape seul dans le terminal (plan de flux `planNcUnix`) ouvre une prise sans processus.
- `connect()` sur une file d'acceptation pleine (plus de `backlog + 1` connexions en attente) rend EAGAIN ici ; le vrai
  bloque jusqu'a ce que le serveur accepte.

### [umask] ce que le portage de `umask` laisse
Mesure avec `netcmds-oracle.test.ts` (corpus `umask-bash-5.2.json`, 5 labos, 232 pas, bash 5.2.21 sur Ubuntu 24.04) : le
builtin (`-S`, `-p`, octal jusqu'a 07777, mode symbolique, erreurs et codes de retour), sa portee (sous-shell, etage de
tube, `$( )`, `bash -c`, `sudo`), et son effet sur `touch`, `mkdir [-p] [-m]`, les redirections, `mkfifo`, `cp [-p]`,
`install`, `mktemp`, la prise de `nc -lU` et `help umask | head -3` sortent identiques apres normalisation, sauf les pas du
labo `umask-scopes` declares dans `UNPORTED_STEPS`, qui tiennent tous a la couche des builtins de bash et non a `umask` :
- `builtin umask`, `command -V umask`, `type -a umask`, `enable -n umask`, `which umask`, un `alias umask=…`
  et `/usr/bin/umask` : le simulateur n'a pas de table des builtins (nom, etat active / desactive, aide, resolution
  alias > fonction > builtin > fichier). Chaque commande y est dispatchee sur un `switch` de l'executeur.
- Re-mesure : un mot de commande vide apres substitution (`` `umask 077` ``, `$(true)`, `$(exit 3)`) et le prefixe `bash: line 1: ` des
  diagnostics d'un `bash -c` sortent deja comme le bash 5.2 reel. Le piege EXIT s'execute a la sortie de `bash -c`, meme pose dans une fonction, et son `exit N` fixe le code (`probe-bash-trap-exit-global`).
Autres ecarts mesures, non fermes :
- L'umask initial d'un utilisateur non root ouvrant une session SSH ou de connexion n'a pas ete enregistre ; `su` et `sudo` lisent
  maintenant celui que calcule `pam_umask` (0002 pour un groupe prive du meme nom, sinon l'`UMASK` de `login.defs`).
- `cp` : `-l` et `-s` ne conservent pas les attributs d'un lien cree sur un lien (le seul cas enregistre est un fichier
  regulier). `-i` invite et lit la reponse, `-x` laisse les points de montage de cote, `-Z` est sans objet sans SELinux.

### [ps] ce que le portage de `ps` laisse
Mesure avec `netcmds-oracle.test.ts` (corpus `ps-procps-4.0.4.json`, 5 labos, 629 pas, procps-ng 4.0.4 sur Ubuntu 24.04, pty
de 80 colonnes, noyau d'enregistrement 6.18 Firecracker) : tous les pas sortent identiques apres normalisation sauf les 49
declares dans `UNPORTED_STEPS`, qui se rangent en huit familles (le compte entre parentheses est celui des pas) :
- Etages de tube non simultanes (9 pas, `ps -ef | cat` et variantes) : le vrai liste `cat` (et `grep` dans `ps aux | grep x`)
  car bash cree tous les etages avant d'executer le premier ; l'interpreteur execute les etages l'un apres l'autre et ne
  materialise un processus que pendant la commande qui tourne. Fermer cela demande que `visitPipeline` annonce les etages a
  la table des processus avant le premier (mots deja developpes, un processus par etage, meme groupe), puis que chaque etage
  adopte le sien ; le piege est le developpement d'un mot qui execute une substitution de commande deux fois.
- Environnement (7 pas, `ps e`, `ps ae`, `ps ce`, `ps ef`, `ps -r -e`, `ps -ef -aux`) : `e` affiche maintenant l'environnement exporte
  du processus (herite au `fork`, `VAR=x cmd` ajoute, lisible par le proprietaire et root, `/proc/<pid>/environ` en 0400),
  mais l'ordre des variables d'un vrai bash est celui de sa table de hachage et le texte enregistre est celui du shell du
  labo ; la longueur de `bash /tmp/<labo>.sh` decide aussi de la troncature a 80 colonnes. Le dispositif est mesure par la
  sonde `probe-ps-porte-de-procps.test.ts`, pas par le corpus. L'environnement de pid 1 n'a que `HOME`, `init`, `TERM`
  (le vrai ajoute `BOOT_IMAGE` et `NETWORK_SKIP_ENSLAVED`) et celui d'un service n'a que `LANG`, `PATH`, `INVOCATION_ID`
  (le vrai ajoute `JOURNAL_STREAM`, numero d'inode du socket de journald non modelise).
- Valeurs propres au noyau d'enregistrement (11 pas) : label de securite (`kernel` ici, `unconfined` sur un Ubuntu avec
  AppArmor), chemin de cgroup (`4:memory:/process_api/...`), score OOM, groupes supplementaires (`-` ici, `0` pour root sur un
  noyau habituel), temps CPU cumule des enfants moissonnes du shell du labo (`ps S`, `ps -S`), fautes de page mineures de ce
  shell (5139).
- Ligne de commande du shell du labo (`bash /tmp/<labo>.sh`) contre celle de la machine (`-bash`), qui decide du tri sur
  `args`/`cmd` (`--sort=args`, `--sort=cmd`, `ps O c`) et des colonnes `comm=,args=` sans entete (5 pas).
- Tri sur des grandeurs mesurees (`--sort=time|rss|pcpu|pmem|etime`, `ps O r`, `ps O v`, `ps O Pf`, 8 pas) : deux `sleep`
  du meme labo ont des RSS differents (1668, 1672, 1676) ; les empreintes du simulateur sont constantes par programme, donc
  l'ordre retombe sur le pid.
- Pagination et largeur (4 pas : `--rows 5`, `--lines 5`, `LINES=5`, `COLUMNS=5`) : le nombre d'entetes repetes depend du nombre
  de lignes, et la machine simulee en a 30 de plus que l'espace de noms du labo. Le mecanisme (un entete toutes les
  `screen_rows - 1` lignes, `--headers`) est couvert par la sonde.
- Selections que l'espace de noms rend vides (3 pas : `ps -u -1`, `ps -N -u root`, `ps 5`) : le groupe de processus 1 n'existe
  pas dans l'espace de noms (pid 1 y dirige un groupe du dehors), tous les processus du labo sont a root, et le pid 5 est un
  thread noyau de la machine simulee.
Limites du normaliseur de colonnes (`netCmdsNormalizePs.ts`), pas du simulateur (2 pas) : un entete vide (`-o user=,pid`) decale les
cellules, et un tableau sans entete (`--no-headers -f`, `-o comm=,args=`) ne dit pas quelle cellule est `C` ou `STIME`.
Autres ecarts mesures, non fermes :
- Chiffres memoire : seuls `bash`, `sleep`, `nc` et `ps` ont une empreinte mesuree (VSZ, RSS, TRS, PSS, USS, fautes mineures,
  octets lus) ; les autres programmes ont des proportions (texte = VSZ/12, PSS = RSS/2, USS = RSS/3).
- `watch` : l'en-tete, l'usage, `-v`/`-h` et les diagnostics getopt sont ceux de procps 4.0.4 (`probe-watch-de-procps`) ; reste la boucle
  (une seule trame : pas de `-g`/`-q`/`-e` en cours de route, pas de `-d` en surbrillance, `-x` sans effet, la commande n'est pas passee a `sh -c`).
  `top -b` est porte (colonnes, `-n -p -u -U -o -w -c -V -h`,
  diagnostics ; `probe-top-batch-de-procps`) ; restent l'ecran interactif, `-H`, `-1`, `-E`/`-e`, `-O` (liste de champs reduite) et la
  charge CPU mesuree. `pstree` est porte (`PstreeCommand.ts`, probe `probe-pstree-de-psmisc`) ; restent `-H`, `-N`, `-Z`, `-S` et `-t`
  (pas de fils d'execution). `pgrep`, `pkill` et `pidof` sont portes (`PgrepCommand.ts`, probe `probe-pgrep-pkill-pidof-de-procps`) ;
  `-F` (fichier de pids) est porte (sonde `probe-pgrep-fichier-de-pid`) ; `-r`/`--runstates` (etats) est porte (sonde `probe-pgrep-etats`) ; `--ns`, `--nslist` et `--cgroup` sont portes (sonde `probe-pgrep-espaces-de-noms-et-cgroup` ; tous les processus partagent les
  espaces de noms de l'hote, et un nom d'espace inconnu ou une valeur vide sortent en 2 sans le texte d'usage de procps) ; `-w` est
  accepte sans effet, le simulateur n'ayant pas de fils d'execution ; `-A`, `-e`, `-L` sans `-F`, `-h`, `-i -i`, `-n/-o/-v` en conflit,
  deux motifs et `pkill -c`/`-e` sont portes (sonde `probe-pgrep-getopt-et-usage`) ; restent inertes `-H` (le simulateur n'a pas de masque
  de signaux captes par processus que pgrep puisse lire), `-q` (pas de `sigqueue`) et `-L` avec `-F` (pas de verrou de fichier de pids) ; reste non porte `pidof -x` (le simulateur nomme un script par son `comm` et n'a pas le `/bin/sh /chemin` du vrai dans `args`, donc `pidof nom-de-script`
  trouve un processus que le vrai `pidof` ne trouve qu'avec `-x`).
- Pas de labo zombie ni de `setsid`/`setpriv` dans le corpus : les etats `Z`, `D`, `t` ne sont pas mesures sur le vrai.
- Le tableau des jobs (`jobs`, `%1`, `wait`) est celui d'un shell : un `bash -c` ou un script lance en recoit un neuf et rend
  celui du parent a sa sortie (sonde `probe-jobs-propres-a-chaque-shell`). Les sous-shells `( )` et `$( )` gardent celui du
  parent, comme le vrai bash. Un job lance par un shell enfant et encore vivant a sa sortie n'est plus listable (le vrai
  bash l'abandonne aussi a init, mais le processus reste visible dans `ps`).
- `/dev/pts/N` et `/proc/tty/drivers` n'existent pas comme fichiers : `ps` lit le numero de terminal dans
  `ttyDeviceNumber`. `/proc/sys/kernel/pid_max` existe (inscriptible, 301 a 4194304, sonde `probe-kernel-pid-max`) et
  fixe l'allocation des pids et la largeur de la colonne PID ; `kernel.random.boot_id` et `kernel.random.uuid` existent
  (sonde `probe-identifiant-de-demarrage-unique`) et `systemd-id128` les lit (sonde `probe-systemd-id128` : seul le chemin d'erreur d'un `/etc/machine-id` ILLISIBLE ou invalide n'est pas releve sur le vrai) ; `kernel.threads-max` existe (sonde `probe-util-linux-process-tools-act-on-real-processes`) ; le reste de `/proc/sys/kernel` n'est pas livre.

### [lab NTP] ecarts residuels mesures en montant le lab du tutoriel NTP (etape 0)
Mesure en rejouant la section 0 du tutoriel (R-EDGE, SW-CORE, SW-HW, cinq Ubuntu, DC01, PC-WIN), l'exercice 0, puis un
export / reimport JSON. Fermes avec leurs sondes : `ping` / `tracert` du switch Huawei, `shutdown` de `Vlanif` rendu par
`display current-configuration`, port routé Cisco (`no switchport`), netplan multi-fichiers (`routes:`, `nameservers:`,
`match:`, erreurs de grammaire), `sudo NOM=valeur`, route par defaut de `New-NetIPAddress -DefaultGateway`, levee des
interfaces VLAN au rejeu d'un export, serveurs DNS du poste Windows dans le fichier. Restent ouverts :
- `CiscoSwitch` a 24 ports FastEthernet et deux GigabitEthernet0/1-2 la ou le modele du tutoriel (IOSvL2) porte Gi0/0 a
  Gi3/3 : difference de modele materiel, pas un defaut de commande. Le lab nomme ses ports d'apres le simulateur.
- Port routé Cisco : HSRP / VRRP / GLBP sur un port routé sont refuses avec la phrase des interfaces VLAN (`valid on SVI (Vlan)
  interfaces only`) alors qu'IOS les accepte ; `ip nat inside|outside` sur un port routé n'est pas porte ; tous les ports
  routés et toutes les interfaces VLAN parlent avec l'adresse MAC du pont (un vrai Catalyst en donne une par port) ; le refus
  de `switchport ...` sur un port routé est `% Invalid input detected at '^' marker.` faute d'avoir pu lire la phrase exacte
  d'IOS (le site de la communaute Cisco est injoignable d'ici ; un fil de discussion y parle de « not a switching port »).
- Un port routé n'existe que sur `CiscoSwitch` : `undo portswitch` de VRP n'est pas porte (un `HuaweiSwitch` partage le meme
  `Switch`, le plan SVI est donc pret).
- `ping` et `tracert` de VRP : le routeur rend l'IPv4 et l'IPv6 dans deux mises en page differentes (IPv4 : statistiques sur
  une ligne ; IPv6 : retrait de quatre espaces, statistiques sur quatre lignes), alors que la meme famille de commandes VRP
  n'en a qu'une : l'une des deux n'est pas celle de VRP. Non tranche faute de capture ou de page de documentation lisible d'ici
  (regle 8) ; le switch partage `shells/huawei/huaweiPing.ts` avec le routeur, donc suivra la correction. Le switch refuse
  `ping ipv6` (pas de pile IPv6 de gestion).
- netplan 0.104 : `set-name` n'est pas applique (la definition est ignoree, jamais renommee), `match.driver` ne
  correspond jamais, le simulateur n'imprime pas l'avertissement de depreciation de `gateway4` / `gateway6`, les routes
  portant `table:` ou un `type:` autre que `unicast` ne sont pas appliquees, et les types non-ethernet (bonds, bridges,
  vlans, wifis, tunnels) ne sont valides qu'en surface.
- Un `systemctl restart systemd-networkd` demarre maintenant un client DHCP sur toute interface netplan `dhcp4: true` (c'est
  ce que fait le vrai) : un lab qui ne veut aucun bail doit le dire par `dhcp4: false` dans son fichier.

### [nano] navigateur de fichiers (`^T` dans `^R`, `^O`, `M-F`)
La barre d'invite annonce `^T Browse` comme nano mais le navigateur n'existe pas : la touche est
ignoree. Vu en mesurant : `nano-tools-oracle.test.ts` (3 cas du corpus), `nano-colors-oracle.test.ts`
(col3-20, col3-28, col3-173). Lu dans `browser.c` de nano 7.2 (pas encore mesure sur le binaire) :
`browse` / `read_the_list` / `browser_refresh` (liste triee mise en colonnes, largeur du plus long
nom, taille ou « (dir) » affichee), `goto_dir`, recherche `findfile` / `search_filename`, `to_first_file`
/ `to_last_file`, pages, fleches, mots et blocs, aide propre au navigateur, `^X` pour en sortir, Entree
sur un dossier (qu'on entre) ou sur un fichier (qui revient dans l'invite). Brique a ecrire dans le
moteur d'invites ; elle sert les trois invites de fichier.

### [nano] annulation : « Undid insertion », `und3-175`, `un24-6`
Cas de `nano-undo-oracle.test.ts` (UNPORTED_CASES : und3-175, un24-6) et de `nano-insert-oracle.test.ts` :
- `und3-175` : avec `-k`, nano 7.2 annule une justification en laissant un tampon VIDE (le texte est
  perdu). Defaut du binaire, volontairement NON reproduit.
- `un24-6` : frappe au milieu d'une ligne deja trop longue avec `-b` : nano coupe a un autre
  blanc que le moteur ; pas encore analyse.
- « Undid insertion » : l'annulation de l'insertion d'un fichier (`^R`) porte le nom propre a ce
  genre d'action chez nano 7.2 ; le moteur dit « Undid action » (ASSESSMENT, ligne `^R`).
- L'insertion d'un FIFO par `^R` (nano lit jusqu'a la fin du flux).

### [nano] recherche : ce qu'une regex POSIX fait et que JavaScript ne fait pas
`-Q` et `M-R` passent par `CompiledEre` (`PosixEre`). Restent : la semantique POSIX des groupes de
capture sous un quantificateur (derniere iteration, groupe non participant vide : celle de
JavaScript est appliquee), `\c` sous `REG_ICASE` (defaut de la glibc), `[[:alpha:]]` et les classes
par categories Unicode, les decalages en octets de nano (UTF-16 ici : seul le point de depart de
la recherche arriere sur une fin de ligne multi-octet peut differer, `sea3-96` blanc d'une
correspondance vide sur un caractere large apres un remplacement), l'indicateur « Searching... »
des recherches longues, les touches tapees pendant la pause de 600 ms de « Key is invalid in view
mode » (le rejeu n'a pas de file d'attente).

### [nano] touches : touches modifiees, redimensionnement pendant l'aide, `rawsequences`
- `F1`-`F12` sont portees d'apres `global.c` de nano 7.2 (`NanoKeyAliases` : F1 aide, F2 quitter, F3 ecrire,
  F4 justifier, F5 lire, F6 chercher, F7/F8 pages, F9 couper, F10 coller, F11 position, F12 correcteur ;
  dans une invite seulement F1 F9 F10, dans l'aide F1 F2 F6 F7 F8) mais NON rejouees : tmux envoie pour
  ces touches des sequences que ncurses coupe (« Unbound key: 1 »), le corpus ne peut pas les enregistrer.
- Les touches modifiees dont tmux envoie des sequences que ncurses coupe ne sont pas rejouees non plus.
- Quand la fenetre change de taille pendant l'aide, nano redecoupe le texte de l'aide ; le moteur
  garde le decoupage de l'ouverture.
- `rawsequences` (`-K`) : lu, jamais evalue (touches Home/End des terminaux xterm / linux).

### [navigateur] Ctrl+W, Ctrl+T et Ctrl+N ne parviennent pas a la page
Chrome, Edge, Firefox et Safari gardent pour eux Ctrl+W (fermer l'onglet), Ctrl+T (en ouvrir un) et Ctrl+N
(fenetre), hors plein ecran : `preventDefault` n'y peut rien. Dans nano, `^W` (Chercher), `^T` (Executer) et
`^N` (ligne suivante) sont donc inatteignables au clavier dans un onglet ordinaire, alors que la barre les
annonce. Ce qui est fait : la barre est cliquable (`barShortcutAt`), `F6` chercher (`NanoKeyAliases`),
`navigator.keyboard.lock(['KeyW','KeyT','KeyN'])` demande a l'ouverture (ne vaut qu'en plein ecran, Chrome
et Edge seulement). Reste : `^T` n'a aucune alternative clavier dans nano lui-meme ; aucune mesure dans un
vrai navigateur (jsdom ne ferme pas d'onglet), a verifier a la main en plein ecran.

### [nano] caracteres non enregistres : ce qui reste
Les fleches, Retour arriere et Suppr passent par-dessus un point de code entier (emoji hors du plan de base) comme nano 7.2
(`probe-nano-caracteres-hors-plan-de-base.test.ts`, mesure sous tmux). Les corpus enregistres ne contiennent toujours pas : les
caracteres combinants et de largeur nulle (nano place le curseur entre la base et la marque : `e` + U+0301, Droite deux fois,
colonne 2 puis 3 sur 3), les octets UTF-8 invalides, ni les caracteres de controle hors tabulation. Les comptes du pied
(« char 2/16 ») et les mouvements par mot sur ces textes n'ont pas ete compares non plus.

---

### [terminal] Ctrl-C ne libere le terminal que pour les clients declares `foregroundClient`
**Mesure** (nat-lab : `curl http://170.20.0.2` vers un hote qui ne repond pas,
Ctrl-C, puis `ls`) : `curl` attend 127 s comme le noyau, puis la commande
suivante s'execute. Corrige pour `curl`, `dig`, `nslookup`, `host`, `nmap`,
`ldapsearch`, `snmpwalk`, `hping3`, `arping`, `radtest`, `tracepath`, `ntpq`
(`LinuxCommand.foregroundClient` : le client est un processus de la table, SIGINT
le tue, la commande rend la main, la file de la machine est liberee). Reste :
- `nc`, `openssl`, `ssh`, `telnet`, `ftp`, `scp`, `sftp` et les serveurs qui
  rendent la main en laissant un ecouteur (`nc -l`, `openssl s_server`) ne sont
  PAS declares : un ecouteur est attribue a son processus par NOM
  (`reapProcessSockets`), la mort du processus d'une commande voisine de meme
  nom fermerait l'ecouteur (mesure : le second client de `openssl s_server`
  trouvait le port ferme). Tant que l'attribution n'est pas faite par pid, ces
  commandes tiennent la file jusqu'a leur fin naturelle.
- Seul `curl` ferme ses sockets a l'interruption (`CurlHost.signal`). Les autres
  clients declares sont liberes par preemption (la commande est abandonnee, sa
  sortie jetee) : leur travail se poursuit en arriere-plan jusqu'a sa fin
  naturelle, sans rien ecrire.
- La file de commandes est UNE par machine (`SessionWorkQueue`) : une commande
  de premier plan dans un terminal tient les autres terminaux de la meme
  machine, ce qu'un vrai noyau ne fait pas.
- Windows : seul `curl.exe` est interruptible (`WindowsShellSession.foregroundAbort`,
  pas de table de processus Windows) ; les autres commandes bloquantes d'un
  terminal Windows n'ont pas ete mesurees.
- Un terminal SSH vers une machine Linux (`SshInteractiveShell`) ne passe pas par
  `LinuxTerminalSession` : l'interruption n'y est pas mesuree.
- `wget`, `telnet` et `nc` vers un hote qui laisse tomber les SYN rendent leur
  verdict AU CLIC (`Connection refused` / `Connection timed out` immediat, aller-
  retour TCP synchrone) la ou un vrai Linux attend ~127 s : ce n'est pas un blocage,
  mais la chronologie n'est pas celle du noyau.
**Pourquoi ce n'est pas ferme** : chaque client doit etre lu pour savoir ce qu'il
laisse derriere lui ; la preemption generale a ete restreinte aux clients dont la
fin ne laisse rien (voir la mesure sur `openssl s_server`).

## Serveurs Windows

### [wbadmin] les verbes dont aucune sortie capturee n'est accessible
`wbadmin enable|disable backup`, `delete backup`, `delete catalog`,
`delete systemstatebackup`, `stop job`, `get disks`, `restore catalog`,
`start sysrecovery` et `-itemtype:App|Volume` repondent « Command syntax
incorrect » au lieu d'agir ; `-nonRecurseInclude`, `-user`, `-password`
et `-noInheritAcl` sont refuses de meme.
**Mesure** : `wbadmin enable backup -addtarget:D: -schedule:01:00 -quiet`
sur un serveur ou la fonctionnalite est installee.
**Pourquoi ce n'est pas ferme** : `official_docs/` donne la syntaxe, pas
le texte affiche, et aucune capture n'a ete trouvee (regle 8 : pas de
texte devine). `ERROR - No operation is currently in progress.` de
`get status` est a confronter a une capture le jour ou une existe.
Une sauvegarde planifiee se fait par une tache qui lance `wbadmin start
backup`.

## Gestion (SNMP, NTP, syslog)

### [snmp] `snmp-server host <ip> vrf <nom>` est lu comme la communaute
IOS ecrit `snmp-server host <hote> [vrf <nom>] [traps|informs] …`.
`configHost` ne connait pas `vrf` : le mot est pris pour la communaute et
le nom de la VRF devient un type de notification.
**Mesure** : `snmp-server host 10.0.0.1 vrf MGMT public` est accepte et
revient `snmp-server host 10.0.0.1 version 1 vrf MGMT public` — une
communaute nommee `vrf`.
**Report** : `SnmpHost` n'a pas de champ de VRF, et en ajouter un sans
que rien ne le lise serait le critere range-mais-jamais-evalue que
`CLAUDE.md` interdit. A faire avec le jour ou les traps suivent une VRF.

### [snmp] les types de notification d'un hote ne sont pas juges
Ce qui suit la communaute est repris tel quel : `snmp-server host
10.0.0.1 public zorglub-notif` est accepte et rendu.
**Mesure** : la ligne revient telle quelle dans `show running-config`,
donc elle est rejouee a l'import d'une topologie.
**Report** : la liste des types d'IOS est longue et depend de la
plateforme ; en refuser une partie ferait refuser des formes qu'une vraie
machine prend, ce qui est pire que l'inverse. Il faudrait la liste
attestee des types que CE simulateur sait emettre — `getEnabledTraps`
en connait trois.

### [snmp] Les formes SNMPv3 de VRP et d'IOS qui restent inertes
Depuis le lot « une vue MIB filtre vraiment », `mib-view` est EVALUE :
la vue nommee par une communaute decide, OID par OID, de ce qu'elle
peut lire, selon la regle du sous-arbre le plus long (RFC 3415).

Restent les formes que VRP connait et que ce moteur ne sait toujours
pas honorer : `group v3`, `usm-user v3`, `packet max-size`,
`protocol source-interface`, `protocol version`, et les deux moities
`target-host trap-hostname` / `trap-paramsname`. Elles vont dans
`SnmpService.recordVrpLine`, sont rendues telles qu'ecrites, et rien ne
les lit.
**Mesure** : un `usm-user v3` (VRP) ou un `snmp-server user ... v3` (IOS) declare ne permet aucune requete v3. Le modele USM existe
(`src/network/snmp/v3/`, `SnmpAgent.setSecurity`) et sert le FortiGate et le `snmpd` de Linux ; `SnmpService` des routeurs ne lui passe pas encore ses utilisateurs.
**Pourquoi ce n'est pas ferme** : les refuser casserait le rejeu d'une
configuration reelle et les ferait disparaitre a l'import d'une
topologie — le meme raisonnement que pour `ip ssh server algorithm`.
Les evaluer demande encore : traduire groupes, vues et utilisateurs de chaque plate-forme en `UsmAgentUser`, et une interface d'ecoute par laquelle l'agent
repondrait, qui n'existe pas — il repond sur le port qui a recu.
**Limite connue de la vue** : le `mask` de la RFC 3415, que VRP accepte
derriere le sous-arbre, n'est pas modelise ; une entree en porte un est
refusee plutot que rangee sans etre lue.

### [syslog] la creation d'une loopback IOS n'ecrit pas sa ligne `%LINEPROTO`
Un IOS reel ecrit `%LINEPROTO-5-UPDOWN: Line protocol on Interface
Loopback0, changed state to up` quand `interface Loopback0` cree
l'interface. Le simulateur cree le port sans rien journaliser ; seules
les transitions suivantes (`shutdown`, `no shutdown`) le sont.
**Mesure** : `interface Loopback0` puis `show logging | include Loopback0`
ne rend rien.
**Pourquoi ce n'est pas ferme** : aucune capture accessible ne donne
l'ordre de cette ligne par rapport a `%SYS-5-CONFIG_I` ni si `%LINK-3`
la precede ; l'ecrire de memoire serait le guess que la regle 8
interdit. A fermer avec une capture d'un IOS 15.

---

## Couche transport (BRD TCP/IP)

### [udp6] les AGENTS du plan de controle restent en IPv4
**Constat.** Le socle UDP/IPv6 d'un routeur existe depuis le lot 9 —
`sendUdpDatagram6` emet, `deliverUdp6` remet a la table de ports, un port
ferme repond ICMPv6 — mais les agents que `receiveControlPlaneUdp` sert
(HSRP, NTP, GLBP, BFD, les cinq RADIUS, SNMP, VXLAN) prennent tous un
`IPAddress` et ne voient donc que l'IPv4.

**Mesure.** Les onze branches de `CiscoRouter.receiveControlPlaneUdp`
passent `ipPkt.sourceIP`, de type `IPAddress` ; aucune n'est atteignable
depuis le chemin v6, qui s'arrete a la table de ports.

**Raison du report.** C'est une campagne PAR AGENT — elargir chaque
`handleUdp` a une adresse des deux familles, et decider pour chacun ce
que la version v6 du protocole veut dire (HSRPv6 et GLBP ont leurs
propres adresses de groupe ; NTP, BFD, RADIUS et SNMP sont les memes
protocoles sur une autre couche 3) — et non la suite mecanique du socle.
Le socle, lui, a un appelant reel (la table de ports du plan de controle,
ou TFTP et le client DNS se lient), donc ce n'est pas un moteur sans
porte.

### [ssh] le nom NON RESOLU cote SSH d'IOS n'est pas atteste
**Constat.** `sshDialect.ts` porte les trois issues d'echec d'IOS sur
transcription reelle — absence de route, refus, delai. La quatrieme, le
nom qu'IOS ne sait pas traduire, ne l'est pas : `% Bad IP address or host
name` est ce qu'IOS rend pour une saisie qu'il ne sait pas lire, et c'est
ce que la table porte, mais aucune capture ne montre le client SSH dans
ce cas precis.

**Mesure.** Les trois autres viennent de transcriptions (une montrant
`ssh -l SSHadmin 192.168.1.1` suivi de `% Destination unreachable;
gateway or host down`, une autre `ssh -v 2 -l mariano 192.168.4.17` suivi
de `% Connection timed out; remote host not responding`) ; aucune
recherche n'a rendu l'equivalent pour un nom.

**Report.** Le cas est le moins frequent des quatre et la valeur portee
est plausible plutot qu'inventee — mais elle n'est pas mesuree, et c'est
ecrit ici pour que personne ne la prenne pour telle.

### [icmp] le pendant VRP est accepte et inerte, et son `undo` n'existe pas
**Constat.** Cote Cisco, `no ip unreachables` est desormais honore par
`sendICMPError`. Cote Huawei, les commandes equivalentes
`icmp ttl-exceeded send` et `icmp host-unreachable send` sont enregistrees
dans `HuaweiVRPShell` et rangees par `_setGlobalToggle` dans un sac que
le plan de donnees ne relit JAMAIS.

**Mesure.** `_getGlobalToggle` n'a que deux lecteurs — `HuaweiDisplayCommands`
pour `telnet server` et `SocketInventory` pour les ports d'ecoute — et
aucun ne consulte les cles `icmp`. Pire : aucune forme `undo icmp ...`
n'est enregistree, donc l'operateur ne peut meme pas couper le message
qu'il croit pouvoir regler.

**Report.** Le modele de VRP n'est pas celui d'IOS et le correctif n'est
donc pas une recopie : la commande est GLOBALE (vue systeme) et non par
interface, et elle est decoupee PAR MESSAGE (`ttl-exceeded`,
`host-unreachable`, `port-unreachable`) la ou IOS coupe tout le type 3
d'un coup. Le predicat `Router.isIcmpUnreachablesEnabled` lit
`CiscoSecurityConfig` et rend `true` sur un Huawei ; lui donner un second
magasin sans repenser la granularite ferait deux reglages pour une meme
question. C'est un lot a part, avec sa propre mesure.

## Socle CLI

### [track] `track <n>` tout court pose un objet « stub » sans mot-cle
IOS documente `track <object-number> stub-object` ; ici `track 1` seul
est accepte et cree l'objet, le repli de l'analyseur traitant « aucun
mot apres le numero » comme la forme stub.
**Mesure** : `track 1` rend la chaine vide sur un routeur et entre en
`config-track`.
**Report** : le mot-cle explicite est ATTESTE (un laboratoire du depot
tape `track 22 stub-object`), la forme NUE ne l'est pas — aucune
transcription atteignable depuis ce reseau ne dit si IOS la refuse comme
incomplete. Trancher sans capture serait inventer, et les deux
comportements sont aussi plausibles l'un que l'autre.

### [alias] `snapshot`/`restore` d'`AliasRepository` ne portent pas le REFUS des alias d'usine
`no alias exec` retire les alias d'usine (`p`, `s`, `w`) et le magasin
retient ce refus par un booleen que `snapshot()` ne rend pas et que
`restore()` ne repose pas — les deux ne transportent que la table des
alias de l'operateur.
**Mesure** : la coupure PARAIT bien dans `show running-config` (`no alias
exec`), donc elle survit a un import de topologie, qui rejoue cette
configuration ; ce qui ne la porte pas est le couple
`snapshot`/`restore`, que `CiscoIOSShell` emploie pour la bascule
`startup-config` (`reload`, `configure replace`).
**Report** : elargir le type de retour de `snapshot()` touche ses quatre
sites d'appel et la persistance de la configuration de demarrage, alors
que le seul chemin observable aujourd'hui — l'import — passe par le
rendu. Le fermer demande de decider ce qu'un `snapshot` doit porter en
general, ce qui est un autre sujet.

### [alias] un alias ne s'expanse pas dans les sous-modes qu'IOS ne nomme pas
`aliasModeForCliMode` fait correspondre les cinq modes d'`alias` aux
modes de la coquille : `exec`, `configure`, `interface` (y compris
`config-subif`), `line` et `router`. Les autres sous-modes — `config-vlan`,
`config-route-map`, `config-crypto-map`, les vingt et quelques autres —
n'ont donc aucun alias.
**Mesure** : `alias configure X ...` puis `X` sous `route-map` ne
s'expanse pas.
**Report** : c'est ce que fait IOS, dont la commande `alias` ne connait
que ces modes ; l'entree est ici pour que la table ne soit pas prise
pour un oubli si un mode manquait vraiment. Rien a corriger tant qu'une
transcription ne montre pas un sixieme mode.

### [socle] une queue `REST` ne sait pas nommer ses valeurs par POSITION (ferme)
`ntp server|peer` passe par un `OptionBag` (`sequenceFamily` accepte `options`) et `snmp-server host` par `snmpHostFamily`, dont les mots-cles sont des noeuds du chemin : `version ?`, `version 3 ?` et `key ?` nomment la valeur attendue. Reste ouvert, et note a part : `snmp-server host ... vrf <nom>` et les types de notification (voir ci-dessus).

### [oracle] le FORMAT d'un `TIMESTAMP WITH TIME ZONE` n'est pas source
Le lot T10 rend `SYSTIMESTAMP` et `CURRENT_TIMESTAMP` sous la forme
`2026-09-10 14:50:30.507 +02:00`. Un vrai Oracle rend cette valeur selon
`NLS_TIMESTAMP_TZ_FORMAT`, dont le defaut depend du territoire de la
session — typiquement `DD-MON-RR HH.MI.SSXFF AM TZR`.

**Mesure** : `docs.oracle.com` est bloque par le proxy de sortie de cet
environnement. Ce qui EST etabli, par deux rendus secondaires
concordants de la reference SQL : `CURRENT_TIMESTAMP` rend l'heure DANS
le fuseau de la session et `SYSTIMESTAMP` celle du serveur ; `ORA-01882`
est l'erreur d'une region inconnue. Le format d'affichage, lui, n'a pas
pu etre lu.

**Report** : la forme retenue PROLONGE celle que le depot employait deja
(`toISOString`) en lui ajoutant le decalage, plutot que d'inventer une
troisieme ecriture. Elle est coherente avec le rendu de `SYSDATE`, et
`coerceDateValue` sait la relire — le moteur lit ce qu'il ecrit. La
fermer demande soit l'acces a la reference, soit une transcription
SQL*Plus, et entrainera `NLS_TIMESTAMP_TZ_FORMAT`, que ce lot ne touche
pas.

### [horloge] 79 des 87 index de fuseau FortiOS ne sont pas implantes
`set timezone 55` est un index VALIDE sur un vrai FortiGate. Ici, seuls
huit index sont tabules (0, 1, 2, 3, 4, 12, 26, 27) ; les autres sont
desormais refuses par `unimplementedValues` — la porte que le depot
emploie deja pour SIP, l'acceleration materielle ou les signatures
FortiGuard — avec le message « exists on a real FortiGate », la ou ils
etaient auparavant acceptes et valaient UTC en silence. Un index HORS
plage garde l'autre refus, celui d'une vraie faute : deux causes, deux
messages.

**Mesure** : `resolveFortiTimezone` fabriquait
`{ index, name: 'UTC', label: '(GMT) time zone 55' }` pour tout index de
0 a 86 absent de la table. Le pare-feu affichait donc `set timezone 55`
dans sa configuration pendant que son horloge, ses journaux et ses
horaires de politique etaient a UTC — un fuseau annonce que rien ne
soutenait (I-T4).

**Pourquoi la table n'est pas remplie.** Il faut la correspondance
index -> fuseau, et aucune source atteignable ne la donne :
`docs.fortinet.com` et `registry.terraform.io` sont tous deux bloques
par le proxy de sortie, et `official_docs/forti-cli-ref-60.txt`
(l. 33538) donne la PLAGE (« from 00 to 86 ») en renvoyant a
`set timezone ?` pour la liste, qu'il ne reproduit pas.

Un resume de recherche a bien rendu une liste, et il ne faut PAS s'en
servir : elle est decalee d'un cran par rapport aux huit lignes deja
presentes ici (elle donne Midway/Samoa a l'index 01 la ou la table le
met a 0), et elle melange des versions dont certaines vont jusqu'a 89 —
FortiOS 7.4.2 ayant par ailleurs remplace l'entier par un nom IANA.
Ecrire 87 lignes depuis cette source injecterait 87 faits non verifies,
et l'ecart d'un cran dit qu'au moins une des deux numerotations est
fausse. Laquelle, cette entree ne le sait pas.

**Ce qui reste possible sans elle** : n'importe quel fuseau est
atteignable par son nom IANA (`set timezone Europe/Paris`), chemin qui
n'est pas borne par la table.

**Ce qu'il faudrait pour fermer** : la sortie de `set timezone ?` sur un
vrai FortiGate, ou l'acces a l'une des deux pages. La sonde
`probe-fuseaux-fortios` verifie deja que chaque ligne AJOUTEE porte le
decalage standard que son libelle annonce, de sorte qu'une ligne
mal recopiee tombera au lieu de s'installer.

### [horloge] la FORMULATION constructeur de `clock summer-time` n'est pas lue
Ce qui manque ne porte plus que sur les MOTS des deux references, pas
sur le comportement.

**Ce qui est etabli, et garde par une sonde.** La regle
`clock timezone CET 1` + `clock summer-time CEST recurring last Sun Mar
2:00 last Sun Oct 3:00` decrit `Europe/Paris`. tzdata, lui, est
joignable par `core/time/TimeZoneRegistry`. Les deux ont donc ete
compares directement :

    525 600 minutes comparees sur l'annee 2026 -> AUCUN ecart

Bascules comprises : au printemps l'heure locale saute de 01:59 a 03:00
et l'heure 02:00-02:59 n'existe pas ; a l'automne elle repasse de 02:59
CEST a 02:00 CET, qui se produit donc deux fois. Les deux cas vivent
dans `probe-horloge-suit-son-equipement.test.ts`, si bien qu'un
retournement futur de la convention tomberait au lieu de passer
inapercu. Etabli par ailleurs, par deux rendus concordants de la
reference IOS : `recurring` sans parametres prend les regles
americaines, et le decalage par defaut vaut 60 minutes.

**Ce qui reste ouvert.** `cisco.com` et `support.huawei.com` sont tous
deux bloques par le proxy de sortie de cet environnement, si bien que la
phrase exacte par laquelle chaque constructeur decrit ses bornes n'a pas
pu etre lue. La correspondance a tzdata rend un DESACCORD tres
improbable — il faudrait que Cisco s'ecarte du fuseau que sa propre
commande sert a decrire — mais elle ne remplace pas la lecture.

**Ce qu'il faudrait pour fermer.** L'acces a l'une des deux pages, ou
une transcription capturee sur un vrai equipement a l'heure meme de la
bascule. Les formes que la grammaire VRP accepte et que
`huaweiDaylightSaving` refuse aujourd'hui (les bornes datees d'un
`repeating`) dependent de la meme lecture.

### [uniformite] `track <mot>` refuse avec DEUX messages selon la plateforme
`track zorglub interface GigabitEthernet0/0 line-protocol` rend
`% Invalid track number` sur un routeur Cisco et `% Invalid track id.`
sur un Catalyst. Les deux refusent — c'est le bon verdict — mais la
meme commande, sur le meme IOS, ne dit pas la meme chose.
**Mesure** : les deux textes ci-dessus, releves au meme instant sur les
deux plateformes.
**Report** : aucun des deux libelles n'est atteste depuis ce reseau, et
choisir l'un des deux graverait une invention dans la moitie des
machines. Ce qui manque est une transcription de vraie machine ; unifier
sur un texte non atteste rendrait le desaccord invisible sans le rendre
juste.

### [ssh] les cles RSA ne survivent pas a l'import d'une topologie
Un routeur qui porte une paire RSA et `ip ssh version 2` revient d'un
aller-retour de topologie SANS cle, donc avec SSH muet et
`ip ssh version 2` refuse — alors que la ligne `ip ssh version 2`, elle,
est rejouee.
**Mesure** : `crypto key generate rsa modulus 1024` puis
`show running-config` ne rend aucune ligne `crypto` ; `NEVER_SERIALIZED`
(`ciscoConfigSerializer.ts`) exclut explicitement
`^crypto key (generate|zeroize)\b`, et `topologySerializer.ts` ne parle
de cles nulle part.
**Ce qui a ete verifie** : l'exclusion est JUSTE et deliberee — la
documentation Cisco de `crypto key generate rsa` dit « The command is not
saved in the router configuration ; however, the RSA keys generated by
this command are saved in the private configuration in NVRAM ». Le
defaut n'est donc pas la ligne absente, c'est la CONFIGURATION PRIVEE
qui n'existe pas ici.
**Report** : lui donner un support demande de capturer les cles dans
`topologySerializer` a cote du registre Windows et des services Linux,
qui ont chacun leur fonction de capture ; c'est le meme patron, mais un
troisieme magasin a decrire, et la question de ce qu'on ecrit dans un
fichier de topologie partageable quand il s'agit d'une cle privee — meme
simulee — merite d'etre tranchee plutot que decidee en passant.

### [cli] le curseur d'un mot-cle inconnu recule d'un mot sous une racine PARTAGEE
`ip ssh zorglub 5` et `ip scp zorglub` rendent le bon message —
`% Invalid input detected at '^' marker.` — avec le curseur sous `ssh`
ou `scp` au lieu du mot fautif. Une valeur refusee, elle, est pointee
juste (`ip ssh time-out zorglub` met le curseur sous `zorglub`), et
`privilege exec badkeyword 5 show` aussi.
**Mesure** : colonne 14 obtenue contre 18 attendue pour `ip ssh
zorglub 5`, sur les deux plateformes.
**Cause** : `tryMigratedCommand` n'autorise le socle a poser un curseur
que s'il a refuse PAR UN ARGUMENT, ou si le trie ne porte RIEN sous le
premier mot de la frappe. `privilege` remplit la seconde condition — son
premier mot est a lui seul — mais `ip` reste peuple de dizaines de
commandes du trie, donc le socle se tait et c'est le trie qui repond, a
son propre noeud `ip`.
**Deux elargissements mesures et ANNULES**, ecrits ici pour que le
prochain ne les retente pas : (1) laisser le socle parler des que le
trie ne prefixe pas la frappe (`trieConnait(cmd, 0)`) fait rendre un
curseur la ou une commande est CACHEE par l'autorisation — six cas de
`tuto-privileges-cisco-verifie` tombent, IOS repondant la un message nu ;
(2) y ajouter « sauf si le socle declare quand meme la frappe » compare
un nombre de MOTS-CLES a un index de JETONS TAPES, deux systemes de
coordonnees differents, et fait tomber `track 2 interface … line-protocol`
depuis le sous-mode `track`. Un troisieme elargissement, plus ancien,
avait coute 102 cas dans 25 fichiers.
**Report** : la bonne question est « le socle possede-t-il ENTIEREMENT
cette branche ? », et y repondre demande de comparer les chemins des
deux moteurs sur les memes positions — c'est-a-dire de savoir combien de
jetons chaque place a consommes. Le socle le sait a l'analyse et ne le
rend pas ; l'exposer est un changement du resultat d'analyse, pas de
cette garde.

### [autorisation] `privilege` ne connait que quatre modes sur les onze d'IOS
`privilege router level 5 network` et `privilege route-map level 5 match`
sont REFUSES au caret ; une vraie machine les accepte. `AuthScope` ne
porte que `exec`, `configure`, `interface` et `line`, ce que le module
declare en toutes lettres depuis toujours — ce n'est donc pas une
surprise, mais c'est un ecart mesure.
**Mesure** : sur routeur ET commutateur, les deux formes ci-dessus
rendent `% Invalid input detected at '^' marker.` avec le curseur sous
le nom du mode, la ou `privilege interface level 8 shutdown` passe.
**Pourquoi ce n'est pas ferme ici** : ce n'est pas la grammaire de la
commande qui manque — la place est une enumeration, y ajouter un mot
coute une ligne — mais le MOTEUR derriere. Un mode de plus veut dire un
espace de nommage de plus dans `CommandLevelTable`, une entree de plus
dans `scopeForMode` (qui traduit le mode de la CLI en espace), et une
regle de plus dans `filterConfigForLevel`, qui attribue une ligne
indentee au bloc qui la porte — sans ces trois, `privilege router level
5 network` serait range et ne gouvernerait rien, c'est-a-dire le defaut
que ce depot passe son temps a refermer. Accepter le mot sans le moteur
serait pire que le refus actuel.

### [cli] `probe-aide-tient-ses-promesses` met trois minutes et flanche sous charge
Mesure : le fichier passe SEUL (20 cas, 188 s de temps de test) et un de
ses cas depasse son delai de 5 s des qu'il tourne dans un lot de 196
fichiers. Ce n'est pas l'aide elle-meme — `cliHelp('ip address ')` coute
30 ms, mesure — mais le laboratoire : chaque cas construit un routeur
Cisco NEUF, et cette construction est ce qui coute. Vingt routeurs par
fichier, plus la pression memoire d'un lot parallele, suffisent a faire
franchir la borne a un cas qui n'a rien de particulier.
**Pourquoi ce n'est pas ferme ici** : la reparation est soit un routeur
PARTAGE entre les cas — donc la question de ce qu'un cas laisse a son
voisin, que ce fichier evite deliberement en repartant de zero — soit
une construction de `CiscoRouter` moins couteuse, qui est un sujet a
elle seule (le constructeur bâtit tous les arbres de commandes, tous les
agents de protocole et tout le socle). Le cout n'a pas bouge avec la
migration au socle : il etait deja de 191 s avant.

### [cli] les declarations d'arguments decrivent, elles ne tranchent pas
Depuis le lot « une plage annoncee est une plage appliquee », un jeton
NUMERIQUE hors d'un intervalle affiche par `?` est refuse. Le reste
d'une declaration ne decide toujours rien : le TYPE (`WORD`, `IP_ADDR`,
`INTERFACE`), les bornes non numeriques, et le nombre d'arguments.
**Mesure** : appliquer les declarations a la lettre fait tomber 215 cas
sur 4077 — `delete flash:jamais.cfg` refuse parce que le type `WORD` est
declare `/^[a-zA-Z0-9_-]+$/` et n'admet ni `:` ni `.` ; `disconnect all`
refuse parce que la place est declaree `<1-16>` alors qu'`all` est un
mot-cle legitime qu'aucune declaration ne mentionne. Restent aussi
acceptes `ip dhcp excluded-address zorglub` et `ip ssh time-out zorglub`,
la ou l'aide annonce `A.B.C.D` et `<1-120>`.
**Pourquoi ce n'est pas ferme** : ce ne sont pas les declarations qui
sont trop faibles mais leur EXACTITUDE qui n'a jamais ete verifiee — il
y en a 190, ecrites pour rendre une aide fidele, jamais pour arbitrer.
Les faire trancher demande de les auditer une par une contre ce que la
commande accepte vraiment, ce qui est un chantier a soi et non
l'extension d'un correctif. La plage numerique a ete prise d'abord parce
que c'est la seule partie d'une declaration qui soit sans ambiguite :
`<1-120>` ne peut pas vouloir dire autre chose. Depuis le lot « une
plage annoncee suit l'etat », une declaration PEUT lire la session
(`rangeIsAdvisory` + `SessionParamRanges`), mais une seule s'en sert —
le numero de groupe HSRP. Depuis le lot « `access-list ?` annonce les
quatre plages d'IOS », une place peut en annoncer PLUSIEURS et n'est
refusee que si la valeur est hors de TOUTES (`alternatives`), ce que les
deux mecanismes de declaration jugent desormais par la meme regle.


### [cli] cinq commandes de fichier repondent en EXEC UTILISATEUR
`dir`, `more`, `pwd`, `delete`, `verify`, `mkdir`, `rmdir` et `squeeze`
repondent aussi bien avant `enable` qu'apres, sur le routeur comme sur
le commutateur.
**Mesure** : sur une machine neuve, sans `enable`, les huit rendent leur
sortie normale au lieu de `% Invalid input detected`.
**Cause** : `registerFileSystemCommands` porte le commentaire inverse
(« Enregistre sur la trie privilegiee uniquement ») et etait appelee avec
la trie BRUTE et non par `scopedTrie`, le mecanisme prevu exactement pour
cela (`PRIVILEGED_EXEC_ONLY`). La declaration au socle a preserve la
portee mesuree plutot que de la changer dans un lot de migration.
**Ce que dit la reference Cisco** : `dir`, `more` et `pwd` sont bien des
commandes d'EXEC utilisateur, et la reference des fondamentaux decrit
aussi `delete` comme « EXEC, privileged EXEC, or diagnostic mode » et
`squeeze` comme « EXEC command » — donc cinq des huit sont conformes.
`verify` est documentee privilegiee ; `mkdir`/`rmdir` sont donnees en
mode chargeur d'amorce sur Catalyst et en EXEC privilegie sur routeur.
**Report** : restreindre la portee change ce que la machine accepte, ce
qu'un lot de migration ne doit pas faire ; et les trois cas restants
demandent chacun une reference propre a la plateforme, la reponse
n'etant pas la meme sur un 2900 et sur un 2960.

### [socle] deux familles sont migrées sur le commutateur VRP
Le pont existe des DEUX côtés : `VRP_SWITCH_MODES` décrit la hiérarchie
des treize vues du commutateur, et `HuaweiSwitchShell` consulte le socle
avant son trie, comme le routeur. Deux familles l'empruntent (`mtu`,
`clock timezone`) ; le reste du vocabulaire du commutateur — `vlan`,
`port-group`, `traffic-*`, `mst-region` — vit toujours sur `CommandTrie`.
**Report** : incrémental par construction, comme côté routeur.

### [socle] trois familles VRP sont migrées sur le routeur
Le pont est branché et exercé par la famille du client DHCP, celle des
paramètres physiques d'interface (`mtu`, `bandwidth`) et celle de
l'horloge (`clock timezone`). Le reste du vocabulaire VRP — plusieurs
centaines d'enregistrements — vit toujours sur `CommandTrie`.
**Report** : la migration est incrémentale par construction ; chaque
famille reprise ferme une part de cette entrée. Ce que la deuxième a
appris : une famille ne vaut d'être migrée que si le socle lui APPORTE
quelque chose — ici l'argument typé, qui a fermé cinq défauts d'un coup —
et il faut RETIRER l'enregistrement du trie en même temps, sans quoi on
laisse deux implémentations dont une morte.

### [cli] `line aux 0` ne persiste que deux reglages sur les huit
Mesure sur un routeur, en configuration : `line aux 0` puis
`exec-timeout 1 0` est ACCEPTE, et `show running-config` ne rend AUCUN
bloc `line aux 0`. Le reglage est perdu, donc non rejoue a l'import
d'une topologie, et rien ne le dit.
**Cause** : `_getAuxLineConfig()` ne porte que `noExec` et
`transportInput` ; le gestionnaire partage des vingt mots-cles de ligne
tombe sur `return ''` pour tous les autres des que la ligne selectionnee
est l'auxiliaire. Le meme reglage tape sous `line console 0` ou
`line vty 0 4` est, lui, retenu et rendu.
**Report** : ce n'est pas la PORTE `line` — qui vient d'etre corrigee et
qui designe desormais correctement l'auxiliaire — mais le MAGASIN de
cette ligne, qui n'a que deux champs. L'etendre veut dire lui donner les
memes champs que la console, donc toucher le rendu de configuration et
la vue `show line` ; c'est un lot a part.

### [cli] la borne de `line tty` est posee par symetrie, pas par mesure
`SORTES_DE_LIGNE` borne `tty` a `<0-15>`, la meme valeur que `vty`.
Console et auxiliaire tiennent de la documentation Cisco (`<0-0>`, un
chassis n'en a qu'une), les seize terminaux virtuels aussi. Pour `tty`,
la borne depend des cartes asynchrones presentes et ce simulateur n'en
modelise aucune : la valeur exacte n'y est donc pas observable.
**Report** : la borne d'avant — aucune — etait la seule certainement
fausse, puisqu'elle laissait poser `line tty 99999`. Celle-ci est
plausible et declaree comme telle plutot que presentee comme mesuree.

### [cli] `spanning-tree vlan <n> priority ?` n'annonce pas sa plage
La branche `vlan` de `spanning-tree` reste un noeud GLOUTON, donc l'aide
y rend la liste du parent (`backbonefast`, `bpdufilter`, …) au lieu de
`<0-61440>`. **La plage est bien APPLIQUEE** — `priority 61441` et
`priority 4097` sont refuses, le second dans les mots d'IOS — seule son
annonce manque.
**Pourquoi ce n'est pas un oubli** : la declarer demande un mot-cle
APRES une place (`vlan <liste> priority <valeur>`), et la valeur depend
du mot-cle — `priority` vaut 0-61440, `hello-time` 1-10, `max-age` 6-40.
Une declaration POSITIONNELLE annoncerait donc une plage fausse pour les
minuteries, ce qui serait pire que l'absence. C'est la migration au
socle qui porte cette forme.

### [cli] la priorite de PORT est ARRONDIE la ou IOS refuse
`spanning-tree port-priority 100` est accepte et l'agent arrondit a 96.
La documentation Cisco donne la plage « 0 a 240, par pas de 16 », et
pour la priorite de PONT — meme formulation — elle precise que toute
autre valeur est REJETEE (`% Bridge Priority must be in increments of
4096.`), ce que ce depot applique desormais.
**Report** : l'arrondi est un choix DEJA pris, ecrit dans le code et
epingle par `stp-prd-fidelity` (« port-priority lands in the high byte
of the port ID, rounded like IOS »), avec pour motif que deux refus pour
une meme saisie seraient un refus de trop. Le renverser sans que l'agent
qui l'a pris le dise ferait tomber son cas ; l'ecart est donc inscrit
ici plutot que tranche unilateralement.

## Routeur Cisco

### [cli] Un mot de trop apres une place declaree retombe sur le glouton du trie
**Constat.** `logging source-interface Gi0/0 extra` est ACCEPTE et rendu
`logging source-interface Gi0/0 extra` dans la configuration — donc rejoue
a l'import d'une topologie. La place est pourtant declaree au socle
(`INTERFACE`, non facultative, une seule), et le socle la refuse
correctement : c'est le glouton `logging` du TRIE qui sert la frappe
ensuite et joint le reste.

**Ce que ce n'est pas.** Ni la declaration ni le type ne sont en cause —
`logging source-interface zorglub` est bien refuse depuis le lot des
places d'interface. Ce qui manque est la regle « le socle a REFUSE cette
ligne, le trie ne la reprend pas », voisine de celle que
`tryMigratedCommand` porte deja pour `incomplete`/`invalid` et pour le
repli par heritage. La poser demande de distinguer « le socle ne connait
pas ce chemin » de « le socle le connait et refuse cet argument », ce que
`MatchResult.refusePar` sait deja dire pour les plages.

### [cli] `ip flow-export source` et `ip tftp source-interface`
**Constat.** `ip flow-export source zorglub` est accepte et rendu dans la
configuration : ce chemin est un noeud glouton du trie, sans place
declaree, donc la regle du lot des places d'interface ne l'atteint pas.
`ip tftp source-interface <iface>` — commande reelle d'IOS — n'existe pas
du tout et repond le caret.


### [fhrp] Un Catalyst RENDS trois vues FHRP qu'aucune de ses commandes ne peut peupler
**Constat.** `CiscoSwitchShell` porte `show standby`, `show vrrp` et
`show glbp`, qui lisent les VRAIS agents du commutateur, et il n'existe
AUCUNE commande de configuration derriere : `standby 1 ip …`, `vrrp 2 ip
…` et `glbp 3 ip …` sont refuses en vue d'interface sur un Catalyst.
Les trois vues repondent donc toujours vide, quel que soit le
laboratoire, et rien ne le dit.

**Comment cela a ete mesure.** En ecrivant le laboratoire de
`probe-vues-fhrp-filtrent-vraiment` : sa moitie commutateur ne peut pas
etre batie par la CLI et passe par `ensureGroup`/`setVip` sur les
agents — c'est-a-dire exactement ce que les trois familles de commandes
appelleraient si elles existaient.

**Pourquoi ce n'est pas ferme ici.** Ecrire les trois familles est un
lot a soi : un Catalyst L3 configure HSRP sur une SVI, avec sa version,
sa preemption, son suivi d'objets et son rendu dans la configuration —
c'est-a-dire le pendant complet de `CiscoHsrpCommands` et
`CiscoVrrpGlbpCommands`, qui sont ecrites pour un `Router`. Ces deux
fichiers portent la remarque « Router-only : kept out of the shared base
to avoid shadowing and respect the L2/L3 split », donc le partage
demande d'abord de trancher ce que le commutateur L3 a le droit de lire.

### [fhrp] Les filtres documentes que les vues `show` ne savent pas encore lire
**Constat.** Depuis que ces vues refusent ce qu'elles ne lisent pas, les
formes suivantes — toutes documentees par Cisco — repondent le caret au
lieu de filtrer. Avant, elles etaient acceptees et rendaient TOUT, ce
qui etait pire ; les refuser est le bon defaut, mais la matiere manque :

- `show glbp <groupe> <etat>` : le mot d'etat (`active`, `standby`,
  `listen`, `init`) est un filtre supplementaire de GLBP.
- `show bfd neighbors client <nom>` et `show bfd neighbors ipv4 <ip>` :
  le premier demande la liste des protocoles ENREGISTRES aupres d'une
  session, que `BfdSessionRuntime` ne porte pas.
- `show track interface`, `show track ip route`, `show track resolution`
  et `show track timers` : quatre vues distinctes, chacune avec son
  rendu.

### [bfd] Le bloc de detail omet trois lignes d'IOS, faute de mesure derriere
**Constat.** `show bfd neighbors details` rend desormais quatre lignes
par session, toutes LUES sur `BfdSessionRuntime`. Trois lignes du vrai
IOS manquent : `Holdown (hits): 900(0), Hello (hits): 300(0)` (le moteur
ne compte pas les depassements), `Registered protocols: OSPF` (aucun
client n'est enregistre aupres d'une session) et `Uptime: 00:00:03`
(`lastTransitionMs` existe, mais l'horloge du routeur n'est pas lue
ici). Les ecrire avec des zeros annoncerait une mesure qui n'a pas lieu.


### [acl] GRE n'est pas eprouvable sur un routeur Cisco
La matrice « chaque protocole a son transport » couvre OSPF, EIGRP, RIP,
BGP, DHCP et IPsec, et laisse GRE dehors.
**Mesure** : le moteur d'encapsulation (`GreAgent`) est reel mais n'est
cable que pour la commande Linux `ip tunnel` ; la CLI Cisco
`tunnel source` / `tunnel destination` ne remplit aucune table lue par
le plan de donnees. Un cas GRE sur routeur Cisco mesurerait donc
l'absence du tunnel, pas la liste.
**Report** : c'est le manquement GRE deja connu (`docs/roadmap.md`
§14.5), pas un defaut d'ACL. La couture d'apres-liste posee ici
(`receiveControlPlaneIpv4`) accueille deja GRE, donc le jour ou le
tunnel Cisco transporte, la liste le verra sans autre changement.

### [acl/ipsec] l'autre moitie de « Crypto Access Check on Clear-Text Packets »
La moitie ENTRANTE est fermee : une liste `in` ne rejuge plus le paquet
dechiffre, ni les paquets que le routeur EMET. Reste la moitie
SORTANTE de la meme fonction d'IOS 12.3(8)T — le paquet en clair est
encore controle contre la liste SORTANTE AVANT chiffrement, la ou une
machine moderne y soumet le paquet CHIFFRE.
**Mesure** : `forwardPacket` evalue `getInterfaceACL(route.iface, 'out')`
puis chiffre ; les deux etapes sont dans cet ordre dans le corps de la
methode. Une liste sortante `deny esp any any` ne voit donc rien alors
qu'une vraie machine refuserait le tunnel.
**Report** : inverser les deux deplace le chiffrement dans le pipeline
au lieu d'ajouter une garde, et le chiffrement est suivi d'une
re-entree qui reroute le paquet — donc la liste sortante de l'interface
FINALEMENT choisie n'est pas forcement celle qu'on vient d'evaluer.
C'est une reorganisation de `forwardPacket`, pas un parametre.

### [acl/ipsec] les listes declarees SOUS la crypto map n'existent pas
`set ip access-group <n> in|out` est la maniere moderne de filtrer le
trafic en clair d'un tunnel, celle qu'IOS 12.3(8)T offre en echange du
double controle qu'il retire. La commande n'est pas reconnue.
**Mesure** : `set ip access-group 150 in` sous `crypto map CMAP 10
ipsec-isakmp` repond `% Invalid input detected`.
**Report** : demande un point de filtrage propre au tunnel, la ou le
plan de donnees ne connait aujourd'hui que les listes d'INTERFACE.

### [cli] un sous-mode atteint les commandes GLOBALES, et `show` marche sans `do`
Mesure sur un Catalyst en `config-if` : `hostname ZORGLUB`,
`dot1x system-auth-control` et `ip finger` sont ACCEPTES, et
`show dot1x` comme `show version` repondent en configuration sans `do`.
Un vrai IOS refuse les trois premiers (`% Invalid input`) et exige `do`
pour les deux dernieres.
**Ce qui le produit** : deux mecanismes distincts, et c'est pour cela
que ce n'est pas un correctif d'une ligne — le socle admet une commande
dont le mode est un ANCETRE du mode courant (`CommandTable.modeAdmits`
lit `session.configAncestors()`), et le shell a par ailleurs un repli
qui laisse une vue repondre en configuration.
**Pourquoi ce n'est pas ferme** : la regle des ancetres est ce qui rend
atteignables, depuis un sous-mode, les familles que le socle declare en
`config` — la fermer d'un coup demanderait de declarer explicitement
tous les modes de chaque famille migree, donc de rouvrir toutes les
migrations faites. Et le repli de `show` est probablement voulu : un
laboratoire tape `show running-config` sans quitter la configuration a
longueur de temps. A trancher AVANT que le trie ne disparaisse, pas
apres.

### [cli] un prefixe ambigu est-il tranche par le mot SUIVANT ?
Le socle resout un mot-cle ambigu par le mot SUIVANT
(`CommandParser.accepteEnsuite`) : `switchport port-security ma 4`
designe `maximum`, la seule branche qui accepte un nombre, et
`clear`/`clock` se departagent de la meme facon. La regle est ecrite et
testee (`clear-family-slice.test.ts`).
**Le doute, mesure et non tranche** : un vrai IOS repond
`% Ambiguous command:  "cl arp"` en ECHOANT la ligne entiere, ce qui
suggere qu'il decide au premier mot sans regarder la suite. Neutraliser
le regard en avant fait tomber exactement 3 cas sur 2590, tous de cette
suite-la — donc le choix est bien isole.
**Pourquoi ce n'est pas ferme** : il faut une transcription de vraie
machine pour trancher, et `cisco.com` est bloque par le mandataire de
sortie. Les deux comportements sont defendables ; ce qui ne le serait
pas, c'est que l'aide et l'execution ne suivent pas la meme regle.


### [acl] deux magasins modelisent « un groupe nomme d'adresses »
`ACLEngine.ObjectGroup` (membres INLINE : `host <ip>`,
`<reseau> <masque>`, `any`, compares en echec ferme par
`objectGroupMatches`) et `firewall/model/ObjectStore.ObjectGroup`
(membres NOMMES, imbrication, detection de recursion, resolution
FQDN/pays/etiquettes) decrivent le meme concept avec deux modeles de
membre — et portent le MEME nom de type dans deux modules, ce qui est en
soi un piege de lecture.
**Mesure** : `object-group network SERVEURS` sur un routeur et sur un
ASA remplissent deux magasins sans rapport.
**Pourquoi ce n'est pas ferme** : fondre le premier dans le second
demande de synthetiser un objet anonyme par membre inline et de
reconstruire les lignes d'IOS a l'affichage. En echange, l'imbrication
(`group-object`) deviendrait possible. C'est un chantier a soi, pas
l'extension du correctif qui a rendu le groupe evaluable.

### [acl] deux formes du sous-mode `object-group` restent refusees
La ligne `<reseau> <masque>` SANS mot-cle initial, qu'un vrai IOS
accepte a l'interieur du sous-mode, est refusee : la table du socle
comme le trie indexent par le premier mot, et une ligne qui commence par
une adresse n'en a pas. `network <reseau> <masque>` est exigee.
`group-object <nom>` est refusee plutot que rangee, faute de resolution
de l'imbrication : ranger un membre que la comparaison ne lit pas ferait
d'une ACE citant ce groupe une regle PLUS ETROITE que ce que
l'operateur a ecrit.
**Report** : la premiere demande une entree indexee autrement que par un
mot-cle ; la seconde demande l'entree precedente.

### [acl] le sous-mode `object-group` n'existe pas sur le commutateur
`CiscoSwitchShell` n'a pas de moteur d'ACL a alimenter — son
`getVaclEngine()` est un autre magasin — donc `object-group network` est
declare sur le seul routeur, contre l'uniformite visee entre
equipements Cisco.
**Report** : demande de choisir ce qu'un groupe veut dire pour une VACL
avant de le declarer.

### [ospf] ce que montre OSPF sur deux routeurs Cisco cables en Ethernet (R-AKWA / R-ISP, aire 0, un /28)
**Mesure** : la topologie d'un utilisateur importee par `importTopology`,
`router ospf 1` + `network … area 0` des deux cotes, horloge virtuelle quand
on veut laisser passer le temps. Le voisinage passe a FULL, R-AKWA est DR
(configure le premier, pas de preemption), R-ISP apprend les quatre LAN en
`O [110/2]`, `ping` et `traceroute` de bout en bout, l'echec d'aire / de hello
/ d'authentification se voit dans `%OSPF-4-ERRRCV` et tombe a 40 s
(`InactivityTimer`). Ce qui sonne faux :
- OSPFv3 : deux routeurs relies par un cable direct, sans horloge, s'elisent
  CHACUN DR (R1 voit `dr = 1.1.1.1`, R2 `dr = 2.2.2.2`, BDR `0.0.0.0`).
  L'accelerateur de WaitTimer de `v3AutoConverge` elit pendant que le voisin
  est encore en Init (exclu des candidats) et `processHello` de
  `OSPFv3Engine` ne relance pas l'election sur NbrChange (RFC 2328 §9.2, ce
  que fait `processHello` de `OSPFEngine`) ; la voie « commutateur + horloge »
  elit une fois les voisins connus et reste juste. Non ferme : relancer
  l'election exige de reevaluer les adjacences (AdjOK), que la voie
  rapide vers Full de v3 (`shouldFormAdjacency`) ne fait pas.
- L'authentification OSPF n'a que deux etats (`authType` 0 / 1 / 2) et
  l'AIRE n'est jamais lue : `area 0 authentication message-digest` est
  range par `setAreaAuthentication` et rendu, mais le moteur ne lit pas
  `OSPFArea.authentication` — une interface sans commande `ip ospf
  authentication` devrait heriter de celle de son aire (« the area default
  is null authentication », ios-ip-routing-ospf-command-reference-2024.pdf,
  `ip ospf authentication`). Dans le meme gestionnaire, `ip ospf
  authentication null` (qui doit ecraser l'aire) et `ip ospf authentication
  key-chain NOM` sont acceptes et ignores : le premier est lu comme
  `simple`, le second aussi, et `null` tape apres `message-digest` ne
  change rien. Le `null` explicite exige un etat « non configure » distinct
  de « null » pour l'heritage ET pour rendre la ligne tapee ; `key-chain`
  exige le sous-systeme de chaines de cles (algorithmes HMAC-SHA) que
  l'OSPF ne lit pas. Mesure par `show running-config` apres la serie de
  commandes ci-dessus.
- Le condense MD5 d'OSPF (`OspfCryptographicAuth`) couvre la serialisation
  canonique de l'objet paquet : le simulateur n'a pas de codec binaire
  OSPF, donc la disposition d'octets de la RFC 2328 Appendix D (en-tete de
  24 octets, champ d'authentification de 8, condense de 16 apres le
  paquet) n'est pas reproduite. Rien ne l'interopere avec un vrai routeur.
- `default-information originate [always] [metric] [metric-type] [route-map]`
  est evalue (metrique, type, existence de la route par defaut, retrait de
  la LSA, rendu en running-config, ligne ASBR), mais la ROUTE-MAP n'est que
  rangee et rendue : elle dispense la route par defaut d'exister et fait
  ignorer `always` (ce que dit la reference OSPF de Cisco), et ses clauses
  `match` ne sont evaluees nulle part — le simulateur n'a aucun evaluateur
  de route-map (BGP `neighbor … route-map` et `redistribute … route-map`
  sont dans le meme cas). La reference ne dit pas non plus CONTRE QUOI la
  clause est jugee. Meme famille, mesuree dans `originateRedistributedRoutes` :
  `redistribute static metric N` et `subnets` sont ranges et ignores (metrique
  20 en dur), `default-metric` ne sert qu'a `default-information`, et
  `redistribute eigrp|bgp|isis|ospf` est accepte sans rien ranger.
- Huawei `default-route-advertise [always] [cost n] [type 1|2]` evalue
  maintenant ses trois mots, mais ses valeurs par defaut (cout 1, type 2)
  sont celles que le code portait deja : `official_docs/` n'a aucune
  reference Huawei, donc rien ne les atteste.
- `show ip ospf database` : la section « Type-5 AS External Link States »
  porte les cinq colonnes que la reference decrit (Link ID, ADV Router, Age,
  Seq#, Checksum) et PAS la colonne Tag, qu'aucun exemple officiel ne montre.
  La reference montre aussi `database external` SANS `detail` comme un bloc
  detaille par LSA (`Metric Type`, `TOS: 0`, `Metric:`…) ; le simulateur
  imprime un tableau et ne filtre pas sur un `<ls-id>` tape. `show ip ospf`
  n'imprime ni les trois lignes `Supports …` ni le bloc `Redistributing
  External Routes from,` (le seul exemple officiel est
  `static, includes subnets in redistribution`).
- `show ip ospf interface brief` ecrit l'etat `DROTH` pour un routeur ni DR
  ni BDR. Aucune source atteignable ne l'atteste : ni les PDF de
  `official_docs/` (le seul exemple officiel montre `LOOP` et `P2P`), ni les
  captures de vrais IOS de `ntc-templates` et de `genieparser` (`LOOP`,
  `P2P`, `BDR`, `DR`, `DOWN`), et les pages de reference (cisco.com,
  community.cisco.com, netstuts.com) sont refusees par la politique reseau de
  la session. La largeur de la colonne `State` (5 caracteres) tient `DROTH`
  sans l'imposer. A verifier sur une capture avant d'y toucher. A l'inverse,
  la table de `show ip ospf neighbor` (priorite alignee a droite sous
  `Pri`, `State` a la colonne 22, `Dead Time` a 38, `Address` a 50,
  `Interface` a 66) est celle de la capture IOS
  `ntc-templates/tests/cisco_ios/show_ip_ospf_neighbor`, et les roles
  `FULL/DR`, `FULL/BDR`, `FULL/-` y figurent aussi.
**Pourquoi ce n'est pas ferme** : relever, pas corriger — l'exploration
etait demandee sans correctif. Chaque point a une sonde evidente
(`showIpOspfNeighbor` lit deja `iface.dr` / `n.neighborDR`).

## Pare-feu FortiGate

### [interface] `allowaccess` du PROFIL n'est applique a personne
**Constat.** `FORTIGATE_60F_PORTS` declare `allowaccess` sur `port1`
(`ping https ssh http fgfm`) et sur `wan1` (`ping`), et le constructeur
de `Firewall` ne lit que `ip`/`mask` de ces declarations. Le magasin du
plan de gestion reste donc VIDE a la sortie d'usine, alors que
`show system interface port1` rend bien la ligne `set allowaccess ...`
— deux reponses a la meme question sur la meme machine.

**Mesure.** Machine d'usine, aucune commande tapee :
`allowedAccessOn('port1')` rend `[]` pendant que la configuration rendue
annonce cinq services. Le defaut n'est pas visible aujourd'hui parce que
`ManagementPlane.allowsAccess` rend `true` quand l'interface n'est pas
declaree — l'absence est donc PERMISSIVE, et tout passe.

**Report.** Appliquer la declaration RESTREINT pour de bon : `wan1`
n'accepterait plus que `ping`, donc ssh et https sur `wan1` cesseraient
de repondre. C'est le comportement d'un vrai FortiGate, mais c'est un
changement du plan de GESTION et non de la relation interface/port que
le lot courant referme, et il demande de reprendre les laboratoires qui
joignent l'administration par une interface WAN.

### [vdom] `set vdom-mode split-vdom` est accepte et se comporte comme multi-vdom
**Constat.** `vdom-mode` accepte trois valeurs. `no-vdom` et `multi-vdom`
sont honorees ; `split-vdom` est range et se replie sur `multi-vdom` —
`applyGlobalSettings` calcule `multiVdom: object.effective('vdom-mode')[0]
!== 'no-vdom'`, donc la troisieme valeur n'a AUCUN mecanisme derriere
elle. C'est la famille « accepte et inerte » que ce module referme
partout ailleurs.

**Mesure.** Le mode split-task d'un vrai FortiGate cree exactement DEUX
VDOM, `root` (gestion) et `FG-traffic` (trafic), refuse d'en creer un
troisieme, place toutes les interfaces dans `root` au depart, et
interdit a `root` de traiter du trafic. Rien de tout cela n'existe ici :
`config vdom` en cree autant qu'on veut et `root` route comme les
autres.

**Pourquoi ce n'est pas ferme.** Les deux corrections possibles — lui
donner son mecanisme, ou le REFUSER en nommant la raison — dependent de
la meme question, et les sources se contredisent : une source secondaire
affirme que le mode split-task est retire depuis FortiOS 7.2.0 et
remplace par un type de VDOM nomme `Admin`, tandis que la documentation
Fortinet decrit encore deux modes de VDOM de 6.2 a 7.6. Le profil de ce
depot annonce 7.6.3. Se tromper de sens ferait soit inventer un
mecanisme que la vraie machine n'a plus, soit refuser une commande
qu'elle accepte — les deux sont pires que l'etat actuel, qui est au
moins honnete sur son perimetre. Trancher demande la page
`split-task-vdom-mode` de la 7.6 ou une vraie machine ; les pages
atteintes depuis ce reseau sont des sommaires de navigation.

**Ferme en phase 19, et sans rapport avec la question ci-dessus** :
`vdom-mode` est une commande CACHEE sur un vrai 7.4/7.6 — absente de
`show`, de `show full` et de la liste du `?`. Elle l'est desormais ici
aussi, tout en restant acceptee et honoree.

### [vip] `set type dns-translation` est refuse faute de relais DNS de transit
**Constat.** `config firewall vip` accepte trois types. `static-nat` et
`fqdn` sont commis pour de bon (phases 15a/15b) ; `dns-translation` est
REFUSE, en nommant ce qui manque, plutôt que laissé accepté et inerte.

**Mesure.** Un VIP `dns-translation` de FortiOS observe les réponses DNS
qui **traversent** le pare-feu : quand une réponse contient une adresse
de `mappedip`, elle est réécrite vers une adresse libre de la plage
`extip`, le mappage est retenu avec `dns-mapping-ttl`, et le DNAT
s'applique ensuite quand le client compose l'adresse externe. Vérifié
contre la documentation Fortinet, pas de mémoire.

**Pourquoi ce n'est pas fermé.** Il manque UNE brique nommable : un
relais applicatif (ALG) DNS sur le chemin de **transit**. Ce qui existe
déjà et servira : `decodeDnsMessage`/`encodeDnsMessage`, que
`ContentInspector` du pare-feu emploie déjà pour lire une question DNS ;
`FirewallDnsClient` pour le côté client. Ce qui manque est le point
d'accroche qui laisse RÉÉCRIRE un enregistrement A dans une réponse en
transit puis la réémettre, plus la table de mappages dynamiques et son
TTL. C'est un sujet à lui seul, pas une extension bornée du VIP, d'où le
refus explicite en attendant.

**Manque aussi, de la même famille** : `dns-mapping-ttl` (attribut du
type `dns-translation`, donc sans objet tant que le type est refusé).

**Corrigé le 2026-08-23** : cette entrée affirmait aussi que le type
`server-load-balance` « n'a aucune brique existante à réutiliser ».
C'était FAUX, et la phase 20 l'a fermé en s'appuyant sur trois briques
qui existaient — le point d'accroche unique du DNAT (qui inscrit déjà
son choix dans la session, donc la persistance était gratuite),
`FirewallPing` et `dialTcp`.

### [durcissement] `config system replacemsg` ne porte que le groupe `admin`
Un vrai FortiGate en a une vingtaine (`auth`, `http`, `ftp`, `mail`,
`spam`, `alertmail`, `sslvpn`, `nac-quar`, `traffic-quota`...).
**Mesure** : `config system replacemsg auth ...` rend
`unknown configuration path`.
**Report** : les autres groupes decrivent des pages servies par des
fonctions que ce pare-feu n'a pas toutes, et une table acceptee dont le
texte n'est affiche nulle part serait le decor que ce depot passe son temps
a defaire. Le groupe `admin` est ecrit parce que ses deux messages sont
VRAIMENT affiches.

### [message] le code de retour est `-61` pour tout refus
Un vrai FortiGate distingue les codes : la transcription du refus au niveau
de la source de donnees (community.fortinet.com, « Conflict when adding
referenced interfaces that are part of SD-WAN to a zone ») porte
`Command fail. Return code -3` sous `entry not found in datasource` /
`value parse error before 'wan1'`, alors que ce module rend `-61` pour
tous ses refus.
**Mesure** : `FORTI_COMMAND_FAIL` est une constante unique
(`vendors/fortios/FortiMessages.ts:1`), lue par les vingt-huit messages du
module ; les deux LIGNES de texte au-dessus, elles, sont bien celles de la
vraie machine.
**Report** : apparier un code par famille de message demande une capture
par famille, et je n'en ai qu'une. Poser `-3` sur ce seul message ferait
cohabiter deux codes sans savoir si les vingt-sept autres sont justes ;
poser `-3` partout remplacerait une valeur uniforme fausse par une autre.
La correction est un releve de transcriptions, pas une decision de code.

### [rendu] `show <table singleton>` rend un bloc vide
`show system global` sur une machine d'usine rend `config system global`
suivi de `end`, sans une ligne entre les deux. La sauvegarde complete, elle,
omet correctement la table vide.
**Mesure** : `show system global` sur une machine neuve ; comparer avec
`execute backup config`, qui ne porte pas la table.
**Report** : deux rendus de la meme table decident differemment de ce
qu'est une table vide. Les unifier est juste, mais toucher au rendu de
`show` demande de verifier ce qu'un vrai FortiGate ecrit pour chaque
singleton — la mesure n'est pas faite.

### [ha] l'ARP GRATUIT du basculement n'est pas emis
L'adresse MAC virtuelle de grappe, que cette entree reclamait, EXISTE
desormais : `clusterVirtualMac` implante la formule de Fortinet
(`<prefixe>:<group-id % 256>:<vcluster + index>`, les quatre tranches de
group-id, les deux clusters virtuels), `applyClusterVirtualMacs` la pose
sur le port, et les deux membres la portent — `probe-pare-feu-filtre-au-
niveau-lien` epingle `00:09:0f:09:00:00` et l'egalite entre les deux
membres. **La prevision de report etait fausse, et c'est instructif** :
elle annoncait qu'il faudrait une SECONDE adresse sur `Port` et une
retouche de l'apprentissage MAC de tous les commutateurs du projet. Ni
l'un ni l'autre — une adresse virtuelle n'est pas une seconde adresse,
c'est l'adresse que l'interface PRESENTE, donc poser celle du port a
suffi et aucun commutateur n'a bouge.

Reste ouvert : **l'ARP gratuit**. Un vrai FortiGate, en devenant
primaire, emet une rafale d'ARP gratuits pour que les commutateurs
reapprennent l'adresse virtuelle sur SON port.
**Mesure** : `grep -rn "gratuitous\|garp"` sur `devices/firewall/` ne
rend rien ; apres bascule, le commutateur voisin garde l'adresse
virtuelle apprise sur le port de l'ancien primaire jusqu'a ce que le
nouveau emette quelque chose de lui-meme.
**Pourquoi ce n'est pas ferme ici** : le basculement fonctionne sans lui
dans ce simulateur, parce que le nouveau primaire emet des sa premiere
reponse et que la table du commutateur se corrige alors. L'ARP gratuit
change le DELAI, pas l'issue — et un delai n'est observable que sous une
horloge que les laboratoires de grappe n'avancent pas aujourd'hui.

### [windows] client VPN integre : ce que `rasdial` ne compose pas encore, et ses textes non sources
Etapes A, B et C fermees le 2026-12-17 : `rasdial` compose IKEv2 avec
EAP-MSCHAPv2 sur le fil (moteur `ipsec/IPSecEngine.ts`, `windows/ras/`),
le FortiGate repond `set eap enable` avec certificat, sonde
`probe-windows-rasdial-ikev2-eap-fortigate`. Reste ouvert :
- tunnels `Pptp`, `L2tp`, `Sstp` (et le repli d'`Automatic` au-dela
  d'IKEv2) : `rasdial` refuse en nommant le type ; il manque le transport
  (GRE + PPP, L2TP/IPsec, SSTP sur TLS) ;
- `MachineCertificate` et un EAP autre que MSCHAPv2 (EAP-TLS, PEAP decrits
  par `-EapConfigXmlStream`) : refuses en le nommant ;
- mot de passe `*`, `/callback`, `/phonebook`, `/prefixsuffix` : refuses (« this simulator does not implement ... ») ;
- Windows exige l'EKU Server Authentication sur le certificat du serveur :
  non verifiee (la chaine et le nom le sont) ;
- l'adaptateur PPP est rendu par `ipconfig` (bloc de la doc Azure P2S) mais
  Get-NetAdapter, `route print` et `netsh` le montrent comme une carte
  ordinaire : leur rendu d'un adaptateur PPP n'est pas source ;
- pas de metrique d'interface dans la table de routage : la route par
  defaut du VPN est placee devant celle de la carte, a metrique egale (0) ;
- en tunnel partage, Windows ajoute aussi la route de classe de l'adresse
  attribuee (sauf `DisableClassBasedDefaultRoute`) : non modelisee, seules
  les routes du profil (`Add-VpnConnectionRoute`) passent par le tunnel.
Textes non atteints, donc choisis et nommes ici : `rasdial` sans argument
quand PLUSIEURS connexions sont etablies (les captures n'en montrent qu'une ;
le simulateur ecrit `Connected to` une fois, puis un nom par ligne) ; la
sortie d'un `/disconnect` reussi (`Command completed successfully.`, lue dans
un extrait de recherche mais pas sur une page ouverte) ; la passerelle de l'adaptateur PPP en tunnel complet (vide, comme
le tunnel partage de la doc Azure) ; les propositions ESP par defaut de
Windows (le simulateur reprend DES3/SHA1 de la phase IKE, sans PFS) ;
l'erreur quand le serveur ne donne pas d'adresse (13868) ou quand aucune
route ne mene au serveur (809) ; le libelle propre du fournisseur CIM pour
un profil absent ou un doublon (texte RAS 623 et texte systeme 183) et les
invites de confirmation sans `-Force` (refus non interactif).

### [linux] le corpus coreutils fige une date : `date +%Y%m%d%q` rougit chaque jour
Mesure le 2026-12-17 : `probe-linux-coreutils-differential` echoue sur la
ligne 160 (`date +%Y%m%d%q`), sur la base comme avec ce changement. La
capture `ubuntu-24.04-coreutils-capture.json` a ete prise le 2026-12-11
(`202612114`) et le simulateur rend la date du jour (`202612174`). La
rejouer exige soit l'horloge simulee calee sur la date de la capture, soit
une sortie comparee sans la date ; non ferme ici (hors du client VPN).

### [ipsec] AH ne porte aucun ICV : l'integrite qu'il annonce n'est pas verifiee
Lu dans le moteur le 2026-12-16 (`ipsec/IPSecEngine.ts`, `core/types.ts`) :
`AHPacket` n'a que `spi`, `sequenceNumber` et `innerPacket`, et les trois
sites qui l'emettent (AH seul, AH autour d'ESP, multicast) n'y mettent
aucune valeur d'integrite. `deriveCryptoKeys` derive bien `ahAuthKey` et
`show crypto ipsec sa` affiche `AH authentication: hmac-sha-256`, mais
la cle ne sert a rien : un paquet AH altere en transit est accepte. ESP,
lui, calcule et verifie son ICV (HMAC-MD5, SHA-1, SHA-256, SHA-384,
SHA-512). Non ferme dans le chantier des propositions FortiOS (FortiOS ne
propose pas AH) : il faut un champ `icv` sur `AHPacket`, l'ICV de la RFC
4302 sur les champs immuables de l'en-tete IP exterieur, sa verification
a la reception, et une sonde qui altere un paquet en transit.

### [strongswan] `ipsec up` n'imprime pas les lignes de paquets (`generating`, `sending packet`, `parsed`)
Le demon charon d'un poste Linux negocie reellement (UDP 500/4500, ESP sur
le fil, IP virtuelle, table 220), et `ipsec up` imprime les lignes d'etat
que le bus relaie a stroke, portees de strongSwan 5.9.5. Il n'imprime pas
les lignes DBG1 de paquets (`generating AGGRESSIVE request 0 [ SA KE No ID
V V V V ]`, `sending packet: from ... (N bytes)`, `received packet`,
`parsed ... response`), ni au terminal ni dans syslog (groupes ENC et NET
de `sys_logger.c`) : le moteur IKE partage negocie en UN aller-retour
d'objets (`offer`/`accept`, XAuth et mode-config compris), pas en
messages RFC 2409 / RFC 7296, si bien que ces lignes contrediraient ce
qu'une capture montre.
**Mesure** : `sudo ipsec up siege` contre un FortiGate dial-up imprime 11
lignes d'etat ; une capture sur le WAN voit 2 datagrammes IKE.
**Report** : il faut d'abord decomposer l'IKEv1 du moteur en echanges
reels (3 messages agressifs, transactions XAuth/mode-config, mode
rapide), ce qui touche les routeurs et le pare-feu qui le partagent.

### [xfrm] ce que le noyau Linux du simulateur refuse encore
`ip xfrm` et le chemin de donnees sont ceux d'IPv4 et d'ESP. IPv6 repond
« Address family not supported by protocol », `proto ah` et `proto comp`
« Protocol not supported » (l'ICV d'AH est l'entree AH de ce fichier),
`mark`, `if_id`, `ctx`, `coa`, `offload`, `output-mark`, `tfcpad`,
`extra-flag`, `allocspi`, `policy set` et la cle GRE d'un selecteur
« Operation not supported », et `-m policy --next` est une option
inconnue. `type=passthrough|drop` de strongSwan n'installe pas de
politique.
**Mesure** : `ip xfrm state add src 2001:db8::1 ...` sort 2.
**Report** : chacun demande sa brique (chemin IPv6 d'ESP, marque portee par
le paquet jusqu'a la recherche de politique, interfaces xfrm).

### [strongswan] verbes de `ipsec` non construits, EAP autre que MSCHAPv2
`listalgs`, `listpubkeys`, `listcrls` et les autres `list*` que
`listcerts`/`listcacerts`, `listplugins`, `listcounters`, `resetcounters`,
`down-srcip`, `stroke`, `scepclient` et `pki` repondent « unknown command »
alors que le vrai script les connait. `leftauth=eap-mschapv2` (et `eap`)
avec `rightauth=pubkey` est negocie depuis le 2026-12-17 (sonde
`probe-strongswan-eap-mschapv2-fortigate`) ; restent hors du chemin EAP :
les autres methodes (`eap-md5`, `eap-tls`, `eap-peap`, `eap-ttls`,
`eap-radius`), `rightauth=psk` avec un client EAP, et l'IKEv1 (refuses par
« configuration uses unsupported authentication »). Aucune
CRL de `/etc/ipsec.d/crls` n'est consultee (le statut d'un certificat est
toujours « not available »), et l'identite affichee d'une extremite
`%defaultroute` sans `leftid` est omise dans `statusall` la ou stroke
ecrirait sans doute `[%any]` (non mesure). `keyingtries=%forever` est
borne a trois essais, faute de quoi `ipsec up` ne rendrait jamais la main.
**Mesure** : `sudo ipsec listalgs` repond `/usr/sbin/ipsec: unknown
command`, sortie 2.
**Report** : chacun demande sa brique (inventaire d'algorithmes du
moteur, methodes EAP du moteur).

### [identite] `diagnose firewall auth list` ne rend pas la ligne `flag(...)`
Une vraie machine ecrit `flag(10): auth` ou `flag(30): radius idle` — un
masque de bits decrivant l'etat de la session d'authentification. La vue
rend desormais `expire:` et `allow-idle:`, qui sont des MESURES, mais pas
le drapeau : ce depot n'a aucun masque de bits derriere cet etat, et
recopier `flag(10)` serait afficher un nombre que rien ne soutient.
**Mesure** : `diagnose firewall auth list` rend l'adresse, le nom, le
type, la duree, l'inactivite, l'expiration, les compteurs et les groupes.
**Report** : il faudrait d'abord modeliser les etats qu'un drapeau
distingue (`auth`, `idle`, `radius`, `src_idle`), ce qui est un sujet a
part.

### [transport] le pare-feu n'a pas de client NTP ni de sauvegarde de configuration
La couche de socket UDP existe desormais (`getUdpEndpoint()`), donc les
deux commandes qu'elle debloquait restent a ecrire : `execute backup
config tftp` / `execute restore config tftp` et un vrai client NTP —
`set ntpserver` est range et rendu, et aucun paquet ne part.
**Mesure** : `execute backup config tftp cfg 192.168.10.10` repond
`Unknown action` ; `diagnose sys ntp status` ne rend aucune association
mesuree.
**Report** : la sauvegarde suppose de decider CE que le fichier contient
(la sortie de `show` complet, chiffree ou non) ; le client NTP est un
sujet a part, et le moteur `src/network/ntp/` est ecrit contre `EndHost`
comme `TftpClientSession` l'etait — il lui faut le meme port etroit.

### [inspection] la charge processeur est DECLAREE, pas mesuree
`get system performance status` et `diagnose sys top` lisent maintenant
les MEMES faits (`diag/systemLoad.ts`), donc les deux vues ne peuvent
plus se contredire — mais ces faits sont constants : 100 % de repos et
zero octet de memoire utilise. L'etape 10 du TP 15 demande d'observer la
charge monter avec l'inspection profonde ; elle ne monte pas.
**Mesure** : ouvrir dix sessions HTTPS a travers un profil
`deep-inspection` ne change pas une ligne de `get system performance
status`.
**Report** : il n'existe aucun modele de cout processeur dans ce
simulateur ; en inventer un ferait afficher un chiffre que rien ne
soutient. Le meme raisonnement que `NO_WIRE_CLOCK` pour les limiteurs de
debit.

### [tls] l'inspection profonde relaie un aller-retour a la fois
`SslDeepInspection.terminate()` dechiffre l'ecriture du client, la
rechiffre vers le serveur, attend la reponse dans le meme tour et la
renvoie. Cela suffit a HTTP/1.1 en mode requete-reponse (c'est ainsi que
`HttpsClientSession` ecrit deja), mais une session qui recevrait du
serveur sans que le client ait ecrit, ou deux requetes en pipeline, ne
sont pas relayees.
**Mesure** : le TP 15 passe parce que `openssl s_client` et `curl`
ecrivent avant de lire.
**Report** : le relai bidirectionnel permanent demande une boucle
d'evenements que la livraison synchrone de trames ne fournit pas ici ;
c'est le meme plafond que le relai `portproxy` de Windows.

### [dns] `dns-service default` : la semantique exacte n'est pas verifiee
Trois valeurs existent — `local` (le pare-feu lui-meme), `default` (les
serveurs de `config system dns`) et `specify` (ceux nommes sous le
serveur DHCP). `local` et `specify` sont sans ambiguite ; `default` est
implemente comme « les serveurs systeme », mais la documentation
Fortinet accessible depuis ce reseau ne dit pas si un vrai FortiGate
distribue plutot sa PROPRE adresse quand le role de serveur DNS est
active sur l'interface.
**Mesure** : le laboratoire du TP 10 doit poser `dns-service local` pour
que le poste resolve la zone locale.
**Report** : trancher demande une vraie machine ; choisir au jugé
donnerait un comportement plausible et invérifiable.

### [politique] `get firewall policy` ne compte pas
Le tutoriel ecrit que cette commande affiche les octets et les paquets de
chaque politique. Elle rend la liste `== [ N ]` des cles, qui est la
forme reelle d'un `get` sur une table sans cle, et les compteurs se
lisent par `diagnose firewall iprope show`.
**Mesure** : `get firewall policy` rend deux lignes par politique ;
`diagnose firewall iprope show 100004 2` rend `hit count:` et il
progresse.
**Report** : je n'ai pas pu confronter la sortie reelle d'une machine
(documentation Fortinet inaccessible depuis ce reseau), et inventer une
sortie que le vrai produit ne rend pas serait pire que la difference.
`renderFirewallPolicy`, un TROISIEME rendu de cette table qui n'avait
aucun appelant, est supprime plutot que branche.

### [heure] la table des fuseaux FortiOS est incomplete
`set timezone` accepte desormais un nom IANA (verifie contre la VRAIE
base de fuseaux du moteur) et un indice historique <0-86>. La
correspondance indice -> nom n'est ecrite que pour les huit indices que
la documentation publique atteste ; un autre indice est accepte, rendu,
et resolu en UTC.
**Mesure** : `set timezone 37` est accepte et `execute time` rend l'heure
UTC.
**Report** : la liste complete ne se lit que sur une vraie machine
(`set timezone ?`), et l'inventer donnerait 79 correspondances fausses —
pire que l'aveu.

### [admin] le code de redirection du port d'administration n'est pas atteste
Depuis le lot « le plan d'administration ecoute », `admin-port` sert
vraiment et redirige vers HTTPS quand `admin-https-redirect` est actif.
Ce qui n'est pas atteste est le CODE de cette redirection sur une vraie
machine, ni l'en-tete `Server` qu'elle rend.
**Mesure** : la documentation Fortinet et les fils de la communaute
attestent la redirection et son activation par defaut, jamais son code ;
`docs.fortinet.com` ne rend pas de transcription HTTP depuis ce reseau.
**Ce qui est pose** : `301`, la semantique HTTP d'un changement de
schema permanent, et la sonde verifie `30x` plutot que d'epingler un
chiffre que rien ne soutient.
**Report** : trancher demande une capture de vraie machine. Le
mecanisme, lui, est complet.

## Serveurs DHCP

### [dhcp] une plage d'exclusion a l'envers est acceptee et n'exclut rien
`ip dhcp excluded-address 10.0.0.5 10.0.0.2` est accepte : les deux
bornes SONT des adresses, donc le magasin les retient. `isExcluded`
compare ensuite `ipNum >= startNum && ipNum <= endNum`, jamais vrai quand
la borne basse est la plus haute — l'exclusion ne protege donc rien,
en silence.
**Mesure** : la plage figure dans `show running-config` et dans
`getExcludedRanges()`, et une adresse de l'intervalle est distribuee.
**Report** : ce que fait une VRAIE machine n'est pas atteste depuis ce
reseau (`cisco.com` est EGRESS_BLOCKED) — elle peut refuser la ligne,
l'accepter et normaliser les bornes, ou l'accepter telle quelle comme
ici. Les trois sont plausibles et inventer un refus serait le decor que
ce depot passe son temps a defaire. Ce qui EST ferme depuis le lot
« une exclusion malformee ne rentre pas dans le magasin » : une borne
qui n'est pas une adresse est refusee aux quatre portes.


### [dhcp] Un pool sans adresse a distribuer ne franchit aucun seuil
`utilization mark high|low` est applique, mais `poolLeasableTotal` rend
zero quand le pool n'a pas de `network`, et l'evaluation SAUTE alors le
pool : un pool declare et jamais reseaute ne franchit donc rien, meme a
100 % d'un total nul.
**Mesure** : `evaluateUtilizationMarks` sort par `if (total === 0)
continue`.
**Report** : c'est le choix juste par defaut — un pourcentage d'un
denominateur nul n'a pas de valeur — mais une vraie machine refuse la
commande `network` manquante autrement, et savoir laquelle des deux
elle fait demanderait une capture qu'on n'a pas.

### [dhcp] Windows : l'export et l'import restent absents
`Export-DhcpServer` et `Import-DhcpServer` ne sont pas dans le module.
**Mesure** : ces deux applets ne sont pas dans le module.
**Report** : elles supposent d'ecrire le XML qu'un vrai Windows produit,
et de le relire ; le VFS existe, le format n'est pas capture.

### [ddns] GSS-TSIG (Kerberos) n'est pas modélisé
TSIG à clé partagée (RFC 8945) est écrit, signe et vérifie vraiment ; ce
qu'un Windows appelle « Secure only » sur une zone intégrée à l'annuaire
est GSS-TSIG, c'est-à-dire TSIG dont la clé vient d'une négociation
Kerberos (TKEY). Ici, `Set-DnsServerPrimaryZone -DynamicUpdate Secure`
exige une signature TSIG valide sous une clé déclarée par
`Add-DnsServerTsigKey` — même mécanisme de signature, source de clé
différente.
**Mesure** : aucun échange TKEY n'existe dans le dépôt, et
`Add-DnsServerTsigKey` n'a pas d'équivalent sur une vraie machine
Windows (c'est la forme BIND du même besoin).
**Report** : GSS-TSIG demande Kerberos — TGT, ticket de service pour
`DNS/<serveur>`, jeton GSS-API —, un sujet à lui seul. Le choix fait ici
est écrit plutôt que tu : la sécurisation est RÉELLE et vérifiable, sa
distribution de clé ne l'est pas.

## SSH

## Couche lien

### [vlan] la vue trunk et la vue sous-interface ne portent pas le meme segment
`scenario-vlan-8021q-trunk.test.ts`, cas « la taille de trame differe
exactement de 4 octets entre la vue trunk (tagguee) et la vue
sous-interface (sans tag) d'un meme type de segment TCP », ECHOUE avec
`expected undefined to be defined` : l'une des deux vues ne trouve
aucune trame du type cherche, donc la comparaison des tailles n'a pas
lieu. Les 10 autres cas du fichier passent.
**Mesure** : l'echec est reproduit a l'identique sur `549f5f4a7`
(« Couche lien — les dix repertoires L2 emettent par la couche ») ET sur
son parent `6deee89eb` (« STP, CDP et LLDP emettent PAR la couche ») —
il est donc anterieur a ces deux commits ou introduit plus tot dans la
meme serie, et en tout cas ETRANGER au travail SSH/DHCP/NetFlow de cette
session.
**Report** : le defaut est dans l'aire que l'autre agent refond en ce
moment (l'emission par la couche liaison, phase 1 achevee, phase 2 en
cours). Y toucher en parallele produirait un conflit sur le meme code ;
l'entree est inscrite pour que le rouge soit NOMME et non pris pour du
bruit.

## Bus d'evenements

### [nhrp] `debug nhrp` n'a toujours pas d'emetteur, faute de transcription
`NhrpDomainEvent` est desormais dans l'union `DomainEvent`, donc un
abonnement compile — c'etait le blocage que
`cisco-debug-no-empty-promise.test.ts` nommait. Ce qui manque est la mise
en forme : `RouterDebugService` accepte la categorie `ip.nhrp` et
n'ecrit aucune ligne.
**Mesure** : `debug nhrp` est accepte et ne produit rien ; les quatre
sujets `nhrp.*` sont publies par `NhrpEngine`.
**Report** : les lignes de `debug nhrp packet`/`cache` d'un vrai IOS ne
sont attestees par aucune source joignable depuis ce reseau (les pages
Cisco sont bloquees, `ntc-templates` ne porte aucune capture NHRP, et la
recherche de code GitHub est hors perimetre de cette session). Ecrire un
format de memoire donnerait une sortie que la vraie machine ne rend pas.

### [vtp] un `join` part avec un condense de mot de passe VIDE
`VtpFrame.passwordHash` est desormais declare — il etait ecrit et LU
(c'est le controle MD5 du domaine) sans figurer dans le type. En le
declarant, un ecart apparait : `sendJoin()` pose `passwordHash: ''` alors
que le recepteur compare ce champ a `hashPassword(...)` pour TOUTE trame
recue, donc dans un domaine protege par mot de passe un `join` d'elagage
est rejete en `password-mismatch`.
**Mesure** : lecture des trois sites de construction ; seuls le sommaire
et le sous-ensemble calculent le condense.
**Report** : trancher demande de savoir si une vraie trame VTP Join porte
le condense. Le dissecteur `packet-vtp.c` et `vtp_generate_md5()` de
Yersinia decrivent le SOMMAIRE ; ni l'un ni l'autre ne dit ce que porte un
Join. Poser le condense « par symetrie » ou exempter le Join du controle
sont deux inventions opposees, aussi peu attestees l'une que l'autre.

## Outillage

### [tests] cinq fichiers lisent le niveau `debug` du Logger comme instrument de mesure
Le niveau `debug` est éteint par défaut ; `another_rip`, `tuto_rip`,
`ping-through-switch`, `Logger.adapter` et
`probe-ip6tables-la-decouverte-de-voisins-traverse-les-chaines` l'allument
explicitement (`Logger.setDebugEnabled(true)`). Trois d'entre eux
(`rip:send`, `port:send`, `ndp:na-sent`/`ndp:rs-sent`) prouvent un
comportement du réseau par une ligne de journal et non par les trames
comptées sur le câble.
**Mesure** : `grep -rln "Logger\.\(getLogs\|getLogsBySource\|subscribe\)" src/__tests__`
puis `Logger.setDebugEnabled`.
**Report** : les remplacer par un compte de trames (règle 4) demande, pour
chacun, de choisir le bon câble et la bonne différence avec / sans la charge ;
c'est un changement de preuve, pas un changement de niveau de journal.

### [typecheck] 229 erreurs de type au compteur
`npm run typecheck` en compte 249 (229 a la fin de la passe qui l'a ecrite, 341 avant), la rubrique
fixant l'etalon a ne pas depasser. Les erreurs des fichiers de PRODUCTION ont presque toutes été
fermées, et chacune disait quelque chose : quatre déclarations d'une même
entrée ARP, quatre sujets de bus publiés et indéclarables, un `Send-
MailMessage -Credential` qui ne s'authentifiait jamais, un bloc mort
recopié dans trois adaptateurs de shell, plusieurs contrats décrivant
moins que ce qui les traverse. Le reste est presque entièrement dans les
tests : arguments de `DeviceType` passés à l'envers, `MACAddress` là où un
nombre est attendu, signatures de constructeur périmées.
**Mesure** : `npm run typecheck 2>&1 | grep -c "error TS"`.
**Report** : dette réelle mais indépendante ; la règle en vigueur reste
« pas plus qu'avant ta modification », pas « zéro ». Ce qui est acquis,
c'est que lire ces erreurs plutôt que les faire taire trouve de vrais
défauts — la méthode vaut d'être reprise sur le reliquat.

## Journal des entrées fermées

- Sonde d'avant-offre DHCP en ICMP — fermee, et la premisse du report
  etait fausse une fois de plus : « un emetteur ICMP synchrone qui
  n'existe sur aucun des trois serveurs ». La livraison de trames est
  SYNCHRONE dans ce simulateur — le pare-feu le prouvait deja avec
  `FirewallPing.step()` — donc un abonnement pose juste avant l'envoi
  voit la reponse revenir pendant l'appel. Le cas qui distingue les deux
  sondes est atteignable : `iptables -A INPUT -p icmp -j DROP` sur un
  hote qui repond a l'ARP, et il est desormais eprouve par test.

- Vocabulaire d'états de `display stp brief` — ferme (l'entree ci-dessus
  ne porte plus que la question du LISTAGE). La table melangeait DEUX
  vocabulaires dans la meme vue : `DISCARDING` pour le lien redondant et
  `LISTENING` pour les ports sans cable. Atteste chez Huawei : RSTP et
  MSTP n'ont que trois etats — Discarding, Learning, Forwarding — les
  Listening et Blocking de 802.1D y ayant ete FONDUS dans Discarding.

- `spanning-tree mode mst` cote Cisco — passe au banc, et la premisse de
  l'entree etait FAUSSE : l'arbre ne repart pas d'une instance vide, il
  reste convergé (le voisin bloque toujours son second lien) et la
  priorite passe correctement de 32769 a 32768 en perdant l'extension de
  VLAN. Le vrai defaut etait ailleurs et n'avait pas ete vu :
  `show spanning-tree` ne suivait PAS le mode — il annoncait
  `VLAN0001 / protocol ieee` sur une machine en MST, pendant que
  `show spanning-tree mst` rendait `MST0` au meme instant. Ferme avec
  deux ecarts voisins mesures sur la capture `ntc-templates` : le bloc
  `Bridge ID`/`Hello Time`/`Aging Time` manquait entierement, et le
  tableau des ports etait a des largeurs inventees.

- `broadcast-suppression` decorative et `qos car` texte sur un
  commutateur VRP — les DEUX fermees, et la mesure a montre que le report
  reposait sur une premisse fausse : `CarPolicer` n'avait AUCUNE
  dependance a `Router`, il vivait seulement dans son dossier. Le
  « travail d'architecture » annonce etait un deplacement de fichier.
  `multicast-suppression` et `unicast-suppression` existent avec, la
  famille etant desormais construite par une boucle sur les trois genres
  de trafic plutot que mot a mot.

- Table de routage montree contre table reelle — fermee, et le defaut
  touchait TOUT hote et non le seul pare-feu. Mesure sur un PC Linux :
  apres `ip addr add 192.168.10.10/24 dev eth0`, `ip route` montre la
  route connectee et `observables.routes` est VIDE, `routeCount` a 0 —
  donc le panneau annonce « ROUTING TABLE (empty) » pour une machine qui
  a une route. `configureInterface`, le chemin le plus courant, poussait
  la route sans l'annoncer, comme six autres points de mutation sur
  dix-sept. Referme par la STRUCTURE plutot qu'au cas par cas : le champ
  devient un accesseur (toute reaffectation rafraichit) et les sept
  `push` passent par `addRouteEntry`, donc le dix-huitieme point de
  mutation ne pourra pas etre oublie.

- Panneau « Live state » d'un pare-feu — ferme. Mesure au navigateur :
  ARP, routes, TCP, compteurs, TOUTES les sections rendaient « (empty) »
  pour un FortiGate qui portait au meme instant une interface adressee,
  une entree ARP pour le voisin qu'il venait de pinguer et une vraie
  pile TCP ; le PC Linux a cote montrait les siennes. Le panneau
  n'etait pas casse — le pare-feu n'exposait aucun `observables`, que
  `resolveObservables` lit par canard.

- `execute backup config` / `restore config` / `factoryreset` — fermees.
  Les trois briques existaient sans porte : le client TFTP (`put` ET
  `get`), `renderWholeConfig`, et la boucle qui rejoue une configuration.
  Deux choses ne s'inventent pas et sont ecrites en test : une
  restauration REMET A ZERO avant de rejouer, sinon elle superpose ; et
  une remise a zero doit rejouer les DEFAUTS, les effets d'une
  configuration vivant sur l'equipement et pas dans l'arbre.

- `diagnose sniffer packet` au fil de l'eau — fermee. Dans un terminal il
  ecrit paquet par paquet et Ctrl+C l'arrete ; et il capture A PARTIR DE
  MAINTENANT au lieu de rejouer le tampon, ce qui est la difference qui
  rend la commande utilisable. Hors terminal il garde son texte d'un
  bloc, un script n'ayant personne pour provoquer le trafic pendant
  qu'il attend.

- `execute traceroute` du FortiGate — fermee, et le defaut etait plus
  profond que « la vue est fausse » : la commande n'avait JAMAIS trouve
  quoi que ce soit. `buildEchoRequest` calcule la somme de controle IPv4
  avec un TTL de 64 et le traceroute la reposait ensuite par
  `{ ...request, ttl }`, donc chaque sonde etait jetee comme corrompue
  par le premier equipement qui verifie l'en-tete. La meme machine au
  meme instant repondait au `ping`.
- `execute ssh` / `execute telnet` du FortiGate — fermees ; branchees sur
  la machinerie de client que le socle portait deja pour IOS et VRP.

- Console FortiGate : `exit` ne sortait pas, la console ne se reglait pas
  — fermee. `exit`/`quit` etaient REFUSES (« unknown command ») alors que
  la porte d'entree venait d'etre posee ; `config system console`
  n'existait pas, donc le pager `--More--` etait inevitable ; `execute
  reboot`/`shutdown` n'existaient pas. Mesure corrigee en chemin :
  l'historique (fleches) et l'edition de ligne (Ctrl-U/W) etaient crus
  absents et fonctionnaient — c'est le pager qui avalait les touches.

- Console FortiGate : login au demarrage et mot de passe force — fermee.
  La mesure a trouve plus large que l'entree : `authenticateAdmin`
  comparait `secrets.get(name) === password`, donc un compte sans entree
  de secret n'acceptait AUCUN mot de passe, pas meme le vide — le compte
  d'usine `admin` etait inauthentifiable par construction. Le forcage
  repose sur le mot de passe VIDE et non sur un drapeau de premier
  demarrage, donc `set password` le fait cesser et le vide le fait
  revenir. Verrouillage apres N essais laisse ouvert ci-dessus.

- Base OSPF du pare-feu — fermée, et la mesure d'origine était FAUSSE : la
  base n'était pas vide (elle portait les deux LSA de routeur), il y
  manquait le LSA de RÉSEAU du lien de transit, sans lequel le SPF ne
  traverse pas. Le DR ne réannonçait son type 2 que sur `ospf.dr-election`,
  jamais quand un voisin devient `Full` (RFC 2328 §12.4.2) : un pare-feu
  raccordé après l'élection ne le recevait donc jamais. Fermée avec deux
  défauts voisins : `default-information originate` était la seule des trois
  commandes de sa famille à ne pas converger (son propre `no` le faisait),
  donc le LSA externe naissait au hasard d'une commande ultérieure ; et le
  type de route OSPF était jeté à l'installation dans la RIB du pare-feu,
  qui rendait `O` là où FortiOS rend `O*E2`.
- Numérotation des catégories de journaux FortiOS — fermée. La table du
  simulateur était CONTIGUË (11 waf, 12 dns, 13 ssh, 14 ssl, 15
  file-filter) là où la vraie a des TROUS (12 waf, 15 dns, 16 ssh, 17
  ssl, 19 file-filter, 20 icap, 22 sctp-filter) : signature d'une
  invention plausible. Alignée sur deux sources concordantes, et le
  tutoriel corrigé avec elle.
- Continuation de ligne par accent grave en PowerShell — fermée.
- ScopeId d'un scope DHCP Windows = adresse réseau — fermée.
- Option 54 d'un serveur DHCP Windows = son adresse, pas la passerelle —
  fermée.
- `Add-DhcpServerInDC` retenait ses paramètres — fermée.
- Relais DHCP vers un serveur Windows (giaddr) — fermée ; le rôle passe
  par `DhcpServerExchange` au lieu d'en tenir une troisième copie.
- Un serveur DHCP ne propose plus sa propre adresse — fermée.
- Un serveur DHCP Windows enregistre le bail dans le DNS — fermée ;
  `applyDynamicARecord` n'avait AUCUN appelant.
- Le client DHCP déclare son nom (options 12 et 81) — fermée ;
  `EndHost` ne le transmettait jamais à son client DHCP.

- `mac-address learning disable` (VRP interface + VLAN) et
  `no mac address-table learning` (Cisco) — fermé, moteur réel sur le
  chemin de données, les deux actions `discard`/`forward`.
- `mac-address static` / `blackhole` / `aging-time` sur VRP — fermé.
- Famille `stp` du commutateur VRP — fermé.
- Vue `port-group` (temporaire et permanente) — fermée : les commandes
  atteignent vraiment chaque membre, les groupes permanents vivent sur
  l'équipement et se rendent, `display port-group` existe.
- `#` ne ramenait pas en vue de base au REJEU d'une configuration VRP —
  fermé dans `replayVendorConfig` ; un bloc d'interface vide faisait
  perdre tout ce qui le suivait.
- `interface range` sur les DEUX constructeurs — fermé : la diffusion
  aux membres n'est plus déclarée commande par commande, la liste
  séparée par des virgules est admise, une borne inexistante est refusée.
- `tsc --noEmit -p tsconfig.json` ne vérifiait RIEN (fichier de solution,
  `"files": []`) — `npm run typecheck` ajouté et le piège écrit dans
  `CLAUDE.md`.

- La passe d'ENUMERATION de l'adaptateur écrivait dans les vrais arbres —
  fermée. `registerCommonConfigCommands(trie)` ignorait son paramètre en
  quatre points (`this.configTrie`) et `registerConfigIfCommands` bâtissait
  son paquet dot1x/LACP sur les arbres réels ; `buildRoutingProtoConfig`
  recevait le vrai sous-arbre `router`. Chaque `specsFromTrieRegistrations`
  réenregistrait donc la famille entière : 237 écrasements silencieux, et
  `command-trie-hygiene` — le garde-fou dont c'est l'objet — était rouge
  depuis 633 commits (premier mauvais : 8fb3a105).
- `minPrivilegeFor` sur l'adaptateur — ajouté. Un constructeur partagé
  porte des commandes de DEUX portées ; un privilège unique de famille les
  mettait toutes au niveau 15, donc `show dot1x`, `show lacp` et
  `show pagp` étaient refusées avant `enable` alors qu'un Catalyst y répond.
- `SwitchTries` — le paquet des arbres du commutateur était réécrit à
  l'identique en sept endroits ; il porte désormais `user`, sans quoi les
  vues `show udld` / `show monitor` n'atteignaient jamais le socle.
- Les événements d'observabilité Kerberos et de réplication AD se lisaient
  sur le bus GLOBAL alors que le bus d'une machine est le sien depuis
  5ff22d9b — la sonde lisait le mauvais bus, la fonction était juste.

- Les ports ouverts d'un routeur n'ont pas de vue — ouvert, et la mesure
  a corrige DEUX affirmations de l'entree precedente. (1) La commande a
  ecrire n'est PAS `show ip sockets` : elle n'existe plus a partir
  d'IOS 12.4(x)T, donc sur tout le train 15.x, et cette image se declare
  `Version 15.7(3)M5` — l'ecrire apprendrait une commande que la vraie
  machine refuse. Son remplacante est
  `show control-plane host open-ports`, qui liste en plus les sockets
  TCP la ou `show ip sockets` ne montrait que l'UDP. (2) « Une SECONDE
  table de ports » etait trop simple : `SocketTable` (la vue observable
  d'un hote — etat TCP, TIME_WAIT, pid, banniere, ce que lisent `ss` et
  `netstat`) et `UdpPortTable` (le demultiplexeur port -> gestionnaire)
  repondent a deux questions differentes, et `ownerOf` lit deja les
  revendications de protocole a travers. Ce qui manque vraiment est la
  VUE : les ecouteurs TCP du routeur vivent dans `TcpStack.listeners`,
  ses liaisons UDP dans `ControlPlaneUdpEndpoint`, et aucune question
  unique ne les rassemble — `attachSocketSink`, le port par lequel
  `TcpStack` alimente une vue, n'est branche que par `EndHost`.
  La mesure des largeurs reste BLOQUEE, et la verification est allee
  jusqu'a la source cette fois : cisco.com et les blogs qui citent la
  sortie sont coupes par le proxy de sortie, et l'index des modeles
  `ntc-templates` (atteignable, lui) ne porte AUCUN gabarit pour
  `show ip sockets`, `show tcp brief` ni `show control-plane host
  open-ports` — il n'existe donc pas de capture texte a lire, et les
  blancs sont precisement l'information cherchee.

- `NhrpEngine` retombait sur la DIFFUSION, sans garde — FERME. Il passe
  par `sendIpv4Packet`, qui route et resout. Contrairement aux retombees
  de la phase 8, celle-ci etait ATTEIGNABLE : la sonde montre le tiers du
  segment recevant l'enregistrement DMVPN avant correctif.

- Trois emetteurs restent hors de l'offre, et deux d'entre eux ne sont
  PAS des defauts — mesure faite apres la phase 8 plutot qu'affirmee.
  `ipsla/probes/IcmpEchoProbe.ts` batit sa trame mais son appelant a deja
  RESOLU l'adresse de destination : c'est une descente a faire, pas une
  fuite. La branche multicast de `RIPEngine` emet sur une interface
  nommee avec l'adresse derivee par `linkDestinationFor`, ce qui est
  exactement le regime prevu ; la faire passer par `sendIpv4Packet` ne
  serait qu'une uniformisation. `TcpStack` porte son propre chemin IPv4
  (§5.3 du BRD le prevoit : TCP DEMENAGE dans la couche transport), et
  c'est le dernier acheminement IPv4 distinct du depot — mais sa retombee
  en diffusion est RETIREE et `resolveMac` supprime du depot avec elle,
  la mesure ayant etabli qu'elle n'etait atteignable par aucun hote.
  Faux positifs verifies au passage : `DhcpServerChannel.sendFrame` est
  un `(iface, pkt: DHCPPacket) => void` et non l'envoi de couche lien, et
  le `sendFrame` de `FhrpAgentBase` est un ARP gratuit, donc L2 par
  nature.

- `EndHost.sendUdpDatagram` est POSITIONNEL alors que l'offre prend une
  requete — FERME. Il accepte les deux ECRITURES sur une SEULE
  implantation (`emitUdpDatagram`), donc les 83 appels positionnels
  restent valides et un agent heberge par un hote appelle l'offre comme
  sur un routeur.

- IGMP ne peut pas descendre par l'offre de la couche internet — FERME.
  `IPv4HeaderOptions.headerBytes` exprime l'en-tete a options, `ihl` et
  `totalLength` en derivent, et les trois emetteurs partagent
  `igmpSendRequest`. Le DF etait FAUX au passage (`flags: 0` alors que le
  noyau Linux pose `IP_DF` sur les deux chemins d'`net/ipv4/igmp.c`) et
  est corrige.

- Un tunnel GRE et un tunnel VXLAN DIFFUSENT leur paquet exterieur —
  FERME. `GreAgent` et `VxlanAgent` batissent le paquet exterieur puis
  l'emettent avec `destinationMac: MACAddress.broadcast()`, alors que ce
  paquet est un unicast IPv4 ordinaire : une vraie machine le route et le
  resout par ARP, vers UNE adresse MAC. Diffuser signifie que toutes les
  stations du segment recoivent la charge encapsulee — un tunnel qui fuit
  son contenu a tout le LAN. `NhrpEngine` fait mieux sans etre juste : il
  lit un cache et retombe sur la diffusion quand il est froid, au lieu de
  mettre en file et de resoudre. Le correctif est l'offre de la couche
  internet que le BRD §3.3 decrit (`send({ dst, protocol, ... })`) et que
  `Router.sendIpv4FrameArpAware` sait deja realiser ; il n'est pas fait
  ici : `layers/internet/Ipv4Egress.ts` pose l'offre, `Router` et
  `EndHost` la realisent, et les deux tunnels routent desormais leur
  paquet exterieur. `probe-tunnel-ne-diffuse-pas.test.ts` observe la fuite
  la ou elle se voit — sur une machine tierce du meme segment.

- `show tcp brief` rend ses lignes — fermée pour cette moitié.
  `showTcpBrief()` ne prenait AUCUN argument : une constante, donc sans
  aucun moyen d'atteindre l'équipement. Elle lit désormais la pile TCP par
  un accesseur optionnel (un commutateur n'en a pas et garde son en-tête
  seul), et rend les écouteurs comme les sessions établies.
  **Aucune largeur n'est inventée** : l'en-tête est celui qui existait déjà,
  inchangé, et les colonnes s'y alignent. La forme `adresse.port` et le
  `*.*` d'un écouteur sont attestés par les exemples de la documentation
  Cisco, dont seuls les BLANCS sont perdus au passage par le HTML.
  `show sockets` reste OUVERT et n'est pas touché : son en-tête est INVENTÉ
  (`Proto Local Address Foreign Address State` au lieu de
  `Proto Remote Port Local Port In Out Stat TTY OutputIF`), donc y ajouter
  des lignes reviendrait à bâtir sur une invention. Ancien texte de
  l'entrée, conservé pour ce qui reste : `showTcpBrief()` et `showSockets()`
  (`cisco/CiscoCommonShow.ts`) rendent une CONSTANTE : une ligne
  d'en-tete, rien d'autre, sur une machine qui porte pour de bon des
  ecouteurs TCP sur 22 et 23 et de vraies sessions etablies que
  `TcpStack.listListeners()` et `listSockets()` savent enumerer. Une vue
  qui annonce « voici les connexions » et n'en montre aucune est pire
  qu'une commande absente. L'en-tete de `show sockets` est de surcroit
  INVENTE (`Proto Local Address Foreign Address State`), la vraie
  commande ecrivant `Proto Remote Port Local Port In Out Stat TTY
  OutputIF`. Meme blocage que ci-dessus : les largeurs ne sont pas
  mesurables depuis ce reseau, et les ecrire au juge est exactement ce
  que `ciscoTableLayouts.ts` existe pour empecher.

- `sntp server` avait DEUX corps — fermée. Le même mot enregistré sur
  l'arbre privilégié et sur celui de configuration, avec des corps qui
  avaient déjà divergé : celui de configuration retient la ligne par
  `_recordUnhandledConfigLine` quand la machine n'a pas d'agent NTP,
  l'autre la perd en silence. Sans conséquence observable aujourd'hui —
  routeur comme Catalyst portent un agent, donc la branche divergente est
  inatteignable — mais c'est exactement la duplication qui finit par
  répondre deux choses à une même commande. Un seul corps, posé sur les
  deux arbres.

- FortiGate — cinq manquements signalés par l'utilisateur, tous fermés :
  `set hostname` s'appliquait AVANT le `end` et `abort` reposait le nom
  d'usine ; la console gardait son curseur de configuration d'une session
  à l'autre ; plusieurs terminaux pouvaient s'ouvrir sur un port console
  qui est unique ; `show system interface` ne suivait pas l'ordre du
  châssis ; l'auto-complétion était sensible à la casse.
- Le VDOM `root` existe et `show vdom` le montre — fermée, et la premisse
  de l'entrée précédente était FAUSSE : la vraie commande de FortiOS est
  `config vdom`, pas `config system vdom`, et elle était déjà modélisée.
  Le défaut réel était ailleurs : `predefined` ne nourrissait que l'aide et
  la complétion, jamais l'arbre de configuration, si bien que `show vdom`
  rendait un bloc VIDE sur une machine dont `get system status` annonce
  `Current virtual domain: root`. `seedFactoryVdoms()` peuple la table
  depuis le registre de l'équipement, au démarrage ET au retour d'usine.
  Reste vrai et non corrigé : `show system vdom` résout `vdom` par
  abréviation vers `vdom-link`. C'est l'abréviation de FortiOS appliquée à
  notre vocabulaire — un vrai boîtier a plusieurs `system vdom-*` et
  répondrait « ambigu » ; inventer ces tables pour provoquer l'ambiguïté
  serait le défaut inverse.
- `diagnose hardware sysinfo memory` rend `/proc/meminfo` — fermée. Le
  modèle mémoire EXISTAIT (`SystemLoad.memory()`, qui nourrit déjà
  `get system performance status` et le conserve-mode) ; il lui manquait
  cette porte. Les valeurs sont donc mesurées, et une sonde les compare
  entre les deux vues plutôt que de leur faire confiance.
  `Active`/`Inactive` sont délibérément OMISES : rien ici ne distingue une
  page active d'une page inactive, et les rendre serait une illustration.
  C'est la convention que ce dépôt suit déjà (`show ip ssh` tait ses
  suites cryptographiques, `show ip http server status` son condensé).
- Une politique de pare-feu INCOMPLETE est refusee au `next` — fermée.
  L'ensemble exigé est `srcintf`, `dstintf`, une source (`srcaddr` OU
  `srcaddr6`), une destination (`dstaddr` OU `dstaddr6`) et `service` ;
  `schedule` n'en est PAS, il vaut `always` par défaut au schéma. Le refus
  nomme l'attribut manquant, sous un `NOTE:` — le message exact de Fortinet
  n'est pas attestable depuis ce réseau, et c'est la convention que ce dépôt
  suit déjà pour nginx/apache.
  Le contrôle a EXPOSÉ un défaut préexistant : `set dstintf` refusait une
  ZONE SD-WAN (`INTERFACE_TARGETS` ne connaissait que `system interface` et
  `system zone`), donc la politique était commitée avec un `dstintf` vide,
  c'est-à-dire incapable de correspondre à quoi que ce soit.
- `execute reboot|shutdown|factoryreset` agissent par les DEUX voies —
  fermée. La voie scriptée était incohérente avec elle-même :
  `factoryreset` réinitialisait sans rien annoncer, `reboot` et `shutdown`
  ne faisaient rien du tout. Elles annoncent désormais et agissent, la
  confirmation ne pouvant être posée que sur un canal interactif ;
  `annonceAlimentation()` est l'unique texte, lu par le plan d'interaction
  ET par la voie scriptée.
  Trouvé avec : `applyFactoryIdentity` reposait `name` sans `hostname`,
  donc un retour d'usine laissait l'invite sur le nom configuré —
  `Firewall.applyDeviceName()` pose l'identité en un seul endroit, lu par
  le commit de `system global` et par le retour d'usine.
- Famille `service` — les drapeaux se rendent des DEUX cotes, fermée.
  `service password-encryption` était stockée sur `Equipment` (magasin déjà
  partagé) mais rendue par le seul parcours du routeur, donc perdue au
  rechargement d'une topologie sur un Catalyst ; `service dhcp` n'était pas
  déclarée du tout sur le commutateur, donc absente de l'aide et sans effet.
- `sntp source-interface <nom>` est REFUSEE alors que la Basic System
  Management Command Reference la decrit. Le moteur, lui, sait le faire :
  `NtpAgent.setSourceInterface` existe et `ntp source` l'ecrit. Ce qui
  manque est l'ORTHOGRAPHE : le champ est unique et la configuration est
  rendue `ntp source <nom>`, donc l'accepter telle quelle rendrait a
  l'operateur une commande qu'il n'a pas tapee, et un import la rejouerait
  sous l'autre nom. Fermer demande un drapeau d'orthographe, comme
  `loggingSpelling` vient d'en poser un pour `logging`.
- `sntp unicast [client]` est acceptee et rangee nulle part. Elle a ete
  GARDEE plutot que retiree : les pages Cisco atteignables decrivent bien
  un client SNTP unicast, mais elles portent sur les commutateurs
  « small business » (SG300/SG550), dont la CLI n'est pas IOS, et la
  Basic System Management Command Reference — la reference d'IOS — n'est
  pas atteignable depuis ce reseau. Retirer une commande sur une premisse
  invérifiée serait pire que la garder ; ce qu'il faut est une capture
  d'IOS, pas un raisonnement.
- `show sntp` rend TOUTES les associations, y compris celles declarees
  par `ntp server`. Elles partagent le meme magasin, et l'association
  porte deja `configuredAs`, donc le filtre est a portee — mais ce que
  fait une vraie machine ne l'est pas : IOS n'embarque JAMAIS les deux
  piles a la fois (l'image porte l'une ou l'autre), donc aucune capture
  reelle ne peut trancher ce que `show sntp` montre d'une association
  NTP. Trancher au hasard serait inventer.
- L'INVITE aux niveaux de privilege 2 a 14 n'est attestee par aucune
  capture atteignable depuis ce reseau. Ce depot rend `#` —
  `buildDevicePrompt` mappe explicitement « mode utilisateur au niveau
  >= 2 » sur l'invite privilegiee — pendant qu'un commentaire du
  gestionnaire d'`enable` affirmait le contraire (« real IOS never shows
  '#' below 15 ») ; le commentaire est supprime, la decision du code est
  gardee, et la question reste ouverte. Les pages qui la trancheraient
  (cisco.com, study-ccna, networklessons, flylib, tacacs.com) sont
  toutes bloquees par le mandataire de sortie. Ce qu'il faut est une
  capture de `Router>enable 7`, pas un raisonnement.
- `enable <niveau>` depuis l'EXEC PRIVILEGIE traverse desormais la meme
  porte de secret que depuis l'EXEC utilisateur, parce qu'il n'y a plus
  qu'une declaration. Ce qu'un vrai IOS demande quand on DESCEND d'un
  niveau (15 vers 7) n'est pas atteste : il est possible qu'il ne
  demande rien, une descente n'etant pas une elevation. Le comportement
  uniforme a ete prefere a deux comportements selon l'endroit d'ou l'on
  tape, faute de reference.
- La LARGEUR des colonnes du tableau `Interface / Trusted / Allow option
  / Rate limit (pps)` de `show ip dhcp snooping` est CALCULEE et non
  mesuree. Les intitules sont attestes par la documentation Cisco, la
  mise en page ne l'est pas : aucune transcription de cette vue n'est
  atteignable depuis ce reseau — `ntc-templates` ne porte un gabarit que
  pour `show ip dhcp snooping binding`, dont les largeurs SONT donc
  fixees, et les pages de Cisco, 9tut et firewall.cx sont toutes
  bloquees par le mandataire. `TextTable` calcule donc la largeur sur le
  contenu, ce que son propre en-tete reserve aux tableaux « dont la
  reference ne fixe rien » ; l'en-tete, le filet et les donnees sortent
  d'une seule declaration, donc ils ne peuvent pas se contredire, mais
  la colonne n'a pas la largeur d'un vrai Catalyst. Fermer demande une
  capture.
- La colonne `Allow option` est DEDUITE de la confiance du port (un port
  de confiance accepte l'option 82, un autre non), ce qui reproduit la
  regle par defaut que la documentation enonce — `Option 82 on untrusted
  port is not allowed` — mais la commande qui la RENVERSE,
  `ip dhcp snooping information option allow-untrusted`, n'existe pas
  dans ce depot et n'a donc aucun magasin. Tant qu'elle n'existe pas, la
  colonne ne peut pas varier autrement. La ligne `Option 82 on untrusted
  port is not allowed` n'est deliberement PAS rendue : l'ecrire en dur
  annoncerait un reglage que rien ne porte.
- `show ip dhcp snooping statistics` reste declaree sur le trie du
  COMMUTATEUR seul, la ou le reste de la famille est passe au socle. Ses
  dix compteurs sont des champs de `Switch` (`dhcpSnoopingDropped*`) que
  `Router` n'a pas, donc la descendre demande soit de porter ces
  compteurs dans `DHCPSnoopingConfig` — le magasin partage —, soit un
  crochet de plus. Le premier est le bon, et c'est un lot a soi : ces
  compteurs sont incrementes par le plan de donnees du commutateur.
- `ip dhcp snooping` est desormais accepte sur les DEUX plateformes
  depuis une seule declaration, et le routeur n'a plus de magasin a lui
   — mais il n'a toujours aucun plan de donnees qui espionne. Ce que le
  chassis modelise (`c2900`) fait d'un `ip dhcp snooping` reel n'est pas
  attestable depuis ce reseau : une synthese de recherche affirme qu'un
  ISR G2 ne connait pas la commande, aucune capture ne le montre, et un
  ISR portant un module EtherSwitch la connait. Amputer le routeur sur
  une synthese serait deviner ; il rend donc la meme vue que le
  commutateur, avec un tableau vide et zero liaison, ce qui est au moins
  vrai.
- La tete GLOUTONNE de `spanning-tree` (configuration globale du
  commutateur) reste au trie. Deux chemins bornes en sont partis —
  `spanning-tree mode`, qui n'accepte que trois valeurs, et
  `spanning-tree mst configuration`, qui n'en prend aucune — mais le
  reste (`vlan <liste> {priority|hello-time|max-age|forward-time|root}`,
  `portfast [bpduguard|bpdufilter] default`, `loopguard default`,
  `pathcost method {long|short}`, `uplinkfast`, `backbonefast`,
  `priority <n>`) n'a pas UNE grammaire mais huit. Mesure : le declarer
  en une place libre fait refuser `spanning-tree vlan 10`, une frappe que
  la machine accepte, parce que la continuation `vlan` devient alors un
  noeud sans commande. Fermer demande de declarer les huit formes
  separement, chacune avec ses places — c'est un lot a soi, pas la queue
  de celui-ci.
- `show ip route summary` reste PROPRE a chaque plateforme : le routeur
  a `showIpRouteSummary` dans `CiscoOspfCommands`, le commutateur le sien
  dans `CiscoSwitchShell`, et les deux comptent differemment (le premier
  connait OSPF, EIGRP et BGP, le second seulement `connected` et
  `static`). Les fondre demande de decider ce qu'un Catalyst compte
  quand il ne fait tourner aucun protocole dynamique, ce qu'aucune
  capture atteignable ne montre ; les deux ont donc ete laisses tels
  quels alors que le reste de la famille est passe a un rendu unique.
- `show ip route vrf` et `show ip route ospf` restent servis par le
  crochet du ROUTEUR seul, et c'est voulu : un Catalyst de ce depot
  n'a ni VRF ni processus OSPF. La forme `ospf` y est neanmoins
  ACCEPTEE et rend une table filtree vide, par la table de codes
  partagee — ce qui est ce que fait une vraie machine sans route OSPF.
- `show ip eigrp neighbors <iface>` et `show ip eigrp topology <prefixe>`
  ne declarent AUCUNE place, si bien que `?` repond `% Invalid input` a
  un argument que les deux commandes EXECUTENT sans broncher :
  `show ip eigrp neighbors ?` n'offre que `detail` et `<cr>`, et
  `show ip eigrp neighbors GigabitEthernet0/0` rend pourtant sa vue.
  C'est le defaut INVERSE de celui que le lot « une suite declaree AVANT
  une place se tape aussi APRES » vient de fermer : la une suite
  manquait derriere une place, ici c'est la place qui manque. Fermer
  demande de MESURER ce que chacune accepte vraiment — un nom
  d'interface, un prefixe, les deux — plutot que de declarer une place
  au juge.

- `probe-aide-tient-ses-promesses.test.ts` EPUISE LE TAS et meurt sans
  rendre de verdict (`Mark-Compact … allocation failure`, puis
  « Worker exited unexpectedly » ; 1 a 2 cas sur 20 aboutissent). Ce
  n'est pas une regression du lot FHRP : le meme fichier, la meme
  commande, avec `--max-old-space-size=6144`, meurt IDENTIQUEMENT sur
  l'etat d'AVANT le lot, mesure par `git stash` — c'est donc un cout
  du garde-fou lui-meme et non de ce qu'il garde. La cause probable est
  son economie : il fabrique un `CiscoRouter` NEUF par chemin essaye, et
  il y en a 484 a la seule profondeur 3 du mode interface (mesure, contre
  483 avant le lot : la migration en ajoute UN, `standby version`), donc
  environ sept cents equipements par cas et quatre cas par fichier ;
  `EquipmentRegistry` les retient tous jusqu'au `beforeEach` suivant.
  Fermer demande de decider si le balayage peut REUTILISER une machine —
  ce que son en-tete refuse explicitement, une commande essayee pouvant
  modifier la configuration — ou s'il faut liberer l'equipement apres
  chaque essai, ce qui suppose une extinction propre qui n'existe pas
  encore. Les deux sont un lot a soi.
- Une adresse SECONDAIRE sur une SVI de Catalyst est REFUSEE
  (`% Secondary addresses are not supported on this platform.`) alors
  qu'un vrai IOS l'accepte. Mesure : `SwitchSvi` range UNE adresse et un
  masque par VLAN (`configure(vlan, ip, mask)`), et `isOwnAddress`, la
  resolution ARP et l'acheminement lisent cette adresse-la ; il n'y a
  donc nulle part ou poser la seconde. C'est un choix ASSUME et non un
  oubli : avant ce lot la commande etait acceptee et ECRASAIT la
  primaire — un refus est moins faux qu'une perte silencieuse. Fermer
  demande une liste d'adresses secondaires sur la SVI et les trois
  lecteurs du plan de donnees qui vont avec, ce qui est un lot a soi.
- `storm-control`, `srr-queue` et `switchport voice` restent servis par
  la boucle GENERIQUE de `CiscoSwitchShell`, qui les enregistre en
  glouton, retient le texte tape sans l'analyser et le rend tel quel dans
  la configuration — donc `storm-control zorglub` est accepte, rendu, et
  rejoue a l'import. Les trois voisines de la meme boucle
  (`channel-protocol`, `mdix`, `power`) en sont sorties parce que leur
  grammaire tient en deux ou trois mots-cles et qu'une source atteignable
  les atteste. Celles-ci ne sont pas fermees pour une raison precise :
  leur grammaire est nettement plus riche (seuils en pourcentage ou en
  paquets par seconde, actions `shutdown`/`trap`, files et poids de
  `srr-queue`), `docs.cisco.com` est bloque par le mandataire de sortie,
  et aucune source atteignable ne la donne en entier. Les declarer au
  juge REFUSERAIT des formes que la vraie machine accepte, ce qui serait
  un defaut plus couteux que la permissivite actuelle. A rouvrir quand la
  documentation est atteignable, ou contre une transcription reelle.
- Une `Loopback0` de Cisco n'est PAS un port de BOUCLAGE au sens de
  `Port` : seul `LinuxMachine.createLoopbackPort` passe
  `{ loopback: true }`, si bien que `Port.mtuMax()` rend 9216 pour elle
  et que `mtu 65536` y est refuse « Maximum is 9216 (jumbo frame) ».
  C'est exactement le defaut que le PRD de la boucle decrit et corrige
  pour `lo` — « poser 65536 echouait sur un plafond emprunte a un autre
  medium » — et qui reste ouvert du cote Cisco. Mesure en declarant la
  place de `mtu`, et NON corrige ici parce que le drapeau `loopback`
  entraine aussi `carrierless`, donc l'etat rapporte (`UNKNOWN` au lieu
  d'`UP`/`DOWN`) et le comportement des vues d'interface : le poser sur
  les boucles de Cisco est un lot a soi, avec sa propre mesure de ce
  qu'IOS affiche pour une `Loopback`.
- `password-policy min-length|expire|alert-before-expire` de VRP porte la
  MEME forme de defaut que `security passwords min-length` d'IOS que ce
  lot vient de fermer : `const n = parseInt(args[1], 10); if (!isNaN(n))
  policy.X = n;` dans `HuaweiVRPShell` (trois reglages, un seul patron),
  donc une valeur non numerique est acceptee en SILENCE et ne pose rien —
  l'operateur croit avoir arme une politique de mots de passe qui n'existe
  pas. Ce n'est PAS ferme ici pour deux raisons mesurees : les bornes de
  VRP ne sont pas attestees depuis ce reseau (la documentation Huawei
  n'est pas atteignable, et les inventer refuserait des valeurs que la
  vraie machine accepte), et les coquilles VRP n'ont pas encore de pont
  vers le socle, donc la place ne peut pas y etre declaree comme elle
  vient de l'etre cote Cisco. A rouvrir avec le pont VRP, ou contre une
  transcription reelle qui donne les bornes.
- `%LOGONSERVER%` vaut `\\<nom de machine>` meme quand la machine est
  MEMBRE d'un domaine, alors qu'un vrai Windows y met le nom NetBIOS du
  contrôleur qui a valide l'ouverture de session. Mesure faite en
  ecrivant la table d'environnement unique de `WindowsPC.wellKnownEnv` :
  `DomainMembership` ne porte que `dcAddress`, documente comme « Hostname
  or IP » — donc la valeur serait `\\192.168.1.10` la ou la vraie machine
  ecrit `\\DC01`. La reponse est JUSTE dans les deux autres cas (compte
  local, et controleur de domaine, ou le serveur d'ouverture de session
  EST la machine), et l'inventer pour le troisieme afficherait une
  adresse la ou on attend un nom. A rouvrir quand `DomainMembership`
  portera le nom du contrôleur (`discoverDcHostname` le calcule deja dans
  `DomainJoinClient` et le jette).
- `Install-ADDSForest` ne REDEMARRE pas la machine, alors que la
  documentation officielle du cmdlet ecrit, sous `-NoRebootOnCompletion`,
  qu'« omitting this parameter indicates the computer is rebooted upon
  completion of the command, regardless of success or failure ». Le
  parametre n'est donc ni declare ni evalue, plutot que declare et
  inerte. Non ferme parce que le redemarrage est le comportement par
  DEFAUT : le poser ferait redemarrer la machine dans la vingtaine de
  laboratoires du depot qui promeuvent un contrôleur puis continuent a
  taper des commandes dessus, et ce que `RebootRequired` doit alors
  rendre n'est atteste par aucune transcription atteignable depuis ce
  reseau. A rouvrir avec un modele de redemarrage et une capture reelle
  de la sortie du cmdlet.
- Les parametres `-SkipPreChecks`, `-CreateDnsDelegation`,
  `-DnsDelegationCredential`, `-NoDnsOnNetwork`, `-SkipAutoConfigureDns`
  et `-Confirm` d'`Install-ADDSForest` ne sont pas declares : chacun
  gouverne un mecanisme que ce simulateur n'a pas (verifications
  prealables de DCPromo, delegation DNS dans la zone parente, decouverte
  DNS sur le reseau, invite de confirmation). Les declarer les rangerait
  sans que rien ne les evalue, ce que la convention du depot interdit.
  `-SysvolPath` est declare et accepte mais SYSVOL est toujours pose sous
  `C:\Windows\SYSVOL`, `provisionSysvol` ne prenant pas de chemin.
- `Install-ADDSForest` REFUSE quand `-SafeModeAdministratorPassword`
  manque, alors que la vraie commande INVITE l'operateur a la saisir (son
  bloc de parametre dit `Required: False` avec `Default value:
  <mandatory>`, et l'exemple 1 de la documentation l'omet en precisant
  « causes the user to be prompted »). Ce n'est pas ferme ici parce que
  le chemin de saisie interactive de ce cmdlet n'existe pas et qu'une
  vingtaine de laboratoires passent deja le mot de passe.
- `periodic <jours> hh:mm to <jours> hh:mm` — la forme dont le jour de
  FIN est nomme, attestee par la reference IOS
  (`periodic <days> hh:mm to [<days>] hh:mm`, donc `periodic Monday 23:00
  to Tuesday 01:00`, une fenetre qui traverse minuit) — est REFUSEE
  plutot que rangee inerte. `TimeRangePeriodic` ne porte pas de jour de
  fin et `isTimeRangeActive` compare un seul jour de semaine a une seule
  minute du jour, donc l'accepter rangerait un critere que rien
  n'evalue : la plage paraitrait posee et ne s'ouvrirait jamais la nuit
  qu'elle decrit. A rouvrir avec un jour de fin sur le modele ET la
  moitie du calcul qui va avec, les deux ensemble.
- Une ACE d'un Catalyst ne peut pas porter `time-range <nom>` : depuis ce
  lot le commutateur DECLARE ses plages horaires — `time-range`,
  `periodic`, `absolute`, `show time-range` et le rendu de configuration
  sont ceux du routeur, une seule declaration pour les deux — mais son
  analyse d'ACE ne lit pas le mot-cle (`grep timeRange
  CiscoSwitchShell.ts` ne rend rien), et son moteur de listes n'appelle
  pas `setTimeRangeResolver`. Une plage y est donc juste, relue, et sans
  consommateur. Le fermer touche l'analyse d'ACE du commutateur ET son
  plan de donnees, ce qui est un autre sujet que la grammaire de la
  plage.
- `absolute start <borne> end <borne>` n'exige pas que la fin suive le
  debut : `absolute start 8:00 20 March 2017 end 17:00 15 March 2017` est
  accepte et decrit une fenetre vide, qu'`isTimeRangeActive` referme
  correctement (aucune date ne satisfait les deux). Ce que fait une vraie
  machine — refuser a la saisie, ou accepter une plage qui ne s'ouvre
  jamais — n'est atteste par aucune capture atteignable depuis ce reseau,
  et les deux sont plausibles ; mesurer avant de trancher.
- Le jour du mois d'une borne `absolute` est borne a 1..31 sans regarder
  le MOIS : `absolute start 8:00 31 February 2017` est accepte.
  `Date.UTC` le reporte alors au 3 mars, donc la plage s'ouvre a une date
  que l'operateur n'a pas ecrite. Ce que refuse un vrai IOS ici n'est pas
  atteste ; le fermer demande soit une capture, soit la decision assumee
  de valider le calendrier.
- La borne HAUTE de `bandwidth <kbps>`, de `priority <kbps>` et de
  `shape {average|peak} <bps>` sous `policy-map class` n'est pas
  appliquee : depuis ce lot un jeton non numerique est refuse et un
  pourcentage est borne a 1..100, mais `bandwidth 999999999` reste
  accepte. La raison est ecrite plutot que devinee — ces bornes dependent
  de la PLATE-FORME (elles varient avec le debit de l'interface sur
  laquelle la politique est appliquee) et la documentation de Cisco n'est
  pas atteignable depuis ce reseau, tous les domaines qui la portent
  etant refuses par le mandataire de sortie. Poser un maximum de memoire
  refuserait sur ce simulateur une valeur qu'une vraie machine accepte.
  A rouvrir avec une capture ou une documentation atteignable.
- `queue-limit <n>` accepte le nombre et IGNORE son UNITE : IOS ecrit
  `queue-limit {<n> [packets] | <n> ms | <n> us | <n> bytes}` et le
  simulateur range la queue telle quelle sans distinguer les unites,
  donc `queue-limit 40 ms` et `queue-limit 40 packets` decrivent la meme
  profondeur pour lui. Rien n'evalue la profondeur d'une file dans ce
  simulateur (aucune mise en file n'a lieu sous une politique de service),
  donc juger l'unite rangerait un critere de plus que rien ne lit ; ce qui
  manque d'abord est le mecanisme, pas la grammaire.
- `class-default` est acceptee sous `policy-map` et rangee avec
  `kind: 'class-default'`, mais rien ne verifie qu'une classe NOMMEE
  designe une `class-map` qui existe : `class ZORGLUB` cree une classe
  vide sous la politique et la rend dans la configuration. Ce qu'un vrai
  IOS fait ici — refuser, ou creer la class-map implicitement — n'est pas
  atteste depuis ce reseau ; mesurer avant de trancher.
- `ip igmp snooping vlan <n>` n'exige pas que le VLAN EXISTE : depuis ce
  lot le numero est borne a 1..4094 (802.1Q), mais `ip igmp snooping vlan
  777` est accepte sur un commutateur qui n'a pas de VLAN 777 et cree
  l'etat de surveillance a vide. La convention d'IOS est que le VLAN
  nomme doit exister ; ce qu'un vrai Catalyst repond exactement dans ce
  cas (refus, ou creation implicite) n'est atteste par aucune capture
  atteignable depuis ce reseau. La meme question se pose pour
  `ip pim snooping vlan <n>`, corrige de la meme facon dans le meme lot.
- Les trois autres ecritures de « un numero de VLAN vaut 1..4094 » du
  commutateur Cisco ne lisent pas encore `parseVlanId` : elles vivent
  dans `CiscoSwitchShell` (la liste d'identifiants d'une commande de
  plage, la vue `show`, et la SVI) et rendent chacune un message
  DIFFERENT pour la meme faute — `% Invalid VLAN id` d'un cote, le caret
  generique de l'autre. Cote Huawei il y en a six de plus, avec leurs
  propres mots (`Error: Wrong parameter found.`). Les unifier est un lot
  a soi : ce n'est pas la borne qui differe mais le MESSAGE, et chacun
  doit rester celui de son constructeur.
- Les bornes de `ip flow-cache timeout active <minutes>` et
  `ip flow-cache timeout inactive <secondes>` ne sont pas appliquees :
  depuis ce lot un jeton non numerique est refuse et la valeur doit etre
  positive, mais `ip flow-cache timeout active 999999` reste accepte. Ces
  deux plages sont documentees par Cisco et sa documentation n'est pas
  atteignable depuis ce reseau (tous les domaines qui la portent sont
  refuses par le mandataire de sortie) ; poser un maximum de memoire
  ferait refuser une valeur qu'une vraie machine accepte.
- `ip flow-export version <n>` est accepte pour 1..9 et RANGE, mais
  l'exportateur emet toujours du NetFlow v5 : `NetFlowAgent` ecrit
  `NETFLOW_V5_VERSION` et le type de son en-tete est le litteral `5`. La
  version configuree est donc un critere que rien n'evalue — ce que la
  convention du depot interdit — et le fermer demande d'ecrire l'encodage
  v9 (gabarits, jeux de champs), qui est un sujet a soi et non une
  question de grammaire. La borne haute retenue ici (9) est le numero de
  version le plus eleve que NetFlow ait porte ; `ip flow-export version 1`
  et `5` sont acceptes de la meme facon et ne changent rien non plus.
- Les bornes des formes `storm-control <type> level {pps|bps} <debit>` ne
  sont pas appliquees : depuis ce lot le debit doit etre un nombre positif,
  mais `storm-control broadcast level pps 99999999999` reste accepte. La
  borne haute depend du DEBIT DU PORT (un seuil en paquets par seconde
  au-dela de ce que le lien peut porter n'a pas de sens) et ce que refuse
  un vrai Catalyst n'est pas atteste depuis ce reseau. La borne du
  POURCENTAGE, elle, est appliquee : c'est de l'arithmetique.
- `storm-control` est range dans `ifExtra`, un sac de LIGNES DE TEXTE par
  interface partage avec `switchport voice` et `srr-queue`. Depuis ce lot
  la ligne est ANALYSEE a la porte, donc seule une commande valide y
  entre, et la vue lit le meme analyseur au lieu de refaire un
  `parseFloat` — mais le magasin reste du texte, et `srr-queue` n'est
  toujours juge par personne (`srr-queue bandwidth share zorglub` est
  accepte et rendu). Fermer `srr-queue` demande sa grammaire, qui n'est
  pas attestee depuis ce reseau ; lui donner un vrai magasin est un autre
  lot, qui touche le rendu de la configuration d'interface.
- `default-information originate metric <n>` est desormais JUGE et n'est
  RANGE nulle part : `_getOSPFExtraConfig()` porte `defaultInfoMetricType`
  et pas de champ pour la metrique elle-meme, si bien que
  `default-information originate metric 50` est accepte, verifie, puis
  oublie — la route par defaut annoncee garde la metrique par defaut. Ce
  lot refuse desormais `metric zorglub` (une valeur impossible ne passe
  plus en silence) mais ne stocke pas la valeur juste, ce qui demande un
  champ sur le magasin ET que l'annonce le lise.
- `metric weights <tos> k1..k5` accepte n'importe quel TOS de 0 a 255,
  alors que la documentation de Cisco dit que la valeur doit TOUJOURS
  etre zero — cette documentation n'est pas atteignable depuis ce reseau
  pour l'attester, et le simulateur n'a de toute facon aucune notion de
  type de service dans sa metrique composite. Ce lot refuse un TOS non
  numerique, ce qui etait le defaut mesure ; restreindre a zero demande
  la capture.
- Les bornes hautes retenues pour `timers throttle spf` (600000 ms),
  `max-lsa` et `default-information originate metric` (16777214, la
  metrique OSPF maximale) sont des ordres de grandeur RAISONNES et non
  des valeurs attestees : la documentation de Cisco n'est pas atteignable
  depuis ce reseau. Elles ne refusent que des valeurs absurdes ; si une
  capture les contredit, ce sont elles qu'il faut corriger et non le
  mecanisme.
- `bgp bestpath <option>` est accepte, range dans le sac de texte du
  processus et rendu tel quel, alors que ses options forment un ensemble
  FERME sur IOS (`as-path`, `compare-routerid`, `med`, `cost-community`…)
  et qu'aucune n'est evaluee par ce moteur. Ce lot ne le referme pas : le
  sac est une decision ECRITE dans le gestionnaire — une option de
  durcissement que le simulateur ne modelise pas doit survivre au
  rechargement d'une topologie plutot que disparaitre —, et la liste
  exacte des options de `bestpath` n'est pas attestee depuis ce reseau.
  A rouvrir avec une capture, en distinguant « option connue mais non
  evaluee » (a ranger) de « mot invente » (a refuser).
- `parseRedistribute` (`inspection/config/RoutingConfigRepository.ts`)
  range tout mot qu'elle ne comprend pas dans un champ `tail` que SEUL le
  rendu relit. Ce lot ferme le cas mesure — l'identifiant de processus
  d'`ospf`/`eigrp`/`bgp`, qui doit etre un nombre — mais un mot inconnu
  place APRES les options (`redistribute static metric 5 zorglub`) tombe
  encore dans `tail` et revient dans la configuration. Le fermer demande
  de trancher, option par option, ce que la commande accepte vraiment, ce
  qui n'est pas atteste depuis ce reseau.
- Neuf parametres de `New-ADUser` ne sont pas declares, chacun parce
  qu'il gouverne un mecanisme que ce simulateur n'a pas : `-Server` et
  `-AuthType` (aucun chemin d'objet ne dialogue avec un contrôleur
  distant — meme raison que pour `New-ADOrganizationalUnit`), `-Type`
  (creer un `iNetOrgPerson` ou toute autre sous-classe de `user`
  demanderait que le schema porte ces classes), `-Certificates`
  (`userCertificate` suppose un certificat X.509 attache a un compte, que
  rien ne lit), `-AuthenticationPolicy` et `-AuthenticationPolicySilo`
  (les silos d'authentification n'existent pas), `-KerberosEncryptionType`
  (le KDC de ce simulateur ne negocie pas de type de chiffrement),
  `-CompoundIdentitySupported` (l'identite composee de Kerberos armore
  n'est pas modelisee) et `-PrincipalsAllowedToDelegateToAccount` (la
  delegation contrainte fondee sur les ressources a bien un magasin cote
  ORDINATEUR, `setComputerAllowedToDelegateTo`, mais aucun cote
  utilisateur). Les declarer les rangerait sans que rien ne les evalue.
- `New-ADUser` accepte encore un `-Name` seul et en deduit le
  sAMAccountName, alors que la documentation ecrit « You must specify the
  SamAccountName parameter to create a user ». Le repli est conserve
  parce qu'il est PERMISSIF et non producteur de mauvaise reponse — il
  cree le compte que l'operateur voulait — et que le refuser ferait
  tomber des laboratoires qui l'utilisent ; mais un compte dont le nom
  porte une espace y prend alors un sAMAccountName avec une espace, ce
  qu'une vraie machine n'accepte pas.
- Le commutateur Cisco porte TROIS resolveurs de nom d'interface :
  `resolvePortName` (correspondance exacte seule), sa propre
  `resolveInterfaceName` (exacte plus une table de prefixes ecrite a la
  main, une vingtaine d'entrees par type) et celle de `CiscoShellBase`
  (exacte plus une heuristique par squelette numerique). Ce lot en ferme
  UN des trois — la methode du commutateur devient un `override` explicite
  de celle de la base, donc les deux plateformes partagent desormais la
  meilleure des deux —, et laisse `resolvePortName`. La fondre changerait
  le COMPORTEMENT de ses appelants (`mrouter interface Gi0/1` serait
  accepte la ou seule la forme longue passe aujourd'hui), ce qui est une
  amelioration mais pas la question de ce lot.
- `snmp-server community <nom> RO <mot>` accepte n'importe quel mot comme
  liste de controle, y compris un nom de liste qui n'existe pas. Ce n'est
  PAS ferme ici et c'est deliberé : IOS ecrit `snmp-server` AVANT
  `access-list` dans sa propre configuration, donc refuser une reference
  en avant empecherait la machine de relire sa propre configuration de
  demarrage — la meme raison qui fait accepter `ip nat inside source
  list <n>` avant que la liste existe. Ce qui manque serait un controle
  a l'EMPLOI et non a la saisie.
- `ip domain lookup source-interface <interface>` accepte une interface
  qui n'existe pas (`zorglub`, `GigabitEthernet9/9`) et la rend dans la
  configuration. Une sonde de cette session a tente de l'exiger et le
  correctif a fait tomber `tuto-dns-cisco-conformite`, qui nomme une
  `Loopback0` non creee — donc un test de conformite du depot affirme le
  contraire de la premisse. Ce que fait un vrai IOS ici n'est atteste par
  aucune source atteignable depuis ce reseau (les domaines de Cisco sont
  refuses par le mandataire de sortie), et l'argument du rejeu ne tranche
  pas : ce simulateur rend cette ligne APRES les interfaces, donc un
  rechargement fonctionnerait dans les deux cas. La moitie du lot a ete
  ABANDONNEE plutot que forcee. A rouvrir avec une capture, en verifiant
  d'abord si le tutoriel dont ce test est tire montre la loopback creee
  avant.
- `set ip dscp`, `set ip tos`, `set traffic-index`, `set mpls-label` et
  `set vrf` ne figurent pas dans `ROUTE_MAP_SET_CLAUSES` et sont donc
  desormais REFUSEES sur une carte de routage. La table declare ce qui
  est atteste et ce que le depot exerce ; ces cinq formes existent sur un
  vrai IOS mais aucune source atteignable depuis ce reseau n'en donne la
  grammaire exacte (les domaines de Cisco sont refuses par le mandataire
  de sortie), et une place declaree au juge trop laxiste vaudrait le sac
  de chaines qu'on vient de retirer. A ajouter des qu'une capture ou une
  documentation les atteste, une entree par forme.
- `redistribution.test.ts` > « the RIP domain learns OSPF-side prefixes
  with the redistribute metric » echoue sur `0101d8f5`, c'est-a-dire
  AVANT tout travail de cette session — verifie par `git stash` sur un
  arbre propre. La route `192.168.3.0` redistribuee d'OSPF vers RIP
  n'arrive pas jusqu'a R1. Defaut de convergence a diagnostiquer, non
  imputable au lot route-map, qui ne touche ni RIP ni OSPF.
- `apply preference` et `car cir` de VRP n'ont pas de borne HAUTE
  appliquee : la premiere est une distance administrative, la seconde un
  debit en kbit/s, toutes deux bornees par la PLATEFORME, et la
  documentation de Huawei n'est pas atteignable depuis ce reseau. Seule
  la certitude « c'est un nombre » est appliquee (`vrpNombre`), ce qui
  ferme le `NaN` sans inventer un plafond. A rouvrir avec une capture.
- Le classificateur de trafic de ce simulateur accepte `if-match vlan`
  la ou VRP ecrit `if-match vlan-id`. Le lot des valeurs de politique VRP
  a juge la VALEUR (1-4094, via `parseVlanId`) sans toucher au MOT :
  changer l'orthographe acceptee sans capture remplacerait une invention
  par une autre. A trancher avec une transcription reelle.
- `if-match cost` de VRP est desormais range et rend le noeud ECHOUANT
  FERME, comme `acl`, `community`, `as-path`, `interface` et
  `ext-community` avant lui : `RoutePolicyRouteInput` ne porte aucun cout
  a comparer. L'evaluer demande de faire voyager la metrique de la route
  redistribuee jusqu'a la politique, ce qui est un autre sujet que la
  grammaire de la CLI.
- `match dscp` et `match precedence` sont REFUSES sur un `class-map` de
  qualite de service, et c'est juste en l'etat : `ClassMapMatch` ne
  connait que quatre genres (`access-group-name`, `access-group-num`,
  `protocol`, `any`) et RIEN n'evalue une classe QoS ici — le magasin
  n'est lu que par le rendu de la configuration. Les accepter rangerait
  un critere que personne ne lit, ce que la regle du depot interdit. Ce
  qui manque pour les ouvrir est un evaluateur de classe sur le plan de
  donnees, pas une ligne d'analyse ; `DSCP_KEYWORD_TO_VALUE` d'`ACLEngine`
  porte deja les noms, et `vrpDscp` de `vrpPolicyValues.ts` la lit deja.
- `match protocol <nom>` d'un `class-map` accepte n'importe quel mot. Le
  nom vient de NBAR, dont la liste depend de la plateforme et des modules
  charges, et aucune source atteignable depuis ce reseau ne l'atteste —
  une liste ecrite de memoire refuserait des protocoles reels. La valeur
  n'est de toute facon evaluee par personne (voir l'entree precedente).
- Le nom d'une option DHCP ecrite en `hex` n'est verifie que sur son
  alphabet (chiffres hexadecimaux et points) : la PARITE du nombre de
  chiffres, qu'un vrai IOS controle puisqu'un octet en prend deux, ne
  l'est pas. Trouve en ecrivant `dhcpOptionValueIsValid` ; non ferme
  faute d'une capture disant ce qu'IOS repond a un nombre impair.
- `import-route rip`, `import-route isis`, `import-route bgp`,
  `import-route ospf` et `import-route unr` sont ACCEPTES par la vue OSPF
  de VRP et JETES : seuls `static` et `direct`/`connected` alimentent
  `_getOSPFExtraConfig()`. Le lot des vues de routage a ferme le mot
  INVENTE (un protocole hors de la liste est desormais refuse au lieu
  d'etre avale) et n'a pas ouvert les cinq autres : les brancher demande
  une source de routes par protocole cote OSPF, ce qui est un sujet de
  moteur et non de grammaire. La consequence aujourd'hui est qu'une
  redistribution declaree pour l'un de ces cinq ne redistribue rien et
  ne parait pas non plus dans la configuration.
- `gateway-list` de VRP accepte plusieurs adresses et le magasin les
  garde toutes, mais VRP borne cette liste a HUIT entrees comme IOS le
  fait pour `default-router` — la borne est appliquee cote IOS
  (`parseAddressList`) et PAS cote VRP, faute d'une source atteignable
  disant si Huawei borne au meme nombre. Seule la validite de chaque
  adresse est controlee des deux cotes.
- `VRP_LEASE_MAX` borne `lease day` a 999 jours : c'est la borne d'IOS
  transposee (365) elargie a ce que VRP accepte d'apres les exemples
  atteignables, et non une valeur attestee. Les bornes de `hour` (23) et
  `minute` (59) sont, elles, celles du calendrier et donc certaines. A
  reprendre avec une capture.
- La vue `ip pool` de VRP porte la meme forme que la politique et les
  vues de routage : `gateway-list zorglub` et `dns-list zorglub` sont
  acceptes et RENDUS, `network zorglub mask 24` et `lease day zorglub`
  sont acceptes et jetes. Lot jumeau de `probe-vrp-vues-routage`, a
  ecrire avec les memes outils (`estAdresseIPv4`, `boundedInteger`) ;
  non fait ici pour ne pas melanger deux vues dans un meme lot.
- `-Server`, `-AuthType` et `-Instance` en ENTREE DE PIPELINE ne sont pas
  declares sur `New-ADOrganizationalUnit` (ni sur `Set-`/`Remove-`), alors
  que la documentation du cmdlet les porte. `-Server` et `-AuthType`
  gouvernent le choix et l'authentification du contrôleur interroge :
  toutes les commandes d'OBJET de ce simulateur passent par
  `requireStore()`, c'est-a-dire l'annuaire LOCAL de la machine, et aucun
  chemin ne dialogue avec un contrôleur distant pour lire ou ecrire un
  objet — seuls `Install-ADDSDomainController`, `New-ADDomain` et
  `New-ADTrust` evaluent un `-Server`, parce qu'eux composent vraiment.
  Les declarer les rangerait sans que rien ne les evalue, ce que la
  convention du depot interdit. `-Instance` est evalue comme GABARIT (un
  objet passe en parametre) mais pas comme entree de PIPELINE, le
  `Import-Csv | New-ADOrganizationalUnit` de la methode 3 de la
  documentation demandant que le cmdlet lise `ctx.pipeInput` par
  PROPRIETE, mecanisme que ce moteur n'a pas.
- `-Properties` est declare par `Get-ADUser`, `Get-ADComputer`,
  `Get-ADObject` et `Get-ADOrganizationalUnit` et EVALUE PAR AUCUN : ces
  vues rendent toutes leurs proprietes, quoi qu'on demande. Sur une vraie
  machine le cmdlet rend un JEU PAR DEFAUT et `-Properties` seul y ajoute
  le reste — c'est ce qui fait qu'un `Get-ADOrganizationalUnit` sans
  `-Properties Description` n'affiche PAS la description, question posee
  mille fois. Non ferme ici parce que c'est un lot a soi, sur quatre
  cmdlets a la fois : leur donner un jeu par defaut a chacun demande de
  MESURER lequel, et le faire pour la seule OU laisserait `-Properties`
  vivant d'un cote et inerte des trois autres, c'est-a-dire deux reponses
  a une meme question. Ce lot rend donc TOUT ce qui est pose, choix qui
  ne cache aucune donnee — l'inverse aurait rendu invisible la
  description que l'operateur vient d'ecrire.
- Un attribut pose par `-OtherAttributes` est relu sous le nom que
  l'arbre LDAP stocke, c'est-a-dire en MINUSCULES (`postofficebox`), la
  ou une vraie machine rend la casse canonique du schema
  (`postOfficeBox`). Sans consequence a l'usage — les noms d'attributs
  LDAP sont insensibles a la casse et l'acces aux proprietes de ce moteur
  PowerShell l'est aussi, donc `$ou.postOfficeBox` repond (mesure) —
  mais un `Format-List` affiche la clef stockee. Fermer cela demande que
  le `SchemaValidator` porte la casse canonique de chaque attribut, ce
  qu'il ne fait pas.

- `loopback-detect`, `port-security`, `storm-control`, `flow-control`,
  `port-mirroring` et `am` d'une interface de commutateur VRP passent par
  un SAC de texte partage : la ligne est gardee telle quelle et rendue,
  donc `loopback-detect zorglub` survit au rechargement d'une topologie.
  C'est la decision ECRITE de ce depot pour une commande reelle qu'il ne
  modelise pas — la meme que pour `ip ssh server algorithm` — et le lot
  des identifiants de VLAN l'a laissee telle quelle : leur donner un
  vocabulaire demande d'attester celui de VRP, hors de portee depuis ce
  reseau, et une liste ecrite de memoire refuserait des commandes reelles.
- `IPTABLES_MATCH_MODULES` declare vingt et un modules. Le moteur en EVALUE douze : `state`, `conntrack`, `multiport`, `limit`, `mac`,
  `iprange`, `recent`, `comment` et les quatre modules de protocole `tcp`, `udp`, `icmp`, `icmp6` (leurs options sont des CHAMPS
  de la regle : ports, drapeaux, options TCP, type ICMP). Les neuf autres -- `addrtype`, `mark`, `connmark`, `owner`, `pkttype`,
  `length`, `ttl`, `hashlimit`, `string` -- sont acceptes et listes (le vrai iptables les connait) mais ne correspondent a RIEN :
  une regle qu'on ne sait pas decider ne devient pas plus large que son texte. A reprendre module par module ; `mark`/`connmark`
  demandent des marques PAR PAQUET et l'evaluation des tables mangle aux crochets, `owner` l'uid du processus emetteur.
- `scenario-windows-log-export-remoting.test.ts` > « Export-Csv puis
  Import-Csv … en CSV » echoue sur `78370a4b3`, c'est-a-dire AVANT le lot
  des regles de pare-feu netsh — verifie par `git stash` sur un arbre
  propre. `(Import-Csv …).Count` rend `NaN`. A diagnostiquer ; non
  imputable a ce lot, qui ne touche ni PowerShell ni le journal
  d'evenements.
- `WinNetsh.ts` reference un type `NetshContext` qui n'existe pas (deux
  sites, `handleShowAddresses` et son voisin), donc deux erreurs de
  compilation. Elles sont ANTERIEURES au lot des regles de pare-feu —
  verifiees par `git stash` — et font passer la reference de 247 a 248.
  Le contexte reellement passe est `WinCommandContext` ; corriger la
  declaration demande de verifier ce que les deux fonctions lisent.
- Il reste 53 continuations DECLAREES (0 + 27 + 6 + 20, cliquet resserre
  a ces nombres) qui ne sont pas des chemins de commande a part entiere :
  `no spanning-tree {backbonefast|bpdufilter|…}`, `ip igmp snooping
  {immediate-leave|mrouter|querier|vlan}` et son `no`, `class-map
  {match-all|match-any|type|inspect}`, `ip flow-cache`/`ip flow-export`,
  `zone-pair security {source|destination}`, `ip community-list
  {expanded|standard}`, `track {interface|ip|routing}`, `radius server`.
  Les declarer est la bonne facon de les annoncer aujourd'hui — c'est la
  decision ecrite dans `ciscoContinuations.ts`, prise apres qu'une
  extraction depuis le TEXTE SOURCE eut fait disparaitre `level` de
  l'aide de `no privilege`. En faire de VRAIS noeuds leur donne en plus
  un gestionnaire, des arguments types et un refus propre, ce que le lot
  `show ip igmp snooping` + `clear port-security` vient de faire pour le
  mode privilegie du commutateur, tombe a ZERO. Suite : famille par
  famille, en baissant le cliquet a chaque fois.
- `no spanning-tree vlan <n>` coupe desormais CE VLAN et le rend, mais la
  garde `isVlanStpEnabled(key)` de `sendBpdu` lit la CLE d'instance : en
  PVST la cle EST le VLAN, donc la garde est exacte ; en MST la cle est
  un numero d'instance, si bien qu'un `no spanning-tree vlan 10` sous
  `spanning-tree mode mst` bornerait l'instance 10 et non le VLAN 10. Le
  cas n'est pas atteignable par les laboratoires actuels (aucun ne coupe
  un VLAN en MST) et le corriger demande de traduire VLAN vers instance
  a la coupure, ce qui est le sujet de la region MST et non celui de
  cette commande.
- `spanning-tree priority <n>` est accepte en configuration GLOBALE alors
  qu'un vrai Catalyst ne connait cette forme que sous `vlan <n>`. Le lot
  qui a fait tenir parole a l'aide du commutateur l'a LAISSEE : des
  laboratoires du depot s'en servent, et la retirer est un changement de
  comportement a mesurer pour lui-meme. Ce qui est corrige est seulement
  que `spanning-tree priority ?` annonce desormais un NOMBRE au lieu de
  reproposer les freres du parent.
- Le garde-fou « un mot que `?` propose est un mot qui existe » ne
  DESCEND pas dans le sous-arbre d'un mot qu'il refuse d'executer :
  `NE_PAS_EXECUTER` sert aux deux usages a la fois, si bien qu'`ip`,
  `debug`, `do`, `show` et vingt autres bloquent tout ce qui est sous
  eux. Mesure en separant les deux notions et en portant la profondeur a
  quatre : 2096 signalements, dont l'immense majorite sous `debug` et
  `do` (qui rejoue l'arbre privilegie). Les separer pour de bon demande
  une campagne de correction a la mesure de ce nombre ; le lot du
  commutateur a ferme ce que le balayage ACTUEL voit, ce qui etait deja
  139 cas que personne ne regardait.
- `?` propose sur un PORT PHYSIQUE de commutateur VRP les cinq commandes
  qui n'existent que dans la vue d'une `Eth-Trunk` (`mode`, `lacp`,
  `load-balance`, `max`, `least`). L'execution refuse correctement — le
  lot qui a fait tenir parole a l'aide de VRP a corrige la place du caret
  — mais l'AIDE continue de les annoncer : le trie d'interface est unique
  pour les deux genres de port, et le filtrage par contexte n'existe que
  cote Cisco (`commandVisibleToNow`, qui ne connait que le mode, le
  privilege et la vue). Lui donner la notion de « quel genre d'interface
  est selectionnee » est un autre lot.
- Le balayage « un mot que `?` propose est un mot qui existe » n'est pas
  encore un TEST pour VRP : le lot qui l'a fait tourner a la main sur les
  deux machines Huawei a corrige ce qu'il a trouve (2 mots-cles nus, 3
  carets) et n'a pas fige le balayage, faute d'un equivalent VRP du
  `NE_PAS_EXECUTER` de la version Cisco — la liste des commandes qu'on ne
  peut pas executer dans un balayage (`reboot`, `save`, `reset`…) doit
  etre etablie pour VRP avant qu'un tel test soit sur.
- `probe-aide-tient-ses-promesses.test.ts` — le plus lourd des garde-fous
  d'aide, celui qui execute TOUT ce que `?` propose sur le routeur — ne
  termine plus dans ce conteneur : le processus est tue par
  `ERR_WORKER_OUT_OF_MEMORY` apres environ 140 s, avec ou sans
  `--max-old-space-size=6144`, sur les deux reservoirs (`forks` comme
  `threads`). Mesure : le meme echec se produit avec toutes les
  modifications en cours REMISES, donc il est ANTERIEUR et ce n'est pas
  une regression d'un lot. Ses cinq freres plus legers
  (`probe-cli-aide-egale-execution`, `probe-aide-cr-tient-sa-promesse`,
  `probe-commutateur-aide-tient-parole`, `probe-aide-decrit-la-bonne-place`,
  `probe-aide-noeuds-intermediaires`) tournent et sont verts, donc la
  couverture n'est pas perdue — mais tant que celui-la ne tourne pas, la
  promesse « tout mot annonce s'execute » n'est plus VERIFIEE sur le
  routeur, seulement sur le commutateur. Le fermer demande de borner ce
  que le balayage retient en memoire (il construit un equipement par mot
  teste) plutot que d'agrandir le tas.
- Les onze autres mots-cles que le glouton `spanning-tree` absorbe
  (`portfast`, `mode`, `pathcost`, `vlan`, `extend`, `loopguard`,
  `priority`, `mst`, `bpdufilter`, `bpduguard`, `default`) reproposent
  encore les SOEURS de la famille apres eux quand ils n'ont pas de suite
  declaree, parce que l'aide reste sur le noeud glouton et y rejoue ses
  propres enfants. Le lot qui a ferme `backbonefast` et `uplinkfast` ne
  les a pas fermes : chacun demande de mesurer ce qu'il prend VRAIMENT
  avant de le declarer, et declarer de travers y mettrait un mensonge de
  plus. La bonne facon de les fermer est de les MIGRER — un mot-cle qui
  devient une vraie commande du socle porte sa place, son refus et son
  aide d'un seul tenant.
- `show running-config` d'un Catalyst rend `spanning-tree mode pvst`
  apres `no spanning-tree mode`, c'est-a-dire le mode par DEFAUT. Un
  vrai Catalyst ecrit-il cette ligne dans sa configuration d'usine ? La
  question n'est pas tranchee : `cisco.com` est refuse par le mandataire
  de sortie de ce reseau, et la trancher de memoire est exactement ce
  que ce depot refuse. Les deux reponses ont une consequence — si la
  ligne est tacite, la rendre fait qu'une topologie importee decrit un
  reglage que personne n'a pose ; si elle ne l'est pas, la taire perd
  l'information au rechargement. La sonde de la famille observe donc le
  COMPORTEMENT (le retour a PVST+) et pas le rendu. A rouvrir des qu'une
  capture reelle de configuration d'usine est atteignable.

### [ui] un port `Serial` de routeur est cree avec le type `ethernet`

**Mesure** : `interface Serial0/0/0` sur un routeur Cisco passe par
`Router._createVirtualInterface`, qui ecrit `new Port(name, 'ethernet')`
en dur. Le port existe, il est bien cablable — une interface serie est
un vrai port de facade, et le lot « une interface virtuelle n'a pas de
prise » a pris soin de ne PAS l'en exclure — mais le selecteur de
cablage le range sous « Ethernet » et propose un cable Ethernet pour un
lien WAN serie. `ConnectionType` porte pourtant `'serial'`, et le
selecteur sait deja grouper par type et n'offrir que les types presents
des deux cotes.

**Non corrige ici** : le type d'un port n'est pas qu'une etiquette
d'affichage. Il est lu par la negociation de `Cable`, par le groupement
du selecteur et par tout ce qui filtre sur `iface.type`, et aucun port
`'serial'` n'existe aujourd'hui dans le depot — donc poser le bon type
demande d'abord de mesurer ce qu'un lien serie doit negocier (debit,
duplex, horloge DCE/DTE, `clock rate`), ce qui est un lot a soi et non
un changement d'une ligne. Le faire a l'aveugle donnerait un port d'un
type que rien ne sait traiter.

### [nettcpip] pas de flux WARNING : une cmdlet ne peut pas AVERTIR et rendre un objet

**Mesure** : `Test-NetConnection zorglub.invalid` sur une vraie machine
Windows ecrit `WARNING: Name resolution of zorglub.invalid failed` PUIS
l'objet de resultat — deux flux distincts, l'avertissement et la sortie.
Ici le runtime n'en a qu'un : `PSRuntime` ecrit
`const emitted = this.outputLines.length > before; if (!emitted && result
!== null …)`, donc **la valeur de retour d'une cmdlet est JETEE des que la
cmdlet a emis une seule ligne**. Emettre l'avertissement puis l'objet par
`ctx.emit` fonctionne mais rend l'objet par le formateur brut
(`ComputerName=zorglub.invalid; RemoteAddress=; …`) au lieu de la vue en
liste, ce qui est pire que l'absence d'avertissement.

**Choix fait** : `Test-NetConnection` REND l'objet et n'avertit pas ;
`RemoteAddress` vide et `PingSucceeded : False` disent deja que la
resolution a echoue, et aucune interface n'est inventee. `Write-Warning`
(`OutputCmdlets.ts`) a la meme limite et la contourne en n'ayant rien a
rendre.

**A rouvrir** avec un vrai flux d'avertissement dans `PSRuntime`, distinct
de la sortie — ce qui profiterait a toute cmdlet, pas seulement a
celle-ci.

### [nettcpip] `InterfaceMetric` est la constante 25

**Mesure** : `Get-NetIPInterface` rend `InterfaceMetric : 25` pour chaque
interface, quelle que soit la vitesse du lien. Windows calcule une
metrique AUTOMATIQUE depuis le debit (une carte a 1 Gbit/s ne porte pas la
meme qu'une carte a 10 Mbit/s), et `Set-NetIPInterface -InterfaceMetric`
la surcharge. La colonne est retiree du rendu plutot que d'annoncer un
nombre que rien ne mesure, et `-InterfaceMetric`/`-AutomaticMetric` sont
REFUSES en nommant la brique qui manque.

**Non corrige ici** : la table de correspondance debit → metrique est
publiee par Microsoft mais `learn.microsoft.com` est refuse par le
mandataire de sortie de ce reseau, et l'ecrire de memoire serait
l'invention que ce depot refuse. A rouvrir quand la table est atteignable.

### [windows] la premiere carte s'appelle `Ethernet 0`, la ou Windows ecrit `Ethernet`

**Mesure** (chapitre 19 du livre de securite Linux) : `Test-NetConnection`
sur PC-ACCUEIL rend `InterfaceAlias : Ethernet 0`. `toDisplayName`
(`devices/windows/WindowsInterfaceNaming.ts`) traduit `ethN` en
`Ethernet N` ; Windows, depuis Windows 8, nomme la premiere carte
`Ethernet`, puis `Ethernet 2`, `Ethernet 3` : un `Ethernet 0` n'existe
jamais. `toPortName` accepte deja `Ethernet` pour `eth0`, si bien que les
deux sens ne sont meme pas inverses l'un de l'autre.

**Non corrige ici** : le nom est ecrit dans 97 fichiers de tests, dans
`src/labs/hostAddressing.ts` et `src/labs/borealAd/build.ts`, et dans le
texte de trois livres en cours de redaction par d'autres sessions
(`securiser-windows-server`, `syslog`, et le chapitre 2 de celui-ci).
Le changer seul casserait leurs chapitres au milieu de leur ecriture :
c'est un lot a part, qui reecrit les livres en meme temps.

### [nettcpip] `Get-NetConnectionProfile.Name` est l'alias de la carte

**Mesure** : le profil rend `Name : Ethernet 0`, c'est-a-dire le nom de la
CONNEXION. Sur une vraie machine `Name` est le nom du RESEAU — « Network »,
ou le nom du domaine quand la carte est `DomainAuthenticated` — et c'est
ce que `-Name` filtre. Les deux se confondent ici parce qu'aucune notion
de nom de reseau n'existe.

**Non corrige ici** : le deduire du domaine joint est faisable
(`WindowsPC` porte un modele de domaine) mais ne couvre pas le cas non
joint, ou Windows numerote les reseaux qu'il a vus (« Network 2 ») — un
etat persistant qui n'existe pas ici. Inventer l'un des deux serait pire
que la confusion actuelle, qui est au moins stable.

### [nettcpip] `Test-Connection` : dix parametres declares et lus par personne

**Mesure** : `-Delay`, `-BufferSize`, `-TimeoutSeconds`, `-Source`,
`-IPv4`/`-IPv6`, `-ResolveDestination`, `-Repeat`, `-Traceroute`,
`-MtuSize` et `-TcpPort` sont declares par la documentation de PowerShell
et lus par personne ; `Status` rend `Success`/`Failure` alors que le champ
est un `IPStatus`, dont `Failure` n'est pas une valeur (`TimedOut`,
`DestinationHostUnreachable`…).

**Non corrige ici** : les quatre jeux de parametres (`DefaultPing`,
`RepeatPing`, `TraceRoute`, `MtuSizeDetect`, `TcpPort`) sont un lot a
soi.

### [dnsclient] `Get-DnsClient`, `Set-DnsClient` et `Register-DnsClient` n'existent pas

**Mesure** : `grep` sur le registre de cmdlets ne trouve aucune de ces
trois ; les occurrences du nom dans le depot sont toutes des
sous-chaines de `Get-DnsClientServerAddress` et `Get-DnsClientCache`.
`Get-DnsClient` rend les proprietes DNS par interface (`Suffix`,
`RegisterThisConnectionsAddress`, `UseSuffixWhenRegistering`), dont la
matiere existe deja en partie (`WindowsPC` porte un suffixe DNS et
`ipconfig /all` l'affiche).

**Non corrige ici** : `Register-DnsClient` suppose la mise a jour
dynamique DNS cote client, que `src/network/dns/update/` sait faire cote
serveur — c'est donc un branchement reel et non une invention, mais il
touche l'enregistrement A/PTR d'un hote et son interaction avec le role
serveur DNS de Windows, ce qui est un lot a soi.
### [powershell] `netsh wlan add profile` ne lit pas le XML du profil

**Mesure** : `netsh wlan add profile filename="C:\temp\quoi-que-ce-soit.xml"`
repond « Cannot find the file » pour tout nom de fichier autre que
`test-wifi.xml`, seul profil modelise, enregistre sous le nom `TestWiFi`.
Le vrai `netsh` lit le fichier, y trouve `<name>` et `<SSID>`, et
enregistre le profil sous CE nom.

**Pourquoi ce n'est pas ferme ici** : `WinCommandContext` — le contexte
que tous les `netsh` recoivent — ne porte AUCUN acces au systeme de
fichiers. Lire le XML demande d'y ajouter un port de lecture, ce qui
touche tous les sous-contextes de `netsh` ; c'est un lot a soi. En
attendant, le seul profil connu est declare comme tel plutot que
d'accepter n'importe quel nom en pretendant l'avoir lu.

### [powershell] la mise en page de `netsh winhttp` n'est pas verifiee sur transcription

**Mesure** : deux ecritures de `netsh winhttp show proxy` coexistaient —
celle de `WinNetsh` (deux espaces d'indentation, pas de ligne vide) et
celle de l'executeur PowerShell (quatre espaces, ligne vide apres
l'en-tete). La seconde est supprimee comme doublon ; la premiere reste
donc la seule. Laquelle correspond a la vraie sortie de Windows n'a pas
pu etre tranchee : la documentation de Microsoft ne publie que la
grammaire, et les pages qui portent une transcription
(`documentation.n-able.com`, `parsiya.net`, `learn.microsoft.com`) sont
toutes bloquees par le proxy de sortie. Aucune des deux n'a donc ete
choisie sur autorite — on a garde celle qui vit avec ses tests, et la
question reste ouverte.

### [powershell] pas de canal de controle de services / de processus a distance

**Mesure** : `Get-Service -ComputerName <autre machine>` et
`Get-Process -ComputerName <autre machine>` sont REFUSES, en nommant la
brique : il n'y a pas de canal SCM ni de canal de processus a distance
dans ce simulateur. Le parametre etait auparavant ACCEPTE et IGNORE, si
bien qu'une supervision interrogeant un second contrôleur de domaine
lisait en fait les services de la machine locale et concluait « tout va
bien » — le pire des trois cas de la regle 6.
`scenario-ad-health-monitoring` mesure desormais la consequence : les six
services du DC distant comptent comme inaccessibles.

**Ce qu'il faudrait** : un vrai dialogue (RPC/WinRM) entre les deux
machines, sur le fil, comme le reste du projet — pas un raccourci qui
appellerait la methode de l'objet distant.

### [powershell] quatre criteres REFUSES faute de la brique en dessous

**Mesure** : ce lot a ferme quatre parametres qui etaient ACCEPTES et
IGNORES — le pire des trois cas de la regle 6, l'apparence sans l'effet.
Chacun rend desormais un refus qui NOMME la brique absente :

- `Get-Process -Module` / `-FileVersionInfo` : un processus du simulateur
  ne porte pas de liste de modules charges, ni de bloc de version de
  fichier. Il faudrait que `ProcessInfo` porte l'image et ses
  dependances.
- `New-Item -ItemType SymbolicLink` / `HardLink` / `Junction` :
  `SimulatedFileSystem` n'a pas de notion de lien — un chemin y designe
  un seul noeud. Il faudrait un type de noeud « lien » et sa resolution
  dans chaque lecture.
- `Initialize-Disk` : un disque du simulateur est derive du systeme de
  fichiers et ne porte AUCUNE table de partition ; il n'y a rien a
  initialiser.
- `Format-Volume` : un volume EST le systeme de fichiers de la machine ;
  le formater reviendrait a l'effacer.

**Consequence tenue** : aucune de ces cmdlets ne declare
`supportsShouldProcess`. Annoncer « What if: Performing the operation … »
pour un geste que le moteur ne sait pas poser serait exactement la meme
apparence sans l'effet, dans l'autre sens — les deux tests qui
l'attendaient epinglaient une invention du moteur mort et sont corriges.

### [logging] `logging host` ne porte ni `vrf`, ni `xml`, ni `filtered`, ni `session-id`
La commande declaree — et evaluee — est `logging [host] <ip>
[discriminator <nom>] [transport {udp|tcp} [port <1-65535>]]`. La
documentation Cisco decrit en plus, sur les plateformes recentes,
`vrf <nom>`, `xml`, `filtered [stream <id>]`, `sequence-num-session`
et `session-id {hostname|ipv4|ipv6|string <texte>}`.
**Mesure** : `logging host 10.0.0.1 vrf V1` repond `% Invalid input
detected at '^' marker.`, comme les quatre autres.
**Ce qui a ete cherche** : `cisco.com` est BLOQUE par le mandataire de
sortie de ce reseau (`EGRESS_BLOCKED` sur
`/c/en/us/td/docs/ios-xml/ios/esm/command/esm-cr-book/esm-cr-a1.html`),
et le resume d'un moteur de recherche nomme ces mots-cles sans donner
leur grammaire exacte ni leur effet.
**Report** : declarer une place dont on ne connait ni la forme ni
l'effet, c'est la faire accepter puis ne rien en faire — exactement le
defaut que la migration referme partout ailleurs. Le refus actuel dit
la verite : la plateforme ne les porte pas. A rouvrir des que la
reference est atteignable.

### [cli] le garde-fou des `<cr>` n'entrait dans aucun sous-mode — TOUS FERMES
`probe-aide-cr-tient-sa-promesse` balayait trois modes : `show` en EXEC
privilegie, la configuration globale et celle d'interface. Aucun
sous-mode. Promene dans huit d'entre eux, le meme balayage a trouve 77
`<cr>` annonces pour des frappes que la machine refuse par
`% Incomplete command.` — le defaut exact que ce garde-fou existe pour
empecher, dans les endroits ou il ne regardait pas.
**Mesure** (routeur Cisco, profondeur 3, un materiel neuf par
validation) :
- `config-router-ospf` 20 — FERMES, et le mode est desormais balaye.
  Le balayage en avait compte VINGT-ET-UN, un de plus que la mesure
  d'origine : `area filter-list`, annonce au rang de l'identifiant
  d'aire.
- `config-line` 13 — FERMES, et le mode est desormais balaye. Le trie
  y etait deja vide : les treize venaient de places DECLAREES
  facultatives (`exec-timeout`, `login-timeout`, le protocole de
  `transport`) et de trois mots-cles qui ouvrent une famille sans etre
  une commande (`transport`, `accounting`, `authorization`).
- `config-router-eigrp` 6, `config-router-bgp` 5, `config-dhcp` 2 —
  FERMES. Le balayage en a compte VINGT dans ces modes plutot que
  treize : RIP en portait cinq que la mesure d'origine n'avait pas
  vus, et le pool DHCP deux de plus (`utilization mark high` et `low`).
  Les huit sous-modes sont desormais balayes, et le compte est zero.
- `config-view` 4, `config-route-map` 24 et `config-acl-ext` 3
  (`sequence`, `sequence deny`, `sequence permit`) — FERMES. Les quatre
  sous-modes correspondants sont desormais balayes : les deux vues, et
  les deux sortes de liste d'acces nommee. Le mot-cle `sequence` n'a pas
  ete corrige mais SUPPRIME — la documentation Cisco ne le donne pas
  pour ce sous-mode, ou le numero s'ecrit nu en tete de l'entree.
`config-class-map`, `config-policy-map`, `config-keychain` et
`config-vrf` en comptent zero : ils sont deja declares sur le socle.
**Cause** : un noeud du trie porte une action et aucun parametre
declare, donc son arite minimale vaut zero, donc `?` annonce qu'on peut
valider. Le socle, lui, la deduit des places declarees.
**Report** : poser 73 `requireArgs` sur un trie qu'on vide serait
ecrire une seconde fois ce que chaque gestionnaire sait deja, sur un
moteur qui doit disparaitre. Chaque famille migree en ferme son lot,
et le sous-mode entre alors dans le balayage — l'y faire entrer avant
epinglerait le defaut au lieu de le mesurer.

### [acl] l'invite d'une ACL ARP emprunte celle d'une liste IP ETENDUE
Les listes IP ont desormais leurs deux sous-modes des DEUX cotes
(`config-std-nacl`, `config-ext-nacl`). Le mode `config-acl` du
commutateur ne sert donc plus qu'a `arp access-list` — mais il rend
toujours `{host}(config-ext-nacl)#`, l'invite d'une liste IP etendue.
**Mesure** : `arp access-list AA` sur un Catalyst rend
`SW1(config-ext-nacl)#`.
**Ce qui a ete cherche** : cisco.com est BLOQUE par le mandataire de
sortie de ce reseau, et rien d'atteignable ne donne le texte que
Catalyst affiche pour ce sous-mode.
**Report** : remplacer une invite fausse par une invite INVENTEE ne
serait pas un progres — la premiere se voit, la seconde se croit. A
fermer des que la reference est atteignable.

### [tests] `wan-vpn-tests` 15.09 tombe par intermittence dans un grand balayage
`15.09 — Huawei BR3 routing should remain intact with VPN config` a
rendu `expected '…' to contain '0% packet loss'` une fois sur deux
passages du MEME jeu de 234 fichiers.
**Mesure** : seul, il passe des deux cotes ; dans le grand balayage il
est tombe au premier passage sur la branche, et pas au second, ni sur
le meme jeu joue sur la base. Un `ping` qui perd des paquets n'est pas
un depassement de delai — `pingOnSimulatedClock` lui prete deja une
horloge virtuelle, et `advanceUntilSettled` est borne en TOURS, pas en
secondes. La piste la plus probable est un etat partage entre fichiers
d'un meme worker : `beforeEach` y remet a zero les generateurs de noms
et de MAC, ce que `setupGlobalState` fait deja, et deux remises a zero
peuvent redonner a un equipement une adresse qu'un autre porte encore.
**Report** : un cas qui tombe une fois sur deux ne dit pas ce qu'il
mesure. Le stabiliser demande de trouver le fichier avec lequel il se
couple, ce qui est un lot en soi — et il ne bloque aucun autre travail
tant qu'il est nomme ici.


### [huawei] la ligne console n'est pas gardee a l'ouverture du terminal
`user-interface console 0` (`authentication-mode password`, `set authentication password`) est range, rendu et sauvegarde sur le routeur et le
commutateur, mais `HuaweiTerminalSession` ouvre la console sans rien demander. Cote Cisco la porte existe (`CiscoTerminalSession.maybeStartConsoleLogin`).
**Bloque** : l'enchainement exact affiche par VRP a l'ouverture de la console (banniere, nombre d'essais, texte du refus) n'est dans aucune page
d'`official_docs`. `super password` et `command-privilege` manquent pour la meme raison.


### [nat64] ce qui reste
`Nat64Translator` (RFC 6146/7915) tourne sur le plan de donnees d'un `Router` (API `enableNat64`) et sur le FortiGate a la maniere de FortiOS 7.6 :
VIP `vip6` (`embedded-ipv4-address` ou `ipv4-mappedip`), pool `nat64` et sa route vers `naf.<vdom>`, politique `nat64`, `config system dns64`.
**Reste** : (1) aucune commande Cisco/Huawei de NAT64, faute de documentation constructeur dans `official_docs` ; (2) `pba-interim-log` d'un pool par
blocs : le format du journal intermediaire n'est documente sur aucune page atteignable ; (3) `naf.root`, `ssl.root` et `l2t.root` ne figurent pas dans
`config system interface`, alors que le boitier 7.6.2 les y montre : leur rendu entre dans tous les exports et dans le livre, chantier a part ;
(4) `curl` n'essaie qu'une adresse par nom : la bascule RFC 8305 vers la suivante demande de porter la file d'adresses de `lib/connect.c`.


### [auditd] ce que le demon et autrace ne font pas encore
`auditd.conf` est lu par un seul analyseur (`audit/daemon/AuditdConfig.ts`, port de `auditd-config.c`), le demon
applique rotation, actions d'espace, ENRICHED, `log_group` et signaux (`audit/daemon/AuditdLogWriter.ts`, port de
`auditd-event.c`), le dispatcher audisp lance `audisp-syslog` et `audisp-af_unix` (`audit/daemon/dispatch/`).
La commande `auditd` (`-f -l -n -s -c`, `audit/tools/AuditdCommandTool.ts`, port du `main` de `auditd.c`) demarre le
demon a la main, ecrit `/var/run/auditd.pid` et refuse de reprendre le noyau a un demon deja inscrit
(`Unable to set audit pid, exiting` + `DAEMON_ABORT`). `autrace` (`audit/tools/AutraceTool.ts`, port de `autrace.c`)
pose les regles `pid=N` et `ppid=N`, execute le programme comme enfant sous ce pid et nettoie.
Le binaire reel n'a pas pu etre lance (il exige l'ecriture de `/etc/audit`) : l'oracle est le source 3.1.2.
**Reste** : (1) `auditd -f` et `-n` gardent le terminal (flux du terminal, messages en direct) mais Ctrl-C rend l'invite
alors que le vrai auditd ignore SIGINT : il faut le tuer depuis une autre session ; le daemon, lui, continue ; (2) `autrace` et toute regle `exit` voient maintenant tous les appels systeme de `cat`, `ls <repertoire>`,
`stat`/`head`/`tail`/`wc`/`md5sum`/`sha256sum <fichier>`, `whoami`, `hostname` et `uname` (rejeu de la trace strace du binaire reel, `audit/trace/ProgramTraces.generated.ts`,
produit par `scripts/oracle/record_syscall_traces.py`) ; les autres commandes, `ls` sans operande ou avec option,
et `exit_group` gardent le seul execve/openat projete (exit_group : le noyau l'ecrit par audit_free sans success ni
exit, ce que ce conteneur ne permet pas de verifier) ; (3) le « Cannot daemonize » du parent lors d'un second demon n'est pas emis (son errno
est indetermine dans le source) ; (4) un plugin dont le programme est un script recoit les evenements, mais l'interprete de scripts est synchrone : le
script est relance une fois par evenement avec la ligne pour entree standard, sous le pid du processus plugin, de sorte
que ses variables ne survivent pas d'un evenement a l'autre et qu'un evenement produit par le plugin lui-meme n'est pas
re-remis a ce plugin (garde contre la recursion) ; `nc -U` ne sait que se connecter (client) : `nc -lU` et `nc -uU` restent refuses, et seul `audisp-af_unix` ecoute une socket UNIX en flux ; la file du dispatcher (`q_depth`, `overflow_action`, profondeur dans `/var/run/auditd.state`) est evaluee, mais la capacite du tube d'un plugin arrete (tampon d'envoi 212992 octets, 576 octets de surcout par message) vient de la disposition du noyau Linux et n'a pas ete verifiee par execution : seule l'existence d'une borne est sondee, pas sa valeur. `poweroff.target` et `halt.target` arretent les unites sans eteindre la machine : le simulateur n'a pas d'etat « eteint » distinct d'un redemarrage de services.

### [rsyslog] impstats, dyn_stats et percentile_stats : limites mesurees
`statsobj`, `impstats`, `dyn_stats`/`dyn_inc()` et `percentile_stats`/`percentile_observe()` sont portes de rsyslog 8.2112.0, puis `impstats`
et `statsobj` realignes sur 8.2608.0 (formats `prometheus` et `zabbix`, `log.file.overwrite`) (`engine/Statistics.ts`, `DynStats.ts`, `PercentileStats.ts`, `modules/Impstats.ts`). Ce qui reste :
la persistance de `dyn_stats` : l'ecriture est synchrone et sans fichier temporaire (l'hote n'a pas `rename`) ; les parametres `push.*` d'`impstats` n'existent que sous l'option de
compilation ENABLE_IMPSTATS_PUSH et ne sont pas portes ; `log.file.overwrite` remplace le contenu du fichier en une ecriture
(l'hote n'offre pas `rename`, donc l'inode ne change pas) ;
les statistiques par expediteur (`_sender_stat`) ne sont alimentees que par `imtcp` (le source alimente aussi `imptcp`, absent ici) ; `resource-usage` ne fournit que
utime (temps CPU du processus), maxrss (taille residente courante, pas le maximum) et openfiles - stime, minflt, majflt, inblock,
oublock, nvcsw et nivcsw valent 0 faute de comptabilite correspondante dans le simulateur (le chemin `getrusage` en echec du
source les met aussi a 0) ; `imudp(w<n>)` attribue toute reception au worker 0, la livraison etant synchrone ; imklog, immark,
omusrmsg n'ont pas d'objet de statistiques dans 8.2608.0. Ecarts assumes avec le source : un `percentile_stats` sans
`windowsize` d'au moins 2 est refuse au chargement (le source construit un tampon circulaire de taille 0 ou 1 dont le premier ajout
echoue sur un assert) ; le tri des percentiles compare les entiers 64 bits, la ou le source soustrait puis tronque a `int` (un ecart superieur a 2^31 entre
deux observations y ordonne mal) ; un percentile 0 vaut l'indice 0, la ou le source convertit -1.0 en entier non signe.

### [rsyslog] ratelimit() : limites du lecteur YAML, de policyWatch et de la creation des limiteurs
`ratelimit()` est porte de rsyslog 8.2608.0 (`engine/SharedRateLimit.ts`, `PerSourceRateLimit.ts`, `RateLimitPolicy.ts`, `YamlEvents.ts`) :
fichier de politique YAML, perSource, portee entree/sortie, drop/pace, rechargement par HUP et par policyWatch. Ce qui reste :
`YamlEvents.ts` lit le sous-ensemble de YAML que ces fichiers emploient (collections en bloc et en flux, scalaires entre quotes) ; ancres,
etiquettes, scalaires multi-lignes et scalaires en bloc (`|`, `>`) ne sont pas lus, et seuls les messages d'erreur libyaml des cas courants
sont reproduits ; policyWatch repose sur les evenements d'ecriture, de renommage vers le chemin et de `chmod` du VFS (`onWrite`, `onEntryChange`) ;
`chown`, `touch` sans ecriture et la creation d'un lien n'en emettent pas ; le suivi d'etat par source (`perSourceMaxStates`) repartit les cles sur 32 coquilles par le hachage du
source (`engine/HashTable.ts`), la reconstitution exacte d'une eviction depend donc de ce hachage ; les statistiques d'expediteur
(`global(senders.keepTrack)`) restent a porter.

### [rsyslog] `action.errorfile` et `action.externalstate.file` : le moteur n'a pas la phase de commit de la source
Les deux parametres sont evalues (`engine/ActionRuntime.ts`) : le fichier d'etat externe suspend l'action avant chaque message et la
relance quand il ne dit plus `SUSPENDED` ; le fichier d'erreurs recoit une ligne JSON par message perdu et le compteur `failed`
suit. Ce qui reste : le moteur execute `doAction()` message par message, la ou la source collecte les messages d'une transaction
et les valide ensemble ; le fichier d'erreurs est donc alimente a la fin du lot et non par la phase de commit, qui rejoue chaque
message d'un lot en echec isolement avant de l'ecrire (le module voit un essai de plus dans la source) ; le code de statut ecrit
vient de `ActionWorker.failureCode()` (omfile seulement : `-2127` fichier desactive, `-2125` sans commande de limite de taille,
`-2218` sinon) ; l'ordre « le fichier dit SUSPENDED, les essais sont epuises, le message est quand meme traite » reproduit la
source, qui appelle `beginTransaction()` apres `actionDoRetry_extFile()` quel que soit l'etat.

### [rsyslog] parametres `global()` et de file d'attente acceptes mais sans effet
Releve par comparaison du descripteur de `global()` (`engine/Settings.ts`) avec ce que le chargeur applique, puis du source 8.2608.0.
Acceptes et jamais lus : `abortOnFailedQueueStartup` (action.c : le demon s'arrete si une file d'action ne demarre pas),
`reportChildProcessExits` (glbl.c : `none`, `errors`, `all` pour les sorties des programmes lances),
`inputs.timeout.shutdown`, `shutdown.queue.doubleSize`, `compatibility.configFormat.legacy|syslogd|property`, `systemd.notifyReadyDelay`, `shutdown.enable.ctlc`,
`allMessagesToStderr`, `errorMessagesToStderr.maxNumber`, `stdlog.channelSpec`, `defaultOpensslEngine`, `internal.developerOnly.options`,
`libcapng.default` et `libcapng.enable` (options de compilation), et la famille `debug.*` (`onShutdown`, `logFile`, `gnutls`,
`abortOnProgramError`, `unloadModules`, `files`, `whitelist`), dont les effets n'existent qu'en mode debug, que le simulateur n'a pas.
Les reglages de file `queue.timeoutShutdown`, `timeoutActionCompletion`, `timeoutEnqueue`, `workerThreadShutdown`, `highWatermark`,
`lowWatermark`, `workerThreads`, `workerThreadMinimumMessages`, `checkpointInterval`, `syncQueueFiles`, `maxFileSize`, `maxDiskSpace`,
(et leurs `default.action.queue.*` / `default.ruleset.queue.*`) sont lus par le chargeur mais la file du
moteur (`engine/Queue.ts`) est synchrone et sans disque : seuls `size`, `discardMark`, `discardSeverity`, `dequeueBatchSize`,
`dequeueSlowdown`, la fenetre `dequeueTimeBegin/End` et, pour `fileName` + `saveOnShutdown`, la sauvegarde des messages en attente a l'arret (un seul document JSON `<WorkDirectory>/<fileName>.qi`, et non le flux d'objets de la source) decident. Une file « disk » ou « disk-assisted » se comporte donc comme
« linkedlist » en memoire.

### [journald] `journald.conf` n'est pas lu : tailles, rotation, retention, transfert sont figes
Mesure : `LinuxJournald` ne lit ni `/etc/systemd/journald.conf` ni ses `.d` (`MAX_USE` et `KEEP_FREE` sont des constantes de
`LinuxJournald.ts`, `JournaldSettings` ne porte que MaxLevelStore, LineMax et ForwardTo*), et `/usr/lib/systemd/journald.conf.d/syslog.conf`
(drop-in Ubuntu) n'est pas pris en compte. Les cles que le binaire 255.4 connait (relevees dans `systemd-journald`) : Storage,
Compress, Seal, SplitMode, RateLimitIntervalSec/Interval, RateLimitBurst, System/RuntimeMaxUse, System/RuntimeKeepFree,
System/RuntimeMaxFileSize, System/RuntimeMaxFiles, MaxFileSec, MaxRetentionSec, SyncIntervalSec, ForwardToSyslog/KMsg/Console/Wall,
TTYPath, MaxLevelStore/Syslog/KMsg/Console/Wall, LineMax, ReadKMsg, Audit. Mesure sur un vrai journal de ce conteneur
(`journalctl --header`, disque de 252 Go) : fichier de 8,0 Mo (8388608), arene 8388336, table de hachage des donnees 233016, soit
`SystemMaxFileSize` = 128 Mo (plafond) ; le modele actuel reproduit ce cas, et seulement ce cas : la taille du fichier croit par pas de
8 Mo, et la taille maximale (1/8 de `SystemMaxUse`, lui-meme 10 % du systeme de fichiers plafonne a 4 Go) change la table de
hachage et declenche la rotation puis le vacuum. Non ferme parce que ces comportements ne se mesurent qu'en lancant le vrai
`systemd-journald` sous une configuration non par defaut, ce qui exige d'ecrire sous `/etc/systemd` et de lancer un demon en root dans
le conteneur - l'action que ce depot refuse deja pour auditd - et que la source de systemd 255.4 n'est pas disponible ici.

### [cisco-syslog-notifications] `snmp-server enable traps syslog` est stocke et rendu, aucune notification n'est envoyee
Mesure (CiscoRouter) : `snmp-server enable traps syslog` est accepte en silence et rendu par `show running-config`, mais aucun
`clogMessageGenerated` (CISCO-SYSLOG-MIB, github.com/cisco/cisco-mibs v2/CISCO-SYSLOG-MIB.my) ne part, et l'agent SNMP n'expose ni
`clogHistoryTable` ni `clogNotificationsSent`. La derniere ligne de `show logging history` suit a la place `logging snmp-trap <niveau>`
et dit `SNMP notifications enabled, severity <niveau> or higher`, formulation qu'aucune source ne donne : la reference Embedded
Syslog Manager (official_docs/cisco/ios-management, `logging history`, Examples) ecrit `SNMP notifications enabled, 0 notifications
sent` apres `snmp-server enable traps syslog`, le niveau des notifications etant celui de `logging history`. Non ferme ici parce que
c'est une brique a part : emettre `clogMessageGenerated` par l'agent du routeur (varbinds clogHistFacility, clogHistSeverity,
clogHistMsgName, clogHistMsgText, clogHistTimestamp), compter les envois, et decider le sort de `logging snmp-trap`, que la reference
du depot ne documente pas.

### [linux-daemon-binaries] un binaire de demon tape au clavier ne lance pas le demon
Mesure (SRV de `LinuxServer`, root) : `type cron` repond `cron is /usr/sbin/cron` et `type init` `init is /usr/sbin/init`, mais `cron`
et `init` tapes par leur nom repondent `bash: cron: command not found` (statut 127), tandis que `/usr/sbin/cron`, `/sbin/init` ou
`/lib/systemd/systemd-logind` tapes par leur chemin s'executent comme le script `#!/bin/sh` vide qu'est leur souche et rendent 0 sans
rien ecrire. Un vrai binaire ferait ce que fait le demon lance a la main (cron qui trouve son verrou pris, systemd hors PID 1 qui
passe la main a `systemctl` en mode telinit). Non ferme parce que chaque demon a son comportement de premier plan, a porter depuis sa
propre source, et que la souche partagee par `seedUnitBinaries` ne porte que l'existence du fichier.

### [mpls] la mise en forme de `traceroute -e` et des sauts MPLS Cisco n'est pas rendue
Le plan de donnees MPLS (RFC 3032/3443) renvoie bien l'objet « MPLS Label Stack »
de la RFC 4950 dans l'ICMP time-exceeded, et la sonde de `executeTraceroute` le
porte jusqu'a `TracerouteProbeResult.extensions`. Aucun rendu n'en est fait :
ni la disposition de `traceroute -e` (Linux), ni celle de `traceroute` IOS
(`[MPLS: Label 17 Exp 0]`) ne sont lisibles dans un texte de reference de ce
depot (la RFC 4950 n'illustre que la sortie generique de sa figure 1).
**Pourquoi ce n'est pas ferme** : CLAUDE.md §8 interdit de reconstituer de
memoire un format de sortie. A reprendre avec une capture reelle.
**Egalement non code** : l'octet-a-octet de la structure d'extension ICMP
(en-tete, checksum, champ de longueur) - la RFC 4884 qui la definit n'est pas
dans `docs/rfc/mpls`.

### [mpls] les vues `show mpls ...` : contenu du livre Cisco, mise en page des transcriptions
Le contenu et les arguments des vues suivent maintenant `official_docs/cisco/mp-cr-book.pdf`
(voir `[cli-mpls]`). La mise en page absolue (indentation 4/8/10 espaces de `ldp neighbor`,
largeur des cellules d'adresses, `Up time` au-dela d'un jour) reste celle des lignes d'exemple
d'IOS-XE citees par `genie.libs.parser` : le texte du PDF perd l'indentation.
**Pourquoi ce n'est pas ferme** : CLAUDE.md §8 - une capture integrale d'IOS est
necessaire pour trancher l'indentation ; le livre ne porte pas non plus la sortie de
`traceroute` avec l'objet « MPLS Label Stack » de la RFC 4950.

### [ldp] le reste de la RFC 5036
Mode Downstream on Demand : sert en controle independant et ordonne (requete,
abandon, No Route avec nouvel essai apres 60 s, requete en attente), mais
chaque LSR demande l'etiquette pour son propre compte des qu'il a un saut
suivant (« Request When Needed » reduit a « toujours »), donc un Label Abort
Request recu n'est pas propage vers l'aval, et la propagation d'une requete
avec Hop Count / Path Vector (§2.8.1) n'est pas construite. La detection de
boucle sur Label Mapping (§2.8.2) est servie en mode non sollicite et
sollicite, avec un vecteur de chemin toujours inclus quand elle est negociee
(le texte l'autorise) et sans remise a 1 du compteur aux frontieres ATM/Frame
Relay. Absents aussi : TCP MD5 (§2.9), sessions par interface (ATM/Frame
Relay) et Label Release sur retention conservatrice. La retention liberale,
la distribution non sollicitee et la decouverte etendue (Targeted Hello) sont
implementees.

### [vrf] le cache ARP est indexe par adresse IP
Deux VRF d'un meme PE qui portent la MEME adresse de voisin PE-CE sur deux
interfaces partagent une entree ARP : le second voisin reutilise la MAC du
premier. Les prefixes clients qui se chevauchent sont, eux, isoles (une table
par VRF). **Pourquoi ce n'est pas ferme** : `Router.arpTable` est une
`Map<string, ...>` lue par une centaine d'appelants ; l'indexer par
(interface, adresse) est un chantier a part.

### [l3vpn] le reste de la RFC 4364
Import local VRF vers VRF sur un meme PE, reflecteurs de routes (§4.3.3) et
inter-AS (§10), une etiquette VPN par prefixe seulement (pas par VRF ni par
CE), pas de vues `show bgp vpnv4 unicast`, pas de protocole PE-CE autre que
le statique et le connecte. **Pourquoi ce n'est pas ferme** : chantier de
fond sur le moteur BGP ; les RFC 4760 et 5492 (multiprotocole, capacites) ne
sont pas dans `docs/rfc/mpls/` : le codage MP_REACH/MP_UNREACH suit la seule
RFC 4364.

### [mpls-oam] le reste de la RFC 8029
Le traceroute LSP avec Downstream Detailed Mapping (§3.4, §4.4, §4.6) est
servi sur LDP et sur la pile L3VPN : `Router.getMplsOam().traceroute(fecs)`.
Restent absents : les types d'adresse IPv6 et non numerotes (un DDMAP qui en
porte un est refuse comme TLV obligatoire non pris en charge, jamais ignore),
l'ECMP (le sous-TLV Multipath est toujours de type 0 et l'information recue
n'est pas evaluee : un routeur ici n'a qu'un saut suivant), le drapeau V
(Validate FEC Stack) sur un routeur de transit (le egress valide toujours la
pile FEC), et tout routeur qui emette un FEC stack change (pas de LSP recousu
ni hierarchique hors du VPN) ; le cote origine de l'algorithme du §4.6 est
couvert sur des entrees fabriquees. Les FEC RSVP, pseudo-wire (128 et 129,
types 10 et 11 de la section 3.2.9 et 3.2.10), BGP etiquete et IPv6 sont
decodees comme `unsupported` et jamais validees, le Reply Mode 4 (pas de canal
de controle applicatif : aucune reponse n'est envoyee) n'est pas servi, ni le
Router Alert sur une reponse traversant un LSP, ni la commande `ping mpls` /
`traceroute mpls` : le format de sortie IOS n'est pas source (CLAUDE.md §8).

### [pseudowire] le reste des RFC 4447 / 4448
Seul le type 5 (Ethernet, mode brut) sur circuit d'acces par port est servi :
le type 4 (mode tagge, TLV 0x06) exige des circuits d'acces par VLAN. La FEC
generalisee 0x81 avec AGI/SAII/TAII est servie par le VPLS. Le numero de
sequence du mot de controle est emis a 0 (verification desactivee). Le mot de
controle se choisit par l'API (`controlWord`), sans commande IOS faute de
pseudowire-class (`xconnect <ip> <vcid> encapsulation mpls` est servi, sans
`pw-class`). Le type de sous-TLV d'interface 0x01 (MTU) vient du registre
IANA, absent de `docs/rfc/mpls/`. Les formats `show mpls l2transport vc` et
`show xconnect all` ne sont pas servis : seul leur texte de ligne est source
(genie), ni l'ordre ni les decalages. Une adresse IP sur le circuit d'acces est
ignoree (le trafic contourne la couche 3) au lieu d'etre refusee.

### [rsvp-te] RFC 3209, 4090, 4124, 5712 : la base RSVP manque
RSVP-TE (tunnels LSP, FRR, DS-TE, preemption douce) etend RSVP (RFC 2205), dont
le texte n'est pas dans `docs/rfc/mpls/` et reste injoignable depuis cet
environnement (rfc-editor.org et datatracker.ietf.org repondent 403 au proxy).
Le format de l'en-tete commun, des classes d'objet, de SESSION, RSVP_HOP,
TIME_VALUES, ERROR_SPEC, STYLE et des Tspec vient de la RFC 2205 : CLAUDE.md §8
interdit de le reconstruire de memoire. A reprendre quand cette RFC est fournie.

### [vpls] le reste de la RFC 4762
Pas de commande IOS (`l2 vfi`, `bridge-domain`, `xconnect vfi`) : l'API est
`Router.getVplsEngine()`. Le mode tagge (type 4) et l'apprentissage non
qualifie sont absents, comme la hierarchie H-VPLS (§10-§11), la double
attache et les ressources de decouverte (BGP / RADIUS). Le TLV de groupage
PW (0x096C) et les retraits generiques (longueur d'information 0) de la FEC
generalisee sont refuses a l'analyse plutot qu'ignores. Le type d'AGI 1
vient du registre IANA, absent de `docs/rfc/mpls/`.

### [vpls-bgp] le reste de la RFC 4761
Seul le cas iBGP en maillage complet avec un VE par instance et par PE est
servi : pas de route reflector, pas de multi-AS (§5, options a/b/c), pas de
double attache ni de selection de VE (D-bit, preference locale du §3.2.4), un
seul bloc d'etiquettes de 8 VE commencant au VE-ID 1, pas de numero de
sequence (un pair qui annonce S=1 laisse le pseudo-fil hors service) et pas d'etiquette de
decouverte `vpls` dans la CLI : l'API est `Router.getVplsEngine().defineBgp`
et le drapeau `vpls` du voisin BGP. Les valeurs du registre IANA (AFI 25,
SAFI 65, type de communaute 0x800A) viennent du corps de la RFC.

### [mpls-mib] RFC 3811, 3812, 3813 (MPLS-TC, MPLS-TE, MPLS-LSR)
Non implementees : le MIB LSR expose des lignes `ifTable` de couche MPLS
(ifType 166) que ni `Router` ni le moteur SNMP ne portent, et plusieurs tables
(`mplsInSegmentTable`, `mplsXCTable`) exigent de rendre le LFIB sous la forme
d'index entiers stables. A reprendre en ajoutant d'abord les interfaces MPLS
a l'`ifTable`, puis un module MIB lisant `Lfib` (jamais une copie).

### [mpls-multicast] RFC 5331, 5332 (etiquettes assignees en amont, encapsulation multicast)
Non implementees : une etiquette assignee en amont n'a de sens que dans un
contexte (RFC 5331 §3) fourni par un consommateur (mVPN, PIM sur MPLS, LSP
multipoint) que ce depot ne porte pas encore ; l'ethertype 0x8848 existe
(`ETHERTYPE_MPLS_MULTICAST`) mais aucun emetteur ne le choisit. A reprendre avec
le premier consommateur, pas avant : un contexte sans usage serait un critere
stocke et jamais evalue. Les RFC 3034, 3035, 3037 (FR, ATM, applicabilite LDP) et
5462 (renommage EXP en TC, deja suivi dans le vocabulaire) n'ajoutent aucun
comportement a simuler.

### [cli-mpls] le reste des vues MPLS du livre Cisco (mp-cr-book.pdf)
Servies : `show mpls ldp neighbor|discovery|bindings|parameters|capabilities|backoff`,
`show mpls label range`, `show mpls forwarding-table` (filtres, lignes VPN
`[V]`, detail) et `show mpls interfaces [detail]`. Absentes : les variantes
`vrf` / `all` (le LDP ici ne tourne pas par VRF), la plage `labels N - N`,
les lignes `Password:` (pas de TCP MD5) et le graceful-restart, `show mpls ldp
igp sync`, `show mpls ldp checkpoint`. Le texte du PDF perd l'indentation et la
ligne des « Targeted Hellos » de l'exemple : la forme suit le tableau des
champs du livre. `show mpls ldp capabilities` ne liste rien parce que ce LSR
n'annonce aucun TLV de capacite.

### [cli-mpls-config] les commandes de configuration MPLS du livre non evaluees
Servies et evaluees : `mpls ldp advertise-labels [for A [to B]]` (premiere regle dont
l'ACL de prefixe autorise, ACL de pairs sur le router-id LDP) et `mpls ldp neighbor A
labels accept ACL` (ACL standard evaluee sur l'adresse du prefixe ; une ACL inexistante
refuse, securite fermee) ; `mpls label range`, `mpls ldp loop-detection | maxhops |
path-vector maxlength | holdtime | backoff | explicit-null` et les minuteries
`discovery hello | targeted-hello`. Refusees faute de moteur : la forme `static`
de `mpls label range` (aucune liaison statique `mpls static binding ipv4`), les
formes `for` / `to` de `explicit-null`, `advertise-labels vrf | interface`,
`neighbor vrf ... labels accept`, `mpls request-labels for` et `mpls ldp
discovery transport-address`, `session protection`, `igp sync`, `graceful-restart`
et les mots de passe MD5. Un `mpls label range` qui chevauche la plage utilisee
est applique immediatement, comme le livre l'autorise pour les logiciels a MFI,
y compris quand elle ne chevauche pas (le livre exige alors un rechargement).
Le livre dit de `loop-detection` et `maxhops` qu'ils servent le mode Downstream on
Demand des commutateurs ATM : ici ils pilotent aussi le mode non sollicite.

### [cli-mpls-oam] le reste de `ping mpls` / `traceroute mpls` du livre
Servis : `pseudowire A VCID` (FEC 128 de la RFC 8029 §3.2.9, validee a la sortie) et la cible `ipv4 A/M` avec `repeat`, `size`, `timeout`, `ttl`, `exp`,
`reply mode | dscp | pad-tlv`, `dsmap` et `verbose` pour le ping ; `timeout`,
`ttl`, `exp` et `reply ...` pour le traceroute. Absents (refuses, jamais
acceptes sans effet) : `pseudowire ... segment` (pas de pseudo-fil multi-segments), la
FEC 129 et les FEC IPv6, `traffic-eng` et `tp`, `source`, `interval`, `sweep`, `pad`,
`force-explicit-null`, `output`, `revision`, `flags fec`, `hashkey`,
`destination` (plages 127/8) et `traceroute mpls multipath`. Une seule clause
`reply` par commande : le sac d'options ne propose un mot-cle qu'une fois,
alors qu'IOS accepte `reply mode ... reply dscp ...`. Le mode interactif
(`ping` puis `Protocol [ip]: mpls`) n'existe pas. Les temps aller-retour sont
ceux de `PathClock` : quelques microsecondes, donc `0/0/0 ms` en LAN.
Les lettres `L` et `B` du bloc Codes ne sont pas produites : `B` pour le code
9, `L` jamais (le livre ne dit pas a quel code elle correspond).

### [cli-mpls-l2vpn] le reste des commandes L2VPN du livre
Servies : `pseudowire-class` (encapsulation mpls, control-word), `xconnect A N
pw-class C` et `encapsulation mpls [pw-class C]`, `xconnect vfi V`, `l2 vfi V manual`
avec `vpn id` et `neighbor A encapsulation mpls`, `show mpls l2transport vc
[detail]`, `show xconnect all | peer | interface [detail]`, `show vfi [name V]`.
Refusees faute de moteur : `neighbor ... no-split-horizon` (l'horizon partage est
toujours actif), `encapsulation l2tpv3`, les pseudo-fils statiques `manual` et
`mpls label`, `preferred-path`, `sequencing`, `interworking`, la decouverte
automatique (`l2 vfi ... autodiscovery`), `bridge-domain` / `member`, `l2vpn xconnect
context`, `show mpls l2transport binding | summary | checkpoint`, `show l2vpn atom`.
L'attachement est un port routeur, pas un VLAN ni une instance de service : la
colonne « Local circuit » affiche toujours Ethernet. Les statistiques VC comptent
les trames Ethernet (octets sans FCS), pas des paquets MPLS. `Create time` et `last
status change time` sont des durees depuis l'evenement, mesurees quand un evenement de
signalisation ou une lecture observe le changement d'etat.

### [cli-mpls-l3vpn] le reste des vues L3VPN du livre
Servies : `show ip vrf [brief|detail|interfaces] [nom]`, `show vrf [brief|detail]`,
`show ip bgp vpnv4 {all|rd|vrf} [labels|summary]` avec l'en-tete « Route Distinguisher
... (default for vrf X) », le statut `*>i` et le numero de version de table. Pas
servies : `show ip vrf id`, `show vrf select|lock|ipv6`, le detail d'une entree reseau
(`show ip bgp vpnv4 ... A.B.C.D`), `neighbors`, `network`, `tags`, `regexp`, `inconsistent-as`.
Dans le resume, `TblVer`, `InQ` et `OutQ` valent toujours 0 (pas de file de sortie ni de
version par voisin exposee) ; `MsgRcvd`/`MsgSent` sont les compteurs reels de la session.

### [entropy-label] le reste de la RFC 6790
Seule la signalisation LDP (TLV 0x0206) est servie : l'attribut BGP (type 28) et le
drapeau RSVP-TE ne le sont pas (RSVP : voir [rsvp-te]). Aucun routeur ne repartit
la charge sur le label d'entropie parce que `Router` n'a pas de FIB multichemin
(voir « Known limits ») : l'EL est poussee, transportee et retiree, mais
ne choisit encore aucun chemin. Le pseudo-fil (RFC 6391, label de flux) et les
LSP multipoints ne sont pas traites.

### [diffserv-mpls] le reste de la RFC 3270
Les modeles pipe, short-pipe et uniform du plan de donnees sont servis (classe de trafic a la
pose, au swap et au depilage), mais `short-pipe` n'a pas d'effet distinct de `pipe` : la
difference porte sur la file choisie a l'egress, et aucune file n'est simulee. Les L-LSP
(PSC portee par l'etiquette), la signalisation du mapping EXP<->PHB (objet DIFFSERV RSVP, TLV LDP),
le mapping ATM/Frame Relay et la commande IOS (`mls qos map`, `set mpls experimental`) sont absents.

### [mpls-tp] le reste des RFC 6428 et 5960
BFD CC/CV/RDI est servi en mode coordonne sur une paire de LSP statiques, avec
l'identifiant MEP de LSP (§3.5.2) : le rythme est fixe des le depart (pas de
migration Poll/Final §3.7.1), le mode independant (MinRx = 0), les entrees
LDI et LKI/LKR (§3.7.2), l'authentification et les formes Section / PW du
MEP-ID ne sont pas construits. Les LSP statiques se definissent par l'API
`Router.getMplsTpEngine()` ; ni commande IOS (`mpls tp`) ni transport de
trafic client sur ces LSP (seul le G-ACh circule).

### [mpls-pm] le reste de la RFC 6374
Servis : le delai bidirectionnel (formats PTP tronque et NTP, negociation §4.3.5) et la perte directe
(compteurs 64 bits, paquets ou octets, G-ACh exclu) sur une paire de LSP statiques. Absents : la perte
inferee (§4.2.9) et les messages combines (types 0x000B, 0x000D, 0x000E), les TLV (remplissage,
adressage, boucle, intervalle de session §3.5), la reponse hors bande (refusee par le code 0x12), les
compteurs par classe de trafic (refuses par 0x13), le delai unidirectionnel (suppose des horloges
synchronisees) et le calcul sur 32 bits ; les voies PW et section ne sont pas servies non plus.

### [stty] reglages termios stockes que rien ne lit
`stty` tient l'etat termios complet d'un tty (iflag, oflag, cflag, lflag, c_cc, ligne, vitesses), le refuse et le
normalise comme un pty (CS8 et CREAD forces, PARENB et ADDRB refuses) et le montre par `stty`, `stty -a`, `stty -g`
a l'identique de coreutils 9.4 (890 scenarios rejoues contre un vrai pty). Deux reglages ont un lecteur : `intr` avec
`isig` (la touche d'interruption du terminal local et du `read`) et `echo` (`read` demande un mot de passe quand
l'echo est coupe). Les autres sont ACCEPTES par la vraie machine et stockes ici sans lecteur, faute du mecanisme :
- `icanon`, `min`, `time`, `eof`, `eol`, `eol2` : aucun programme du simulateur ne lit le tty en mode non canonique,
  et la fin de fichier du tty n'arrive a personne ;
- `opost`, `onlcr`, `ocrnl`, `onlret`, `olcuc`, `ofill`, `ofdel`, `nl1`..`ff1` : le terminal rend des lignes, pas un
  flux d'octets, donc `stty -onlcr` ne fait pas d'escalier ;
- `icrnl`, `inlcr`, `igncr`, `iuclc`, `istrip`, `ignpar`, `parmrk`, `inpck`, `ignbrk`, `brkint`, `iutf8`, `imaxbel` ;
- `ixon`, `ixoff`, `ixany`, `start`, `stop` : pas de controle de flux de la sortie ;
- `susp`, `quit`, `lnext`, `werase`, `rprnt`, `kill`, `erase`, `discard`, `iexten` : le terminal Linux n'a ni Ctrl+Z ni
  Ctrl+\, et ses touches d'edition de ligne ne suivent pas les caracteres du tty que readline lie (`stty erase ^H` ne
  change pas la touche) ;
- `echoe`, `echok`, `echonl`, `echoctl`, `echoke`, `echoprt`, `xcase`, `tostop`, `noflsh`, `flusho`, `extproc` ;
- la liaison serie (`cs5`..`cs8`, `parenb`, `parodd`, `cstopb`, `cmspar`, `crtscts`, `clocal`, `hupcl`, les vitesses,
  `line N`) : un pty n'a pas de ligne, le noyau garde les valeurs telles quelles.
Mesure par tmux, non reproduite : apres `stty -echo` a l'invite, readline n'ecrit plus ce qu'on tape (il lit ECHO au
demarrage) ; la transcription est `$ stty -echo`, `$`, `$`, `got=secret` pour `read x` + `secret` + `echo got=$x`.
Le terminal local continue d'afficher la ligne de commande, et pendant une commande longue il n'echoe pas les touches
tapees (`^X^C` sous `stty -isig`). Dans un terminal ouvert sur un hote distant (`ssh`), Ctrl+C part en requete `signal` SIGINT
sur le canal sans consulter le tty distant. `stty -F /dev/ptmx` n'ouvre pas de nouveau pty ; le noeud `/dev/pts/N` d'un terminal
local n'est pas materialise dans le VFS (seules les sessions SSH le sont), `stty -F` et `tty` le resolvent par le
tty vivant.

### [tcpdump-options] ce que -nn, -tttt, -vvv et -XX ne couvrent pas encore (mesure contre tcpdump 4.99.4)
Mesure par `scripts/oracle/record_tcpdump_options.py` sur deux labos (LAN ICMP/TCP/UDP/IPv6/NDP/fragments/HTTP/FTP/SMTP/SSH ;
BIND A/MX/AAAA/SOA/NS/ANY/NXDOMAIN/troncature/DNS sur TCP) : le texte complet est identique pour 27 jeux d'options. Non mesures
faute de trafic dans le labo, donc non garantis : le protocole telnet (`print-telnet.c`, les commandes IAC), les options IPv4
(`ping -R`, `-Q`) et les en-tetes d'extension IPv6, ESP/AH/GRE/OSPF/BGP/SNMP/DHCPv6, MPTCP, les messages MLD et le routage
(RA/RS/redirect ICMPv6 sont portes mais l'echantillon n'a que NS/NA). `-A` et `-AA` sont portes (print.c, print-ascii.c ; mesure sur 5 jeux d'options de plus), ainsi que `-qq` (fragments non initiaux IPv4, `print-ip.c:494`) et la forme courte des types Ethernet de `-q -e` sont portes ; le `-qq` des fragments IPv6 n'est pas mesure. La sortie des DHCP/bootp a son propre oracle (`TcpdumpBootp`).

### [capture] les octets de plusieurs protocoles de routage et de decouverte sont des zeros dans les captures

Mesure (tcpdump 4.99.4 reel rejoue sur les captures du simulateur, laboratoires `rip`, `ospf`, `cdp` et `lldp` de `tcpdump-options-oracle.test.ts`) : RIPv1/v2 et OSPFv2 (Hello, DD, LS-Request, LS-Update
avec LSA routeur / reseau / externe, LS-Ack) sont ecrits en octets reels (RFC 2453, RFC 2328, somme Fletcher des LSA selon la RFC 905) et imprimes comme `print-rip.c` et `print-ospf.c` ; CDP l'est aussi (cadre 802.3 + LLC/SNAP, TLV du CDPv2, `print-cdp.c`), pour les TLV que le moteur porte (pas les prefixes, la VoIP VLAN, la puissance, le MTU, le nom de systeme) ; LLDP aussi (TLV 802.1AB, 802.1 PVID / nom de VLAN, 802.3 MAC/PHY et taille de trame maximale ; la capacite PMD et le type MAU sont ecrits a 0, le moteur ne les modelise pas).
STP l'est aussi (`stp/StpWire.ts` : BPDU de configuration, TCN, RSTP version 2, MSTP version 3, PVST+ SNAP `0x010b` avec le TLV de VLAN d'origine ; `print-stp.c` porte, SPB compris ; labos `stp`, `rstp`, `pvst`, `mstp`, `stppair`, `rstppair` et `stpcraft`). Limites mesurees du lot STP : le BPDU MSTP ne porte aucun enregistrement MSTI (le moteur n'en echange pas), son cout interne et son nombre de sauts valent 0 et 20 en dur, et le BPDU PVST+ du VLAN natif part sur l'adresse IEEE comme dans le moteur (un vrai IOS envoie aussi la copie SNAP pour le VLAN 1).
EIGRP l'est aussi (`eigrp/EigrpPacketBytes.ts`, `print-eigrp.c`, laboratoire `eigrp` : Hello, Update interne et externe, Hello d'acquittement ; le moteur porte maintenant un numero de sequence par Update, le drapeau Init du premier Update vers un voisin et l'acquittement ; les valeurs d'octets sont celles de la RFC 7868 §5 et §6 telles que le vrai tcpdump les decode, les versions logicielles 12.4 / 1.2 sont celles des captures usuelles d'IOS, pas lues sur une machine). Limites mesurees : le TLV d'authentification porte le condense du moteur et non un MD5 (RFC 7868 §6.2), les bits du TLV Stub et le drapeau End-of-Table ne sont pas atteste, Query / Reply / SIA n'existent toujours pas (pas d'etat Active), l'acquittement est immediat (pas de retransmission ni de Next Multicast Sequence).
DTP l'est aussi (`dtp/DtpWire.ts`, LLC/SNAP Cisco 0x2004, `print-dtp.c`, laboratoire `dtp` ; les valeurs d'octets viennent du dissecteur Wireshark `packet-dtp.c`, une implementation ecrite d'apres des captures, la documentation Cisco n'etant pas atteignable : octet d'etat, octet de type, SenderID ; le TLV Domaine porte le domaine VTP du commutateur ; une trame reelle de `tests/DTP.pcap` de tcpdump verifie l'octet d'etat et celui de type d'un port dynamic auto qui ne trunke pas — type d'exploitation ISL, pas natif —, mais le type d'exploitation d'un port en mode access statique reste celui du dissecteur, non atteste). VTP v1 et v2 le sont aussi (`vtp/VtpWire.ts`, LLC/SNAP Cisco 0x2003, `print-vtp.c`, laboratoires `vtp` et `vtpclient` ; sources : `packet-vtp.c` de Wireshark, `print-vtp.c` de tcpdump et `vtp.h` de Yersinia, qui s'accordent). Limites mesurees : le format VTP v3 (TLV, MST, revendication du serveur primaire) n'est dans aucune source atteignable, donc ces trames restent sans octets sous l'ethertype 0x2003 ; le condense MD5 du Summary est celui que le simulateur calcule (mot de passe, domaine, revision — `hashPassword`), pas celui de Cisco qui couvre aussi l'identite du mettant a jour et la base VLAN, et il est ecrit a zero quand aucun mot de passe n'est configure ; la valeur de depart d'une requete fait deux octets, comme dans les trois sources, et tcpdump 4.99.4, qui en lit quatre, imprime `[|vtp]` apres le domaine ; les enregistrements VLAN n'ont aucun TLV (pas de VLAN 1002 a 1005, pas de pontage par traduction) ; le Join annonce les VLAN 0 a 1007 que l'agent dit d'interet. UDLD l'est aussi (`udld/UdldWire.ts`, LLC/SNAP Cisco 0x0111, `print-udld.c`, laboratoire `udld`), et c'est le protocole verifie contre une capture de vrais commutateurs le plus complet (`tests/UDLD.pcap` de tcpdump : octets identiques, somme de contrôle comprise). Limites mesurees : le Device-ID est l'identifiant interne de la machine, pas un numero de serie ; la sonde d'une liaison qui monte porte aussi le drapeau ReSynch chez Cisco, que le simulateur n'a aucun etat pour lever ; le Timeout Interval ecrit est celui que l'agent applique (45 s par defaut, 5 s sur les vrais commutateurs). PAgP n'a pas d'agent dans le simulateur (`channel-group mode desirable` est accepte sans negociation) : il n'y a rien a mettre en octets tant que le protocole n'existe pas. VRRP v2 l'est aussi (`vrrp/VrrpWire.ts`, protocole IP 112, `print-vrrp.c`, laboratoire `vrrp`), verifie octet par octet contre `tests/vrrp.pcap` de tcpdump (somme de contrôle comprise) ; la longueur IP vient de l'encodeur (`vrrpWireLength`), l'ancienne valeur oubliait les 8 octets de donnees d'authentification. Limites : le simulateur n'a pas VRRPv3 (RFC 5798, IPv6 compris), donc l'imprimeur affiche une annonce v3 mais ne verifie pas sa somme de contrôle (pseudo-en-tete) ; le type d'authentification 2 est une extension de constructeur (RFC 3768 a retire l'authentification) et n'a pas d'en-tete AH : ses 8 octets portent la cle. IGMP v1 et v2 le sont aussi (`igmp/IgmpWire.ts`, `print-igmp.c`, laboratoires `igmp` et `igmpv1`), verifies octet par octet contre `tests/IGMP_V1.pcap` et `IGMP_V2.pcap` de tcpdump ; l'imprimeur lit aussi les requetes et rapports IGMPv3 mais sans dvmrp, pimv1 ni mtrace (`igmp-N` a la place), et le simulateur n'a pas IGMPv3. Les options IPv4 (`options (RA)`, RR, TS, LSRR, SSRR...) s'impriment enfin dans l'en-tete verbeux (`TcpdumpIpOptions.ts`, port de `ip_optprint`, laboratoire fabrique `ipopts`) ; la somme de controle de l'en-tete et l'adresse de destination finale d'une route source (`ip_finddst`) pour les sommes de TCP et d'UDP ne sont pas reprises. HSRP v1 l'est aussi (`hsrp/HsrpWire.ts`, UDP 1985, `print-hsrp.c`, laboratoire `hsrp`), verifie octet par octet contre `tests/HSRP_*.pcap` de tcpdump (HSRP est Cisco, la RFC 2281 n'est qu'informative : les captures font foi) ; l'agent pose maintenant la somme de controle UDP et un TOS 0xc0, comme les vrais routeurs. HSRPv2 (224.0.0.102, TLV) n'a pas de format atteignable et reste sans octets. PIM v2 l'est aussi pour Hello, Join / Prune, Bootstrap et Candidate-RP-Advertisement (`pim/PimWire.ts`, `print-pim.c`, laboratoire `pim`), verifies octet par octet contre `tests/PIMv2_*.pcap` et `PIM-SM_join_prune.pcap` de tcpdump. Limites mesurees : une Candidate-RP-Advertisement part en multidiffusion vers 224.0.0.13 avec un TTL de 1, alors qu'un vrai RP candidat l'envoie en unicast au BSR avec un TTL de 255 (le BSR ne la recoit aujourd'hui que parce que le lien est partage) ; le Bootstrap ecrit une longueur de masque de hachage de 0 et ne hache pas l'ensemble de RP ; le Register, le Register-Stop, l'Assert, le Graft et le DF Election n'existent pas dans le moteur (l'imprimeur les lit, sauf l'IP encapsule du Register) ; les options Hello State Refresh et Address List sont ecrites si l'agent les porte, il ne les porte pas. Reste a zero : OSPFv3. BGP voyage maintenant en octets reels dans le flux TCP (`bgp/BgpWire.ts` : en-tete de 19 octets, OPEN avec capacites multiprotocole, redemarrage en douceur (64) et AS sur 4 octets (65), UPDATE ORIGIN / AS_PATH / NEXT_HOP / MED / LOCAL_PREF / communautes, MP_REACH / MP_UNREACH VPNv4 et VPLS, NOTIFICATION ; `bgpTransport.ts` decode le flux et repond par une NOTIFICATION a un en-tete invalide), verifie octet par octet contre `bgp-4byte-asn.pcap` de tcpdump (`bgp-wire-real-capture.test.ts`). L'imprimeur `TcpdumpBgp.ts` (port de `print-bgp.c`, branche sur le port 179 de `tcpApplicationText`) est verifie contre `bgp-4byte-asn.out` (OPEN, KEEPALIVE, retrait + End-of-Rib, trois UPDATE, NOTIFICATION) ; il ne decode pas IPv6, NSAP, MDT, VPN multicast, RT constraint, L2VPN 196, ni les attributs PMSI / AIGP / Attribute Set / Tunnel Encapsulation, que le simulateur n'emet pas, et ne tient pas le drapeau -b (asdot). Mesure : le NLRI VPLS de 17 octets du simulateur (RFC 4761) s'imprime `[|bgp]` chez tcpdump 4.99.4, qui ne lit que l'ancien format (>17 octets). Reste : un laboratoire de l'oracle `bgp` (le binaire tcpdump 4.99.4 n'est plus dans le bac a sable et les miroirs Ubuntu repondent 503). Limites mesurees du codec : l'AS_PATH est ecrit en entrees de 4 octets, donc un pair a 2 octets (AS4_PATH, AS_TRANS dans le chemin) n'est pas modelise ; la communaute `none` n'est pas encodee ; le bit de controle de VPLS (C=0x02, S=0x01) vient de la memoire, non atteste ; seules les capacites 1, 64 et 65 sont lues dans un OPEN. OSPFv3 : le moteur n'en tient pas le format (les
adresses y sont hachees, `checksum.ts`). Limites connues du lot fait : le MD5 de RIP (RFC 4822) et d'OSPF (RFC 2328 D.4.3) n'est pas calcule par les moteurs, qui
portent un condense propre : RIP l'ecrit comme un mot de passe, OSPF place les octets du condense du moteur (ou des zeros) apres le paquet ; les LSA opaques (RFC 5250), le LLS (RFC 5613)
et les LSA de type 6 ne sont pas encodes. Pour chaque protocole restant : l'encodeur a cote du moteur (comme `ospf/OspfWire.ts`), le port de l'imprimeur (`print-eigrp.c`,
`print-cdp.c`, `print-lldp.c`, `print-bgp.c`), puis un laboratoire dans l'oracle.

### [tcpdump-printers] les imprimeurs de tcpdump 4.99.4 qui manquent (demande : tous les porter)

tcpdump 4.99.4 porte 157 imprimeurs `print-*.c` (liste lue dans son `Makefile.in`). Sont ecrits ici : arp, bfd, bgp, bootp, cdp, dhcp6, domain, dtp, eap (dans RADIUS), eigrp, ether, ftp, hsrp, http, icmp, icmp6, igmp, ip, ip6, ldp, llc, lldp, cnfp (NetFlow v1/v5/v6 ; v9 n'imprime que sa version, comme le C ; uniquement via `-T cnfp`, comme tcpdump), lspping (RFC 8029 : en-tete, pile FEC, mappage aval, TLV fournisseur ; octets deja reels), gre (GREv0 : drapeaux, somme, cle, sequence, routage ; IPv4, IPv6, MPLS et Ethernet transportes), vxlan (RFC 7348, trame Ethernet interieure imbriquee, lue aussi depuis une capture), esp (SPI, numero de sequence et longueur, sans cle ; `-E` n'existe pas), ospf6 (en-tete, Hello, DD, LSR, LSU et LSA du print-ospf6.c ; seul le Hello est ecrit par le moteur), mpls (pile d'etiquettes RFC 3032 ecrite et lue, IPv4 transporte), nfs (NFSv2/v3 sur TCP 2049, avec la table des xid et parsenfsfh.c), ntp, ospf, pim, radius, rip, rtsp, slow (LACP, Marker ; OAM porte sans moteur qui l'emette), smtp, ssh (banniere), stp, pgm (RFC 3208 : IP 113 natif et `-T pgm` en UDP, SPM, POLL, POLR, ODATA, RDATA, NAK, NNAK, NCF, ACK, SPMR et toutes les options ; 53 trames reelles sur 7 captures, dont quatre captures fuzzees ; l'impression de ZMTP/1.0 de `-T pgm_zmtp1` l'est, voir zeromq ; sans moteur PGM), sflow (version 5, UDP 6343 : en-tete IPv4 et IPv6, echantillons de flux et de compteurs, formes etendues, enregistrements brut, Ethernet, commutateur, generiques, Ethernet, VLAN, processeur ; 85 datagrammes reels ; sans moteur sFlow), isakmp (RFC 2407, 2408, 5996 : IKEv1 phase 1 et 2, IKEv2, UDP 500, 7500, 8500 et NAT-T 4500 avec le keep-alive, `NONESP-encap` et `UDP-encap` ; toutes les charges utiles, les cookies initiateur/repondeur gardes pour la duree du lancement comme le tableau statique du C ; 66 trames reelles sur 13 captures dont les fuzzees, a -v, -vvv, -vvvv et -e ; les charges chiffrees ne sont pas dechiffrees, comme tcpdump sans `-E` ; le simulateur n'envoie pas encore d'IKE en octets reels), resp (Redis, TCP 6379 : chaines simples, erreurs, entiers, chaines en bloc, tableaux, commandes en ligne, longueurs hostiles ; 328 trames reelles ; sans moteur Redis), sunrpc (print-sunrpc.c : atteint seulement par `-T rpc` en UDP, l'appel du chemin par defaut etant sous `#ifdef notdef` dans print-udp.c ; appel du portmapper avec sa procedure, la version RPC et le programme nomme par /etc/rpc, reponse imprimee par l'imprimeur NFS ; et le NFS sur UDP 2049 que print-udp.c imprime sans option, une capture reelle ; sans moteur portmapper sur le fil), rsvp (RFC 2205 et ses extensions, IP 46 : sans -v le type et la longueur, a -v l'en-tete commun, les messages groupes et tous les objets du print-rsvp.c : session, saut, valeurs de temps, erreur, style, specifications de flot de type IntServ avec leurs flottants en Mbps, modele d'expediteur, filtre, etiquettes, demande d'etiquette generalisee, ERO et RRO, Hello, redemarrage, capacite, attributs de session, reroutage rapide, detour, integrite (toujours `unchecked` : l'option -M n'existe pas ici), statut administratif, ensemble d'etiquettes, UNI generalise ; 8 paquets reels sur 7 captures dont six fuzzees, le reste des structures du C ; sans moteur RSVP-TE dans le simulateur), carp (print-carp.c : atteint seulement par `-T carp` sur le protocole IP 112, comme print-ip-demux.c ; ligne d'en-tete, TTL different de 255, vhid, advbase, advskew, authlen, somme de controle a -v et compteur sur 64 bits ; sous `-T carp` un datagramme UDP n'imprime que sa tete d'adresses, comme udp_print() ; sans capture dans l'arbre de tcpdump, cas tires du C ; sans moteur CARP), egp (RFC 904, IP 8 : version, AS et sequence sans -v ; a -v acquire, reachability, poll, update avec ses passerelles et reseaux, erreur ; l'imprimeur classe le reseau source avec les macros IN_CLASS de glibc sur un mot en ordre reseau, donc sur une machine petit-boutiste la classe vient du dernier octet et les adresses imprimees ont leurs octets inverses : le port reproduit cette lecture depuis la SOURCE, sans capture pour la confirmer ; sans capture dans l'arbre de tcpdump, cas tires du C ; sans moteur EGP), sctp (RFC 4960, IP 132 : l'imprimeur ecrit sa propre tete d'adresses avec des ports toujours numeriques, puis un groupe numerote par chunk (DATA avec ses drapeaux U/B/E, INIT, INIT ACK, SACK avec ses blocs de lacunes et ses TSN dupliques, les autres chunks par leur nom), a -vv un chunk par ligne et la charge utile en hexadecimal ; la charge M3UA a -vv passe par l'imprimeur m3ua ; les charges ForCES (ports 6704 a 6706, PPID 21 a 23) passent par l'imprimeur forces ; une capture reelle, isup.pcap, six datagrammes avec et sans -vv ; le reste vient du C ; sans moteur SCTP), lwres (BIND9, UDP 921 : getaddrsbyname, getnamebyaddr, getrdatabyname, requetes et reponses, noms, alias, adresses, TTL, la longueur et l'octet de fin de nom du C, [extra] ; une capture reelle fuzzee, le reste des structures du C dont le C dit lui-meme que getrdatabyname n'est pas teste ; sans moteur lwres), m3ua (RFC 4666, charge utile SCTP de protocole 3 a -vv : classe et type du message, parametres par leur nom, longueur du message ; le C passe le debut du parametre et non sa valeur a tag_value_print, donc Network Appearance, Routing Context et Correlation ID impriment les mots de marque et de longueur, comportement conserve ; une capture reelle de six messages Transfer Data, via l'imprimeur SCTP ; sans moteur M3UA), zephyr (UDP 2103 et 2104 : version, type de notice, expediteur et classes ZEPHYR_CTL, ZEPHYR_ADMIN, USER_LOCATE, HM_CTL, HM_STAT, WG_CTL, LOGIN, triple <classe,instance,destinataire>, accuses du serveur ; le nom de souscription du C garde son defaut, `unsub-nodefs` pour SUBSCRIBE_NODEFS ; une capture fuzzee, le reste des structures du C ; sans moteur Zephyr), aodv (RFC 3561, UDP 654 et `-T aodv` : requete, reponse, erreur de route, accuses, extension HELLO, IPv6 et brouillon IPv6 ; les lettres de drapeaux des requetes et reponses sont testees sur l'octet de TYPE comme dans le C, donc seuls les types 16 et 17 du brouillon impriment `[D]` ; une capture fuzzee, le reste des structures du C ; sans moteur AODV), lmp (RFC 4204, UDP 701 et `-T lmp` : sans -v le type et la longueur, a -v tous les objets du print-lmp.c : canal de controle, noeud, liaison et interface (IPv4, IPv6, sans numero), message, configuration, hello, verification, TE link, lien de donnees avec ses sous-objets de commutation et de longueur d'onde, etat de canal, erreurs, configuration de service UNI ; le test du mecanisme de transport garde le `& 8000` decimal du C ; 21 datagrammes reels sur 3 captures dont deux fuzzees ; sans moteur LMP), geonet et calm-fast (ETSI TS 102 636 : EtherTypes 0x8947 et 0x0707, et ISO 29281 : 0x1111 ; apres l'en-tete Ethernet, avec l'adresse MAC source ; en-tete commun, vecteur de position long, BTP-A et B, en-tete ITS PDU, references reseau CALM, vidage de la charge a -v avec la coupure du C ; 101 trames reelles sur 2 captures, la troisieme (calm-fast-mac-lookup-heapoverflow) est du Frame Relay, lue par fr ; sans moteur GeoNet ni CALM), tipc (EtherType 0x88ca : messages de donnees, gestionnaire de connexion et distributeur de noms avec en-tete court ou long, messages internes de liaison, detection de voisins, champs detailles a -v ; le C echange les noms des types de message 1 et 3, conserve ; 14 messages reels sur 2 captures dont une fuzzee ; sans moteur TIPC), rpki-rtr (RFC 6810 et 8210, TCP 323 : sans -v le seul nom du protocole, a -v tous les PDU, notification, requetes, fin de donnees, prefixes IPv4 et IPv6, rapport d'erreur portant le PDU fautif, version inconnue ; la seule capture est fuzzee et touche la limite de longueur ecrite, comparee sur la seule ligne de l'imprimeur, le reste des structures du C ; sans moteur RPKI-RTR), someip (UDP 30490 et `-T someip` : en-tete de 16 octets, identifiants de service, de methode ou d'evenement, type de message, code retour ; 4 trames reelles ; sans moteur SOME/IP), beep (TCP 10288 : les sept mots-cles de trame, avec le comportement de strncmp de `MSG` et `END` du C ; sans capture exploitable, la seule est fuzzee sur du TCP ; sans moteur BEEP), aoe (EtherType 0x88a2 : en-tete v1, interrogation de configuration, commande ATA, liste de masques MAC, reservation ; 187 trames reelles dont une fuzzee ; sans moteur AoE), msnlb (EtherType 0x886f : battement de coeur MS NLB, priorite, adresses du groupe et de l'hote ; 4 trames reelles dont deux coupees ; sans moteur NLB) et loopback (EtherType 0x9000, Configuration Testing Protocol : sauts, Reply, Forward Data ; 6 trames reelles ; sans moteur CTP), dccp (RFC 4340, IP 33 : toutes les sortes de paquets, options, somme de controle sur la couverture declaree, ports sur la ligne IP ; 46 trames reelles dont une fuzzee ; sans moteur DCCP), ah (IP 51 : SPI, numero de sequence et valeur de controle d'integrite, puis l'imprimeur du protocole suivant ; sans capture dans l'arbre de tcpdump, cas tires du C ; sans moteur AH), ip6opts, rt6 et la boucle de print-ip6.c (en-tetes d'extension IPv6 : sauts un a un avec ses options, options de destination, routage de types 0, 2 et 4 dont le SRH, jumbogramme, somme de controle calculee sur la destination finale ; dont des trames fuzzees ; le demux IP-dans-IP, IPv6-dans-IP et Ethernet-dans-IPv6 imprime le paquet interieur ; l'en-tete de mobilite avec ses six messages et ses options ; 22 trames reelles au total), ipcomp (RFC 3173, IP 108 : l'indice de parametres de compression ; une capture fuzzee ; la charge n'est pas decompressee, comme tcpdump), timed (UDP 525 : toutes les commandes TSP avec heure, nombre de sauts et nom ; sans capture dans l'arbre de tcpdump, cas tires du C ; sans moteur timed), msdp (TCP 639 : Source-Active, Source-Active Response, Request, Keepalive, Notification ; sans capture, cas tires du C ; sans moteur MSDP), sip (UDP 5060, par l'imprimeur de protocoles texte ; sans capture ; la signalisation SIP du simulateur reste hors fil), pptp (RFC 2637, TCP 1723 : tous les messages de controle ; et le GRE ameliore de version 1 qui porte du PPP : 23 trames reelles a -v et sans ; sans moteur PPTP), l2tp (RFC 2661, UDP 1701 : en-tete, drapeaux, tous les AVP de controle, messages de donnees portant du PPP entre accolades ; une capture fuzzee de vingt datagrammes ; sans moteur L2TP), ppp (print-ppp.c : LCP, IPCP, IP6CP, CCP, BACP avec toutes leurs options, CHAP, PAP, multilink, protocoles de donnees, echappement RFC 1662 ; frames Ethernet 0x880b ; trois captures de type de liaison PPP et PPP-HDLC lues par les points d'entree ppp_if_print et ppp_hdlc_if_print), pppoe (print-pppoe.c : decouverte avec ses balises et session portant du PPP ; EtherTypes 0x8863, 0x8864, 0x3c12, 0x3c13 ; 3 trames reelles ; sans moteur PPPoE), hncp (RFC 7787 et 7788, UDP 8231 : tous les TLV DNCP et HNCP, enregistrements imbriques, DHCPv4 et DHCPv6 embarques, prefixes, noms DNS ; une capture reelle et trois fuzzees ; sans moteur HNCP), igrp (IP 9 : requete et mise a jour, routes interieures, du systeme et exterieures avec leur metrique ; une capture fuzzee, le reste des structures du C ; sans moteur IGRP, Cisco l'a retire), vqp (UDP 1589 : en-tete, objets adresse, noms et MAC ; une capture fuzzee ; sans moteur VMPS), otv (UDP 8472 : drapeaux, overlay, instance et trame Ethernet interieure ; 20 trames reelles dont deux coupees ; sans moteur OTV), ripng (RFC 2080 : UDP 521, requete `dump`, entrees avec etiquette et metrique, `-vv` une entree par ligne ; la seule capture reelle du depot est fuzzee (version refusee), le reste vient des structures du C ; sans moteur RIPng), ptp (IEEE 1588-2008 : UDP 319 et 320 et EtherType 0x88F7, en-tete commun et corps de sync, delay, follow up, announce, signalling, management ; PTPv1 n'est pas decode, comme dans tcpdump ; 213 messages reels ; sans moteur PTP), lisp (RFC 6830, plan de controle UDP 4342 : Map-Register et Map-Notify en entier avec leurs enregistrements EID, localisateurs, xTR-ID et Site-ID, les autres types ne s'impriment que par leur nom comme le C ; 8 datagrammes reels ; sans moteur LISP), nsh (RFC 8300 : EtherType 0x894F et VXLAN-GPE, UDP 4790, avec les contextes de type 1 et 2 a -vvv ; 2 trames reelles, 6 sorties ; sans moteur NSH ni VXLAN-GPE), mptcp (option TCP 30 : MP_CAPABLE, MP_JOIN, DSS, ADD_ADDR, REMOVE_ADDR, MP_PRIO, MP_FAIL, MP_FASTCLOSE ; 322 segments reels sur 6 captures ; sans moteur MPTCP, la batterie FortiGate 6 en parle sans option reelle sur le fil), krb (UDP 88 et 750 : Kerberos 4 en entier, Kerberos 5 imprime `v5` et rien d'autre comme le C ; 92 datagrammes reels ; le Kerberos du simulateur roule sur TCP/88, que tcpdump ne decode pas), olsr (OLSRv1 RFC 3626 et extensions LQ d'olsr.org : Hello, TC, MID, HNA avec passerelle intelligente, Nameservice ; 7 datagrammes reels dont des cas coupes ou invalides ; sans moteur OLSR), dvmrp (IGMP 0x13 : Probe, Report, Neighbors, Neighbors2, Prune, Graft ; 2 datagrammes reels, le reste des structures du C ; sans moteur DVMRP) et mtrace (IGMP 0x1e/0x1f, 2 datagrammes reels ; sans moteur mtrace), geneve (UDP 6081 : en-tete, drapeaux, options TLV a -v et -vv, paquet interieur TEB ou Ethertype ; le mot-cle de filtre `geneve [vni]` de libpcap 1.10.4 evalue ensuite les primitives sur le paquet interieur ; 39 trames reelles ; sans moteur Geneve dans le simulateur), babel (RFC 6126 et brouillons : tous les TLV et sous-TLV du print-babel.c ; 174 datagrammes reels ; sans moteur Babel dans le simulateur), ahcp (draft-chroboczek-ahcp : en-tete, corps et options ; 24 datagrammes reels ; sans moteur AHCP), forces (print-forces.c, RFC 5810, atteint par SCTP : en-tete, drapeaux, noeuds, TLV de haut niveau, selecteur de LFB, operations, donnees de chemin avec cles et intervalles, donnees pleines et eparses, redirection, metadonnees, causes de fin d'association ; a -vvvv le message brut ; les `GET_*` qui sortent du paquet arretent tout alors qu'un `ND_TCHECK` rend -1 et laisse le dump hexadecimal, comme le C ; 60 enregistrements reels de forces1.pcap a trois verbosites, plus kday1.pcap qui releve de print-ip.c : un EtherType IPv4 portant une version 6 imprime `IP6, wrong link-layer encapsulation (invalid)` ; le script d'extraction garde maintenant la ligne vide qu'ecrit l'imprimeur apres un message qui finit par un retour a la ligne ; sans moteur ForCES), openflow (print-openflow.c, print-openflow-1.0.c et print-openflow-1.3.c, TCP 6633 et 6653 : en-tete de chaque message de la boucle, types de 1.0 et de 1.3 par leur nom, et pour la 1.0 le corps de tous les messages (hello, erreur, vendeur Big Switch, configuration, fonctionnalites avec leurs ports, flow mod avec ses correspondances et actions, statistiques de tous les types, packet in/out avec la trame decodee a -vvvv) ; pour la 1.3 les corps que le C decode (hello avec bitmap de versions, erreurs, configuration, table mod, roles, asynchrone, port, experimentateur), les autres types n'impriment que leur en-tete comme le C ; 305 enregistrements reels sur 6 captures de la 1.0, la 1.3 n'a pas de capture dans l'arbre ; la trame de longueur 0 d'un packet out reste un cas du LLC generique : seul le cas du champ de longueur inferieur a 3 (` [|llc]`) est porte, le reste de print-llc.c est dans RESTE ; sans moteur OpenFlow), ipx (print-ipx.c et la table SAP de addrtoname.c : EtherType 0x8137, Ethernet_802.2 avec le SAP IPX et Ethernet_802.3 brut ; en-tete, sockets NCP, SAP (requetes et reponses jusqu'a huit serveurs), RIP, diagnostics, NetBIOS, EIGRP ; le corps SMB de NetBIOS-sur-IPX et de NWLink releve de print-smb.c, pas encore porte, donc ces deux sockets n'impriment que `ipx-netbios N` et `ipx-nwlink-dgm N` ; une capture reelle ; sans moteur IPX), macsec (print-macsec.c et la branche MACsec de print-ether.c, EtherType 0x88e5 : l'en-tete SecTAG (numero d'association, numero de paquet, drapeaux E, C, S, B, I, longueur courte, SCI) n'est imprime qu'avec -e ; une charge chiffree s'imprime en hexadecimal et ASCII, une charge en integrite seule est imprimee comme la trame interieure apres retrait de l'ICV de 16 octets et coupe a la longueur courte ; 7 captures reelles ; sans moteur MACsec dans le simulateur), zeromq (print-zeromq.c : ZMTP/1.0 par `-T zmtp1` sur TCP et `-T pgm_zmtp1` dans les ODATA et RDATA de PGM natif ou encapsule en UDP : trames de longueur 8 ou 64 bits, drapeaux MBZ et MORE, corps a -v limite a 128 octets, partie intermediaire d'un datagramme ; le dispatch `-T` de print-tcp.c est porte tel quel : avec un `-T`, un segment TCP ne passe plus que par zmtp1, resp ou domain, et `-T resp` n'est plus refuse ; 57 enregistrements reels sur 5 captures dont `dns_tcp_8053` lue avec `-T domain` ; sans moteur ZeroMQ), cfm (IEEE 802.1ag, EtherTypes 0x8902 et 0xabcd : en-tete commun, CCM avec ses noms de domaine et d'association, LTM, LTR, TLV d'etat de port et d'interface, Sender ID avec ses identifiants de chassis et ses adresses de gestion, TLV propre a un fournisseur ; le C vide `tlen - first_tlv_offset` octets pour les opcodes sans decodeur, comportement conserve ; une capture reelle fuzzee, le reste des structures du C ; sans moteur CFM), wb (print-wb.c, UDP 4567 sur le port de DESTINATION et `-T wb` : arrivee de page, identifiants, demandes et reponses de reparation, operations de dessin listees a -v avec SKIP et HOLE, demandes et reponses de page ; la boucle d'etat de page lit le nombre d'identifiants sur le premier octet de son champ de 16 bits comme le C ; un datagramme reel fuzzee de type 29 ; les trois datagrammes de wb-oobr.pcap (Frame Relay) sont lus par fr ; sans moteur wb), whois (TCP 43, ligne a ligne comme SMTP ; octets reels de whois.pcap, sans moteur whois dans le simulateur : le serveur et le client n'existent pas encore), rx (print-rx.c, AFS Rx sur UDP 7000 a 7009 : type de paquet, a -v sequence et numero de serie, a -vv connexion, appel et drapeaux, a -vvv index de securite et service, ACK avec ses plages acquittees puis refusees ; appels et reponses des services fs, cb, pt, vldb, kauth, vol, bos et ubik avec leurs arguments ; la reponse est nommee d'apres l'operation de l'appel gardee dans un cache de 64 entrees par numero d'appel, hotes, service et port, comme le C ; une coupe par `GET_` arrete la ligne par ` [|rx]`, une coupe par `ND_TCHECK` imprime ` [|fs]` et ferme par la longueur ; la ligne IPv4 imprime aussi `truncated-ip - N bytes missing! ` quand la capture est plus courte que la longueur totale, comme print-ip.c ; 402 enregistrements reels sur 4 captures, les 200 premiers paquets de rx et de rx-v ; sans moteur AFS), mobile (print-mobile.c, IP 55 : drapeau d'ancienne source, destination et protocole d'origine a -v, somme de controle sur 8 ou 12 octets ; sans capture dans l'arbre de tcpdump, cas tires du C ; sans moteur Mobile IP), nflog (print-nflog.c, type de liaison 239 lu par `tcpdump -r` : en-tete big-endian, TLV en ordre de l'hote (petit-boutiste), famille IPv4 (2) ou IPv6 (10 sous Linux), charge utile imprimee par l'imprimeur IP ; `-e` imprime version, identifiant de ressource, famille et longueur totale, `-q` le nom de la famille seul ; une famille inconnue imprime l'en-tete (avec la longueur de la charge plus quatre sans `-e`) puis les octets ; une version autre que 0 n'imprime que `version N (unknown)` ; une capture reelle de quatre reponses DNS ; le simulateur n'ecrit pas de journal NFLOG sur le fil, la lecture seule), dsa et edsa (print-dsa.c et ether_switch_tag_print de print-ether.c, types de liaison 284 et 285 lus par `tcpdump -r` : le fanion de commutateur Marvell de 4 ou 8 octets entre les adresses et l'EtherType ; sans `-e` la forme courte (`DSA Forward port 0.1, VLAN 0u,`, `EDSA 0xdada, CPU > port 0.1,`), avec `-e` les adresses, le fanion complet (mode, peripherique, port ou trunk, code, etiquete, CFI, VID, priorite, octets reserves de l'EDSA), l'EtherType et la longueur de l'enregistrement fanion compris ; 4 captures reelles lues avec et sans `-e` ; le simulateur n'emet pas de fanion DSA), chdlc (print-chdlc.c, type de liaison 104 lu par `tcpdump -r`, hors le type 205 que tcpdump 4.99.4 n'imprime pas : l'octet d'adresse (`unicast`, `bcast` ou sa valeur hexadecimale), l'EtherType et la longueur sous `-e`, IPv4, IPv6 et MPLS par leurs imprimeurs, SLARP (requete, reponse avec adresse et masque, keepalive avec ou sans duree d'activite, octets en trop a -v, vidage d'un code inconnu), `unknown CHDLC protocol (0x....)` sans `-e` ; le protocole ISO (0xfefe) passe par l'imprimeur isoclns (un octet de remplissage est saute quand le suivant est un NLPID CLNP, ES-IS ou IS-IS), `[|chdlc]` quand moins de deux octets sont captures ; 4 captures reelles dont une fuzzee en nanosecondes ; le simulateur n'emet pas de HDLC Cisco), ipoib (print-ipoib.c, type de liaison 242 lu par `tcpdump -r` : l'en-tete de 44 octets (deux adresses materielles de 20 octets, l'EtherType a l'offset 40), `IPOIB, ethertype IPv4 (0x0800), length N: ` sous `-e` avec la longueur de l'enregistrement entier, `-q` sans la valeur hexadecimale, un EtherType sans imprimeur imprime l'en-tete (sans le mot IPOIB hors `-e`) puis les octets ; une capture reelle, ARP InfiniBand compris ; le simulateur n'emet pas d'IPoIB) ; et l'imprimeur ARP est maintenant celui de print-arp.c (`TcpdumpArp.ts`, arp_print et atmarp_print : types materiels de longueur quelconque, requetes et reponses inverses et RARP, ATM ARP, Frame Relay par q922_string, vidage d'une operation inconnue, coupe `[|arp]` ; l'ancien `arpLine` ne lisait que l'Ethernet/IPv4 decode) ; 301 enregistrements reels de arp-too-long-tha et arp-oobr, sl et sl_bsdos (print-sl.c, types de liaison 8 et 102 lus par `tcpdump -r` : l'en-tete factice BPF de 16 octets, sous `-e` la direction (`I`, `O` ou `Invalid direction N`), le type (`ip N:`, `utcp C:`, `ctcp ...`, `slip-N!:`), les en-tetes TCP compresses de Van Jacobson de slcompress.h avec les changements U=, W, A+, S+, I+, les formes speciales `*SA+N` et `*S+N` et la longueur memorisee par connexion et par direction (etat tenu pour la duree du lancement, comme les tableaux statiques du C), calculs en entiers non signes, `ip vN` pour une version inconnue, ` [|slip]` sur une coupe ; la variante BSD/OS n'imprime que le datagramme IPv4 ; 3 captures reelles fuzzees ; sans moteur SLIP), arista (print-arista.c et la branche ARISTA de ether_common_print, EtherType 0xd28b : l'en-tete d'horodatage TapAgg imprime meme sans `-e` (`ethertype Arista Vendor Specific Protocol (0xd28b), length N: SubType Timestamp (0x0001), Timescale TAI (0), Format 64-bit (1), HwInfo R/R2 (0), Timestamp 2019-05-29 20:36:39.944724424: `), l'horodatage de 64 bits en date UTC et celui de 48 bits en secondes.nanosecondes, puis le champ de type qui suit ; un sous-type ou un format inconnu imprime ce qui a ete lu puis les octets (l'en-tete repete avec les adresses hors `-e`), `[|arista]` sur une coupe ; 48 enregistrements reels (trois lectures de arista_ether.pcap) ; un protocole IPv4 sans imprimeur s'ecrit maintenant ` ip-proto-N LONGUEUR` comme print-ip-demux.c, et non `length N` ; sans moteur Arista), brcmtag (print-brcmtag.c et ether_switch_tag_print, types de liaison 281 et 282 lus par `tcpdump -r` : le fanion Broadcom de 4 octets entre les adresses et l'EtherType, imprime meme sans `-e` (`BRCM tag OP: IG, TC: 0, TE: None, TS: 0, DST map: 0x0080, `, ou en sortie `OP: EG, CID: 0, RC: exception, TC: 0, port: 0, `), sous `-e` les adresses, le fanion, l'EtherType et la longueur de l'enregistrement entier ; la variante prefixee (282) imprime le fanion avant les adresses, sous `-e` seulement, et sa longueur ne le compte pas ; `[|brcm-tag]` et `[|brcm-tag-prepend]` sur une coupe ; 3 lectures reelles de 2 captures ; sans moteur Broadcom), bcm-li (print-bcm-li.c, UDP depuis le port source 49152 : la ligne `BCM-LI-SHIM: direction ingress, pkt-type undecided, pkt-subtype double VLAN tag, li-id N` (direction, type de paquet et sous-type par leur nom, identifiant de 22 bits), a -v sur sa propre ligne puis la charge imprimee par l'imprimeur Ethernet, IPv4 ou IPv6 selon le type (le type `undecided` devine par le premier quartet, `unknown payload` sinon), `(invalid)` pour un type sans imprimeur, `(length N < 4)` sous le shim ; 142 enregistrements reels (deux lectures de bcm-li.pcap) ; sans moteur d'interception legale), atalk (print-atalk.c : EtherTalk DDP 0x809b, AARP 0x80f3, LLAP de DLT_LTALK et type AppleTalk d'ARCNET ; adresses `reseau.noeud`, sockets nommes sans -n, NBP (requete, recherche, reponse), ATP (requete, reponse, liberation), EIGRP, AARP who-has, reply, probe ; `/etc/atalk.names` n'est jamais lu, le drapeau `first` du C valant 1 des le depart ; 4 captures reelles ; sans moteur AppleTalk), fddi, token et arcnet (print-fddi.c, print-token.c, print-arcnet.c : DLT_FDDI, DLT_IEEE802, DLT_ARCNET et DLT_ARCNET_LINUX ; noms de controle de trame FDDI, `<SMT printer not yet implemented>`, en-tete Token Ring avec champ de routage (`rt = ...` ou, a -v, indicateur, sens et paires `[anneau:pont]`), en-tete ARCNET avec fragmentation (`seqid`, `first of N fragments`), le LLC general alimente des deux adresses MAC ; aucune capture dans l'arbre de tcpdump, cas tires du C ; le type AppleTalk d'ARCNET passe par atalk ; sans moteur FDDI, Token Ring ni ARCNET), atm, sunatm, lane et cip (print-atm.c, print-sunatm.c, print-lane.c, print-cip.c : DLT_ATM_RFC1483 (le type 11 d'un fichier est lu comme lui, comme libpcap), DLT_SUNATM et DLT_ATM_CLIP, LLC/SNAP RFC 1483, forme NLPID Cisco, en-tete 802.6 du pilote Fore, signalisation Q.2931 et SSCOP, cellules OAM F4 et F5 avec leur CRC-10, LANE (controle et trame Ethernet), IP classique sur ATM ; 2 captures reelles plus celle de llc-xid-heapoverflow ; le jeu ILMI passe par l'imprimeur SNMP ; sans moteur ATM), fr (print-fr.c : Frame Relay DLT_FRELAY et MFR DLT_MFR, en-tete Q.922 de 2 a 4 octets avec ses drapeaux, `UI xx!`, `Pad!`, NLPID IPv4, IPv6, OSI, SNAP (OUI Ethernet et Cisco seulement), Q.933 avec ses decalages de jeu de codes et les IE LMI des jeux 0 et 5, FRF.15, FRF.16 de controle et de fragment ; 6 captures reelles de plus et 10 captures IS-IS/ES-IS lues par lui ; `q922_string` d'ARP delegue desormais a lui ; l'horodatage `[Error converting time]` des secondes au bit 31 ; sans moteur Frame Relay), isoclns (print-isoclns.c : IS-IS en entier (en-tetes de tous les PDU, tous les TLV et sous-TLV du C, somme de controle de Fletcher OSI verifiee, SR et SPB), CLNP avec ses options et le paquet original d'un rapport d'erreur, ES-IS ; atteint par LLC fe fe 03, EtherType 0xfefe, Cisco HDLC, GRE 0x00fe, PPP 0x0023 et la famille 7 de NULL/LOOP ; les 28 captures reelles, dont les 2 lues en Juniper Ethernet ; sans moteur IS-IS ni CLNP dans le simulateur), juniper (print-juniper.c : les 15 types de liaison Juniper, DLT 130 a 137, 164, 167, 168, 178 a 181 ; nombre magique, drapeaux, TLV d'extension PCAP a -vv, direction et cookie de PIC a -e, puis l'imprimeur de l'encapsulation interieure (Ethernet, PPP, Frame Relay, Cisco HDLC, MLPPP, MLFR, MFR, ATM1 et ATM2 avec OAM, LLC, NLPID et PPP devine, IP devine, ES, GGSN, services, moniteur) ; 7 captures reelles et 2 captures IS-IS ; sans moteur Juniper), snmp, syslog, tcp, telnet, tftp, udld, udp, vrrp, vtp (et leurs sous-imprimeurs : options IPv4, options TCP, BPDU, etc.). Les 33 autres, dans l'ordre ou on les prend (les premiers ont deja un moteur dans le simulateur, donc des octets a mettre sur le fil, puis l'imprimeur ; les derniers n'ont aucun sous-systeme et demandent d'abord le protocole) :

[tcpdump] ECARTS MESURES par rejeu differentiel (les 144 captures entieres des fixtures contre le vrai tcpdump 4.99.4 avec `-vv`, `-e`, `-x` et les snaplens 0, 60, 100 : 1638 comparaisons, 198 ecarts avant les corrections de ce lot, dont 52 x 3 sont des `-x`) et non encore fermes : (1) `-x`/`-X`/`-A` : ferme pour VSOCK, 802.15.4 (+TAP), Juniper, Frame Relay/MFR, PPP (`ppp_if_print` compte 4 octets, `ppp_hdlc_if_print` 4 ou 2) ; les 12 captures des arbres de test sont fermees (isoclns x2, macsec-snap, msnlb2, wb-oobr, atm x2, arista_ether, llc-xid-heapoverflow, atalk x2, hoobr_chdlc_print) ; 51 printers du 4.99.4 definissent ND_LONGJMP_FROM_TCHECK (la liste se lit avec `grep -l 'define ND_LONGJMP_FROM_TCHECK' print-*.c` sur les sources du tag) et seuls ceux dont le portage jette `Truncated` pour un TCHECK doivent passer a `LongjmpTruncated`, un fichier a la fois contre une capture. Mesure : les 383 captures distinctes de la fixture rejouees sous `-s 14|22|34|46|54` avec `-x` et `-e` (3 830 comparaisons contre le vrai tcpdump) ne montrent aucun ecart ; ce qui reste concerne les printers qu'aucune capture de la fixture n'atteint. Les charges degenerees de C_HDLC (140 comparaisons) et le cadrage Cisco lu sous PPP_SERIAL (60) sont fermes aussi. **Regle mesuree** : `ND_TCHECK_*` fait `goto trunc` (le ` [|x]` est imprime et l'en-tete de liaison reste consomme), `GET_*` et les vidages par defaut au-dela de la capture font `longjmp` (print.c remet `ndo_ll_hdr_len` a 0 et vide tout l'enregistrement). `TcpdumpTruncated.ts` porte desormais `Truncated` (goto trunc) et `LongjmpTruncated` (longjmp) ; seuls PPP, les accesseurs ISIS, GeoNet, Frame Relay, Juniper, ICMP et son extension utilisent le second, les 80 autres printers jettent encore `Truncated` pour tout : un `-x` sur une capture coupee dans un de ceux-la sort l'en-tete de liaison en moins. (1c) mesures du balayage ARP/IGMP/UDP (98 paquets x 10 jeux d'options contre le vrai tcpdump) non fermees : [IGMP ferme : le type 0x14 (`pimv1_print`) est porte, et un IGMP coupe longjmp comme le C, son `-x` part de l'en-tete de liaison], [BOOTP ferme : print-bootp.c lit les octets du datagramme sans exiger le cookie, `unknown (0x00)`, ` [|bootp]` au premier champ hors capture, `Vendor-#0x..` ; reste le `cmu_print` d'un vendeur `CMU`], VXLAN dont la charge interne n'est pas un paquet IP complet (`[|ip]` en trop). (1d) balayage IPv6 (51 paquets x 8 jeux d'options) : fermes GRE/ESP/EIGRP/PIM/VRRP sur IPv6, `no next header`, `ip-proto-N len` ; les coupes de hop-by-hop, destination-options, routage, AH, fragment, ICMPv6 et mobilite (512 comparaisons) rendent le meme `-x` que le vrai tcpdump ; fermes : le premier fragment IPv6 dont la charge est TCP, la longueur negative d'un fragment (entier 64 bits non signe), un UDP de 4 a 7 octets (`truncated-udp N`), l'ethertype `IPv6` d'une trame coupee dans l'en-tete, `truncated-ip6 - N bytes missing!` d'un en-tete d'extension coupe, et un fragment sans rien apres son en-tete. Le balayage DNS (336 messages x 8 jeux) est identique au vrai tcpdump. (1b) l'adresse de passerelle d'une redirection ICMP (`ICMP redirect X to host G`) n'est pas dans `frame.icmpOrig` : sans `-n`, `TcpdumpNames` ne la pre-resout pas et le simulateur l'imprime numerique ; (4) `-A` suit `-x` ; (2) fermes : AppleTalk sous ARCNET n'imprime plus d'en-tete Ethernet et un LINUX_SLL dont l'adresse n'a pas 6 octets n'en imprime aucune ; (3) fermes : le hexadecimal `-vv` d'une option IPCP part du pointeur deplace par la boucle des sous-options (`ppp-invalid-lengths`) et celui d'un SLARP keepalive avec heure part de `cp + 4` apres que `cp` a avance de 14 octets (`hdlc4`) ; `hdlc1` et `hdlc3` n'ont pas ete rejoues. (4) `-A` et `-X` donnent les memes 46 ecarts que `-x` (meme cause) ; (5) `-vvv` sur BOOTP/DHCP : les blocs de PAD sont imprimes (`bootpPadding` relit `frame.raw`) ; reste le cas d'octets NON nuls apres END, que la boucle du C continue d'analyser et que le simulateur n'analyse plus. **Pourquoi ce n'est pas ferme** : chaque famille demande de lire le `print-*.c` du printer en cause pour savoir quelle longueur de liaison il declare ; le rejeu reste a refaire apres chaque lot (voir la ligne ORACLE ci-dessous).
[tcpdump] ORACLE : un vrai tcpdump 4.99.4 (libpcap 1.10.4) s'installe dans la session (`apt-get update && apt-get install -y tcpdump`, depot Ubuntu noble) : toute capture ecrite a la main (script Python, un fichier pcap) se rejoue contre le vrai programme, sans attendre qu'un fichier du depot amont la contienne ; la sonde `ip-truncated-print.test.ts` est faite ainsi (hex du pcap + sortie du vrai tcpdump dans `tcpdump-truncated-ip-vectors-4.99.4.json`).
ORDRE (sous-systemes que le simulateur porte deja ou presque): cip
RESTE (sans sous-systeme dans le simulateur): 802_11
[tcpdump] ATTENTION : l'imprimeur SMB est compile EN MOINS dans le tcpdump par defaut (`configure --enable-smb` est desactive ; le tcpdump 4.99.4 d'Ubuntu imprime `UDP, length 179` sur les memes captures, mesure), alors que les `.out` du depot amont viennent d'une compilation avec : `TcpdumpBuild.smb` vaut donc `false`, et seules les sondes `smb-print.test.ts` l'allument. [tcpdump] `print-smb.c` + `smbutil.c` sont portes (`TcpdumpSmb.ts`, tables de `smb.h` generees dans `TcpdumpSmbTables.ts`) : NBT sur TCP 139, SMB sur TCP 445, datagramme et service de noms NBT sur UDP 138 et 137, NetBEUI derriere LLC (sap 0xf0) et NetBIOS sur IPX (`ipx-netbios`, `ipx-nwlink-dgm`) ; 8 captures reelles de tests/TESTLIST identiques. Le simulateur n'emet toujours aucune trame SMB (son SMB est un protocole JSON) : l'imprimeur ne lit que des fichiers de capture. Trouves au passage : EtherType 0x888e (EAPOL) n'etait pas aiguille vers `eapolText`, l'option BOOTP 116 s'appelle `NOAUTO` et l'option 91 est un entier signe (`L`), et addrtoname.c ne remplit la table des types SAP IPX que sans `-n`.
[tcpdump] `print-ascii.c` (hex_and_ascii_print, ascii_print, hex_print) est porte par `TcpdumpHex.ts` ; `print-unsupported.c` est le printer par defaut de `print.c` pour un type de lien sans printer : `TcpdumpPrinterTable.ts` recopie la table des printers de tcpdump 4.99.4, un type absent de la table s'imprime `UNSUPPORTED` + dump, un type present et non porte reste refuse (le texte `this simulator has no ... printer` est celui du simulateur, pas de tcpdump). LINKTYPE_IPV4/IPV6 sont servis par le printer RAW comme dans `print.c`.
[tcpdump] `print-vjc.c` (VJ-compressed TCP headers, PPP_VJC/PPP_VJNC) n'est appele que par `ppp_bsdos_if_print`, dont le corps entier est sous `#ifdef __bsdi__` : un tcpdump 4.99.4 compile pour Linux (celui que le simulateur imite) n'imprime rien pour DLT_PPP_BSDOS. Mesure : lecture de print-ppp.c et print-vjc.c le 2026-11-30. Pas de manque a combler tant que la cible reste Linux.
[tcpdump] Imprimeur LLC general : fait (`llcPrint` et `snapText` de `TcpdumpLlc.ts`, port de print-llc.c 4.99.4 : SAP nommes ou `Unknown DSAP/SSAP 0x..`, trames U (ui, test, xid avec son FI), S et I avec le champ de controle de 16 bits petit-boutiste, adresses avant le SAP sans `-e`, SNAP d'OUI Ethernet, Cisco bridge et AppleTalk par l'imprimeur d'EtherType, Cisco 0x00000c par CDP, DTP, UDLD, VTP, PVST, Ethernet ponte RFC 2684 et BPDU, `SNAP, oui ..., pid ...` et dump brut sinon), utilise par la voie Ethernet 802.3 (toute trame LLC sans imprimeur dedie, qui s'imprimait `ethertype Unknown`) et par le SNAP de Frame Relay ; sonde `llc-print.test.ts`. Restent a brancher : les liens FDDI, Token Ring, ARCNET, ATM, LANE, IP-over-FC, SunATM, PPI et 802.11 qui appellent `llc_print`, chacun avec son imprimeur d'en-tete (llc-xid-heapoverflow est DLT_ATM_RFC1483 et attend print-atm.c), les autres SAP du C (SNA, NetBEUI/SMB, ISO8208, ProWay) qui n'ont pas d'imprimeur, et le OUI 0x080007 d'AppleTalk (print-atalk.c absent).

Limite mesuree de l'imprimeur BOOTP : le datagramme UDP 68 -> 63246 de 8085 octets de rx_serviceid_oobr.pcap (tcpdump 4.99.4) s'imprime `UDP, length 8085` ici et `BOOTP/DHCP, unknown (0x00), length 8085` dans le C : un op BOOTP inconnu ou nul sur une charge enorme n'atteint pas l'imprimeur BOOTP. Non ferme : la charge est une capture fuzzee sans autre exemple ; a mesurer avec le dispatch de print-udp.c (port 67/68) avant de toucher bootp.

Limites mesurees de l'imprimeur NFS : le chemin UDP de print-udp.c (`NFS request xid ... lookup` sans en-tete TCP, capture nfs-cannot-pad-32-bit) n'est pas branche parce que le NFS du simulateur ne roule que sur TCP ; `sunrpc_print` (portmap UDP 111) et le serveur portmap TCP n'ont pas d'imprimeur non plus, et NFSv4 n'existe pas dans print-nfs.c. Le `-u` de tcpdump est maintenant evalue pour les poignees NFS ; `-a -b -H -l -O -U -Y` restent acceptes sans effet.

Limites mesurees de l'imprimeur MPLS : seul l'IPv4 transporte est ecrit et relu (l'IPv6 et l'OSI que print-mpls.c devine par le premier octet ne le sont pas), l'ethertype 0x8848 (multicast) n'est pas traite, et le mot-cle `mpls` des filtres BPF n'existe pas (un filtre IP ne retient donc jamais une trame etiquetee, ce que fait un programme BPF sans ce mot-cle). Le bloc `ICMP Multi-Part extension` de print-icmp.c (RFC 4884/4950) est porte (classe MPLS Stack Entry : une entree imprimee, comme le C ; les autres classes en dump hexadecimal), et le simulateur ecrit l'extension (original padde a 128 octets, mot de longueur, somme) quand un routeur de transit expire le TTL d'une etiquette ; l'objet « Interface Identification » (classe 2, RFC 5837) n'est ni emis ni decode.

Limites mesurees de l'imprimeur OSPFv3 : l'OSPFv3 du simulateur n'ecrit sur le fil que le Hello (`receivePacketV3` ignore tout autre type), donc DD, LSR, LSU et LS-Ack ne sont verifies que contre les captures du depot de tcpdump (15 paquets reels, dont les DD, LSR et LSU d'un routeur reel) ; les LSA Grace et Intra-Area TE (`ospf_grace_lsa_print`, `ospf_te_lsa_print` de print-ospf.c, que l'imprimeur OSPFv2 d'ici ne porte pas non plus) s'impriment `[|ospf3]` au lieu de leur detail.

Limites mesurees de l'imprimeur ESP : l'ESP du simulateur scelle le JSON du paquet interieur (`encodePacket`), pas un datagramme IPv4 : les octets ecrits sont donc l'en-tete, le vecteur d'initialisation et le chiffre que le moteur produit, ce qui ne se dechiffre pas avec un `-E` reel ; la longueur declaree du paquet exterieur reste le calcul du moteur (20 + 8 + longueur interieure), qui ne compte ni le vecteur, ni le bourrage, ni l'ICV ; l'ESP dans UDP 4500 (NAT-T, `UDP-encap`) est imprime comme tcpdump le fait sans cle, et l'AH est imprime puis son protocole suivant.

Limite mesuree de l'imprimeur VXLAN : seul l'IPv4 transporte dans la trame interieure et les protocoles que l'imprimeur d'Ethernet sait deja lire s'impriment ; `vxlan-gpe` ne se lit que pour son en-tete et le paquet transporte par NSH, IPv4, IPv6 et Ethernet ; le moteur VXLAN ne porte pas encore de commutation Ethernet de bout en bout sur des machines Linux (`ip link add type vxlan` n'existe pas), donc la sonde envoie la trame par l'agent d'un routeur Cisco.

Limites mesurees de l'imprimeur GRE : GREv1 (PPTP) imprime ses en-tetes et le PPP qu'il porte (`print-ppp.c` est porte) ; seul l'IPv4 est ecrit par le moteur GRE ; la somme du paquet `GrePacket.checksum` du moteur est une empreinte JSON, pas la somme Internet de la RFC 1701 que l'octet ecrit porte, donc le recepteur du simulateur ne verifie pas la somme que tcpdump affiche ; ni IPX, ni AppleTalk, ni OSI, que print-gre.c sait nommer.

Limites mesurees de l'imprimeur LSP ping : l'echo du simulateur emet ses requetes avec `tc 0` la ou la capture de reference de tcpdump porte `tc 7` (RFC 8029 §4.3 recommande la priorite la plus haute pour le reseau) ; les sous-TLV de pile FEC que le moteur n'emet pas (L2VPN, pseudo-fils FEC 128, BGP etiquete, IPv6) ne sont verifies que contre la structure C ; le TLV Downstream Mapping (type 2) est imprime par l'imprimeur comme dans print-lspping.c (en-tete puis dump hexadecimal), alors que le moteur emet surtout le Downstream Detailed Mapping (type 20, `Unknown TLV`).

Limites mesurees de l'imprimeur NetFlow et de `-T` : le printer de tcpdump 4.99.4 lit le nombre d'enregistrements sur 32 bits a l'adresse du champ de 16 bits (`GET_BE_U_4(nh->count)`), donc le compte vaut le champ decale de 16 bits plus la moitie haute de l'uptime et l'imprimeur s'arrete sur `[|cnfp]` apres les enregistrements reels ; le port reproduit cette lecture depuis la SOURCE, sans binaire pour la confirmer (a recouper quand un binaire ou une capture de reference sera disponible) ; le depot de tcpdump n'a aucune capture NetFlow, les cas viennent donc des structures C et du laboratoire. `-T` n'impose que vxlan, snmp, tftp, radius, domain, cnfp, ptp, pgm, someip, rpc, carp, aodv, lmp, wb, zmtp1, pgm_zmtp1 et resp ; vat, rtp, rtcp restent refuses faute d'imprimeur.

Methode par protocole (celle des lots precedents) : encodeur d'octets a cote du moteur, crochet dans `CaptureFrame.ts`, port de `print-*.c`, vecteurs reels `tests/*.pcap` + `.out`, laboratoire de l'oracle quand le binaire est disponible, sonde discriminee par `git stash`. Un protocole sans moteur (802.11, ATM, FDDI, USB...) ne s'imprime que quand son moteur existe : regle 6, on ne range pas un imprimeur qui ne decrit aucun octet que la machine ecrit.

### [curl-writeout] ce que curl -w ne reproduit pas encore (mesure contre curl 8.5.0, voir curl-writeout-oracle.test.ts)

`%{certs}` reste vide alors que le vrai curl 8.5.0 l'emplit sans `--certinfo` (un bloc `Cle:Valeur` par certificat, extensions et `rsa(n)` compris, puis le PEM ; rien en cas d'echec de verification) : le PEM du simulateur est du JSON arme et le texte ne se comparerait pas a un vrai ; les durees viennent de l'horloge de simulation, donc de la milliseconde ; `%{speed_*}` en decoule ; `%{local_ip}`/`%{local_port}` d'un echec restent vides comme chez curl mais `%{remote_ip}` d'un echec de connexion refusee n'est pas mesure. `-o /dev/null` est accepte aussi sous Windows, ou le vrai curl.exe tente d'ouvrir `\dev\null`.

### [bash-fin-de-ligne] un ecart restant contre bash 5.2 sur la fin de ligne (banc : shell-fin-de-ligne-oracle, 261 lignes relevees)

Le shell ne rajoute plus de retour a la ligne aux octets d'une commande (`printf abc 2>/dev/null; echo END` rend `abcEND`), `fold` et `rev` (fichiers operandes compris) non plus. Reste mesure et non ferme : `xxd` n'est pas installe sur la machine de reference, donc sa sortie n'est pas comparee.

---

## Telnet (client netkit, serveur netkit, clients des équipements réseau)

Le client Linux est le port de netkit-telnet 0.17 (`src/network/protocols/telnet/client/`), rejoué contre le binaire réel
(`telnet-client-netkit-oracle.test.ts`) ; le telnetd Linux suit la machine d'options de `in.telnetd` (`NetkitTelnetdNegotiation`).

### [telnet] `z` ne suspend rien
`host.suspend` est absent : la commande `z` rend la main immédiatement, ce que fait le vrai client dans un groupe de processus
orphelin (relevé sous pty). Dans un shell à contrôle de tâches il s'arrêterait réellement. Brique manquante : un contrôle de tâches
dans le terminal.

### [telnet] `send synch` envoie le DM dans le flux
Le client réel envoie l'octet DM en données urgentes (`MSG_OOB`) et traite une marque urgente entrante (`netex` : abandon des données
en file). `TcpSocket` porte déjà `onUrgent` ; le port client ne l'utilise pas. Les octets du flux sont identiques, la marque urgente
manque.

### [telnet] routage par la source (`telnet @hop1@hop2:hote`)
Le nom est résolu comme un nom ordinaire et échoue en `could not resolve`. Brique manquante : les options IP LSRR/SSRR dans la pile.

### [telnet] `-n fichier` et `set tracefile` retiennent le nom sans rien écrire
La trace des options (`toggle options`) va toujours à l'écran. Brique manquante : l'écriture d'un fichier par le client depuis la
sortie standard du processus.

### [telnet] les lignes d'un tube sont consommées avec une pause entre chacune
`printf 'a\nb\n' | telnet h` envoie `a`, attend le calme du fil, puis `b`, comme si l'émetteur dormait. Un vrai tube remet tout d'un
bloc puis l'EOF ; le client ferme alors avant la réponse du serveur. Le comportement choisi sert les scripts ; il n'est pas celui du
binaire.

### [telnet-windows] `telnet.exe` : invite `Microsoft Telnet>`, `set`, `display`, `unset`
Le texte d'aide de `WindowsPC.cmdTelnet` vient d'une mémoire non vérifiée et la touche d'échappement `CTRL+]` n'ouvre aucune invite.
Pas d'autorité atteignable ici (le proxy refuse `learn.microsoft.com`, 403) et pas de binaire Windows : rien n'est porté plutôt que
deviné (`CLAUDE.md` §8).

### [telnet-ios] touches d'échappement du client IOS autres que `x`
`Ctrl-Maj-6 x` suspend et `resume`/`disconnect`/`show sessions`/Entrée reprennent, avec les libellés déjà rendus par le shell Cisco.
Les autres touches (`c`, `b`, `h`, `n`, `p`, `1-9`) et le texte exact de la confirmation de `disconnect` n'ont pas de source
atteignable (`cisco.com`, 403). Les octets d'option que le client IOS envoie à la connexion ne sont pas enregistrés : pas d'équipement.

### [telnet-vrp] client VRP
`Press CTRL+K to abort` est rendu ; la touche `CTRL+]` du client VRP et son texte de fin de session ne sont pas sourcés.

## Cisco: wording of the outbound transport refusals

Measured: `transport output` is enforced for `telnet` and `ssh` launched from a console, aux or vty session (the vty block is found by the session's line index). The refusal wordings `% Telnet connections not permitted from this terminal` and `% SSH connections not permitted from this terminal` are written from memory of IOS: the Cisco documentation was not reachable to confirm them. Scripted and non-interactive `telnet`/`ssh` (`executeCommand`) do not consult the setting. `exec banner` is the simulator's spelling; the IOS keyword is `exec-banner`, also unconfirmed. `speed`, `databits`, `stopbits`, `parity` and `flowcontrol` are stored and rendered on console and aux lines but drive no serial-line model: the simulator has no UART.

## Linux: known_hosts is written hashed, linux-hosts-hostname-hijack expects the plain name

Measured: `src/__tests__/unit/network-v2/linux-hosts-hostname-hijack.test.ts` ("première connexion légitime enregistre la clé du vrai serveur sous le nom d'hôte") fails on the base commit too: `cat ~/.ssh/known_hosts` returns a `|1|salt|hash ssh-ed25519 …` line, the test expects `serveur-legitime.domaine.local` in clear. Either the client hashes by default (Ubuntu's `HashKnownHosts yes`, which would make the test's premise false) or the test predates the hashing. Not decided: it needs the OpenSSH `ssh_config` default of the distribution the simulator claims to be.

## Cisco: `boot system` is not rendered in the running-config

Measured: `boot system flash:image.bin` is stored (`CiscoFileSystem.addBootSystem`) and read back by `show boot` (`BOOT variable = flash:image.bin`), but `show running-config` on a router and on a switch never writes the line, so an exported topology loses it on import. The two renderers (`showRunningConfig` for the router, `buildRunningConfig` for the switch) do not reach the shell's file system. Not closed: they need a narrow port to the boot list.

## Cisco: key-chain lifetimes — what the evaluation does not cover

`accept-lifetime` / `send-lifetime` now decide which key EIGRP, RIP and IP SLA send and accept (`KeyChainRepository.sendKey` / `acceptKey`, UTC unless `local`, which the CLI does not declare yet). Not covered: OSPF authentication does not take key chains here; the `local` keyword; the error message the reference says is generated when the last key has expired (the router keeps authenticating with the last expired key and says nothing); the choice among several valid send keys is the lowest id, which the reference pages do not state.

## Cisco: the NVE / VXLAN CLI is unreachable on every platform

Measured: `CiscoShellBase.hasVxlanHardware()` returns `false` and nothing overrides it, so `interface nve`'s `source-interface`, `member vni`, `peer-ip` and the four `show nve|vxlan|mac address-table vxlan` views are never declared on any router or switch, whatever the chassis profile. `VxlanAgent` works (its protocol tests drive it through the API); only the CLI door is shut. Not closed: which chassis profiles carry VXLAN hardware (the real Catalyst 9000 and Nexus lines do, the ISR lines do not) is a platform fact whose documentation was not reachable. Forcing the flag is not enough either: with `hasVxlanHardware()` patched to true, `interface nve1` cannot be created (no such port), so `source-interface` answers `% No interface selected` and `show nve vni` stays empty. The migration of these nine registrations to the socle was tried and reverted for that reason: it could not be probed.

## Cisco: invalid inputs the fuzz scan still sees accepted

Re-measured after the loopback/tunnel number bound: still accepted are `hostname 1bad`, a 100-character hostname and `hostname a_b` (IOS limits the characters and the length; the exact wording was not reachable), a 300-character `description`, `ip helper-address 0.0.0.0` / `224.0.0.1`, `ip address 127.0.0.1 255.0.0.0` on a physical interface. Closed: `logging buffered` floor, `clear ip route 999.1.1.1`, loopback/tunnel overflow.

## Cisco: `show` verbs whose free tail is accepted without being judged

Measured by appending the word `zorglub` to 75 `show` verbs on a fresh router (the others answer `% Invalid input`): `show ip ospf neighbor`, `show ip eigrp neighbors`, `show cdp neighbors`, `show lldp neighbors`, `show snmp`, `show flash:`, `show boot`, `show environment`, `show memory`, `show ip cef`, `show ip mroute`, `show ip pim neighbor`, `show ip igmp groups`, `show class-map`, `show policy-map` answer without `% Invalid input`. Not all ignore the word: `show ip ospf neighbor` filters its lines by substring (a word that matches nothing leaves only the header), which is a judgement of sorts but not the IOS grammar (interface, neighbor id, `detail`); the others (`show boot`, `show memory`, `show ssh`…) print their normal output whatever follows. Several are right to take a tail (an interface, a name, `detail`, `statistics`): what is missing is the judgement of the tail, which needs each verb's own grammar (interface name, neighbor id, `detail`). Not closed: one lot per family, each with the IOS forms it must keep.

## PIM: rp-candidate / bsr-candidate group-list, interval and running-config

`ip pim rp-candidate <iface> group-list <acl>` is refused at the caret: the
agent advertises the whole 224.0.0.0/4 range and has no per-candidate group
range from an ACL, and the old handler accepted the keyword and ignored it.
`ip pim bsr-candidate` / `rp-candidate` store only the interface ADDRESS, so
neither is rendered in the running-config (the interface identity is lost).
`ip pim spt-threshold` is stored and rendered but the engine builds only
(*,G) state, so it is never evaluated. Seen while migrating the PIM family.

## IKEv2 global settings: three upper bounds not enforced (source unreachable)

`crypto ikev2 nat keepalive`, `cookie-challenge` and `window` refuse
non-numeric and zero values (cookie-challenge accepts zero), but their upper
bounds are not enforced and the help announces no range: the Cisco command
reference for the IKEv2 forms could not be reached. `crypto ikev2 dpd` shares
the 10-3600 / 2-60 ranges the IKEv2 profile `dpd` of the same file already
declared. Fetch the IKEv2 pages, then declare the three ranges on the places in
CiscoIPSecIKEv2Commands.ts.

## OSPF redistribute: route-map, tag, and sources the engine does not evaluate

`redistribute static|connected|rip` under `router ospf` now judges its options,
honours `metric` and `metric-type` in the LSAs the engine originates and is
rendered in the running-config. Still open: `route-map` and `tag` are not
declared (refused at the caret) because the engine neither evaluates a
route-map on redistribution nor carries the external route tag; and
`redistribute bgp|eigrp|ospf N` is stored and rendered but no route from those
sources enters OSPF. IS-IS as a source is not declared. 

## OSPF process settings stored and rendered, not evaluated

`distance` (all, intra-area, inter-area, external) now sets the administrative distance of the IPv4 routes OSPF installs, and `shutdown` removes the process interfaces and its routes and takes the router out of the convergence walk (`no shutdown` brings them back). Still stored and rendered only: `compatible rfc1583`, `ispf`, `prefix-suppression`, `discard-route external`, `segment-routing mpls`, `timers lsa arrival`, `timers pacing flood`, `timers pacing retransmission`, and the OSPFv3 routes keep distance 110. A neighbour of a shut-down router learns it is gone at its next convergence, not at the Hello dead interval (the domain walk is still synchronous, see CLAUDE.md known limits). Each remaining setting needs its brick (RFC 1583 external path selection, incremental SPF, the discard route).

## Interface translation: what stays English on purpose

The interface has a global EN/FR switch (toolbar, `src/i18n/useLocale.ts`)
and every visible string of the designer is translated: toolbar, palette,
help, save/open/confirm/message dialogs, designer messages, properties panel
and its live-state statistics, settings, simulation clock, canvas, device
action buttons, interface selector, cable accessible names, terminal title
bar and taskbar. Still English, on purpose: what the simulated equipment
prints (the CLIs, the shells and the databases answer in the vendor's English,
as the real products do) and the platform names in the terminal title (Ubuntu
Linux, Cisco IOS...). Not covered by a test: the `title` of palette devices
whose English name is the vendor's (Cisco ASA, FortiGate, Palo Alto keep their
product name in French). The topology image draws the cables with the canvas's
own router (`computeCableRoutes`, zoom 1); it does not reproduce the canvas's
selection or pan/zoom, by design.

## Reds measured in the new_firewall batteries (current)

Last measured: 14 red cases of 600 in `fortigate-battery-05` to `-11` (07 cases and a flaky 05/246 under load, green alone). Each one needs a whole engine or an authority the repository cannot reach; none is a regression. 06: 271 (ZTNA access proxy: `firewall access-proxy` is refused on purpose until a reverse proxy with client-certificate checks and real servers exists; the case also sets `port` under `api-gateway`, which the 7.6.7 reference puts under `realservers`), 277 (SafeSearch: now green; see `SafeSearch on clear HTTP` below), 300 (composite: needs 271). 08: 361 (now green; see `diagnose ips anomaly list rows` below). 09: 443, 450 and 500 (Oracle TCPS: now green, see `Oracle TCPS` below). 11: 509-513 and 515 (BGP EVPN: the Catalyst now runs the BGP engine with the L2VPN EVPN address family, route types 2/3/5 on the wire, `show bgp l2vpn evpn summary|route-type`, `show ip bgp l2vpn evpn neighbors`; what is missing is the ORIGINATION side, see `Catalyst EVPN origination` below).

## Huawei management configurators record unknown forms as raw lines

`RouterManagementService.configureNtp|configureSflow|configureClock|
configureTelnet|configureStelnet` end in `recordRaw(feature, line)` when the
form is not recognised, so `sflow zorglub`, `bfd zorglub`, `isis 1 zorglub`,
`clock datetime zorglub` and others (seen by fuzzing a HuaweiRouter with a
trailing `zorglub`) are accepted and stored verbatim. Only the
`<feature> enable|disable <extra>` forms were closed. The VRP grammar for the
rest was not reachable, so refusing them would be guessing (rule 8). Needs the
Huawei command reference for sflow, bfd, isis, traffic classifier/behavior/
policy, route-policy and `snmp-agent community`.

## FortiGate batteries 04–11 encode an aspirational simulator

`fortigate-battery-03` (13 cases) and `-04` to `-11` (about 300 cases) are red at the base commit 2351448f2. Measured on battery 09: its first step is `systemctl start nginx-tls13`, which answers `Failed to start nginx-tls13.service: Unit nginx-tls13.service not found.`; the same files start `nginx-pqc`, `api-gateway`, `otel-collector` and others no machine ships, then read `openssl s_client` output that only exists if the unit ran (`connect:errno=111` otherwise). The premise is false, not the engine: the units must either be created by the test through the real unit-file path, or the cases rewritten. Not closed because each battery needs its own lab audit.

## clear ip bgp soft / in / out and peer-group targets

`clear ip bgp <target> soft [in|out]` and `in`/`out` are accepted and do
nothing: the engine models no route refresh. `clear ip bgp peer-group`,
`vpnv4`, `ipv4 unicast` and `vrf` targets are refused as invalid input
although IOS accepts them (BgpNeighborCfg carries no peer-group name, the
engine no per-family reset). Hard reset by `*`, address, AS, external and
internal is real (BGPEngine.resetPeers).

## Linux: a command runs whatever `PATH` says, and `rman`/`sqlplus` start without `ORACLE_SID`

Measured while writing chapter 14 of the RMAN book (Dec 2026): `PATH=/nowhere ls /` lists `/`; as root, whose `PATH` has no `$ORACLE_HOME/bin`, `type rman` rightly answers `bash: type: rman: not found` and `rman target /` starts anyway; `env -i /bin/sh -c "rman target /"` connects to the instance with neither `ORACLE_HOME` nor `ORACLE_SID`; a cron job with cron's own `PATH=/usr/bin:/bin` runs `rman` and writes a full backup log, where a real server mails `/bin/sh: 1: rman: not found` to its owner. `type`, `which`, `command -v` and `sudo` (secure_path) resolve through `CommandResolver` and `PATH`; the dispatch of a simple command does not consult it. Not closed: making the dispatch honour `PATH` changes how every test that types `sqlplus` or `rman` as root reaches them (559 test files mention `sqlplus`), so it needs a run of its own. The errors are now captured (23.26.4, all exit 1). Without `ORACLE_SID`: `rman target /` prints its banner, then the stack RMAN-00571 / 00569 / 00571 / 00554 / 04005 and `ORA-12162: TNS:net service name is incorrectly specified`; `sqlplus -L / as sysdba` prints `ERROR:`, the ORA-12162 line, two blank lines and `SP2-0751: Unable to connect to Oracle.  Exiting SQL*Plus`. Without `ORACLE_HOME`: `rman` prints `Message file RMAN<lang>.msb not found`, a blank line, `Verify that ORACLE_HOME is set properly`; `sqlplus` prints `Error 6 initializing SQL*Plus`, `SP2-0667: Message file sp1<lang>.msb not found`, `SP2-0750: You may need to set ORACLE_HOME to your Oracle software directory`. Chapter 14 of the RMAN book explains the cron environment with the `env` cron really writes, and does not show the failure.

## Linux coreutils without an option table

GnuOptionGuard (src/network/devices/linux/GnuOptionGuard.ts) covers whoami,
groups, tty, nproc, free, env, printenv, uname, mkdir, rmdir, rm, cat, wc, tac,
tee, basename, dirname, ls, head, sort, uniq, cut, tr and date. Measured with `<cmd> --zorglub` and still silent or
treating the option as a file operand: du, find,
date, base64, md5sum/sha256sum/cksum, rev, nl, fold, fmt, column, paste, comm,
split, truncate, seq-less forms, which, passwd, sysctl, lsof. Their option
sets were not written down here: each needs its own table and a run of the
tests that use it.

## PowerShell: a built-in cmdlet ignores an unknown named parameter

Measured: `Get-Process -Zorglub`, `Get-Service -Zorglub`, `Get-ChildItem -Zorglub`, `Get-Date -Zorglub`, `Get-NetIPAddress -Zorglub`, `Get-LocalUser -Zorglub` and `Get-Random -Zorglub` all run as if the parameter had not been typed; Windows PowerShell answers `A parameter cannot be found that matches parameter name 'Zorglub'.` (`NamedParameterNotFound`). Script functions with `param()` already refuse it (`PSParameterBinder.resolveName`).

Closed so far, by opt-in (`ICmdlet.closedParameterSet`): Get-Date, Get-Location, Get-Service. Every other cmdlet still ignores the name.

Why the rest is not closed: `ICmdlet.parameters` only feeds `-<Tab>` completion and is incomplete. Making `resolveParameterPrefixes` refuse a key absent from it broke 11 cases in `src/__tests__/unit/powershell` (Format-Table `-Width`, New-Item `-Target`, New-LocalUser `-NoPassword`, `-Force` on the Add-LocalGroupMember / Register-ScheduledTask family…), and a scan of the cmdlet classes finds ~40 more names read through `ctx.named[...]` and missing from their own list. The refusal can only be turned on once each cmdlet's list is audited against its handler, so the list becomes the single authority for both completion and binding.

## Linux pwd: -L/-P and unknown options

Measured: `pwd --zorglub` prints the directory (bash answers `bash: pwd: --: invalid option` and `pwd: usage: pwd [-LP]`), and `pwd -P` prints PWD unresolved. The builtin lives in `src/bash/runtime/Builtins.ts` with only the environment: resolving symbolic links for `-P` needs the VFS, which that layer does not hold, so the option can neither be refused cleanly nor honoured there yet.

## Linux find: predicates that evaluate to false

`FindExpression.ts` now parses the GNU grammar (-o, -a, !, parentheses, -prune, -quit, actions suppress the default -print) and evaluates -regex, -links, -uid, -gid, -inum, -used, -nouser, -nogroup, -readable/-writable/-executable, -samefile, -lname, -printf, -daystart. Still answered `false` (fail closed) because the brick behind them is missing: `-fstype` and `-context` (no mount/SELinux label lookup from the shell context), `-ls`, `-fprint`, `-fprint0`, `-fprintf`, `-fls` (no output-file channel, no `ls -dils` line), `-ok`/`-okdir` (no prompt channel). `-exec`/`-execdir` still only echo the command line with `{}` replaced and run nothing, `+` is read as `;`; the `-printf` date directives other than `%A@ %C@ %T@` go through `formatLocalTime` and are not checked against findutils.

## Linux split: --filter and -n l/N, K/N

Measured: `split --filter=CMD` is refused as an unrecognized option and `-n l/3`, `-n 2/3` as `invalid number of chunks`, where GNU accepts both. `--filter` needs the shell to run CMD with each piece on its stdin and `$FILE` set; `l/N` and `K/N` need line-aligned chunking and stdout output. `-a -d -x -e -t -C -u --additional-suffix --verbose` are evaluated.

## Linux sed: options accepted without effect

Measured: `--posix` and `--debug` are read by `SedOptions.ts` and change nothing, because the engine has no GNU-extension switch and no program annotation. A real sed honours both. `-z`, `-l N`, `--sandbox` and `--follow-symlinks` are evaluated (probe-linux-sed-evalue-ses-options, probe-linux-sed-in-place-renames-a-temporary-file).

## Linux grep: options accepted without effect

Measured: `-T`/`--initial-tab`, `-z`/`--null-data`, `-a`/`--text`, `-I`, `-U`/`--binary`, `-u`, `--binary-files=TYPE`, `--devices=ACTION`, `--line-buffered` and `-R` (symlinks are not followed differently from `-r`) are read through `GREP_OPTIONS` and change nothing. The simulator has no binary-file detection (a NUL-bearing file is always printed as text), no NUL-separated record mode and no tab alignment of the prefix. Unknown options, `--help`, `-V`, `-Z`, `-b`, `--label`, `--exclude-dir`, `--exclude-from`, `--directories`, `--no-ignore-case` and the long spellings of every evaluated option are handled. The `--help` and `-V` texts are those of grep 3.7 from memory.

## Linux diff: output styles accepted without effect

Measured: `-y`/`--side-by-side` (and `-W`, `--left-column`, `--suppress-common-lines`), `-e`/`--ed`, `-f`, `-n`/`--rcs`, `-D`/`--ifdef`, `--line-format` and the group formats, `-p`/`--show-c-function`, `-F`, `-t`, `-T`, `--tabsize`, `-E`, `-I`, `-S`, `-x`'s sibling `-X`, `--from-file`/`--to-file`, `--color`, `--strip-trailing-cr`, `-a`, `-d`, `-l` are read through `DIFF_OPTIONS` and change nothing; a real diff prints a different layout for the first nine. `-u`/`-U N`, `-c`/`-C N`/`-NUM`, `-q`, `-s`, `-i`, `-w`, `-b`, `-Z`, `-B`, `-r`, `-N`, `-L`, `-x` and directory operands are evaluated. `diff -` (standard input) is not supported: the executor case receives no stdin. The hunk boundaries come from a plain LCS and can differ from GNU's heuristic on ambiguous input.

## Cisco: `bgp default local-preference ?` announces <cr>

Measured: `bgp default ?` now offers `ipv4-unicast` and `local-preference` and `bgp default local-preference ?` names the range, but still announces `<cr>` after the keyword while the command answers `% Incomplete command.` without a value. The value place is optional because `ipv4-unicast` takes none and `AdapterKeyword` has no per-choice argument (OptionSpec has `choices`, the adapter does not). Closing it needs `choices` on `AdapterKeyword`, or a separate `bgp default local-preference` registration.

## mv: options accepted without effect

`mv` evaluates -f, -n, -u, -v, -T and -t (and several sources). Still accepted and ignored: `-i` (no prompt on stdin), `-b`/`--backup`, `-S`, `-Z`, `--strip-trailing-slashes`. `stat` is a port of coreutils 8.32 stat.c and evaluates every option. Measured with the table of the GnuOptionGuard; the tables are coreutils 8.32 from memory.

## column: options accepted without effect

`column` evaluates -t and -s only; -o, -c, -x, -J, -N, -n, -R, -H, -E, -l, -e, -d, -L and the tree options are accepted (table of util-linux 2.37 from memory; the dev container has no `column` to compare with) and ignored.

## gawk: --lint has no warning, and five modes are refused

awk is a port of gawk 5.1.0 (src/network/devices/linux/awk/gawk). `--lint` and `--lint-old` are accepted but their warnings (about ninety texts spread over awkgram.y, eval.c, interpret.h and builtin.c) are not written; -M (MPFR arithmetic), -D (the debugger), -g, -o and -p (gettext template, pretty printer, profiler) answer `is not supported by this simulator`. Replayed test suite of the archive: 361 of 445, the rest being these modes, compiled extensions other than inplace, ordchr and readfile, undecodable locales, and error recovery after a first syntax error. Not closed: each mode is a project of its own (a big-number library, a debugger, a code printer).

## Huawei VRP: `Too many parameters` has no echoed line and caret

`display acl all zorglub` answers a bare `Error: Too many parameters found at '^' position.`: `normaliserErreurVrp` decorates Incomplete, Unrecognized and Wrong parameter with the typed line and a caret, not this family, because the position of the extra word is known only to the handler. The declared ceiling `allowArgs` + `tropDeParametres` does render it fully but only supports one fixed ceiling per node.

## Huawei VRP: config commands that take any trailing word

Measured with `<cmd> zorglub` in system-view: `local-user a password cipher b`, `arp static 1.1.1.1 0000-0000-0001`, `nat static global 1.1.1.1 inside 2.2.2.2`, `bfd` and `user privilege level 3` run as if the word were not typed. Each has optional tails on a real VRP (`privilege level`, `vid`/interface, `netmask`/`vrrp`...) whose full grammar was not reachable, so a ceiling would refuse valid forms.

## file: options accepted without effect

`file` evaluates -b, -i, --mime and --mime-type (ASCII text, empty, directory, symlink, special files, shell scripts only); -L, -z, -f, -F, -0, --extension, --apple and the rest are accepted and ignored.

## hostname: what the recording could not reach

`hostname`, `domainname`, `dnsdomainname`, `ypdomainname` and `nisdomainname` are the ports of hostname 3.23 and are replayed against the real binary (`hostname-oracle`, 538 invocations in 19 scenarios). Not measured, because the kernel the binary was recorded on has no IPv6 stack: an IPv6 address on an interface in `-I` and `-A` (the walk is the one of hostname.c: link-local and link-local multicast skipped, IPv4 addresses listed before IPv6 ones; `probe-hostname-interfaces-and-kernel-names` reads it from the source), and the reordering of IPv6 destinations by `-i` on a machine that does have IPv6 (RFC 6724 rules 1 to 8 are those of `DestinationSelection`, tested there against the RFC's examples; the real order was only recorded for names whose addresses are all unreachable or all IPv4). A host name that is itself an address literal (`hostname 10.0.0.1` then `hostname -i`) goes through the name chain like any other name instead of the numeric path of getaddrinfo. `getent hosts NAME` still returns the first line per family where glibc's gethostbyname2 merges the lines under `multi on`, and `/etc/host.conf` honours `multi` only (not `order`, `trim`, `reorder`). `sethostname` is refused for a non-root user, never for a missing CAP_SYS_ADMIN held by a non-root process.

## hostnamectl: what the recording could not reach

`hostnamectl` is the port of hostnamectl.c and the daemon behind it (hostnamed.c, systemd 255) and is replayed against the real tool talking to the real systemd-hostnamed and polkitd on a private D-Bus (`hostnamectl-oracle`, 260 invocations in 14 scenarios). The sandbox of the recording has no DMI table hostnamed accepts and no PID 1 systemd, so not measured: the Hardware Vendor / Model / Firmware Version / Firmware Date / Firmware Age rows and the matching JSON keys when they come from the machine and not from `/etc/machine-info` (the machine model of the simulator, `Sysfs.ts`, has the data; the udev route hostnamed takes to read it was not reproduced), `OS Support End` / `OS Support Remaining` (`SUPPORT_END` of os-release is not read), and `--host` / `--machine` on a target that exists: `-M` always answers `Failed to connect to bus: Host is down` (the simulator has no local container) and `-H` always reports the transport as not connected, with the wording measured for an unreachable host, where the real tool would speak D-Bus over `ssh ... systemd-stdio-bridge`. The daemon exits after 30 seconds without a call and loses what it cached (the host name source): the simulator forgets it after the same delay of simulated time but never restarts a process, and `/etc/machine-info` is parsed for plain, single- and double-quoted values only (no `$'...'` form, no line continuation). The chassis of a machine that is neither virtual nor containerised is the one its identity model carries, where hostnamed reads the DMI chassis type, the ACPI profile and the device tree.

## ls: options accepted without effect

Evaluated and compared with GNU ls 9.4: the display, sort, indicator, column, width, tab, ignore/hide, quoting-literal/c/escape, human-size, inode, context-placeholder and long-column options (see probe-linux-ls-evalue-ses-options). Still accepted and ignored: `--time=birth` (no birth time is modelled; it sorts like mtime), `-Z` shows `?` instead of a real SELinux context, `LS_COLORS` extension colours are not read. Directory-order listings (`-U`, `-f`) follow the simulator's insertion order, which a real file system does not promise.

## du: options accepted without full effect

`du` evaluates every option of GNU du 9.4 except: `-x` (the file-system boundary is read from `ctx.deviceOf` only when the host supplies it), `--files0-from=-` (no stdin), the threshold suffix forms beyond K/M/G, and the readdir order of entries (the simulator lists in insertion order; the probe compares sorted lines). `--time` uses the file times of the simulator.

## grep: what is still approximated

Evaluated and compared with GNU grep 3.11: the selection, output, context, binary-file, directory, null-data, initial-tab and colour options (see probe-linux-grep-evalue-ses-options). Still approximate: a file counts as binary only when it holds a NUL byte (grep also treats invalid UTF-8 in a UTF-8 locale as binary); `-D` (devices) and `-U`/`--line-buffered` are accepted and ignored; `-P` is JavaScript's RegExp with `\K` translated; `GREP_COLORS` is not read (the defaults are used); entries of `-r` follow the simulator's insertion order, not readdir.

## sed: what is still approximate

Evaluated and compared with GNU sed 4.9 (see probe-linux-sed-evalue-ses-options): syntax errors with their `-e expression #N, char C` position and exit status, `s///w`, `w`/`W`/`r`/`R` (truncation at start, `/dev/stdout`, `/dev/stderr`, files without trailing newline), `-z`, `-l N` and `l N` wrapping, `-s`, `-i`, `--sandbox`, `#n`, the append queue flushed by `n`/`N`, `0,/re/`, `addr,~N`, bracket expressions holding the delimiter, `\t \xHH \oNNN \dNNN \cX` in patterns and replacements, empty matches after a match. Still not evaluated: the `e` command and the `s///e` flag (a sed script cannot run a command: the executor is not reachable from `cmdSed`, so both are refused as unknown), `--debug` and `--posix` (accepted, no annotation, GNU extensions stay on), `L` (4.9 answers `INTERNAL ERROR: Bad cmd L`, 4.8 formats; the simulator says `unknown command`). The `--version` banner is the 4.8 of Ubuntu 22.04, the dev container's real sed is 4.9. Matching uses JavaScript's leftmost-FIRST alternation, not POSIX leftmost-LONGEST: `s/\|o/x/` on `one` gives `xone` where sed gives `xne` (`CompiledEre.exec` has the longest rule, grep -o and awk use it; sed would need the `M` flag and group indices on it). With `-i`, `w /dev/stdout` goes to the edited file instead of the terminal. On a full disk, `-i` names the failing `couldn't write N items` from the stdio writes of the output (a line's text, then its newline, 4096-byte blocks); the text of `a`, `i`, `c`, `=` and `l` is counted as one write where GNU writes it in its own pieces (`=` through an unchecked `fprintf`), so N can differ when the block boundary falls inside such a text. A directory operand is `read error on DIR: Is a directory` (rc 4); GNU 4.9 measured `sed -n '$p' file dir` prints the last line and exits 0, the lookahead for `$` not reporting the read error, which the simulator does not reproduce. The relative order of "can't read FILE" and the output differs from a real pipe (stderr is unbuffered there).

## find: what is still approximate

Evaluated and compared with GNU find 4.9 (see probe-linux-find-evalue-ses-options): every test, action (`-exec/-execdir/-ok/-okdir` through the shell executor, `-ls`, `-fls`, `-fprint*`, `-printf` with widths and flags), `-H/-L/-P/-follow`, `-xtype`, `-fstype` (from /proc/mounts), `-files0-from`, `-O`, `,`, and the diagnostics with their exit status. Still not modelled: the debug traces of `-D exec|opt|rates|search|stat|time|tree` (the flags are accepted and print nothing; `-D help` and unknown flags answer like find); `-exec ... +` runs one command per start directory, never splitting at ARG_MAX; `-context` and `%Z` always fail as on a machine without SELinux; `-warn` prints only the "global option after the argument" warning (find has more positional warnings); `-ok` reads its answer from the command's stdin only; the `--version` banner is 4.8.0 (the dev container's real find is 4.9.0); entries of a directory come in the simulator's insertion order, not readdir order; `-newerBm` and friends are refused like a system without birth time.

## coreutils text tools: what is still approximate

head, tail, wc, cut, sort, uniq and tr are compared with GNU coreutils 9.4 (see probe-linux-coreutils-texte-evalue-ses-options). Still approximate: `sort --debug` is accepted and prints nothing extra; `sort -R` hashes with FNV and a per-run salt (no `--random-source`); the collation is the C locale; `wc -m`/`-L` count code points and a fixed width table, not wcwidth; `wc` takes column width 7 for any standard input, where real wc reads the size of a regular file redirected to it; `tr` classes are the ASCII ones; `--help` texts are those of 9.4 under an 8.32 banner; `od` does not exist (`od -c`, `od -An -tx1` fail with command not found); `tail -f` on several files in the dispatcher path (no terminal sink) prints the snapshot and exits instead of following; the error of an unreadable file comes before the output in the interleaved stream, where a pipe would show stderr first only by buffering accident.

## coreutils file tools: what is still approximate

cp, mv, ln, rm, rmdir, mkdir, chmod, cat, basename, dirname, seq, echo and printf are compared with GNU coreutils 9.4 (see probe-linux-coreutils-fichiers-evalue-ses-options). Still approximate: the behaviours that changed between releases follow the 9.4 of the recorded transcripts (the `cp -n` warning, `mv -n` answering "not replacing" with status 1), under an 8.32 banner; `cp --reflink=always` fails with "Operation not supported" because the virtual disk has no copy-on-write extents, and `--sparse` is accepted without changing anything because file content is stored as text, not as extents; `cp --copy-contents` and `-x` are accepted and have nothing to act on (no fifo or device copies, one filesystem); `--preserve=context,xattr,links` is validated but the virtual disk keeps neither security context, extended attributes nor link groups; `rm -rv` walks in the directory's own order, which is not the order of a real ext4 readdir; `rm -I` prompts only for the count, not for the recursive form; the prompts of `-i`/`-I` end the stderr stream with a newline the shell adds, where a real prompt has none.

## od: what is still approximate

od is compared with GNU coreutils 9.4 (see probe-linux-od-evalue-ses-options). Still approximate: `-w0` aborts in the real command and prints the dump with the minimum width here; in `--traditional` mode an offset operand ending in `.` (decimal) is refused as an extra operand, as the real command does, but the label form is only checked against one file; `-S` does not quote non-printing bytes inside a string; reading a directory reports "Is a directory" and prints the final address like the real command, but a read error on a file that opened is not distinguishable here.

### [ftp] ce que le serveur FTP journalise a l'acceptation d'une connexion n'est pas verifie
L'etiquette `ftpd` que le journal employait ne correspond a aucun demon ; vsftpd
et proftpd n'ont pas pu etre clones ici, donc leurs lignes de connexion (vsftpd :
`xferlog`/`vsftpd.log`, `CONNECT: Client "ip"` avec `log_ftp_protocol`) restent a
relever dans leurs sources avant d'en ecrire.

### [iptables] des correspondances que le vrai iptables accepte sont refusées ici, et les noms d'utilisateur ne sont pas résolus
Mesuré avec `iptables -A INPUT -m <module> … -j ACCEPT` (iptables 1.8.7) : `physdev` ne se retrouve pas dans `iptables -L` après la saisie (refusées ou sans ligne), alors que le vrai iptables les accepte. `hashlimit` est décidé et listé pour les débits en paquets ; les débits en octets (`100kb/s`) sont refusés en le disant, et `--hashlimit-rate-match` / `--hashlimit-rate-interval` sont acceptés sans être évalués (la règle ne correspond alors pas). Chacune demande son évaluation au noyau simulé avant d'être acceptée (règle 6), donc elles ne sont pas stockées sans effet.

### [ipset] ce qui n'est pas construit
`ipset` (7.15) couvre `hash:ip`, `hash:net`, `hash:ip,port` et `bitmap:ip` avec `create/add/del/test/list/save/restore/flush/destroy/rename/swap/version`, `timeout`, `netmask`, `comment`, `forceadd`, `maxelem`, `hashsize` et la cible/correspondance iptables `set` / `SET`. Manquent : les compteurs et `skbinfo` (refuses en le disant), les autres types (`bitmap:ip,mac`, `bitmap:port`, `hash:net,port`, `hash:ip,mark`, `list:set`…), `--return-nomatch` et `nomatch`, `--map-set`, le mode interactif et la résolution de noms d'hôte. « Size in memory » est une approximation (200 + 64 par élément) : le noyau l'obtient de ses allocations, sans formule exploitable depuis les sources. `-m physdev` reste refusé : pas de pont filtrant dans le simulateur.

### [rman] ARCHIVELOG : ecarts mesures contre RMAN 23.26 (conteneur `ora` passe en ARCHIVELOG) qui restent
Faits et mesures : `LIST ARCHIVELOG ALL|FROM SEQUENCE|UNTIL SEQUENCE|SEQUENCE [BACKED UP n TIMES TO DISK]`, `BACKUP ARCHIVELOG ALL|FROM/UNTIL SEQUENCE|SEQUENCE|FROM SCN` (`current log archived`, `input archived log ... RECID`, jeu de journaux sans colonnes Type/LV avec `List of Archived Logs in backup set`, les trois refus sans journal, `DELETE INPUT`), `LIST BACKUP OF ARCHIVELOG <plage>`, la section `List of Archived Log Backups` du BY FILE, `DELETE NOPROMPT ARCHIVELOG <plage>`, `CROSSCHECK ARCHIVELOG ALL` sans journal (sondes `probe-rman-list-archivelog-measured-on-rman-23` et `probe-rman-backup-archivelog-measured-on-rman-23`). Restent : (1) [fait dans le shell interactif : `DELETE` liste `List of Backup Pieces` avec ou sans NOPROMPT, sans NOPROMPT demande `Do you really want to delete the above objects (enter YES or NO)? ` et lit la ligne suivante (yes, y, no, n exacts, autre chose : `"x" is an invalid response - please re-enter.`, ligne vide : redemande en silence, NO ne supprime rien), `Deleted n EXPIRED objects` pour DELETE EXPIRED BACKUP ; sonde `probe-rman-delete-confirmation-measured-on-rman-23`. Fait ensuite (sonde `probe-rman-delete-copy-and-expired-archivelog-measured-on-rman-23`) : `DELETE EXPIRED ARCHIVELOG` liste et demande, `DELETE [NOPROMPT] COPY [TAG | OF DATAFILE | OF TABLESPACE]` (messages `specification does not match any ... copy`, table `List of Datafile Copies`, journaux archives pour la forme nue), et un DELETE sans NOPROMPT dans un bloc RUN liste a l'accolade fermante, lit la ligne d'entree SUIVANTE puis continue le bloc (mesure sur RUN seulement : un script stocke passe par le meme code ici, non mesure). Fait aussi (meme sonde) : `DELETE [EXPIRED] COPY`, `DELETE COPY OF ARCHIVELOG <plage>`, `OF DATAFILE n TAG 't'`, `LIST COPY` trie par fichier puis du plus recent au plus ancien, statut `X` lu dans le catalogue. Fait aussi (sondes `probe-rman-delete-copy-and-expired-archivelog-measured-on-rman-23` et `probe-rman-report-obsolete-archived-logs-measured-on-rman-23`) : `BACKUP AS COPY CURRENT CONTROLFILE`, `LIST/DELETE/CROSSCHECK COPY` des fichiers de controle, LIST BACKUP ne liste plus aucune copie, REPORT/DELETE OBSOLETE jugent les journaux archives (jeux ET fichiers, regle : un journal est inutile quand sa SCN suivante ne depasse pas la SCN de point de controle de la plus ancienne sauvegarde de donnees conservee, table unique triee par heure de fin, `deleted archived log` dans l'ordre de la table). Reste : DELETE dans un script stocke (non mesurable ici : un script stocke exige un catalogue de recuperation, `RMAN-06002` sans lui), la conservation des journaux par une `ARCHIVELOG DELETION POLICY` et un retour a l'etat NOARCHIVELOG du conteneur pour verifier `DELETE COPY TAG` sans journal archive ; en entree non interactive le vrai repond `"cmd;" is an invalid response - please re-enter` puis `Error occurred getting response - assuming NO response`] ; (2) [fait : un canal automatique est ouvert par le premier CROSSCHECK/DELETE qui en a besoin, CROSSCHECK BACKUP et DELETE EXPIRED BACKUP le reutilisent sans rien afficher, CROSSCHECK ARCHIVELOG/COPY et DELETE ARCHIVELOG impriment `released channel` puis en ouvrent un autre ; mesure sur les 81 paires de 9 commandes ; BACKUP, RESTORE VALIDATE, VALIDATE BACKUPSET laissent leur canal ouvert et en affichent `using channel` ensuite, CHANGE ARCHIVELOG ALL CROSSCHECK est un CROSSCHECK ARCHIVELOG ; DELETE OBSOLETE/BACKUPSET/BACKUP TAG et CHANGE BACKUPSET ... AVAILABLE reutilisent un canal ouvert ; le canal de `DELETE BACKUPSET` en erreur est ouvert avant la pile, comme le vrai (re-mesure 23.26.4)] ; (3) [fait : `BACKUP ARCHIVELOG ALL NOT BACKED UP n TIMES` ne garde que les journaux que moins de n jeux contiennent, apres avoir archive le journal courant] ; (4) [fait : `DELETE EXPIRED ARCHIVELOG` et `REPORT OBSOLETE` avec des jeux et des fichiers de journaux] ; (5) [fait : `LIST COPY OF ARCHIVELOG <plage>` repond comme `LIST ARCHIVELOG`, et un `LIST COPY` nu la place apres les copies de fichiers de donnees].
Mesure sur RMAN 23.26.4 et NON fait : la queue d'une commande BACKUP est validee pour DATABASE/TABLESPACE/DATAFILE (sonde `probe-rman-backup-tail-measured-on-rman-23` : mot errant apres une chaine, un nombre ou la liste d'objets, `tag;`, RMAN-06813, RMAN-06033, plus aucune ligne vide avant la pile) ; restent les autres formes (`BACKUP ARCHIVELOG`, `INCREMENTAL`, `AS COPY`, `SPFILE`, `CURRENT CONTROLFILE`) dont la liste « expecting one of » depend de la position et n'est pas mesuree, `BACKUP COPIES n` et `DEVICE TYPE DISK` en tete (refuses par le vrai, `found "validate"` quand on les suit d'une commande) ; `FILESPERSET 0` est accepte par le vrai.
Mesure sur RMAN 23.26.4 et NON fait (voir `probe-rman-change-backup-measured-on-rman-23` pour ce qui l'est ; `CHANGE BACKUPPIECE|ARCHIVELOG|CONTROLFILECOPY '<absent>' UNCATALOG` est fait, sonde `probe-rman-catalog-measured-on-rman-23`, reste le cas ou le nom EST au catalogue : refuse comme commande inconnue) : `CHANGE ARCHIVELOG ... DELETE|UNCATALOG` (`CHANGE COPY OF DATAFILE|TABLESPACE` et `CHANGE DATAFILECOPY ALL|TAG` ... DELETE|UNCATALOG sont faits, sonde `probe-rman-change-copy-delete-uncatalog-measured-on-rman-23` ; reste `CHANGE COPY OF CONTROLFILE` et NOPROMPT) (`... UNAVAILABLE|AVAILABLE` est fait, sonde `probe-rman-change-archivelog-copy-measured-on-rman-23`), `CHANGE BACKUP ... RESTORE POINT` (RMAN-00600 interne cote reel), (`BACKUP ... KEEP UNTIL TIME` est fait : jeux de donnees, de journaux archives, du SPFILE et du fichier de controle sous une banniere, `Keep: BACKUP_LOGS|NOLOGS`, sonde `probe-rman-backup-keep-until-measured-on-rman-23` ; non mesure : un fichier en lecture seule sans journal requis, `KEEP` sur `BACKUP SPFILE`/`CONTROLFILE`/`ARCHIVELOG` seuls) `KEEP ... NOLOGS` sur base ouverte (RMAN-06533), la forme `Keep: BACKUP_LOGS Until:` d'un `KEEP FOREVER` (impossible sans catalogue).

### [rman] scripts stockes : ecarts mesures contre RMAN 23.26 qui restent
UNIFIED_AUDIT_TRAIL : mesure sur RMAN 23.26 (conteneur `ora`, sonde `probe-oracle-rman-unified-audit`) et FAIT : une ligne RMAN_AUDIT par operation et objet distincts d'une session, ACTION_NAME `RMAN ACTION`, politique `ORA$MANDATORY`, RETURN_CODE 0, SQL_TEXT de `createRmanStatusRow`, operations `Backup`, `Backup Validate`, `Restore [Validate|Preview]`, `Recover`, `Change [Un]Available`, `Crosscheck`, `Delete [Obsolete]`, `List`, `Report [Obsolete|Schema]`, `validate`, `BACKUP COPYROLLFORW`, `Duplicate Db`, `resync`, types d'objet `DB Full`, `DF Incr`, `SP File`, `Rcv Area`, `None`, peripherique `Disk`/`None`. RESTE non mesure : CHANGE ... KEEP/NOKEEP/DELETE/UNCATALOG (aucune ligne chez le vrai pour KEEP, cause inconnue), le peripherique d'un canal SBT, les colonnes CLIENT_PROGRAM_NAME et AUTHENTICATION_TYPE de la ligne, et le RMAN_SESSION_RECID (compteur du fichier de controle chez le vrai, local ici).
Reference de mesure : un vrai RMAN dans le conteneur `gvenzl/oracle-free:full` (Docker Hub ; `docker.io` repond, `container-registry.oracle.com` est
bloque ; `dockerd` se lance a la main dans la session), version **23.26.4**, alors que le simulateur affiche 19.0.0.0.0 : tout ce qui suit est mesure sur
23.26 et verifie contre la documentation 19c quand elle existe. Fait : RMAN-06002 sans catalogue, RMAN-03009/20401, RMAN-06004/20400/06083/06710,
`deleted script: nom`, `replaced script` meme pour un nom neuf, corps imprime tel que tape (une ligne ou plusieurs), tableau de `LIST SCRIPT NAMES`
avec `COMMENT`. Restent : (1) fait : `EXECUTE SCRIPT` hors d'un bloc RUN est refuse en RMAN-01009 avec la liste « expecting one of » mesuree sur 23.26 (celle de la 19c n'est pas atteignable) ; (2) fait : PRINT, EXIT, QUIT, CONNECT, REGISTER, UNREGISTER, IMPORT, SPOOL, LIST, RUN, DROP CATALOG et CREATE CATALOG dans un corps de script sont refuses en RMAN-01009 (ligne et colonne du mot, `}` ensuite refuse a part) ; reste : les lignes vides ne sont pas comptees dans le numero de ligne de RMAN-01007 ; (3) fait : les scripts GLOBAUX (CREATE, REPLACE, DELETE, PRINT, EXECUTE GLOBAL SCRIPT,
`LIST GLOBAL|ALL SCRIPT NAMES`, sonde `probe-rman-scripts-globaux-mesures-sur-rman-23`) ; (4) fait : la pile d'une commande qui echoue dans un script stocke s'ouvre sur `RMAN-03015: error occurred in stored script nom` avant `RMAN-03002` ; (5) fait : l'heure d'une pile RMAN-03002 est `MM/DD/YYYY HH:MI:SS`, les lignes Starting/Finished et les listes `DD-MON-YY`, la banniere `Mon Nov 30 12:12:26 2026`, LIST BACKUP a un en-tete par jeu, REPORT OBSOLETE deux lignes par jeu, LIST COPY vide trois messages ; faits aussi : `input datafile file number=... name=...`, `comment=NONE`, `starting/finished piece`, la ligne `using target database control file instead of recovery catalog` (une fois par session, au premier SHOW, CONFIGURE, LIST, REPORT ou travail) ; fait aussi : SHOW <parametre> imprime son en-tete, `# default` et `RMAN configuration has no stored or default parameters`, LIST INCARNATION lit les incarnations reelles (`DD-MON-YY`, filet `---` du STATUS), REPORT UNRECOVERABLE n'ajoute aucune ligne ; fait aussi : `using channel ORA_DISK_1` sur les commandes suivantes d'une session ; fait aussi : le format de `BACKUP AS COPY` (`starting datafile copy`, `output file name=... RECID STAMP`, `datafile copy complete`) ; reste la section `List of SPFILE Backups`, les `Container ID`/PDB et l'autobackup du fichier de controle (ON par defaut en 23.26) ; (6) fait : les refus d'etat d'instance sont ceux du vrai RMAN 23.26 (sonde `probe-rman-refusals-measured-on-rman-23`) ; `RESTORE SPFILE|CONTROLFILE [TO] [FROM AUTOBACKUP|'piece']` est mesure et fait (sonde `probe-rman-restore-spfile-controlfile-measured-on-rman-23` : RMAN-06564/06563/06496, le fichier est ecrit, l'autobackup porte le texte du SPFILE ; `FROM 'piece'` n'est pas mesure) ; la pile `ORA-19870`/`ORA-19573`/`ORA-19890`/`ORA-45909` de `RESTORE` sur une base ouverte est faite (sonde `probe-rman-restore-output-measured-on-rman-23`, avec `skipping datafile`, un bloc par jeu et plus aucune ligne vide avant `Starting backup|restore`) ; (7) `LIST FAILURE` n'existe plus en 23.26
(`RMAN-01009 ... found "failure"`) : a mesurer sur 19c, indisponible ici. Les commentaires `--` ne sont pas reconnus par RMAN, seul `#` l'est : une ligne qui commence par `--` s'arrete en RMAN-01006 et RMAN-02001 (`unrecognized punctuation symbol "-"`), apres une commande la commande s'execute puis la pile suit (sonde `probe-rman-parse-errors-measured-on-rman-23`).
`rman target / cmdfile=f log=l [append]` et `@f` s'executent (lot, journal dans le VFS, code de sortie 1 sur
une erreur RMAN-/ORA-) ; `SPOOL LOG TO f [APPEND]` / `SPOOL LOG OFF` copient dans le fichier ce que la session imprime
(sondes `probe-rman-cmdfile-et-log`, `probe-rman-spool-log`) ; `LIST BACKUP OF TABLESPACE t` filtre sur les fichiers du
tablespace (`getDatafiles`) ; `HOST 'cmd'` execute la commande sur la machine et ecrit `host command complete` (sonde `probe-rman-host`) ; `HOST` sans commande ouvre un shell sur la machine
et `exit` ramene au `RMAN>` de la meme session (sonde `probe-rman-host-sans-commande`). A VERIFIER : `host command complete` au retour du shell interactif vient de la forme `HOST 'commande'`, pas d'une
source ; `CONFIGURE|SHOW SNAPSHOT CONTROLFILE NAME` (defaut `$ORACLE_HOME/dbs/snapcf_<SID>.f`, `# default`, `CLEAR`) : la
sauvegarde du fichier de controle cree le snapshot a ce chemin (sonde `probe-rman-snapshot-controlfile` ; la creation par
`RESYNC CATALOG` n'est pas faite, le catalogue de recuperation etant un autre sous-systeme) ; `LIST BACKUP BY FILE` regroupe par fichier : « List of Datafile Backups » puis « List of Control File Backups »
(sonde `probe-rman-list-backup-by-file`). MESURE sur RMAN 23.26 (conteneur `ora`, sondes `probe-rman-switch-delete-crosscheck-measured-on-rman-23` et `probe-rman-list-copy-tag-change-measured-on-rman-23` : `LIST COPY [OF ...]` au format reel, `LIST BACKUP TAG`, `LIST BACKUPSET`, `CHANGE BACKUPSET` et ses piles, les messages « specification does not match » collés a la ligne d'avis ; RESTE non mesure : la ligne `Container ID: n, PDB Name:` d'une copie de base conteneur, `LIST EXPIRED COPY`, `CHANGE ... DELETE` reussi) : les titres, l'ordre, les noms de colonnes et les traits (`TY` un seul tiret, `Tag` trois) sont ceux de la vraie sortie, avec les sections Datafile, Control File puis SPFILE (`Modification Time BS Key  S #Pieces #Copies Compressed Tag`) ; la section SPFILE et les lignes `SPFILE Included` sont faites (type de jeu SPFILE, sonde `probe-rman-spfile-backup-measured-on-rman-23`) ; le SPFILE que porte une sauvegarde automatique du fichier de controle est fait (lignes `SPFILE Included` du LIST BACKUP et section « List of SPFILE Backups » du BY FILE, mesures sur 23.26, sonde `probe-rman-autobackup-spfile-measured-on-rman-23`) ; RESTE : « List of Archived Log Backups » (le catalogue ne garde ni thread ni sequence par jeu ; non mesuree, la base du conteneur est en NOARCHIVELOG). `SWITCH DATABASE|TABLESPACE t|DATAFILE n TO COPY` renomme le fichier dans la base (`ALTER DATABASE RENAME FILE`), retire
la copie du catalogue et ecrit `datafile N switched to datafile copy "p"` (sonde `probe-rman-switch-to-copy`). A VERIFIER :
ce texte et `RMAN-06571: datafile N does not have recoverable copy` viennent de la memoire, pas de la documentation (le refus sur base ouverte est mesure sur 23.26 : RMAN-06572 pour le premier fichier concerne, un fichier ou un tablespace inconnu s'arrete en RMAN-20201/06010 ou 20202/06019 ; `SWITCH ... TO COPY` sur un fichier hors ligne avec copie n'a pas ete mesure) ; MESURE sur 23.26 aussi (sonde `probe-rman-configure-clear-and-report-measured-on-rman-23`) : `CONFIGURE x CLEAR` pour tous les parametres, les blocs `old/new RMAN configuration parameters:`, les refus RMAN-06192/06532/06621/06475/06411, `SQL 'x'` sans « Statement processed » (`LIST OBSOLETE` n'existe pas dans RMAN (c'est `REPORT OBSOLETE`) : refuse en RMAN-01009 colonne 6 (sonde `probe-rman-list-obsolete-report-obsolete-measured-on-rman-23`), non mesure : `REPORT OBSOLETE` sans politique quand rien n'est obsolete ; RESTE non reproduit : les lignes SBT_TAPE que SHOW ALL ajoute des qu'un second type d'unite est configure (voir `[rman] one value per parameter where RMAN keeps one per device type`), RMAN-08591 pour ARCHIVELOG DELETION POLICY APPLIED ON ALL STANDBY ; fait depuis : `BACKED UP n TIMES TO DISK|'SBT_TAPE'` ecrit en entier, sonde `probe-rman-configuration-records-measured-on-rman-19c`) ; `SWITCH DATAFILE ALL` (avec
`SET NEWNAME`) ne sont pas faits. `SET DBID n` borne la recherche d'autosauvegarde de `RESTORE CONTROLFILE|SPFILE FROM
AUTOBACKUP` a ce DBID (sonde `probe-rman-set-dbid` ; sur une cible montee ou ouverte RMAN repond RMAN-06188, mesure sur 23.26).
Refuses en RMAN-01009 faute de source : `docs.oracle.com` n'est pas dans les domaines autorises de la session (WebFetch :
`getaddrinfo ENOTFOUND docs.oracle.com`), et le §8 de CLAUDE.md interdit d'inventer le texte d'un outil proprietaire.
Ce qu'il manque, commande par commande : `UPGRADE CATALOG` et `TRANSPORT TABLESPACE`
(sorties longues, plusieurs etapes) ; Non sources non plus : le texte d'un fichier de commandes introuvable (`cmdfile=f: No such file or
directory` ici), l'erreur d'un fichier de `SPOOL LOG` non inscriptible (le message du systeme de fichiers), `msglog=`,
`debug`, `trace=` et `using`. A rouvrir quand `docs.oracle.com` est autorise : l'environnement cloud personnel `ubuntu-sandbox` (docs.oracle.com dans les hotes autorises, depot mkokutoyori/ubuntu-sandbox) a ete cree pour cela, mais une session deja demarree ne peut pas y migrer ; il faut ouvrir une NOUVELLE session dessus (le proxy refusait toujours l'hote, HTTP 403, sur la session qui l'a cree).

### [rman] taille des sauvegardes : ce que le compte des blocs occupes ne couvre pas encore
Un jeu de sauvegarde de fichiers de donnees sur disque ne pese plus que les octets occupes de chaque fichier (`DatafileSpace`, la source unique de `DBA_FREE_SPACE`), et un jeu compresse le contenu de ses morceaux avec zlib au niveau de son algorithme (sonde `probe-rman-backup-set-holds-only-occupied-blocks`). Restent, mesures en ecrivant le chapitre 10 du livre RMAN : (1) les copies image partagent le compteur des cles des jeux : la premiere copie de la base du livre s'affiche `Key 57` dans `LIST COPY` et `RECID=57` dans la sortie de `BACKUP AS COPY`, la ou le vrai numerote `V$DATAFILE_COPY` a part, a partir de 1 ; (2) `BACKUP SECTION SIZE 150M DATAFILE ...` (la clause avant la specification, exemple 2-31 de la reference 19c) est refuse en RMAN-01009, seule la forme `BACKUP DATAFILE ... SECTION SIZE` passe ; (3) les jeux de journaux archives ignorent la compression (`AS COMPRESSED BACKUPSET` et `BACKUP TYPE TO COMPRESSED BACKUPSET` n'y changent rien, pas de `starting compressed archived log backup set`), et `BACKUP COPY OF` (`_writeCopyBackupSet`) ecrit la taille entiere du fichier, sans compression ; (4) la compression des blocs inutilises et celle des blocs nuls donnent la meme reponse : le stockage ne garde pas la trace des blocs liberes par un segment supprime, si bien qu'un point de restauration garanti, qui doit revenir a la compression des blocs nuls, ne change rien.

### [rman] sauvegardes incrementales : ce que le registre des blocs modifies ne couvre pas encore
Une incrementale de niveau 1 ne contient plus que les blocs modifies depuis son parent (le dernier niveau 0 ou 1, le dernier niveau 0 si elle est cumulative), lus dans `BlockChangeLedger` ou chaque ligne inseree, modifiee ou supprimee date son bloc du SCN courant (sonde `probe-rman-incremental-holds-the-blocks-changed-since-its-parent`). Restent, mesures en ecrivant le chapitre 11 du livre RMAN : (1) une cible distante (`rman target sys/...@hote`, la session Oracle Net de `LinuxRmanContext`) ne sait pas demander les blocs modifies : son niveau 1 retombe sur les octets occupes, comme un niveau 0, et le suivi des blocs modifies de la base distante n'est ni bascule ni consulte (`switchChangeTrackingBitmap`, `changeTrackingCovers` ne servent que la cible locale) ; il faudrait une requete au dictionnaire qui porte le registre et les bitmaps ; (2) seuls les blocs des tables comptent : un index modifie par la meme ligne, l'annulation (UNDOTBS1) et le dictionnaire (SYSTEM, SYSAUX) que la vraie base touche en tache de fond ne changent rien, si bien qu'un niveau 1 de SYSTEM ne pese que son bloc d'en-tete ; (3) le registre n'est ni exporte avec la topologie ni remis a zero par un `RESTORE` : apres une importation, un niveau 1 ne voit aucun bloc modifie ; (4) `RESTORE` ne choisit jamais un jeu de niveau 1 et `RECOVER` n'applique aucune incrementale avant le journal (`starting incremental datafile backup set restore`), il rejoue tout le journal depuis le niveau 0 ; (5) trois modeles du nombre de lignes par bloc cohabitent : `RowId.ts` (100 lignes par bloc pour le ROWID), `BlockModel.ROWS_PER_BLOCK` (8, lu par `blocksOfRows`) et `rowsPerBlock(longueur moyenne)` (lu par le registre et l'estimation de l'espace occupe) ; un `ROWID` et le bloc que le registre date ne designent donc pas le meme bloc ; (6) un niveau 1 dont une partie des fichiers n'a pas de niveau 0 ecrit un jeu de niveau 0 pour ceux-la et un jeu de niveau 1 pour les autres (sonde `probe-rman-level-1-gives-a-level-0-only-to-the-files-without-a-parent`), le jeu de niveau 0 d'abord : cet ordre n'est pas source ; et la recherche du parent ne regarde que les jeux de niveau 0, pas une copie image de niveau 0 (`no parent backup or copy` dit pourtant qu'une copie compte) ; (7) `SECTION SIZE` sur une incrementale (`_doBackupSections`) ecrit un jeu `FULL` de niveau 0 quel que soit le niveau demande : le niveau est accepte et ignore.

### [oracle] suivi des blocs modifies et `ALTER SYSTEM ARCHIVE LOG` : ce qui reste
Le suivi des blocs modifies est reel (`ALTER DATABASE ENABLE|DISABLE BLOCK CHANGE TRACKING [USING FILE ... [REUSE]]`, fichier de 10 Mo ecrit par l'adaptateur, `V$BLOCK_CHANGE_TRACKING`, processus CTWR, huit bitmaps, `USED_CHANGE_TRACKING` et `BLOCKS_READ` dans `V$BACKUP_DATAFILE`, remise a zero par un `RESTORE`, fichier garde par l'export : sonde `probe-oracle-block-change-tracking-lets-a-level-1-read-only-changed-blocks`). Restent, mesures en ecrivant le chapitre 11 du livre RMAN : (1) la taille du fichier est calculee a l'activation et ne suit pas la base (un fichier de donnees ajoute ensuite ne l'agrandit pas, alors qu'Oracle l'agrandit par tranches de 10 Mo) ; (2) un niveau 0 dit toujours `USED_CHANGE_TRACKING NO` : la page 19c dit seulement qu'il lit tout le fichier, sans dire ce que la vue en montre ; (3) la pile sous `ORA-19751` (`ORA-19750` puis `ORA-27038` ou `ORA-27040` et la ligne Linux) est deduite des autres erreurs de creation de fichier, pas capturee ; (4) `ALTER SYSTEM ARCHIVE LOG CURRENT|NEXT|ALL` archive pour de bon (sonde `probe-oracle-alter-system-archive-log-current-archives-the-current-log`), mais `START` et `STOP` repondent encore `Statement processed.` sans rien faire, et les formes qui nomment le journal (`SEQUENCE n`, `GROUP n`, `LOGFILE '...'`, `CHANGE n`, `CURRENT NOSWITCH`, `TO 'lieu'`, `THREAD n`) sont refusees par l'analyseur en `ORA-00900: invalid SQL statement: Unexpected token: ...`, un texte qui n'est pas celui d'Oracle ; (5) apres un `RESTORE`, `RECOVER` exige au moins un journal archive (`RMAN-06054`) meme quand tout le journal a rejouer est encore dans le groupe en ligne courant, la ou Oracle lit le journal en ligne.

### [traceroute] `tracert -R` lu et ignore, et le code d'echec du routeur qui reste un nom

`traceroute -6` et `traceroute6` existent sur un hote Linux (sondes UDP, `-I` ICMPv6, `-T` TCP, `-P`/`-M raw` avec le Parameter Problem de la cible imprime
`!<4-1>`, `-l`, `-s`, `-i`, `-r`, annotations lues dans traceroute.c 2.1.0 ; sonde `probe-traceroute-ipv6`). `tracepath -6` (sonde `probe-tracepath-ipv6`),
`mtr -6` (sonde `probe-mtr-ipv6`) et `tracert -6` de Windows (sonde `probe-tracert-ipv6`, mais `-R` reste lu et ignore) sont faits. La boucle de sauts est
unique (`host/traceHops.collectTraceHops`, appelee par `EndHost` et par `Router.executeTraceroute` / `executeTraceroute6`). Ferme : l'attente d'un `host.icmp.unreachable` qui cite la sonde est unique (`host/traceHops.awaitQuotedIcmpError`, appelee par `EndHost` et par `Router.udpTraceProbe`). L'attente d'un echo-reply / echo-failed par sonde l'est aussi (`host/echoWait.armEchoWait`, appelee par `EndHost` et par `Router._sendPing` / le ping IPv6 du routeur ; les deux sondes de `executeTraceroute` filtrent l'echec sans `toIp` et gardent leur copie). Reste ouvert : le routeur met `code` (nom) la ou l'hote met `icmpCode` (numero), et
`iosUnreachableMark` lit le nom. Les unifier demande de porter le rendu IOS sur le numero. Le pointeur d'un Parameter Problem vaut toujours 6 (le champ Next
Header de l'en-tete fixe), le simulateur ne portant pas d'en-tetes d'extension autres que le fragment. La taille de paquet `packetlen` est imprimee dans
l'entete et ne dimensionne pas les sondes (IPv4 comme IPv6).

### [radvd] RDNSS et DNSSL sont appliques a `/etc/resolv.conf` sans demon utilisateur

L'hote lit les options RDNSS (RFC 8106 §5.1) et DNSSL (§5.2) d'une annonce et les ecrit dans `/etc/resolv.conf` pour la duree de vie de l'option (0 retire, 0xffffffff n'expire pas), un serveur de portee liaison portant sa zone (`fe80::1%eth0`) : sonde `probe-ipv6-hote-dns-annonce`. Le noyau ne fait que remettre ces options a l'espace utilisateur ; sur Ubuntu c'est systemd-networkd ou NetworkManager qui les consomme, et le simulateur n'a pas ce demon : l'application est faite par la machine elle-meme, sans bouton `UseDNS` ni `IPv6AcceptRA` propre a un fichier `.network`. `ResolvedService` (liens, `resolvectl status`) ne voit pas ces serveurs : seul le fichier les porte, comme pour les baux DHCP. Le bail DHCPv4, DHCPv6 et RA partagent la fusion de `ResolvConfEdit` (le bail DHCPv4 retire seulement ce qu'il a pose, sonde `probe-dhcp-resolv-conf-fusion`) ; networkd (`LinuxNetworkConfigManager.writeResolvConf`) reprend aussi seulement ce qu'il avait pose (sonde `probe-networkd-resolv-conf-fusion`) ; il n'y a plus d'ecrivain qui possede le fichier, mais NetworkManager et `resolvconf`/`systemd-resolved` en mode stub ne sont pas modelises comme ecrivains.

## Chargement de l'application

### [chargement] ouvrir le premier terminal charge toutes les plateformes
Le premier ecran ne demande plus aucun module du simulateur (entree de
production : 713 Ko, 222 Ko compresses, contre un bloc unique de 16,3 Mo)
et une plateforme d'equipement arrive au survol, au focus, au glisser ou au
clic de sa ligne de palette. Mais `TerminalManager` et les sessions
(`sessionFactory.ts`, `CiscoTerminalSession.ts`, `HuaweiTerminalSession.ts`,
`WindowsTerminalSession.ts`, `AsaTerminalSession.ts`,
`FortiTerminalSession.ts`) importent les classes d'equipement par le
barillet `@/network`, qui enregistre les sept plateformes.
**Mesure** (build de production, Chromium, `prodsmoke` : un Linux PC pose,
puis double-clic) : poser le Linux PC demande 20 modules ; ouvrir son
terminal en demande 17 de plus, dont `TerminalManager` et `TerminalModal`
mais aussi `ciscoPlatform`, `windowsPlatform`, `huaweiPlatform`,
`genericPlatform`, `asaPlatform`, `fortigatePlatform`, `Switch` et
`Firewall` — environ 0,3 s de plus en local, davantage sur un lien lent.
**Ce qui manque** : que les sessions importent `Equipment` et les types
d'equipement en `import type`, et que la fabrique de session choisisse sa
classe de session par type d'equipement apres `loadDevicePlatform(type)`,
de sorte qu'un terminal Linux ne tire que la plateforme Linux. Non fait
ici : `sessionFactory` et chaque session ont des appelants dans
`src/terminal/` et 276 fichiers de tests les importent ; c'est un
changement propre, a mesurer a part.

## coreutils batch 3: what is still approximate

tac, nl, fold, paste, comm, expand, unexpand, rev, readlink, realpath, truncate, mkfifo and split are compared with GNU coreutils 9.4 (see probe-linux-coreutils-lot3-evalue-ses-options). Still approximate: `tac -r` finds separators with an ERE scan from the left, where the real command scans backwards, so a regular expression that matches runs (`[0-9]+`) cuts at different places; `fold` counts a multibyte character as one column where the real command, in the recorded environment, counted its bytes; `split --filter` with more than one piece runs the first command only (the filter's `$FILE` is not re-read by the second shell invocation); `rev` and `split` carry util-linux 2.37 and coreutils 8.32 banners where the transcripts are 2.39 and 9.4; `unexpand` does not re-emit original tab characters when a run is only partly converted past the last tab stop.

## coreutils batch 4: what is still approximate

base64, cksum, cmp and fmt are compared with GNU coreutils 9.4 / diffutils 3.10 (see probe-linux-coreutils-lot4-evalue-ses-options); fmt is a port of fmt.c from coreutils 9.4 (paragraphs over 1000 words or 5000 characters are formatted as a whole, where the real command flushes them in pieces, so very long paragraphs can break at different places). `pr` and `column` are NOT closed: `pr` still answers from the old registry implementation (16 of 16 measured cases differ: headers carry the file's modification date, `-m`, `-a`, `-F`, `-J`, `-o`, `-d`, column balancing), and the real `column` (util-linux) is not installed in the reference container, so there is nothing to measure it against. `cksum -c` reads tagged lines for every digest and untagged lines only with `-a`; `--debug`, `--warn` and the `--strict` exit rule on malformed lines are accepted without effect beyond the exit status.

## coreutils batch 5: what is still approximate

tee, touch, date, chown and chgrp are compared with GNU coreutils 9.4 (see probe-linux-coreutils-lot5-evalue-ses-options). Still approximate: `date` prints `%c`, `%x` and `%X` in the C locale whatever the machine's locale says (an en_US.UTF-8 machine would print `Thu 02 Jan 2020 03:00:00 PM UTC`), `%N` takes no width, and `date -s` as non-root answers the permission error and still prints the date; `chown`/`chgrp` know only the users and groups of the simulated `/etc/passwd` (the reference container has `games`, `disk`, `tty`), `-h` works on the link itself but `chown -R` does not follow `-H`/`-L` through links to directories created after the walk started, and the privilege model (root, or the owner changing to a group they belong to) stops short of CAP_CHOWN; `tee -i`/`-p` are accepted and have no signal to act on; `stat` was left as it was (its measured differences are the root-versus-user owner, device and inode numbers of the two machines).

## coreutils batch 6: what is still approximate

diff and xargs are compared with GNU diffutils 3.10 and findutils 4.9.0 (see probe-linux-coreutils-lot6-evalue-ses-options). Still approximate: `diff -y` clips a long line to the column width by character count, where diff clips by display cells and keeps its own gutter rules for lines without a final newline; `diff -l` approximates the `pr` page header (the real one stamps the file mtime); `diff -e` of a line that is a lone `.` is not escaped; the hunks are computed by a longest-common-subsequence, so on inputs with several equally short scripts the hunks can group differently from diff's Myers heuristic. xargs runs `-P` jobs one after another, refuses `-p`, `--show-limits` and `--process-slot-var` (no tty prompt, no per-child environment through the dispatch port) and accepts `-o` without reopening a terminal; the `-s` upper bound is a fixed 2086192 where the real value depends on the size of the environment.

## coreutils batch 7: pr — what is still approximate

pr is compared with GNU coreutils 9.4 (see probe-linux-coreutils-lot7-pr). Still approximate: a form feed inside the input is printed as is, where pr starts a new page; a line of control characters is measured as zero columns, which is what pr does for `-c`/`-v` off, but the width of a multi-byte character is counted as one column; `-b` is accepted and ignored as in the real tool; the tab expansion of a `\b` is not modelled; the header date of a file read through a symlink uses the target's mtime.

## coreutils batch 8: checksums — what is still approximate

md5sum, sha1sum, sha224sum, sha256sum, sha384sum, sha512sum, b2sum, sum and cksum share one engine (see probe-linux-coreutils-lot8-checksums). Still approximate: `md5sum --check` of a line escaped with a leading backslash only un-escapes `\\` and `\n`; the BSD `-b`/`-t` marker of a line read back from a file is accepted but not used to pick the read mode (the simulator has no text/binary distinction); `sum` of a file larger than the simulated read buffer is computed on the whole content at once.

## coreutils batch 9: new commands — what is still approximate

link, unlink, pathchk, hostid, factor, tsort, base32 and basenc are compared with GNU coreutils 9.4 (see probe-linux-coreutils-lot9-nouvelles-commandes). Still approximate: `factor` uses Pollard's rho, so a 128-bit semiprime with two large factors (2^128+1) takes far longer than the real tool; `hostid` derives its value from the host's /etc/hosts entry rather than from /etc/hostid; `basenc --z85` encodes only whole 4-byte groups, as the real tool does, but its decoder does not report the offending character; the default-mode `pathchk` does not consult the file system limits of a mounted file system, it assumes 255/4096.
Still missing from the simulator although coreutils ships them: pinky, chcon and runcon.

## strings

strings is measured against the real binutils 2.42 (see probe-linux-coreutils-lot10-strings); the binutils source was not reachable, so it is not a port. Not modelled: object-file section selection (`-d` is accepted and scans the whole file, as `-a` does on a non-ELF input), the `-T` target names (accepted and ignored) and `@file` argument files.

## shuf

shuf follows shuf.c 9.4 (fetched from the v9.4 tag) for its options and diagnostics. Not byte-exact: the order produced by `--random-source=FILE`, because gnulib's randperm.c/randint.c (which decide how the bytes of the file are consumed) were unreachable from this environment; the simulator draws uniformly from the bytes of the file with its own rejection rule, reports `end of file` when they run out, and is otherwise random. `shuf -r` without `-n` would never end on a real host; the simulator stops after 10000 lines. Reservoir sampling for large inputs is not modelled (the whole input is read, which gives the same distribution).

## csplit

csplit is a port of csplit.c 9.4 for inputs held in one buffer (the whole simulated file); the multi-buffer paths (inputs above the real read size, where `find_line` can no longer reach consumed buffers) are not modelled. The printf suffix of `-b` goes through the bash printf formatter, so the `'` flag is validated but not rendered.

## numfmt

numfmt follows numfmt.c 9.4 but computes in IEEE doubles where the real tool uses long double: integers up to 33 digits pass through as text when no scaling applies, but scaled results of values above 2^53 can differ in the last digit. The simulated `printf` does not read `\000` followed by digits as a NUL plus text (`printf '1\0002'`), which blocks a `-z` probe; `--grouping` has no effect, as in a UTF-8 C locale where the thousands separator is empty.
Still missing: pinky, chcon, runcon. They are not measurable here: the dev container has no login session (pinky answers only its header) and its kernel answers chcon/runcon in ways a stock Ubuntu host does not (runcon with no command prints `kernel` and exits 0, `chcon u:r:t file` succeeds silently), so any output would be a guess. They get implemented from a capture taken on a real host, with the session table (`SshSessionTable`, as `who` uses it) behind pinky.

## shred

shred overwrites through the VFS write port: no real device, so the overwrite is not synchronous and a file of another user is not checked for write permission beyond what the write port does; `--random-source` only checks that the file exists.

## dircolors

dircolors ports dircolors.c 9.4 with the real compiled database. Not wired: `ls --color` does not read the LS_COLORS that dircolors prints (ls colours use their own table), so editing the database has no effect on listings.

## ptx (lot 18)

ptx is ported from coreutils 9.4 and measured on 134 cases. Known limits: `-W` with a pattern that matches the empty string loops forever, in the real binary as well, so the simulator does the same and it is not pinned; multibyte locales are not modelled (widths and word characters count bytes, as in the C.UTF-8 locale measured).

## id, env, printenv (lot 19)

`env ./missing` and `env /absent/x` still answer with the shell's `bash: ./missing: No such file or directory` instead of env's own `env: './missing': No such file or directory`: wrapped path commands are refused before the env handler runs. `env echo -n hi` ends the output with a newline that the real command does not print (the wrapper takes `echo` for a line-oriented command). The `--default-signal`, `--ignore-signal`, `--block-signal` and `--list-signal-handling` options are accepted and validated but change nothing: the simulated processes have no signal disposition to set.

## sync, sleep, nice, nohup (lot 20)

`nice nocmd` and `nohup nocmd` answer with the shell's `bash: nocmd: command not found` instead of `nice: 'nocmd': No such file or directory` / `nohup: failed to run command 'nocmd': No such file or directory`. `nohup` prints its terminal notices ("ignoring input...") whenever the simulated stdout is a terminal, which the capture harness (pipes) cannot compare, so those rows are not pinned. `du` lists directory entries in the order the simulated filesystem stores them, which differs from the host's readdir order; the sizes match.

`ls --quoting-style` is now measured on 109 cases (probe-linux-ls-quoting-styles). Not modelled: the display width of a control character in a literal column listing (a tab counts as one column here, zero in ls), and non-ASCII bytes in the C locale (`\303\251`).

`ls --block-size` is measured on 98 cases (probe-linux-ls-block-size). The `BLOCK_SIZE`, `LS_BLOCK_SIZE` and `POSIXLY_CORRECT` environment variables, which GNU ls reads when no block size is given, are not read.

`ls --dired` and `--hyperlink` are measured on 85 cases (probe-linux-ls-dired-hyperlink). Not modelled: `--hyperlink=auto` is always off (no terminal is attached to a pipe), and the OSC 8 link of a path whose directory components contain symbolic links uses the simulator's canonical path.

## lsof (lot 22)

lsof now parses the lsof 4.95 grammar and selects rows by OR (default) or AND (-a) over -p, -u, -c, -d, -i, -s, +d/+D and file operands, with -t, -F and exit status 1 for an empty selection (probe-linux-lsof-grammar measured on 69 cases against the real lsof; probe-linux-lsof-selection pins the semantics). Still not listed or honoured: the real lsof prints many more rows per process (txt, mem, rtd, 0u...), the simulator lists cwd, the regular files held open and sockets only; `-R`, `-g` (accepted, nothing printed), `-o`, `-r` repeat mode, `-w`, `-U` (no Unix sockets are listed), NFS and the hostname/service resolution of `-i @host` beyond IP literals and localhost.

## tar (lot 23)

tar parses the GNU tar 1.35 grammar and handles create, list, extract, append, update, compare and delete on the simulator's own archive envelope (probe-linux-tar-gnu-1-35, 112 cases measured against the real tar). Not modelled: the archive is not a ustar byte stream, so `tar cf x.tar` is not readable by a real tar and block counts are not exact (`--totals` is accepted and prints nothing); hard links are stored as files; `--remove-files`, `--checkpoint`, `--sparse`, `--acls`, `--xattrs`, `--same-owner` and multi-volume archives are refused; `-j`/`-J`/`-a` compress with gzip, as the earlier implementation did, and `-z` on an archive that is not gzip reads it as is instead of failing with `gzip: stdin: not in gzip format`; `-h` stores a second hard-linked path as a plain file.

## gzip, gunzip, zcat (lot 24)

The three commands follow gzip 1.12 (probe-linux-gzip-1-12, 73 cases measured). Not equal to the real gzip: the compressed bytes. The simulator's deflate (GzipStreamWriter) produces other output than gzip/zlib, so the sizes shown by `gzip -l` and `gzip -v`, the ratio, and `gzip -c | wc -c` differ (a 18-byte text compresses to 33 bytes here and 34 there; a 200-line file to 904 bytes here and 354 there, because the simulator does not build dynamic Huffman blocks). The level (-1..-9, --fast, --best) is accepted and passed to the compressor, which uses it only to pick between two strategies. `-L`, `--rsyncable` and `--synchronous` are accepted and change nothing.

## bash `enable -n` (builtin disabling)

`enable -n NAME` is stored and honoured for the builtins the interpreter dispatches itself (`bash/runtime/Builtins.ts`:
echo, printf, cd...). Not closed, measured against bash 5.2.21: a builtin the executor also serves (`type -t true` answers
`builtin` where bash answers `file`; `enable -n cd; cd /` still changes directory where bash answers `cd: command not found`),
and the disabled set is not inherited by a pipeline stage (`enable -n cd; enable -n | cat` lists nothing). Needs the
executor's CommandResolver to read the interpreter environment. `help` is real (76 captured topics); the overview does not yet put a star before a disabled builtin (`A star (*) next to a name means that the command is disabled.`), and the overview text is fixed at the bash 5.2.21 captured, whatever `BASH_VERSION` says.

## whereis: the simulated tree is poorer than a real Ubuntu

`whereis` is now a port of util-linux `whereis.c` and walks the VFS like the real one. A real Ubuntu 24.04 yields 62 lookup
directories for `whereis -l` (versioned emacs and multiarch directories, /opt/*/bin, every /usr/share/man/manN); the simulated tree
carries 14, and /usr/bin lacks many binaries a real box has (`whereis -bg 'ca*'` returns 2 entries where the real one returns 20+).
Closing it means populating the VFS from the package database, not changing whereis.

## file: listings and debug options, encodings

`file -c`, `-C`, `-l` and `-d` (parsed magic dump, strength listing, debug trace of the real libmagic) are refused with the usage; there
is no magic database to print. `-e encoding` is accepted and has no effect (the real file then falls back to binary data for a script), the
magic classification is the simulator's own subset (ASCII text, scripts, data, archives, pcap): UTF-8 and ISO-8859 text, HTML, XML, JSON,
images, ELF, PDF are not recognised (the dev container ships a reduced magic file, so they cannot be measured there either).

## lsblk, findmnt columns and mount: what is still open

`lsblk` reads the util-linux option set through the shared getopt reader (-n, -x, -P, -r, -e, -I, operands, unknown columns, statuses 32/64 are done), but
-D, -E, -M, -N, -O, -S, -s, -w, -z and -i are accepted without being evaluated, and the columns beyond those of its table (FSAVAIL, FSUSE%, FSVER, ROTA, SCHED,
RQ-SIZE, WSAME, ZONED...) answer 'unknown column' although the real one knows them (measured against util-linux 2.39.3 of the dev container). `findmnt` is
done for the options of `Findmnt.ts`, but its columns other than TARGET, SOURCE, FSTYPE, OPTIONS, FSROOT, VFS-OPTIONS and FS-OPTIONS (ID, PARENT, LABEL,
UUID, SIZE, USED, AVAIL, USE%, PROPAGATION...) answer 'unknown column', and `-D`, `-d`, `-p`, `-N`, `-R`, `-C`, `-I`, `-L`, `-U` are read by the option parser
and not evaluated. `mount`/`umount` option grammar and statuses are done; their `--help`/`--version` texts differ between util-linux 2.37.2 (simulated) and
2.39.3 (oracle) and are not reproduced.

## Swap areas: what mkswap, swapon and swapoff do not cover

Swap areas are regular files only (`MemoryProfile.swapAreas`, a signature page written by `mkswap`). Block devices (`mkswap /dev/sdb1`, `swapon` on a
partition, type `partition` in `--show`), `swapon -L/-U` lookup by label or UUID (always 'cannot find the device', as for a file the real blkid cache
does not know), the permission check of a non-root caller beyond 'Operation not permitted', discard policies (accepted, not evaluated) and the
`swapon` options `-f`, `-o` are not modelled. `blkid` reads the swap signature of a regular file and the hardware partitions, but its `-p`, `-i`, `-c`, `-w`, `-d`, `-g`, `-O`, `-S`, `-n`, `-u` are read by the option parser and not evaluated, and its `-h`/`-V` texts (util-linux 2.37.2 date of libblkid not sourceable) are the old ones. Used swap stays at the 0 the file starts with: nothing pages.

## Commands missing or answering another distribution than the simulated one

`bzip2`, `bunzip2`, `xz`, `unxz` and `rnano` do not exist in the simulator where a real Ubuntu has them (`command not found`). `free`, `w`,
`findmnt`, `swapon`, `pmap` and `apt` print the usage/version of their commands without `--version`/`--help` (measured against procps-ng
4.0.4, util-linux 2.39.3, apt 2.8.3 of the dev container, whereas the simulator imitates Ubuntu 22.04: 3.3.17, 2.37.2, 2.4.x). `runlevel`,
`gpasswd`, `clear` and `reset` accept `--version` silently where the real ones refuse the option.

## bc: what the interpreter does not model

`Bc.ts` follows GNU bc 1.07.1 (measured, 156 cases). Not modelled: the `adr=` of a runtime error inside a `for`/`while` body (the real compiler counts
jump offsets; straight-line code is exact), `read()`, the interactive banner, `-s`/`-w` standard-mode diagnostics, and the `limits` figures are fixed to the
dev container's. `bc -l` with a very large `scale` is as slow as the interpreter (the library is run, not compiled).

## tput: what the terminfo port does not model

`tty/Tput.ts` carries 19 terminals captured from the dev container (`infocmp -1 -x`) and the ncurses tparm machine; 1717 of 1719 sampled cases agree with
tput 6.4. Not modelled: bytes above 0x7f (`tput acsc` on ansi/cygwin) leave the simulator as UTF-8 where the real tput writes raw bytes; `init` and `reset`
print is1/is2/is3 and rs1/rs2/rs3 but skip the tab-stop setting; a terminal the container does not install (only the 19 are carried) answers
`unknown terminal`; `tput cols`/`lines` use the window size when the terminal comes from $TERM and terminfo when given with -T (measured, not understood in
ncurses terms); and the capability names known to tput are the union of the installed terminals plus the probed boolean/numeric names.

## DNS: the name-resolution gaps still open after the Linux clients were unified

Linux clients (nc, wget, openssl, arping, logger, chronyc, telnet, ssh, ping) resolve through `LinuxMachine.resolveHostname`, pre-resolved at `executeCommand`.
Still private or synchronous: `HostLookup.findHostByAddress` still answers names from /etc/hosts and topology device names; `LinuxCommandExecutor.hostidAddress`
and `fuser` read /etc/hosts or `resolveHostnameSync` and cannot see a DNS answer; NmapProbes, LinuxIpCommand, HuaweiVRPShell and WindowsPC keep their own lookups
(audit in progress). wget covers -q -nv -O -T -t --spider -S -V -P only: redirect lines, retries and the progress bar are not modelled. The ICMPv6 echo payload is
not the iputils one. `mtr` prints its header with the typed name, not the resolved one. `ping -i` paces at 0.92 s where iputils paces at 1 s.

## DNS: gaps still open after auditing the other equipment (Windows, Cisco, Huawei, FortiGate, ASA)

Measured in the DNS lab. PowerShell `[System.Net.Dns]`, `System.Net.Sockets.TcpClient` and `System.Net.WebClient` are not implemented and answer nothing, silently; official_docs/microsoft/powershell does not document the .NET API (no occurrence), so by rule 8 they are not written from memory; (only `systeminfo`, `getmac`, `tasklist`, `taskkill`, `schtasks` with `/s` cross the wire, and over WinRM 5985 where real Windows uses RPC/DCOM: the target must have WinRM enabled); the ASA shell has no outbound `telnet`/`ssh` client, no `ping ... size|data|validate|source`, no `names`/`name` mapping and no `dns retries|timeout` (reference: official_docs/cisco/asa); the Cisco switch has no `traceroute`; IP SLA reads names from the router's host table only (a name the DNS
knows resolves at the first `ping`, not for a probe configured before it).

## Cisco `ip domain lookup`: documented forms that change nothing observable

Reference: official_docs/cisco/ios-xe-catalyst-9600 'ip domain lookup [nsap | recursive | source-interface | vrf]'. `source-interface` now sets the source address of the DNS query (router and switch).
`nsap` (the simulator has no CLNS) and `recursive` (every query already carries RD=1) are accepted, stored and rendered, and change nothing; `vrf NAME source-interface`
is stored and rendered, and the DNS client has no per-VRF source selection.

## PowerShell 7 Test-Connection: what the real source holds and is not reproduced

Reference: PowerShell/PowerShell TestConnectionCommand.cs, PowerShellCore_format_ps1xml.cs and dotnet/runtime Dns.cs / NameResolutionPal.Windows.cs. The simulated pwsh answers the objects, the table views (PingStatus, PingMtuStatus,
TcpPortStatus, TraceStatus) and the errors of PowerShell 7, and evaluates every parameter of its closed set: -Count, -Delay, -BufferSize, -TimeoutSeconds, -MaxHops, -DontFragment, -MtuSize, -ResolveDestination, -Traceroute and
-Repeat (interactive terminal only, where it can be stopped). `-Source` is accepted and ignored, as in the source ("Remoting is not yet implemented internally in the cmdlet"). -IPv6 always answers 'Target IPv4/IPv6 address
absent.' for a name (the simulator resolves IPv4 only); the failure status of -TcpPort is always 'SocketError' (the probe returns a boolean, the real code carries the SocketError code). The hostname column of a -Traceroute
hop is the address, where the real code reverse-resolves the router first.

### [nat] Virtual Fragmentation Reassembly: ce qui n'est pas reproduit

**Mesure** : `NATEngine` fait suivre aux fragments non initiaux la reecriture du fragment initial (`FragmentRewriteMemory`, duree de vie = `timeout` de VFR, 3 s par defaut) et `VirtualReassembly`
tient les limites de `ip virtual-reassembly` (max-reassemblies, max-fragments, timeout, drop-fragments), le chevauchement et les compteurs de `show ip virtual-reassembly`. Sources : la reference de commande IOS
(`official_docs/cisco/ios-security`) et le guide « Virtual Fragmentation Reassembly » de Cisco.

**Non reproduit** : (1) un fragment non initial qui arrive AVANT le fragment initial n'est pas mis en tampon, il passe tel quel (le simulateur livre les fragments dans l'ordre, et le guide ne decrit pas la file
de reordonnancement) ; (2) la « tiny fragment attack » (VFR-3-TINY_FRAGMENTS) n'est pas detectee : aucune page du depot ne donne la taille en dessous de laquelle un fragment est « minuscule » ; (3) VFR ne
fait pas encore partie de l'inspection (`ip inspect`) ni du pare-feu a zones, seul NAT l'active ; (4) `debug ip virtual-reassembly` n'existe pas ; (5) un switch L3 avec `NATEngine` suit les fragments mais n'a ni
`ip virtual-reassembly` ni limites.

### [linux] La convention « stdin ajoute en dernier mot » reste le defaut du registre

**Mesure** : `splitRegistryStdin` ajoute le contenu d'un tube en dernier mot de `argv` pour toute commande du registre qui ne declare pas `readsStdin`. Sur 50 commandes d'administration, huit
en changeaient de comportement (iptables, ip6tables, ifconfig, lsblk, timedatectl, hostnamectl, route, dpkg) et portent maintenant `ignoresStdin`. Toute autre commande qui ignore son tube
(un programme du registre qui n'a ni `readsStdin` ni `ignoresStdin`) recoit encore le mot en trop.

**Non corrige ici** : inverser le defaut demande de classer chaque commande du registre (lit son tube, l'ignore, ou lit un mot de fin comme fichier) ; ce n'est pas faisable sans une mesure commande par commande.

- **dnsfilter `block-action redirect` without `redirect-portal`.** The reference gives the default `0.0.0.0` and says nothing of the address the unit then answers with (the built-in FortiGuard SDNS portal). The simulator keeps dropping such a query in silence rather than invent an address; setting `redirect-portal` (or `block-action block` / `block-sevrfail`) makes the firewall answer. Seen with battery 06 test 274. Closing it needs the portal address from a captured transcript or a vendor page.
- **dnsfilter `block-botnet`.** Refused, naming the missing brick: no FortiGuard botnet C&C domain feed exists here.


- **SSH wire completion on a Cisco router does not follow the session mode.** `src/__tests__/unit/network-v2/ssh-wire-completion.test.ts` › "the router completion follows the CLI mode" is red on `mandeng` before and after the command-table and journal memory work (checked with `git stash push -- src/network src/cli`): after `enable` over an SSH shell channel, `complete('conf')` offers nothing starting with `configure`. Not investigated here; the cause is in the SSH completion path, not in `CommandTable`.

### [windows] journal d'evenements : ce que `Get-WinEvent` et ses voisins ne font pas encore
**Mesure** (PowerShell 7.6, `GetEventCommand.cs` et `GetEventResources.resx` pour les cles, l'ordre et les messages) : `-FilterHashtable`, `-ListLog`, `-ListProvider`, `-LogName` a motif, `-Oldest`, `-Path` et la vue par defaut (table groupee par `ProviderName`, tableau `LogMode / MaximumSizeInBytes / RecordCount / LogName`) suivent maintenant la reference.
**Liste `clients =` d'un listener** : evaluee (sonde `probe-freeradius-listener-clients-list`) : un listener qui la porte n'admet que les clients de cette liste, une liste introuvable est une erreur de chargement, et la liste du serveur virtuel vaut pour ses listeners. Limite : une meme adresse presente dans deux listes est stockee deux fois, mais le secret et les politiques sont cherches sur la premiere correspondance, pas dans la liste du listener ; les listeners ne sont pas reconstruits au rechargement, donc la liste d'un listener reste celle du demarrage.
**Restent** :
- `UserID` d'une table de filtre decide maintenant sur le SID que porte l'evenement (`userSid`, `UserId.Value`, `<Security UserID=...>`), mais seuls 7035, 7040 et 7045 en portent un : les autres evenements non audites (7036, 7031, 7034, journaux d'application) restent sans SID et sont donc ecartes par ce filtre, la ou un vrai poste en note un (souvent `S-1-5-18` pour SYSTEM) ; le filtre n'accepte qu'un SID, pas un nom de compte de domaine.
- `Get-WinEvent -ComputerName` (et `-Credential`) lit maintenant le journal de la machine nommee : l'acces est admis par la meme ouverture de session WinRM authentifiee qu'`Invoke-Command` (un vrai 4624 chez la cible, un refus sans identite valide), puis le magasin de la cible est lu et `MachineName` porte son nom. Le vrai cmdlet passe par le protocole RPC de l'observateur d'evenements (MS-EVEN6) et par la regle de pare-feu « Remote Event Log Management » : ce transport n'existe pas ici, et la lecture elle-meme est un appel direct au magasin de la cible apres l'authentification, comme `Invoke-Command` (meme limite que la regle 4 du depot).
- `Get-WinEvent -ListProvider` rend des fournisseurs sans `Opcodes`, `Tasks`, `Keywords`, `Levels`, `Events` ni chemins de messages : le catalogue de manifestes n'existe pas ; seuls les fournisseurs qui ont ecrit dans un journal ou ete enregistres par `New-EventLog` sont listes.
- Les cmdlets `*-EventLog` sont retirees de PowerShell 7 (« not recognized », comme le vrai 7.6) ; les tests qui les prenaient pour contrat ecrivent par `eventcreate` (identifiants 1 a 1000, source enregistree dans le registre) et lisent par `Get-WinEvent`, `wevtutil cl` efface. Aucun test ne peut plus forger un evenement du journal Security : seul le moteur d'audit y ecrit.
- Les fichiers `C:\Windows\System32\winevt\Logs\*.evtx` sont du texte lisible (`Get-Content ...\System.evtx -TotalCount 2` rend `# Windows Event Log: System` puis `# Records: 7  MaxSize: 20480 KB  Retention: OverwriteOlder`), la ou un vrai `.evtx` est binaire (signature `ElfFile`, morceaux `ElfChnk`, XML binaire) ; `renderEvtx` et `readExportedEntries` (`PSEventLogProvider.ts`) en sont l'ecriture et la relecture, `wevtutil epl` et `Get-WinEvent -Path` les lisent. Non ferme : il faut un codec EVTX dans les deux sens et un contenu binaire dans le VFS Windows.
- `powershell "<script>"` depuis cmd confie maintenant au moteur toute phrase dont la tete releve de PowerShell et qui porte une etape autre que `Select-String` (`Format-List`, `Select-Object`, `Measure-Object`...) ; le raccourci `Select-String` du shim et les tetes cmd gardent leur chemin, et une etape inconnue derriere une tete cmd est encore ignoree.
- Une date s'ecrit maintenant avec ses secondes (`5/15/2026 11:10:12 AM`, DateTime.ToString() en-US) dans `Format-List` et dans un `Format-Table` ordinaire ; seule la liste du systeme de fichiers (`Get-ChildItem`) garde la forme courte. La vue source `FileSystem.format.ps1xml` n'est pas joignable : l'exception repose sur la sortie documentee de `Get-ChildItem`, et d'autres vues a dates courtes (processus, services) n'ont pas ete relevees.
- `eventcreate` enregistre sa source sous `HKLM\SYSTEM\CurrentControlSet\Services\EventLog\<journal>\<source>` (par un crochet du magasin de journaux, une seule ecriture) avec `CustomSource` (REG_DWORD 1) et `EventMessageFile` (`%SystemRoot%\System32\EventCreate.exe`, REG_EXPAND_SZ), et refuse une source dont la cle existe sans `CustomSource` (« Source parameter is used to identify custom applications/scripts only (not installed applications). »). `CustomSource` et ce refus viennent d'un billet de Microsoft (Aaron Margosis, archive Microsoft Learn) ; `EventMessageFile` = EventCreate.exe vient de la reimplementation ReactOS (`eventcreate.c`), qui documente que l'EventCreate.exe de Windows est son propre fichier de messages, et d'un exemple `.reg` du depot golang/go (ticket 1108) qui associe `EventMessageFile` = `%SystemRoot%\System32\EventCreate.exe` et `CustomSource` = 1 : aucune des deux n'est une page Microsoft, et l'exemple Go decrit une pratique d'enregistrement, pas ce qu'ecrit `eventcreate`. `TypesSupported` n'est pas ecrit (« unused » selon la page Event Sources). Les sources des fournisseurs de la machine (MsiInstaller, Service Control Manager, SecurityCenter...) ont leur cle, sans `CustomSource`, des leur premiere ecriture ou des la creation de la machine : `eventcreate` les refuse comme applications installees. `EventMessageFile` des fournisseurs de la machine vient des tables de winevt-kb (libyal/winevt-kb, base de connaissances forensique construite sur de vraies installations Windows ; entree vue sur Windows 10 et 11) : Service Control Manager `services.exe`, MsiInstaller `msimsg.dll`, SecurityCenter `wscsvc.dll`, Tcpip et EventLog `netevent.dll`, Time-Service `w32time.dll`, Security-Auditing `adtschema.dll`, Kernel-General et Kernel-Boot `Microsoft-Windows-System-Events.dll` ; ce n'est pas une page Microsoft. Le fournisseur `Microsoft-Windows-Winlogon` du simulateur est enregistre comme dans la table : source `Winlogon` du journal Application (`winlogon.exe`), sans cle de son nom dans System. Limite : les fournisseurs du simulateur absents de la table de winevt-kb n'ont pas de valeur, et les canaux a nom compose (`Microsoft-Windows-.../Operational`) n'ont pas de cle classique, ce qui est le comportement d'un vrai poste.

### [windows] WMI : ce que `Get-CimInstance` et `wmic` ne font pas encore apres l'evaluation de `-Filter`
**Mesure** : `-Filter` est evalue en WQL (`network/devices/windows/WqlWhere.ts` : comparaisons, `IS [NOT] NULL`, `LIKE` et ses jokers, `NOT`/`AND`/`OR` et parentheses, propriete d'un seul cote), et une clause que WMI ne peut pas executer repond « Invalid query » (meme texte que `wmic`). Sonde `probe-get-ciminstance-filter-is-evaluated`.
**Restent** :
- `wmic <alias> where <clause> get ...` est refuse (« Alias not found! ») : l'evaluateur existe, mais la reponse de `wmic` quand rien ne correspond (« No Instance(s) Available. ») n'a pas de source joignable ; et `wmic` ne connait que les classes materielles, pas `service`, `process`, `useraccount` ni `nicconfig` que `Get-CimInstance` sert depuis les fournisseurs : deux listes de classes pour un seul WMI.
- `-Query "SELECT ... FROM ... WHERE ..."`, `-Property`, `-KeyOnly` et `-Namespace` ne sont pas lus (`-Query` sans `-ClassName` repond « Get-CimInstance requires -ClassName », texte invente) ; les proprietes cle des classes ne sont pas declarees, ce que `-Property` exige (« The object returned also contains the key properties »).
- Une propriete tableau (`IPAddress` de Win32_NetworkAdapterConfiguration) ou une date (`LastBootUpTime`) dans une clause ne correspond jamais : le comportement de WMI sur un tableau n'est pas source, et les formats de date de WQL ne sont pas portes.
- Une comparaison avec `NULL` par `=` ou `<>` est inconnue (comme en SQL) : la page WHERE Clause n'en dit rien ; `TRUE` vaut 1 sur une page et -1 sur une autre, d'ou le choix de ne comparer un booleen qu'a TRUE, FALSE ou un nombre non nul.

### [hote] une sonde synchrone sans reponse ARP bloque la resolution suivante a la meme heure (scenario 9 rouge)
**Mesure** : `scenario-panne-09-controleur-domaine` a deux cas rouges, deja rouges a 81828f479 (avant ce lot). Reproduction minimale : un poste qui n'a encore jamais parle au DC lance `Test-NetConnection -Port 389` pendant que le DC est eteint (echec attendu), puis le DC est rallume : le `Test-NetConnection` suivant echoue encore (TCP et ping), alors qu'un `ping` (asynchrone) passe et debloque ensuite `Test-NetConnection`. `Get-NetNeighbor` ne montre aucune entree pour le DC.
**Cause** : `testPingProbe`/`testTcpProbe` sont synchrones (`sendPingProbeSync`, `tcpProbeSync`). Sans voisin resolu, le datagramme passe par `fwdQueueAndResolve`, qui marque l'ARP « en cours » (`inFlightFwdARPs`) jusqu'a l'expiration de la file ; une sonde synchrone ne fait pas avancer l'horloge, la marque reste, et la sonde suivante n'envoie plus de requete ARP. Un vrai poste a attendu les secondes du delai de la sonde, et une nouvelle emission relance la resolution (entree `Unreachable` de Windows, `NUD_FAILED` → `INCOMPLETE` de Linux).
**Non ferme** : la correction touche le modele de temps des sondes synchrones (faire avancer l'horloge du delai de la sonde, ou lever la marque quand la sonde rend la main sans reponse) et tous leurs lecteurs ; et `Get-NetNeighbor` devrait montrer l'entree `Unreachable` d'une resolution ratee.

### [windows] journal d'evenements : canaux et liens, ce qui reste apres le controle d'acces aux canaux
**Mesure** : le descripteur `ChannelAccess` (SDDL) de chaque canal decide maintenant de la lecture et de l'effacement (`eventlog/ChannelAccess.ts`, lu dans l'ordre des ACE, une ACE de refus qui correspond l'emporte, un masque illisible ou un canal sans DACL lisible ferme l'acces) contre le jeton de l'appelant (`WindowsUserManager.accessTokenSids` : son SID, ses groupes, `Everyone`, `INTERACTIVE`, `Authenticated Users`). `Get-WinEvent` repond « Attempted to perform an unauthorized operation. » (exception .NET de `EventLogReader`) et `-ListLog` « Access denied for log: '<nom>'. » (`LogInfoNoAccess`, `GetEventResources.resx`) ; `wevtutil qe|epl|cl` refusent. Sonde `probe-windows-event-channel-access-is-evaluated`.
**Restent** :
- Le droit d'ecriture (0x2) n'est pas evalue : `eventcreate` ecrit dans Application et System quel que soit le descripteur, et les SDDL par defaut d'Application et de System du simulateur ne sont pas sources (celui de Security l'est).
- Les refus de `wevtutil` (« Failed to read events. », « Failed to export log X. », « Failed to clear log X. » suivis de « Access is denied. ») sont deduits de la famille de messages de wevtutil, sans transcription.
- `Format-List *` d'un `EventLogRecord` ne suit pas l'ordre des proprietes de PowerShell 7 (`Message` en tete), et la colonne `Message` de la table par defaut n'est pas tronquee a la largeur de la console.
- `Tcpip` 4201/4202 (carte reliee / deliee) : le texte de TechNet est connu, l'insertion `%2` (nom de la carte ? GUID ?) n'est attestee nulle part de joignable, donc le branchement d'un cable n'ecrit plus rien ; NDIS et TCPIP ne declarent aucun evenement System de lien dans le manifeste de Windows 11 24H2.
- 5156/5152 du journal Security ecrivent un message abrege par rapport au modele du manifeste.
- Le texte de `Dhcp-Client` 50036 du decor n'est pas source.

### [windows] pare-feu : ce que le journal de sécurité ne dit pas encore (4946-4950)
**Mesure** : `New-NetFirewallRule`, `Set-NetFirewallRule`, `Remove-NetFirewallRule`, `Set-NetFirewallProfile` et `netsh advfirewall` ecrivent maintenant 4946, 4947, 4948 et 4950 quand la sous-categorie « MPSSVC Rule-Level Policy Change » audite les succes (`auditpol /set /subcategory:"MPSSVC Rule-Level Policy Change" /success:enable`). Champs, tache 13571 et mots-cles viennent de la reference Microsoft ; le rendu du message (blancs et tabulations) n'est pas sur ces pages et suit les modeles voisins, sans transcription pour le confirmer.
**Restent** :
- Le defaut de la sous-categorie sur une machine neuve n'est pas atteste ici : la machine simulee la laisse sans audit (comme `auditpol /get` le disait deja) ; si un vrai poste la livre a « Success », il faut l'ajouter a `CLIENT_SERVER_BASELINE`.
- 4950 ne couvre que `DefaultInboundAction` et `DefaultOutboundAction` (les seuls intitules de reglage que la reference donne : « Default Outbound Action » / « Block ») ; `Enabled`, la journalisation et les autres reglages de profil ne produisent rien.
- `netsh advfirewall reset` ecrit maintenant 4949 (« Windows Firewall settings were restored to the default values. », page Microsoft « 4949(S) » lue : sous-categorie « MPSSVC Rule-Level Policy Change », tache 13571, version 0, pas d'EventData) ; aucune page lue ne dit si un reset ecrit en plus 4946-4948 pour chaque regle qu'il retire, ni le 4950 des reglages de profil qu'il remet a leur valeur par defaut : le simulateur n'en ecrit pas. La reference `official_docs/microsoft/windows-server/windows-commands-part002.pdf` donne la syntaxe, `reset [export <path\filename>]` (l'option `export` n'est pas evaluee : aucun fichier n'est ecrit), et le libelle des reglages `set` — `state`, `firewallpolicy`, `settings`, `logging`, `global` — ; la page 4950 donne comme exemple `SettingType` « Default Outbound Action » et `SettingValue` « Block » et renvoie a `netsh advfirewall show` sans lister les autres libelles.
- Une regle creee par `netsh advfirewall firewall add rule` porte comme identifiant son nom (`RuleId` = `T2`) au lieu d'un GUID, parce que le magasin confond `name` et `displayName` pour ce chemin.
- `Get-NetFirewallProfile` et `Set-NetFirewallProfile` refusent maintenant un parametre qu'ils ne declarent pas (« A parameter cannot be found that matches parameter name 'Profile'. ») ; Les six cmdlets de regle (`New-`, `Get-`, `Set-`, `Remove-`, `Enable-`, `Disable-NetFirewallRule`) declarent maintenant l'ensemble de parametres des pages Microsoft Learn (ancres de parametres, lues) : un nom hors de cet ensemble est refuse, un nom que Microsoft declare et que le moteur n'evalue pas (`-InterfaceAlias`, `-Owner`, `-Platform`, `-AsJob`, `-CimSession`, `-InputObject`, les filtres `Associated*`...) est refuse dans les mots du simulateur au lieu d'etre avale ; `-PolicyStoreSource`/`-PolicyStoreSourceType` ne sont acceptes que pour l'unique magasin (`PersistentStore`/`Local`), ce qui laisse passer le pipeline de `Get-NetFirewallRule`. `-InputObject` explicite n'est pas lie (le pipeline par nom l'est) ; `Remove-NetFirewallRule` sans filtre supprime toutes les regles la ou le vrai cmdlet exige `-All`. Une erreur de liaison (parametre inconnu, abreviation ambigue) d'un cmdlet porte maintenant le nom de ce cmdlet en tete (`Set-NetFirewallProfile: A parameter cannot be found ...`, ConciseView de PowerShell 7.6) au lieu de `ParameterBindingException:` ; une erreur de liaison levee ailleurs que dans la resolution des parametres d'un cmdlet (fonction avancee, `param()` d'un script) garde l'ancienne tete tant qu'on ne l'a pas mesuree.
- Sans elevation, `New-LocalUser`, `sc.exe create`, etc. repondent « Access is denied » : le relevé complet des evenements d'une session administrateur reste a faire pour les actions qui ne journalisent rien (heure, fuseau, partage hors audit « File Share »).

### [windows] 4616 : seul `Set-Date` change l'heure, et le message n'a pas son paragraphe final
**Mesure** : `Set-Date` (administrateur) ecrit maintenant 4616 (version 1, tache 12288, toujours journalise quel que soit le reglage « Security State Change », comme la reference le dit) avec le compte, `PreviousTime`/`NewTime` en UTC a 100 ns, et le processus hote.
**Restent** : (1) `date <mm-jj-aa>` et `time <hh:mm[:ss]> [am|pm]` de cmd reglent maintenant l'horloge (syntaxe de `official_docs`, windows-commands) par `WindowsPC.setSystemTime`, donc 4616 suit, avec `cmd.exe` comme processus ; les libelles de refus (« The system cannot accept the date entered. », « ...time entered. », « A required privilege is not held by the client. ») sont ceux d'un cmd reel et non de cette documentation, qui n'en donne pas ; `time` accepte l'heure 24 (la reference la dit valide) et la lit comme minuit du meme jour, ce qu'elle ne precise pas ; `w32tm /resync` ne fait toujours aucun pas d'horloge, donc rien d'autre ne declenche 4616 — le jour ou il le fera, il passera par `setSystemTime` et la reference veut alors `LOCAL SERVICE` comme sujet pour une correction du service de temps. (2) Le `ProcessId` est celui du premier `pwsh.exe`/`powershell.exe` de la table des processus (0 sinon) : l'hote reel est l'interpreteur qui a appele `Set-Date`. (3) Le paragraphe explicatif qu'un vrai poste ajoute en fin de message (« This event is generated when the system time is changed… ») n'est pas ecrit : la page « 4616(S) » de Microsoft a ete relue (description, XML, champs, version 1) et ne le contient pas ; il vient d'un message rendu par un vrai poste, dont aucune capture n'est disponible. (4) `Set-TimeZone` ne produit pas `Kernel-General` 22 (« The time zone bias has changed to {NewBias} from {OldBias}. », manifeste) : l'unite et le signe du biais n'y figurent pas, donc non devines. (5) `Kernel-General` 1 est ecrit avec le motif « An application or system component changed the time. » et un saut de ligne apres la premiere phrase, d'apres des journaux reels : le dump aplatit les retours a la ligne et ne donne pas la table des motifs.

### [windows] services : 7040 ecrit ; ce que le journal des services ne dit pas encore
**Mesure** : `sc config <svc> start=` et `Set-Service -StartupType` (un seul ecrivain, `WindowsServiceManager.setStartType`) ecrivent maintenant 7040, « The start type of the %1 service was changed from %2 to %3. » (modele du tableau de messages du Service Control Manager). Les mots de %2 et %3 (`auto start`, `demand start`, `disabled`, `boot start`, `system start`) viennent d'exemples de journaux reels, pas de cette page ; `AutomaticDelayedStart` est ecrit `auto start` et un passage entre les deux n'ecrit rien, faute de source sur le libelle d'un demarrage differe.
**Restent** : (1) 7045 et 4697 portent maintenant le type de demarrage donne a la creation ; `ServiceType` de 4697 ne distingue que 0x10 et 0x20 (la machine ne modelise ni pilote ni service interactif). (2) Aucun evenement pour `sc config binPath=`, `obj=` ou `sc failure` (la reference ne donne pas d'identifiant). (3) `schtasks` et les cmdlets `*-ScheduledTask` laissent la meme trace : 106 et 141 (journal du Planificateur), 4698, 4699, 4700 et 4701 (securite, sous « Other Object Access Events »). Le `TaskContent` de ces quatre evenements est maintenant la definition XML de la tache (`ScheduledTaskDefinition.renderTaskDefinition`, modele de la page 4698 et exemples du schema du planificateur) : declencheur, auteur, compte, parametres, action. Restent dans ce XML : les declencheurs `ONIDLE` et `ONEVENT` n'ont pas d'element (le simulateur ne les evalue pas non plus), le bloc `Settings` porte les valeurs par defaut de l'exemple de la reference faute de reglages stockes, le compte `SYSTEM` s'ecrit `SYSTEM` la ou un vrai poste ecrit son SID, `LogonType` est toujours `InteractiveToken`, et le XML tient sur des lignes jointes par des blancs, sans l'indentation exacte du planificateur. le journal du Planificateur suit maintenant le manifeste du fournisseur (dump `nasbench/EVTX-ETW-Resources`, `ETWProvidersCSVs/Internal`, Windows 11 24H2) : 106, 141, 140 (mise a jour, y compris la reactivation), 142 (desactivation), et pour une execution 110 (utilisateur) ou 107 (horloge), 100, 129, 200, 201, 102 sous un meme GUID d'instance ; `schtasks /end` et `Stop-ScheduledTask` terminent le processus de l'instance et ecrivent 111, et `/end` sans instance repond `ERROR: There is no running instance of the task.` (libelle d'un schtasks reel, pas de la documentation). Restent : le manifeste cite avec des apostrophes, le moteur ecrit les guillemets doubles de l'Observateur d'evenements ; les identifiants numeriques de Task et d'Opcode (hors Start 1 et Stop 2) et les mots-cles du manifeste ne figurent pas dans le dump, donc `Task` vaut 0 et `Keywords` reste le defaut ; l'instance est un processus que `taskkill` peut tuer sans que la tache le sache, et l'etat `Running` d'une tache en cours n'est pas rendu par `Get-ScheduledTask` ; 4702 (tache mise a jour) est ecrit par `schtasks /change /tr|/st` et `Set-ScheduledTask`. (4) `Remove-Service` et `sc delete` ne journalisent rien, et c'est fidele : aucun evenement par defaut ne signale la suppression d'un service (4697 et 7045 ne couvrent que l'installation). `Rename-Computer` n'ecrit pas 6011 (journal System) : son texte n'est pas joignable depuis ici, donc non implemente. `ipconfig /flushdns`, `netsh interface ip set address` et `Set-NetIPAddress` ne journalisent rien non plus (7031 s'ecrit desormais pour une panne avec reprise configuree, 7034 sinon, et les mots de l'action — Restart the service, Run the configured recovery program, Reboot the computer — viennent de journaux reels, pas du dump ; l'action `reboot` ne redemarre toujours pas la machine) et n'ont pas d'evenement source mesure.

### [windows] SMB et WinRM : ce que la connexion reseau journalise encore mal
**Mesure** : une session SMB est maintenant journalisee comme une ouverture de session reseau (4624 de type 3, `NtLmSsp`, `NTLM`, `NTLM V2`, cle de 128 bits, nom de machine envoye par le client, adresse et port source reels ; 4625 de type 3 avec `SubStatus` pour le mot de passe faux et le compte inconnu, pour les comptes locaux et de domaine ; 4634 de type 3 a la fermeture).
**Restent** : (1) `[pscredential]::new(...)` construit maintenant le meme objet que `New-Object PSCredential` (un seul constructeur, `makePSCredentialFromSecret`) ; `$c.GetType()` rend `System.Management.Automation.PSCredential`, et `$c.Password.GetType()` `System.Security.SecureString` (le SecureString reste un enregistrement `{SecureString, Length}`, non chiffre : le type est reconnu a sa forme). (`Invoke-Command` sans identifiant authentifie l'identite Kerberos de l'appelant et est refuse hors domaine ; `Test-WSMan` reste un Identify anonyme.) (2) Sur un poste MEMBRE, la cause d'un echec de compte de domaine suit maintenant l'erreur Kerberos du KDC (RFC 4120 : principal inconnu 6, pre-authentification echouee 24, client revoque 18 donnent inconnu, mauvais mot de passe, desactive) ; une autre erreur (horloge, service injoignable) laisse le serveur retomber sur la regle locale, faute d'un code NTSTATUS source pour elle. (3) Un poste membre n'ecrit pas 4776 pour un compte de domaine (le controleur le fait) mais ecrit quand meme son 4624/4625 sans connaitre la raison reelle du refus.

**Journalisation PowerShell 7 : ce qui reste.** Les strategies se resolvent comme le moteur (`engine/Utils.cs`, v7.5.0) : `PowerShellCore\<section>` en HKLM puis HKCU, la cle Windows PowerShell quand `UseWindowsPowerShellPolicySetting` vaut 1, une strategie sans valeur connue comptant pour indefinie, puis `powershell.config.json` (machine puis utilisateur) ; `EnableScriptBlockInvocationLogging` ecrit 4105 et 4106 ; `EnableModuleLogging` + `ModuleNames` (joker ou nom exact, `ModuleCmdletBase.cs`) ecrivent 4103 (`pipeline.cs`, `PipelineStrings.resx`, `LogProvider.cs`, `PSEtwLogProvider.cs`), un evenement par ligne tapee. Restent : (1) 4103 couvre les cmdlets des quatre modules dont les manifestes sont lus (`Microsoft.PowerShell.Management`, `Utility`, `Security`, `Diagnostics`) et, pour NetTCPIP, NetSecurity, NetAdapter, SmbShare, DnsClient, ScheduledTasks, ActiveDirectory, DhcpServer, DnsServer, ServerManager, Storage, NetConnection, BitsTransfer, LocalAccounts, Core, Host, Archive, iSCSI, NFS SmbWitness, Hyper-V, Defender, BitLocker, NetLbfo, PrintManagement, Dism, Appx, ConfigCI, DFSR, DFSN, FailoverClusters, NetworkController, NetNat, NetSwitchTeam, NetQos, PKI, VpnClient, CimCmdlets, International et Microsoft.WSMan.Management, les listes des pages de module de Microsoft Learn (table `PowerShellModuleExports.ts`) ; les cmdlets de modules tiers que le simulateur implemente sont rattachees a leur module (`Get-WindowsUpdate` et `Set-WUSettings` a PSWindowsUpdate, d'apres le README du depot mgajda83/PSWindowsUpdate ; `Send-SyslogMessage` a Posh-SYSLOG, d'apres les fiches de la PowerShell Gallery), ainsi que celles de Windows PowerShell 5.1 qu'il garde (`Add-Computer`, `Remove-Computer`, `Test-ComputerSecureChannel`, `Register-WmiEvent`, a `Microsoft.PowerShell.Management`, d'apres leurs pages Learn en vue 5.1) ; les commandes natives (`ssh-keygen`, `ssh-add`, `ssh-agent`, `ssh-keyscan`) n'appartiennent a aucun module et la journalisation de modules ne les couvre pas, ce que le vrai moteur fait aussi (ce n'est pas une lacune) ; `Disable-RemoteDesktop` et `Enable-RemoteDesktop` n'ont pas d'equivalent dans la documentation Microsoft (ce sont des noms propres au simulateur, sans module reel a leur donner) ; Exchange et SQL n'ont aucune cmdlet dans le simulateur ; un argument positionnel est lie au nom de sa position par la table `POSITIONAL_PARAMETERS`, lue sur les sections de parametres des pages Microsoft Learn de chaque cmdlet de la table (157 cmdlets) ; une position partagee par deux parametres de jeux differents est ambigue et ne lie rien (53 cmdlets s'arretent a une telle position, par exemple `Get-WinEvent`), une cmdlet sans page lue ne journalise que ses parametres nommes, ; une valeur liee depuis le pipeline est journalisee, une ligne par element, sous l'unique parametre dont « Value from pipeline » vaut True sur la page (133 cmdlets) ; la liaison par nom de propriete est journalisee pour un objet pipe qui porte la propriete (drapeau « by property name » des memes pages, 168 cmdlets ; seules les proprietes scalaires de l'objet sont lues) ; une ligne `a; b` donne un seul evenement la ou le vrai en ecrit un par pipeline. (2) La mise en page du message de 4103 (lignes vides autour de `Context:` et `User Data:`, absence d'indentation) est la lecture du gabarit aplati du manifeste, et le nom de l'opcode 20 est celui que l'on attend de `PSOpcode.Method`, pas relu sur un journal reel. (3) L'en-tete d'une transcription suit la ressource `TranscriptPrologue` (`InternalHostUserInterfaceStrings.resx`, v7.5.0) et lit le meme `$PSVersionTable` et le meme `$PID` que la session ; le C# qui remplit les champs n'est pas joignable : l'ordre du bloc de version, la chaine d'OS (`Microsoft Windows NT 10.0.19045.0`) et le chemin de l'hote viennent de transcriptions reelles. `Start-Transcript` (`-Path`, `-OutputDirectory`, `-Append`, `-Force`, `-NoClobber`, `-IncludeInvocationHeader`, `-UseMinimalHeader`) et `Stop-Transcript` existent (messages de `TranscriptStrings.resx`) et ecrivent l'epilogue `PowerShell transcript end` ; `Transcription\EnableInvocationHeader` est lu. Les transcriptions explicites s'empilent (`Stop-Transcript` arrete la derniere demarree) et `exit` ecrit l'epilogue de chacune et de la transcription par strategie, la session suivante ouvrant un nouveau fichier. `Start-Transcript` refuse un fichier en lecture seule (message de `TranscriptStrings.resx`) et `-Force` retire l'attribut. La fermeture de la fenetre du terminal (la liberation de la session, ou un `powershell -Command` qui se termine) ecrit l'epilogue sans ligne `exit`. Reste : l'en-tete d'invocation (bandeau d'asterisques, `Command start time: yyyyMMddHHmmss`, bandeau, puis `PS C:\test> gci`) est confirme par un exemple de transcription reel decrit par une recherche web (billet de chrisbrown.au, hote non joignable depuis la session : l'extrait vient du resultat de recherche, pas de la page) et par le libelle de la ressource `CommandStartTime` du code source ; la date est l'heure locale de l'hote, sans fuseau ; le reste de la disposition d'un fichier (en-tete, ligne « Transcript started, output file is ... », invite `PS C:\...>` devant chaque commande, epilogue) est confirme par la documentation PowerShell du depot et par l'analyseur de transcriptions de plaso, ecrit sur des fichiers reels ; PowerShell n'a pas de processus dans la table des processus. (4) Les retours a la ligne de 4105/4106 sont des sauts de ligne simples : le dump aplatit le texte. (5) Les valeurs numeriques de `Keywords` de 4105/4106 ne sont pas lues : `Runspace` est repris de 4104. (6) Le Runspace ID est unique par machine, pas par session PowerShell ; `ProtectedEventLogging` n'est pas modelise.

**4798 et 4799 : declencheurs et processus appelant partiels.** Mesure : `net user <nom>`, `net localgroup <groupe>` et `Get-LocalGroupMember` ecrivent maintenant 4798 (groupes locaux d'un utilisateur, tache 13824) ou 4799 (membres d'un groupe local, tache 13826), par la meme methode `WindowsPC.announceGroupEnumeration`. Restent : (1) l'appelant de `net` est ecrit `net1.exe` (le programme que `net.exe` lance sur un Windows reel) mais ce processus n'existe pas dans le simulateur, donc son identifiant est `0x0` ; la page de reference donne `mmc.exe` en exemple, pas `net1.exe`, ce choix vient de la pratique de detection et non de la documentation Microsoft. (2) Les autres lecteurs d'appartenance (`whoami /groups`, `Get-LocalGroup`, `Get-LocalUser`, `icacls`, la resolution d'un jeton) n'ecrivent rien : on ne sait pas lesquels declenchent reellement 4798/4799, et deviner ferait ecrire des evenements qu'un vrai poste n'ecrit pas. (3) Le chemin `-Domain` / `/domain` de `net user` et `net localgroup` passe par l'annuaire et ne journalise pas ici, ce qui est juste : l'evenement se produit sur la machine dont la base SAM est lue.

**Journaux d'une machine neuve : du decor reste, non tranche.** Mesure : les sept entrees qui affirmaient une panne jamais survenue (disque, temps, sortie de veille, trois pannes d'application, crash .NET) sont retirees ; le reste du decor ecrit a la creation est conserve faute de savoir ce qu'un poste neuf porte reellement : un 4625 d'echec de connexion d'`Administrator` au demarrage (`BootEvents.ts`), `MsiInstaller` 11707 (une installation de Visual C++ Redistributable, texte a tiret long non source) et `SecurityCenter` 1. Les 5158 « TCP listener opened on ... » du journal System sous `Tcpip` sont retires (aucun evenement de ce nom dans le manifeste du fournisseur ; l'equivalent reel est un 5154/5156/5158 du journal Security, sous « Filtering Platform Connection », hors audit par defaut), comme les 5159/5160 « Port proxy added/removed » et les 4201/4202 « NDIS » du branchement d'un cable (voir l'entree « canaux et liens »). Toutes les entrees du decor sont maintenant datees de l'amorcage que `systeminfo` et `LastBootUpTime` rapportent (la seule vie que la machine ait eue), et non plus etalees sur une semaine sans amorcage qui les explique ; leur ordre a l'interieur de cet instant (12, 20, 6005, 7036, 7001) suit l'ordre d'un demarrage, sans transcription pour le confirmer. Les libelles de `Kernel-Boot` 20, `Winlogon` 7001 et le faux `Kernel-General` 1 « uptime » (retire) sont alignes sur les manifestes (dump `nasbench/EVTX-ETW-Resources`) ; `Kernel-General` 1 s'ecrit maintenant a chaque changement d'heure. Aucune source atteignable ne dit ce qu'un Windows fraichement installe contient, donc ni retire ni confirme. L'arret et le redemarrage (`shutdown`, `Restart-Computer`) n'existent pas dans le simulateur : 1074, 6006 et 6008 ne sont donc pas ecrits, ce qui est la suite naturelle de ces journaux.

**7035 : seules les demandes de demarrage et d'arret sont journalisees.** Mesure : `sc`, `net` et `Start-Service`/`Stop-Service` ecrivent maintenant « The X service was successfully sent a start|stop control. » (7035) avant le 7036 qu'ils provoquent ; un demarrage decide par le SCM lui-meme (boot, reprise apres panne) n'en ecrit pas. Restent : (1) `Suspend-Service`/`sc pause` et `Resume-Service`/`sc continue` ecrivent maintenant 7035 (« The <service> service was successfully sent a pause|continue control. ») puis 7036 (« ... entered the paused|running state. ») ; les pages « Event ID 7035 » et « Event ID 7036 » de Microsoft donnent les modeles sans les valeurs de %2, que fournissent des journaux captures (un extrait de journal Systeme de Windows Server 2003 sur atmarkit.itmedia.co.jp, un message de service Net Logon mis en pause cite sur neowin.net) : les mots « pause » et « paused » y figurent ; « continue » et le retour a « running » en sont les entrees symetriques, non lues sur une page ni une capture a eux. (2) Le 7035, le 7040 et le 7045 portent le SID du compte connecte (`<Security UserID>`, `UserId`) ; que ces trois-la nomment l'utilisateur demandeur vient de captures reelles, pas des pages de reference (le schema donne seulement l'attribut), et le SID est celui du compte courant de la machine, pas celui d'une session distante qui aurait demande l'operation (WinRM, `sc \\hote`). (3) Les services demarres par RoleManager a l'installation d'un role passent aussi par `startService` et ecrivent donc un 7035, ce qu'un vrai SCM ne fait pas pour un demarrage automatique : non mesure faute de capture.

### [windows] audit d'un controleur de domaine : ce que la journee d'administration AD ne dit pas encore
**Mesure** (lab Entreprise Meridian, `DC1`) : les cmdlets `*-AD*` ecrivent maintenant par l'unique ecrivain d'audit de la machine (`WindowsPC.directoryAudit()`, port `DirectoryAuditPort`), sous la politique « User Account Management » / « Security Group Management », avec le domaine NetBIOS (`MERIDIAN`) et les SID de l'annuaire (domaine Administrator en RID 500, `Guest` 501, `krbtgt` 502, groupes avec un `objectSid`). Le sujet « compte machine » d'un poste membre ou d'un controleur porte aussi le domaine. `New-ADGroup` et `Remove-ADGroup` ecrivent 4727/4754/4731 et 4730/4758/4734 selon la portee.
**Restent** : (1) les titres des quatre evenements de groupe global et universel (4727, 4730, 4754, 4758) ne sont pas lus sur leur page, injoignable depuis la session : ils suivent la formule « security-enabled <portee> group » de 4728/4729/4756 deja ecrits et la disposition de 4731/4734. (2) Une cmdlet AD visant un controleur distant (`-Server`) journalise sur la machine qui l'appelle et non sur le controleur qui l'execute. (3) `Set-ADGroup` ecrit maintenant 4735, 4737 ou 4755 selon la portee (page Microsoft « 4735(S) » lue : tache 13826, version 0, `SamAccountName`/`SidHistory` a « - » quand l'attribut n'a pas change ; un changement de `ManagedBy` seul n'ecrit rien, comme la page le dit ; un groupe de distribution n'ecrit rien) ; les pages 4737 et 4755 ne sont pas joignables, leurs titres et leur disposition suivent 4735 et la page francaise qui dit que 4737 est 4735 pour un groupe global. `Set-ADGroup -SamAccountName` renomme maintenant le groupe (le SID reste, un nom deja pris est refuse), ecrit 4735/4737/4755 avec le nouveau `SamAccountName`, et 4781 quand « User Account Management » est audite, comme le dit la page 4735 — alors que la page 4781 ne parle que des comptes utilisateur et ordinateur : les deux pages se contredisent, la page de l'evenement ecrit l'emporte ici, sans capture pour trancher. (la page 4781 de Microsoft, lue, ne vise que les comptes utilisateur et ordinateur ; le 4781 d'un compte local est ecrit par `Rename-LocalUser`, celui d'un compte d'annuaire l'est par `Set-ADUser -SamAccountName` (compte utilisateur ; un compte ordinateur l'est par `Set-ADComputer -SamAccountName`, sur le controleur de domaine, comme la page 4781 le dit ; `Get-ADComputer` expose maintenant `SamAccountName` et resout `-Identity` par lui) ; `Rename-ADObject`, qui change le nom commun et non `sAMAccountName`, n'existe pas). Le deplacement et le renommage d'objets (4738 pour un utilisateur modifie hors reinitialisation de mot de passe) et les changements de service d'annuaire (5136, hors audit par defaut) n'ecrivent rien. (4) Les comptes d'un poste membre n'ont pas de SID de domaine : un poste membre ne voit pas l'annuaire (`accountSid` vide), donc un compte de domaine y recoit un SID synthetique de la machine. (5) Un SID de groupe cree avant ce changement (topologie exportee) n'a pas d'`objectSid` : il retombe sur un SID synthetique de la machine.

### [windows] MAIL-DMZ (Exchange) : ce que le journal d'un serveur de messagerie ne dit pas
**Mesure** (lab Entreprise Meridian, `MAIL-DMZ`, membre de `meridian.local` avec le role Mailbox) : apres la construction du lab, le journal Application ne porte que le decor de demarrage (`MsiInstaller` 11707, `SecurityCenter` 1) ; aucun evenement `MSExchange*` n'est ecrit, ni a l'installation du role ni apres une session SMTP reelle venue d'Internet par la VIP. Le journal Security porte 4697 et le journal System 7045, 7035 et 7036 pour les trois services installes par le role. Aucun canal specifique Exchange n'existe (`Get-WinEvent -ListLog *` : System, Application, Security, Setup, PowerShellCore/Operational, TaskScheduler/Operational, ForwardedEvents, OpenSSH/Operational).
**Non ferme** : les identifiants et les textes des evenements d'Exchange (installation du role, demarrage du transport, connecteurs de reception) ne sont pas dans les sources joignables depuis la session ; ils ne sont pas devines. Les protocol logs SMTP d'Exchange sont des fichiers, pas des evenements, et ne sont pas modelises non plus. Recherches faites ensuite : Microsoft documente des evenements `MSExchangeTransport` pour Exchange 2010 (pages « Transport Errors and Events », 1002 « le service Transport a configure le composant SMTP Receive », 1010, 12002...) mais aucune page lue ne dit lesquels un serveur de messagerie ecrit a son demarrage, ni quelle version d'Exchange le simulateur represente (2010, 2016 et 2019 n'ecrivent pas les memes) : ecrire ces evenements reviendrait a choisir une version sans source. Pour `Kernel-General` 22, aucune page lue ne le definit (les sources decrivent les identifiants 1, 11, 12, 13 et 14 ; un fil Microsoft Q&A cite un evenement 22 sans en donner le texte).

### [freeradius] fichier `users` et `radtest` : ce que le serveur ne fait pas encore
**Mesure** (sources FreeRADIUS v3.2.x : `src/main/files.c`, `share/dictionary.rfc2865`/`rfc2868`, `radclient.c`, `radtest.sh`) : le fichier `users` est lu avec la grammaire de `pairlist_read` (liste de controle sur la ligne du nom, liste de reponse indentee, `DEFAULT`, `Fall-Through`, `Auth-Type := Reject`, `$INCLUDE`) ; les items de reponse partent dans l'Access-Accept sous leur nom du dictionnaire ; `radtest` imprime la sortie de `radclient -x` avec l'identifiant reellement emis et la reponse recue.
**Restent** : (1) `Simultaneous-Use` est evalue pour les Access-Request UDP (PAP, CHAP, MS-CHAPv2, EAP) a partir de la table de sessions que remplissent les Accounting-Request recus (`rlm_radutmp`) : pas de fichier `radutmp` : la table vit dans l'agent, `radwho` la lit (`-F` refuse), `radzap` n'existe pas, et le module `radutmp` de `mods-enabled` n'est pas lu (`filename`, `username`, `case_sensitive`, `check_with_nas` et `caller_id` valent leurs defauts) ; seules les sessions portant un `NAS-Port` sont enregistrees, comme `rlm_radutmp` ; la detection de multilink (`Port-Limit`, `Framed-IP-Address`/`Calling-Station-Id` identiques) n'existe pas ; un NAS dont le `nas_type` n'est pas `other` ne peut pas etre interroge (`checkrad`) et la connexion passe, comme quand le controle echoue ; `Login-Time` est evalue (module `rlm_logintime` : rejet hors plage, `Session-Timeout` restant, `minimum_timeout` 60 fixe, `Current-Time`/`Time-Of-Day` non evalues) ; les mots de passe `MD5/SMD5/SHA/SSHA/SHA2/NT/Crypt-Password`, `Password-With-Header` et `Auth-Type := Accept` sont verifies pour PAP (modele `rlm_pap.c`, le dernier `:=` d'un meme nom remplace le precedent) ; CHAP, EAP-MD5 et MS-CHAP exigent encore un `Cleartext-Password` (un `NT-Password` seul ne suffit pas a MS-CHAP) et refusent sinon, comme FreeRADIUS le fait pour CHAP. (2) Les attributs des dictionnaires RFC 2865 a 2869, 3162, 4372 et 4818 sont connus (31 ajoutes : `Framed-IPX-Network`, `Login-LAT-*`, `Framed-AppleTalk-*`, `Acct-Interim-Interval`, `Connect-Info`, `Chargeable-User-Identity`, les `Tunnel-*` a tag...), sonde `probe-freeradius-rfc-dictionary-attributes` ; 58 autres viennent des RFC 4675, 4849, 5090, 5580, 6911, 7055 et 7268 (`Operator-Name`, `Framed-IPv6-Address`, `DNS-Server-IPv6-Address`, `Egress-VLANID`, `Digest-*`, `WLAN-*`...), les RFC 3576 et 5176 n'avaient rien a ajouter ; manquent `Tunnel-Password` (son chiffrement avec sel n'est pas modelise), `Extended-Attribute-1..6` (RFC 6929, format etendu non modelise), 31 attributs plats des RFC 4072, 5447, 5607, 5904, 6519, 6572, 6677 et 7155 sont aussi connus (`Management-Privilege-Level`, `Service-Selection`, `PMIP6-*`, `EAP-Key-Name`...) ; manquent les sous-attributs et TLV (RFC 4679, 6930, 7499, 7930, 8045, 8559 : numeros pointes, format etendu), les types que le codec n'a pas (`integer64`, `short`, `ipv4prefix` : `MIP6-Feature-Vector`, `PKM-SAID`, `PMIP6-*-IPv4-HoA`) et les attributs de fournisseur autres que Cisco, Microsoft et FreeRADIUS, refuses avec `Unknown attribute`. Les noms affiches viennent de `RADIUS_EXACT_NAMES` (l'orthographe du dictionnaire), pas d'une regle de majuscules. (3) Le tag d'un attribut RFC 2868 (`Tunnel-Type:1`) est ecrit sur le fil, relu et imprime (sonde `probe-freeradius-rfc2868-tags`) ; un attribut sans tag garde l'octet 0, et un tag au-dessus de 31 fait echouer la lecture du fichier `users` (`Invalid tag for attribute`, `pair.c`). (4) Les items de controle comparent les attributs de la requete que le resolveur recoit, plus ce que le module `preprocess` y ajoute (`Hint`, `Huntgroup-Name`, voir l'entree preprocess) et `Group` (groupes de la machine) ; `Realm` et `Suffix` (que le module `realm` poserait avant les hints dans la distribution) ne sont pas evalues ; les valeurs `%{...}` des items de REPONSE sont expansees avec la requete (sonde `probe-freeradius-users-reply-expansion`), pas celles des items de controle (`Calling-Station-Id == "%{User-Name}"` compare le texte). (5) `radtest -t eap-md5` (il faut `radeapclient`), `-P tcp` et `-6` sont refuses : le client de `radtest` n'a ni EAP-MD5, ni RADIUS/TCP, ni NAS-IPv6-Address. (6) Le port source de `radtest` est fixe (49999, contrainte de la socket de l'hote) alors que `radclient` en tire un au hasard ; les lignes `(0) No reply from server ...` et `(0) -: Expected Access-Accept got ...` portent un prefixe `(0)` repris de transcriptions reelles, le texte vient de la source.

### [freeradius] journalisation : ce que radius.log ne dit pas encore
**Mesure** (sources FreeRADIUS v3.2.x : `auth.c` `rad_authlog`, `log.c`, `mainconfig.c`, `conffile.c`, `raddb/radiusd.conf.in`) : `radiusd.conf` est lu (grammaire de `conffile.c`, `${var}`, sections) ; sa section `log` pilote `/var/log/freeradius/radius.log` : `auth`, `auth_accept`, `auth_reject`, `auth_badpass`, `auth_goodpass`, `file` ; une ligne `<ctime> : Auth: (<n>) Login OK|Login incorrect: [<user>[/<mot de passe>]] (from client <nom> port <NAS-Port>[ cli <Calling-Station-Id>])` est ecrite par decision. Un Access-Reject ne porte plus de Reply-Message invente.
**Restent** : (1) `destination = syslog|stdout|stderr` est accepte et ne produit rien (aucun canal syslog nomme `radiusd` n'est branche sur le journal de la machine). (2) `msg_goodpass`/`msg_badpass` sont evalues (texte ajoute apres un espace, expansion `%{...}` du meme expanseur que unlang, sonde `probe-freeradius-auth-log-messages`) ; `stripped_names` ne l'est pas : aucun module de realm ne retire le domaine du nom journalise. (3) Seules les decisions prises par le serveur lui-meme sont journalisees : une requete proxifiee vers un realm, un `Message-Authenticator` refuse (`Insecure packet`, ecrit dans le journal du simulateur mais pas dans radius.log) n'ecrivent pas de ligne. Un client inconnu ecrit `Error: Ignoring request to auth|acct address * port N bound to server default from unknown client IP port P proto udp` (`listen.c`, une ligne par seconde hors debug) ; `bound to server default` est le nom du site de la distribution, non lu ; le protocole est toujours `udp` (RADIUS/TCP ne passe pas par `clientRefused`). (4) `Ready to process requests` (demarrage de l'unite, hors debug), `Signalled to terminate` et `Exiting normally` (arret) sont ecrits ; `Loaded virtual server` et les lignes `HUP - ...` d'un rechargement (`mainconfig.c` : `main_config_hup`) ne le sont pas, un `reload` ne relit pas les fichiers par comparaison d'horodatage. (5) `radiusd.conf` ne definit que `log`, `security { status_server }` et les variables de chemin : le reste (les autres cles de `security`, `thread pool`, `$INCLUDE sites-enabled/`) n'existe pas, le serveur lit toujours `clients.conf` et `users` a leur emplacement fixe. (6) Le journal `detail` d'accounting est ecrit (voir l'entree suivante).

### [freeradius] la ligne de commande `freeradius` : ce que `-X` ne rejoue pas
**Mesure** (sources FreeRADIUS v3.2.x : `radiusd.c`, `log.c`, `mainconfig.c`, `listen.c`, `process.c`, `version.c`, `conffile.c`) : la commande `freeradius` existe (`-C -d -h -i -l -m -M -n -p -P -s -t -v -x -X -f`), avec la chaine getopt, le texte d'usage, les erreurs d'option, `-C` silencieux hors debug, la destination de journal encore nulle tant que `log{}` n'est pas lue, `-X` = debug de niveau 2 vers stdout sans horodatage, la collision avec le demon en marche (`Failed binding to auth address * port 1812 bound to server default: Address already in use`) et `-i`/`-p` (ensemble, auth sur le port, accounting sur port + 1). L'`ExecReload` de l'unite n'est plus `freeradius -c` (option inexistante) mais `-Cm -lstdout`, de memoire du service Debian.
**Restent** : (1) `-x`/`-X` impriment la banniere, un `including configuration file <fichier>` par fichier lu (radiusd.conf puis chaque fichier de `mods-enabled/` puis de `sites-enabled/`, dans l'ordre de `conffile.c`), `Listening on ...` et `Ready to process requests`, puis le debug par requete (voir l'entree trace par requete) : ni les inclusions de dictionnaire, ni le dump de chaque section de configuration, ni le chargement des modules ne sont reproduits. (2) `-D` est refuse (seuls les dictionnaires integres existent). (3) Le numero de version (3.2.11, fichier VERSION de la branche), l'hote (`x86_64-pc-linux-gnu`) et l'absence de date de compilation sont l'identite choisie par le simulateur (une compilation reproductible n'imprime pas de date) ; `-vv` et au-dela (liste des fonctionnalites compilees) ne sont pas rendus. (4) Une seconde instance a cote de l'unite (autre port) n'est pas modelisee : un seul `RadiusdService` par machine ; la commande le dit. (5) `freeradius -X` dans un terminal reste au premier plan, imprime `(N) Received <code> Id ... from ... to ... length ...`, les attributs de la requete (`User-Password` en clair, comme `-X` le fait), `(N) Sent <code> ...`, ceux de la reponse et `(N) Finished request`, jusqu'a Ctrl+C (`Exiting normally`, le demon s'arrete avec le terminal) ; appele hors terminal (`executeCommand`), il rend la main et continue de servir, et `-f` seul n'a pas de flux. Ne sont pas reproduits : les lignes `# Executing section authorize from file ...` et la trace de chaque module, `Waking up in N seconds.` et `Cleaning up request packet ID ...` (5 s plus tard), le debug des paquets proxifies. (6) `-i` n'accepte qu'une adresse IPv4 ou un nom resolu par le resolveur de la machine ; le listener est filtre sur l'adresse de destination (`acceptsDestination`), pas lie a l'adresse. (7) Les sections `listen {}` des sites sont lues (voir l'entree sites) ; le `Listening on proxy address * port N` et les ecoutes IPv6 de la distribution ne sont pas imprimes.

### [freeradius] journal `detail` d'accounting : ce que `rlm_detail` ecrit en plus
**Mesure** (sources FreeRADIUS v3.2.x : `rlm_detail.c`, `raddb/mods-available/detail`, `dictionary.rfc2866`) : chaque Accounting-Request traite par le serveur ajoute une entree a `${radacctdir}/<adresse du client>/detail-AAAAMMJJ` (`radacctdir` lu dans `radiusd.conf`, defaut `${logdir}/radacct`, droits 0600) : ligne d'en-tete `ctime`, un `\tAttribut = valeur` par attribut dans la notation de `radclient` (noms de valeur du dictionnaire : `Acct-Status-Type = Start`, `Acct-Terminate-Cause = User-Request`), `\tTimestamp = <secondes>` et une ligne vide ; mode de compatibilite de `mod_accounting` : pas de `Packet-Type`, pas de `User-Password`.
**Restent** : (1) `Acct-Unique-Session-Id` est ajoute comme la politique `acct_unique` de `raddb/policy.d/accounting` (branche sans `Class`) le calcule : md5 de `%{User-Name},%{Acct-Session-ID},%{%{NAS-IPv6-Address}:-%{NAS-IP-Address}},%{NAS-Identifier},%{NAS-Port-ID},%{NAS-Port}` ; la branche `Class` (`ai:` + 32 ou 64 chiffres hexadecimaux, produite par `insert_acct_class`) n'est pas modelisee, et il est ecrit toujours, car le site `default` et sa section `preacct` n'existent pas ici. (2) Le module `detail` est lu dans `mods-enabled/` (`radiusd.conf` : `modules { $INCLUDE mods-enabled/ }`) : `filename`, `header`, `permissions`, `log_packet_header`, `escape_filenames`, `dates_as_integer` et `suppress{}` sont evalues ; `locking` et `group` sont lus et sans effet (pas de verrou de fichier ni de groupes proprietaires dans le simulateur), et la liste des attributs de `suppress{}` n'accepte que ceux du dictionnaire du moteur. L'expansion de `filename`/`header` couvre `%{Attribut}`, l'alternative `%{%{A}:-%{B}}`, `%t`, les lettres strftime et les pseudo-attributs `Packet-Src/Dst-IP-Address` et `-Port` ; les autres xlats (`%{sql:...}`, `%{md5:...}`, `%{Client-Shortname}`...) rendent une chaine vide. Un module `detail.<nom>` (instances nommees) n'est pas lu. (3) Le `Event-Timestamp` et les dates sont rendus en UTC (`"Nov 19 2026 07:21:28 UTC"`), la zone locale de la machine n'etant pas lue par `vp_print`. (4) `Freeradius-Proxied-To` n'est pas ecrit : le serveur ne relaie pas l'accounting. (5) Le `detail` de reponse (`reply_log`) et `Post-Auth` ne sont pas ecrits. (6) Un Accounting-Request invalide (secret faux, client inconnu) n'ecrit rien, comme sur le vrai serveur, mais le simulateur ne journalise pas non plus son rejet dans `radius.log`. (7) Le module de configuration `detail` est ecrit seulement pour l'accounting traite par ce serveur : l'ecoute d'un fichier `detail` pour le rejouer (`listen { type = detail }`) n'existe pas.

### [freeradius] `radclient` : ce que le client envoie et n'envoie pas
**Mesure** (sources FreeRADIUS v3.2.x : `radclient.c`, `radtest.sh`) : la commande `radclient` existe (`-c -f -h -q -r -s -S -t -v -x -4 -d`, commande `auth`) ; elle lit les paquets (liste d'attributs, lignes vides entre paquets) sur stdin ou dans un fichier, envoie une requete par paquet et par repetition, imprime les lignes d'en-tete par defaut, les listes d'attributs avec `-x`, `Expected Access-Accept got ...` et `No reply from server for ID ...`, le bloc `Packet summary:` et rend 1 si un paquet est perdu ou refuse. `radtest` n'a plus son propre moteur : il construit l'entree que `radtest.sh` envoie et lance `radclient -x` (une seule notation d'affichage, une seule boucle d'envoi).
**Restent** : (1) `acct` est implemente (paquet d'attributs libres envoye par `RadiusAccountingClient.sendAttributes`, repetitions, reponse imprimee) ; `coa` et `disconnect` sont implementes (port 3799 par defaut, `CoaClient.sendAttributes`, code d'attendu CoA-ACK / Disconnect-ACK, noms de valeur d'`Error-Cause` de `dictionary.rfc3576`/`rfc5176`) ; `status` est implemente (voir l'entree Status-Server) ; `auto` est refuse : il suppose un `Packet-Type` en entree, qui est ignore. (2) `-6`, `-b`, `-F`, `-D`, `-n`, `-p` et `-P tcp` sont refuses (pas de drapeau IPv6 dans l'agent, pas de verification Blast RADIUS, pas de cadence ni de parallelisme, pas de transport RADIUS/TCP cote client) ; `-P udp` est le transport par defaut et passe, toute autre valeur imprime l'usage comme `radclient.c`. (3) Un attribut du paquet que le dictionnaire du moteur ne connait pas fait echouer la commande (`Failed to parse attribute`) ; `Message-Authenticator` en entree est affiche et ignore (le client le calcule lui-meme). (4) Le second fichier de `-f a:b` (reponses attendues, filtre) est ignore, de meme que `Response-Packet-Type` et `Packet-Type` dans l'entree. (5) Les ports source sont fixes (49999 pour auth, 49998 pour acct et status, 49997 pour coa/disconnect) comme pour `radtest`, la socket de l'hote ne permettant pas un port source tire au hasard par requete. (6) Pour `acct`, les compteurs d'accounting du client (`Start`/`Stop`) ne sont pas mis a jour : la requete passe par `sendAttributes`, pas par une session de NAS.

### [freeradius] Status-Server (RFC 5997) : ce que le serveur ne fait pas encore
**Mesure** (sources FreeRADIUS v3.2.x : `listen.c` `rad_status_server`/`auth_socket_recv`/`acct_socket_recv`, `radius.c` `rad_packet_ok`/`code2ma`/`rad_verify`, `mainconfig.c`, `raddb/radiusd.conf.in`, `radclient.c`) : `security { status_server }` est lu (defaut `yes`) ; un Status-Server recu sur le port auth recoit un Access-Accept, sur le port accounting un Accounting-Response, chacun ne portant que `Message-Authenticator` ; un client inconnu est ignore en premier, puis `status_server = no` ecrit `Warning: Ignoring Status-Server request due to security configuration` dans radius.log ; un Status-Server sans `Message-Authenticator` ou avec un `Message-Authenticator` faux est jete. `radclient status` envoie la requete (Message-Authenticator en premier attribut, authentificateur aleatoire), attend Access-Accept sur 1812/1645, Accounting-Response sur 1813/1646, n'importe quelle reponse ailleurs.
**Restent** : (1) Les groupes `Autz-Type Status-Server` / `Acct-Type Status-Server` sont executes (sonde `probe-freeradius-status-server-group`), ainsi que le serveur virtuel `status` (port 18121) et les statistiques `FreeRADIUS-Statistics-Type` (sonde `probe-freeradius-status-statistics`, voir l'entree sites et ecoutes pour ce qui manque). (2) L'avertissement n'est pas imprime par `freeradius -X` (la trace ne porte que les paquets).

### [freeradius] sites et ecoutes : ce que `sites-enabled/` ne porte pas encore
**Mesure** (sources FreeRADIUS v3.2.x : `listen.c` `listen_init`/`listener_create`/`common_socket_print`/`status_socket_recv`, `raddb/radiusd.conf.in`, `raddb/sites-available/default` et `status`) : `radiusd.conf` inclut `sites-enabled/` ; chaque `server NOM { ... }` y est lu pour ses sections `listen` (`type` = `auth`, `acct`, `auth+acct`, `status` ; `ipaddr`/`ipv4addr` = `*` ou une adresse ; `port`, 0 = port du type ; `virtual_server`) et pour ses propres `client` (appliques aux ecoutes `status` de ce serveur) ; un `type` absent, inconnu ou connu du vrai serveur mais absent d'ici (`detail`, `proxy`, `coa`, `control`, `vmps`, `dhcp`, `auth+coa`, `auth+acct+coa`) est refuse avec fichier et ligne. Le site `default` livre sa premiere section `listen` a la ligne 59 comme la distribution ; `sites-available/status` est livre et s'active par un lien. Les ports, les adresses et le nom du serveur de `-X` (`Listening on ... bound to server ...`), de la collision (`Failed binding ...`, `fichier[ligne]: Error binding to port for ...`) et de `Ignoring request to ... from unknown client` viennent de la section lue.
**Restent** : (1) Les sections `authorize`, `authenticate`, `preacct`, `accounting`, `session` d'un site sont lues pour les NOMS de modules (et ceux d'un sous-bloc `Auth-Type`/`Autz-Type`/`Acct-Type`/`Post-Auth-Type`) : un module absent de sa section n'est pas execute (`files`, `preprocess`, `logintime`, `pap`, `chap`, `mschap`, `eap`, `radutmp`, `detail`, `acct_unique`) et `reject` dans `authorize` rejette ; l'ORDRE des modules et les codes de retour (`ok = return`, `reject = 1`...) ne sont pas evalues par cette entree ; `post-auth`, `pre-proxy`, `post-proxy` et `Post-Auth-Type REJECT` le sont (entrees suivantes et sonde `probe-freeradius-pre-post-proxy`) ; les sections `recv-coa`/`send-coa` sont lues pour leurs noms de modules seulement. Les constructions unlang `map` (la source 3.2 n'a qu'un fournisseur de `map`, `rlm_sql` : `map sql "SELECT ..." { Attr := field }` ; le module `sql` existe desormais par sa section et `%{sql:...}` (pilote `rlm_sql_oracle` seul, sur une vraie session Oracle Net vers l'instance Oracle du simulateur), la construction `map` reste refusee par son nom tant que les briques suivantes ne sont pas posees : (a) `sql` comme instruction de `authorize`/`post-auth`/`accounting`/`session` avec les requetes de `mods-config/sql/main/oracle/queries.conf` (`authorize_check_query`, `authorize_reply_query`, groupes, `SQL-User-Name`, variables `${authcheck_table}`, `%{integer:}`, `%l`), (b) la comptabilite (`accounting { reference = ... }`), (c) `read_clients`/`client_query`, `simul_count_query`, (d) `map sql`, (e) les reglages `pool {}`, `num_sql_socks`, `query_timeout`, `logfile` sont lus et gardes, aucun n'est evalue : une seule connexion est ouverte au premier usage et gardee jusqu'au rechargement ; les cles `*_table` et `*_query` sont lues sans effet jusqu'a (a)) et les modules du vrai serveur que le simulateur n'a pas (`sql`, `ldap`, `suffix`, `realm`, `expiration`, `unix`, `exec`, `attr_filter`, `digest`, `ntlm_auth`...) sont refuses avec fichier et ligne ; un module precede de `-` est ignore. Une section de traitement ne vaut que pour le serveur qui la contient, mais un meme module de deux serveurs partage ses fichiers (un seul `users`, un seul `hints`). (2) `ipv6addr` et `interface` sont acceptes sans effet (pas d'ecoute IPv6 ; une ecoute liee a une interface ecoute sur toutes) ; `limit {}`, `clients =`, `proto = tcp`, `tls {}`, `recv_buff`, `virtual_server` ailleurs que pour le nom ne sont pas lus. (3) Le site `default` livre ne contient pas les sections `listen` IPv6 de la distribution ni leurs lignes `Listening on auth address :: port 1812`. (4) Les `client` d'un serveur ne valent que pour ses ecoutes `status` : les ecoutes `auth` et `acct` utilisent `clients.conf`, ce que la distribution fait aussi tant qu'un serveur n'a pas de `clients =`, mais un `client` place dans un serveur d'authentification n'est pas ajoute a la liste globale comme `client_list` le fait. (5) Les statistiques d'une ecoute `status` sont servies pour les masques 1 (authentification) et 2 (comptabilite) avec les compteurs de `radmin` (sonde `probe-freeradius-status-statistics`, numeros lus dans `share/dictionary.freeradius` v3.2.x) ; les masques proxy (4 et 8) servent les compteurs globaux des home servers ; le masque interne (0x10) sert les heures de demarrage et de rechargement, les files (a zero : aucune file n'est modelisee) et les threads ; manquent l'histogramme `FreeRADIUS-Stats-Elapsed` (attribut TLV 198), le masque client (0x20) sert les compteurs d'un client designe par son adresse IPv4 (ou `FreeRADIUS-Stats-Error "No such client"`), la recherche par numero de client (`Stats-Client-Number`, rang dans la table, avec l'echo de l'adresse et du masque) ; manquent l'adresse IPv6 (`Stats-Client-IPv6-Address`) et le choix de la liste de clients par l'ecoute (`Stats-Server-IP-Address` / `Port`) ; le masque serveur (0x40) sert les compteurs d'une ecoute designee par adresse et port (`No such listener`, `No listener IP address supplied` sinon) ; le masque home server (0x80) sert les requetes en cours, l'etat (Idle, Alive, Zombie, Dead, Admin-Down) et les compteurs proxy des types demandes (erreurs de `stats.c` sinon), sans `Time-Of-Life` / `Time-Of-Death`, la fenetre EMA, les heures du dernier paquet ni la source `Stats-Server-Src-IP-Address`.

### [freeradius] RADIUS/TCP : ce que le flux ne porte pas encore
**Mesure** (sources FreeRADIUS v3.2.x : `listen.c` `tcp_socket_recv`/`dual_tcp_accept`/`client_listener_find`) : le serveur RADIUS/TCP n'a plus sa propre decision ; il ne fait que porter le flux et confie chaque requete (Access-Request, Accounting-Request, Status-Server) a l'agent qui decide deja pour UDP (`handleStreamRequest`) : liste de clients et secrets par client, fichier `users` et ses types de mots de passe, `Login-Time`, `Simultaneous-Use`, `Message-Authenticator`, journaux, `Reply-Message`, comptabilite. Les `addUser`/`removeUser`/`setSharedSecret` d'un serveur TCP agissent sur l'agent du meme appareil.
**Restent** : (1) Une requete par connexion (ouverture, requete, reponse, fermeture) : RFC 6613 permet plusieurs requetes sur un flux et `Status-Server` comme keepalive, que le client n'emploie pas. (2) Le client TCP n'envoie que du PAP (`authenticate`) : ni CHAP, ni accounting, ni Status-Server, ni EAP ; les deux dernieres voies du serveur ne sont donc exercees que par un appel direct. (3) `listen { proto = tcp }` sans `tls` est lu (port, adresse, `type`) : le listener TCP n'existe que declare et se ferme avec le demon ; `ipv6addr` lie le joker IPv6 (une requete sur une connexion TCP vers l'adresse IPv6 est servie, l'adresse IPv4 est refusee). (4) Un Access-Request relaye vers un realm n'est pas supporte sur le flux : la reponse du serveur d'origine repartirait en UDP (`proxy` n'a pas de chemin TCP).

### [freeradius] module preprocess : ce que `hints` et `huntgroups` ne font pas encore
**Mesure** (sources FreeRADIUS v3.2.x : `rlm_preprocess.c` `hints_setup`/`huntgroup_access`/`add_nas_attr`/`mod_authorize`, `raddb/mods-available/preprocess`, `raddb/mods-config/preprocess/hints` et `huntgroups`, `pairlist_read` pour l'erreur d'ouverture) : `mods-enabled/preprocess` donne les chemins (`modconfdir = ${confdir}/mods-config` est defini dans `radiusd.conf`) ; le fichier `hints` ajoute a la requete les items de reponse de chaque entree dont le nom est `DEFAULT` ou l'utilisateur et dont les items de controle correspondent (`Strip-User-Name` et `Fall-Through` ne sont pas ajoutes, `Fall-Through = Yes` continue), le fichier `huntgroups` nomme la premiere entree qui correspond (`Huntgroup-Name`) et refuse la requete si ses lignes indentees sont presentes et qu'aucune ne correspond (`Group` lit les groupes de la machine) ; un `NAS-IP-Address` absent est ajoute depuis l'adresse source. Les deux fichiers sont lus par le lecteur du fichier `users`.
**Restent** : (1) `with_alvarion_vsa_hack` est refuse a la lecture (le fournisseur 12394 n'est pas dans le dictionnaire du moteur) ; `with_cablelabs_vsa_hack` est accepte et ne fait rien, comme `cablelabs_vsa_hack` dans la source ; `with_cisco_vsa_hack` ne traite que les VSA Cisco que le dictionnaire connait et un `Cisco-AVPair` dont le nom interne est un attribut du dictionnaire. (2) Dans le fichier `users`, un `Suffix`/`Prefix` retire toujours la partie qui correspond : `Strip-User-Name = No` n'y est honore que dans `hints` et `huntgroups`. (3) `mod_preaccounting` (`preacct`) n'est pas execute : les hints et huntgroups ne s'appliquent pas a l'accounting. (4) Un rejet de huntgroup repond un Access-Reject comme un utilisateur inconnu (raison `unknown-user`), sans la ligne `No huntgroup access` que la distribution ecrit en debug. (5) Les attributs absents du dictionnaire du moteur, hors les attributs de controle internes (`Hint`, `Huntgroup-Name`, `Stripped-User-Name`), sont refuses par le lecteur ; le module n'est lu que dans `mods-enabled/preprocess` (pas d'instance nommee). (6) `Packet-Src-IPv6-Address`, `Packet-Dst-IPv6-Address`, `Request-Processing-Stage` et `Response-Packet-Type` ne sont pas evalues.

### [freeradius] trace par requete de `freeradius -X` : ce qu'elle ne montre pas encore
**Mesure** (sources FreeRADIUS v3.2.x : `auth.c` `rad_virtual_server`/`rad_check_password`, `modules.c`, `modcall.c`, `rlm_pap.c`, `rlm_chap.c`, `rlm_files.c`, `rlm_logintime.c`, `rlm_eap.c` ; AUCUNE transcription reelle d'une session `-X` n'etait accessible d'ici : le texte est construit depuis les sources, comme les autres traces de ce depot, et son indentation suit `RINDENT` de modcall) : pour un Access-Request PAP ou CHAP, la trace imprime `Virtual server <nom> received request`, les attributs, `server <nom> {`, `# Executing section authorize from file <fichier> line <n>`, la section avec ses modules DANS L'ORDRE DU SITE LU, le code de retour de chacun (`[files] = ok`...) et les lignes que le module ecrit (`files: ... Matched entry alice at line 1`, `logintime: ...`), `} # authorize = updated`, `Found Auth-Type = PAP`, le bloc `Auth-Type` avec ses lignes `pap:`/`chap:` et son code, `Failed to authenticate the user` ou `No Auth-Type found: rejecting the user via Post-Auth-Type = Reject`, `} # server <nom>` et `Virtual server sending reply` ; les modules absents d'une section n'y figurent pas.
**Restent** : (1) Les requetes Status-Server et proxifiees n'ont pas ce bloc (EAP-TLS, PEAP et TTLS l'ont, PEAP avec EAP-MSCHAPv2 (type 26) en interne par defaut comme la source, EAP-MD5 si `default_eap_type = md5` : `eap { default_eap_type = tls|peap|ttls tls-config ... }` est lu, un EAP-Message de plus de 253 octets est repartis sur plusieurs attributs (RFC 3579 §3.1) et `fragment_size` vaut 1024 par defaut, la conversation fragmentee est tracee avec les lignes `(TLS) EAP ...` d'`eaptls_verify` ; restent absents les niveaux de debug 3 (ligne des flags, `[eaptls process]`), les `cache`, `ocsp`, `check_crl`, `cipher_list`, `tls_min_version`/`tls_max_version` et `virtual_server` du module `eap`) (EAP-MD5 a le sien : authorize `eap` puis le groupe `authenticate` avec `Peer sent packet with method`, `Calling submodule eap_md5`, `Issuing MD5 Challenge`, `Sending EAP Request|Success|Failure`, `EAP session adding &reply:State`, `Previous EAP request found for state`, `Freeing handler` ; l'ordre est lu dans les sources, les lignes `Expiring EAP session`/`Finished EAP session` et la politique `eap` de la 3.2 n'y figurent pas) (MS-CHAPv2 a le sien : `Found MS-CHAP attributes`, `Auth-Type MS-CHAP`, `Creating challenge hash`, `Client is using MS-CHAPv2`, `Adding MS-CHAPv2 MPPE keys` ou `MS-CHAP2-Response is incorrect` ; MS-CHAPv1, `NT-Password` absent et `post-auth` n'y figurent pas) (seuls les paquets recus et envoyes sont traces) ; une requete d'accounting a le sien (`preacct` puis `accounting`, `[module] = code`, `} # section = code`), sans les lignes propres a `detail` (`EXPAND`, chemin developpe) ni la politique `acct_unique`, et sans les requetes Accounting-On/Off ni le cas du doublon renvoye depuis le cache. (2) `post-auth` (dont `Post-Auth-Type REJECT`, `Using Post-Auth-Type Reject`), `policy filter_username`, les sections `session` et `preacct`/`accounting` ne sont pas tracees, et `Using Session-Type`/`Multiple logins` non plus. (3) Le code de retour d'une section est le plus prioritaire de ses modules (reject > userlock > fail > invalid > handled > updated > ok > notfound > noop), pas la table d'actions par defaut de `modcall.c` ; `Matched entry` imprime le chemin du fichier `users` du simulateur et non `mods-config/files/authorize`. (4) `Waking up in N seconds.` et `Cleaning up request packet ID` (`cleanup_delay`) ne sont pas imprimes ; les attributs apparaissent deux fois (paquet recu puis `Virtual server ... received request`), comme les deux appels de la source, sans avoir verifie que la 3.2 les affiche tous deux.

### [freeradius] unlang : ce que `update` et `if` ne font pas encore
**Mesure** (sources FreeRADIUS v3.2.x : `modcall.c` MOD_UPDATE/MOD_IF/MOD_ELSIF/MOD_ELSE et ses lignes de debug, les actions par defaut des codes de retour, `map.c`, `evaluate.c`, `doc/unlang`) : la section `authorize` d'un site est un PROGRAMME execute dans l'ordre sur un contexte de requete (listes `request`, `control`, `reply`) : `update request|control|reply|config { Attr op valeur }` (`=` ajoute si absent, `:=` remplace, `+=` ajoute), `if`/`elsif`/`else` avec conditions (`==` `!=` `<` `>` `<=` `>=` `=~` `!~` avec `/regex/`, `&&`, `||`, `!`, parentheses, un attribut seul comme test d'existence, references `&Attr`, `&liste:Attr`), les mots `ok`/`reject`/`noop`/`fail`/`handled`/`invalid`/`userlock`/`notfound`/`updated` comme instructions, et les modules (`preprocess`, `chap`, `mschap`, `eap`, `files`, `logintime`, `pap`) qui lisent et ecrivent le meme contexte : `update control { Cleartext-Password := "x" }` fournit le mot de passe, `update control { Auth-Type := Reject }` refuse, `update request` est vu par le fichier `users` ; `reject`, `fail`, `userlock`, `invalid` et `handled` arretent la section, `ok`/`noop`/`updated` non. La trace `-X` imprime les instructions comme `modcall.c` (`if (...) {`, `if (...)  -> TRUE|FALSE`, `update reply {`, `&reply:Attr := "v"`, `} # update reply = noop`, la ligne de fermeture seulement pour une branche prise).
**Restent** : (1) `authorize` et `post-auth` sont des programmes (`post-auth` s'execute apres la decision : la section pour une requete acceptee, seulement le groupe `Post-Auth-Type REJECT` pour une requete rejetee, et ce qu'ils mettent dans la liste `reply` est ce qui part) ; `preacct` et `accounting` sont aussi des programmes (une requete d'accounting a UN contexte : `preprocess`, `acct_unique`, `detail`, `radutmp` le lisent et l'ecrivent dans l'ordre du site, `update request` change ce que `detail` ecrit et ce que `radutmp` enregistre, `reject`/`fail` en `preacct` supprime la reponse) ; `authenticate` est un programme par groupe `Auth-Type <nom>` (unlang et modules `pap`, `chap`, `ok`, `reject`, `noop`, instances `realm` ; `update control { Auth-Type := Nom }` selectionne un groupe de l'operateur ; ok/handled/updated authentifient, le reste echoue) pour les requetes PAP, CHAP et les groupes de l'operateur ; EAP-MD5 passe par un groupe `Auth-Type eap` ecrit par l'operateur (le `eap` nu du site livre reste le module du moteur et sa trace propre ; le groupe encadre la decision finale de toute conversation EAP, y compris EAP-TLS, PEAP et TTLS (sonde `probe-freeradius-authenticate-eap-tls-group`) ; les tours Access-Challenge intermediaires ne le traversent pas) ; MS-CHAP (groupe `Auth-Type MS-CHAP`) y passe, un groupe qui n'appelle pas `pap`/`chap`/`mschap` ne verifie pas le mot de passe (la liste de noms de modules ne decide plus), un groupe `Auth-Type` n'est pas cherche pour `Accept`/`Reject`, une instruction directement dans `authenticate` est refusee ; `session` est un programme (`radutmp` compte les sessions de l'utilisateur ; seul un resultat `ok` du programme declenche le refus quand le compte atteint le maximum, tout autre code laisse passer, comme `process_checksimul`) ; seules `radutmp`, `ok`, `reject`, `noop` et l'unlang y existent, sans la distinction du multilink (`simul_mpp`). Dans `accounting`, la liste `reply` n'est pas lue (la reponse est un Accounting-Response vide), le Status-Server execute son groupe `Autz-Type`/`Acct-Type Status-Server` (sans `authorize`/`accounting` entiers ; ni statistiques `FreeRADIUS-Statistics-Type`) (l'Accounting-On/Off les execute desormais, apres la fermeture des sessions du NAS), et la trace `-X` ne les imprime pas. `post-auth` tourne pour PAP, CHAP, MS-CHAPv2 et EAP-MD5 (pas pour un Access-Challenge, ni pour un chemin proxifie) ; aucun module n'y est implemente (`reply_log`, `exec`, `sql`, `remove_reply_message_if_eap`... refuses). (2) Les expansions `%{Attr}`, `%{liste:Attr}` et `%{%{A}:-B}` (le meme expanseur que le module `detail`) sont evaluees dans les valeurs entre guillemets d'`update` et des conditions ; `switch`/`case` (avec le cas par defaut), `return`, `group`, `redundant`, `load-balance` (un fils par requete, en rotation et non au hasard) et `redundant-load-balance` tournent, ainsi que la table d'actions d'un module (`files { noop = return }` : `return`, `continue` et `reject` ; une priorite numerique est refusee) et les fonctions `%{toupper:}`, `%{tolower:}`, `%{strlen:}`, `%{md5:}`, `%{sha1:}` ; `%{sql:...}` et les autres fonctions, les expansions hors d'une chaine, les backticks, `map` ne sont pas implementes (refus avec fichier et ligne) ; la liste `session-state` est lue et ecrite (`update session-state`, `&session-state:Attr`, `foreach`) et gardee d'un Access-Request a l'autre d'une meme conversation, retrouvee par le `State` de l'Access-Challenge qui la porte et abandonnee quand la conversation se termine (aucun nom d'attribut n'est controle, comme pour `control`) ; elle n'est pas gardee par un Access-Challenge qui n'est pas un tour EAP, ni sur le flux RADIUS/TCP ; `foreach` (jusqu'a 8 niveaux, `Foreach-Variable-N`, copie de la liste) et `break` sont executes ; le texte de trace de `switch`/`case` et des groupes est lu dans la documentation, pas dans une capture. (3) Une comparaison dont l'attribut est absent est fausse pour tous les operateurs (y compris `!=`) : mesure non verifiee contre un vrai serveur. (4) Un `else if (...) {` sur une ligne et un `} elsif (...) {` apres la fermeture sur la meme ligne ne sont pas lus (une instruction par ligne). (6) Les conditions sur un attribut de fournisseur (`&Cisco-AVPair`) et les noms d'attribut absents du dictionnaire du moteur sont refuses dans `update` ; dans une condition ils valent "absent".


### [freeradius] proxy.conf et module realm : ce qui n'est pas encore fait
**Mesure** (sources FreeRADIUS v3.2.x : `rlm_realm.c` `check_for_realm`, `raddb/proxy.conf`, `realms.c`) : `proxy.conf` (inclus par `radiusd.conf`) est lu : `home_server` (`ipaddr`/`ipv4addr`, `port`, `secret`, `type`, `response_window`, `proto = udp`), `home_server_pool` (`type`, `home_server`), `realm` (`auth_pool`, `nostrip`, `authhost`/`secret`, nom `~regex`, `DEFAULT`, `NULL`, `LOCAL`). Les instances `suffix` (dernier `@`) et `ntdomain` (premier `\`) du module `realm` se placent dans `authorize` ; elles posent `Stripped-User-Name` et `Realm`, tracent `Looking up realm`/`Found realm`/`Adding ...`/`Proxying request from user X to realm Y`/`Authentication realm is LOCAL`, et la requete est relayee au home server par UDP reel (mot de passe rechiffre avec le secret du home server). Les cles qu'on ne sait pas honorer sont refusees avec fichier et ligne (`proto tcp`, `max_outstanding`, `coa`...).
**Restent** : (1) `fail-over` bascule sur le home server suivant a l'expiration de `response_window` (un serveur muet devient `zombie` puis `dead` apres `zombie_period`, un pool `fail-over` saute un serveur `dead` jusqu'a `revive_interval`, `ping_interval` borne l'etat `alive` ; `status_check = status-server` envoie un vrai Status-Server toutes les `check_interval` a partir du premier silence et rend le serveur `alive` apres `num_answers_to_alive` reponses consecutives ; `status_check = request` (qui demande `username`/`password`) est refuse ; les sondes ne partent que d'un serveur deja muet, jamais d'un serveur `unknown` jamais interroge) ; `load-balance` tourne, les autres types (`client-balance`, `keyed-balance`) se comportent comme `load-balance`. (2) `acct_pool`/`accthost` sont lus et l'accounting d'un realm est relaye (port d'accounting = port + 1 pour `auth+acct`, `port` pour `acct`) sans etre comptabilise sur le relais : les sections `accounting` et `post-proxy` ne tournent pas sur la reponse, le `detail`/`radutmp` du relais ne voient donc pas la session ; `pre-proxy` et `post-proxy` tournent (programmes unlang, listes `proxy-request` et `proxy-reply`, `reject`/`fail` refuse la requete ou transforme la reponse en Access-Reject, une requete d'accounting rejetee est abandonnee) mais aucun module n'y est implemente hors `suffix`/`ntdomain`, et les attributs ajoutes a `proxy-request` ne sont pas reecrits par `Proxy-State` ; pas de Proxy-State, pas de `default_fallback` ; le `Proxy-State` est gere (recopie par le serveur, ajoute puis retire par le relais, la valeur du relais etant le numero de requete et non l'empreinte signee de la source). (3) La trace `-X` d'une requete proxifiee imprime les sections `pre-proxy`/`post-proxy` mais pas `Proxying request ... to home server` ni la reponse recue du home server.

### [freeradius] radmin et listener de controle : ce qui n'est pas encore fait
**Mesure** (sources FreeRADIUS v3.2.x : `radmin.c`, `command.c` `command_show_clients`, `raddb/sites-available/control-socket`) : `listen { type = control socket = ... }` (au niveau racine ou dans un `server`) est lu ; `sites-available/control-socket` est livre et non active ; `radmin -f <socket> -e "show client list [verbose]"` repond depuis la table des clients du serveur, sans `-f` la socket est lue dans la configuration (`Could not find control socket in ...`), et un serveur sans listener repond l'erreur `Failed connecting to` avec l'indication de `ln -s`.
**Restent** : (1) seules `show client list [verbose]`, `show client config <ipaddr> [udp|tcp]` (l'option `listen` est refusee ; le suffixe de `Failed parsing IP address` n'est pas reproduit), `show home_server list [all]`, `show home_server state`, `stats client auth|acct [<ipaddr>]` (compteurs reels ; `dup` (reemission), `invalid` (adresse qui n'est pas un client), `malformed` (datagramme non RADIUS) et `unknown_types` (code qui n'a rien a faire sur le port) sont comptes dans les statistiques globales ; `dropped` compte une requete d'accounting terminee par le programme (`reject`/`fail` en `preacct` ou `accounting`) et une requete proxifiee qu'aucun home server (ni repli) n'a repondue, jamais une requete repondue (une requete a Message-Authenticator faux va dans `bad_authenticator`, comme `stats.c`), `conflicts` et `unresponsive_child` restent a 0 faute d'evenement correspondant (pas de requete a une deuxieme ecoute avec la meme cle pendant qu'une autre tourne, pas de thread qui ne repond plus) et `no_records` aussi dans ces formes-la : c'est un compteur du proxy (voir `stats home_server`), pas du detail, `elapsed.*` place tout dans `1us` car le traitement ne prend aucun temps simule, `listen` est refuse), `set home_server state <ip> <port> alive|dead|down`, `exit` et `quit` sont executees ; les autres commandes de la vraie table (`show module config <name>` (execute pour les quatre modules que le simulateur charge : `detail`, `preprocess`, `realm`, `eap` ; `methods`, `flags`, `status` et `show version` sont executes ; la liste `show module list` ne nomme que les modules du simulateur qui ont une section de configuration : detail, preprocess et les instances realm ; pap, chap, files... d'une vraie liste n'y figurent pas), `stats threads` (execute : `threads_active` vaut 0 faute de worker occupe, `threads_total` est ce que le gestionnaire du pool regle pour un pool au repos a l'instant de la question (`start_servers`, `min_spare_servers`, `max_spare_servers`, `cleanup_delay`, un thread retire par seconde), `threads_max` vaut `max_servers` ; `max_requests_per_server` non nul et `auto_limit_acct = yes` sont refuses) (`stats socket <ip> <port>` et `stats queue` sont executes : compteurs tenus par listener, file vide car chaque requete est traitee dans l'appel qui la recoit ; `show config <chemin>` est execute) (`stats home_server auth|acct|<ip> <port>` est execute avec requests, responses, accepts, rejects, challenges, timeouts, outstanding ; `dup`, `invalid` et `malformed` du proxy restent a 0 (le proxy ne recoit que des reponses de home server valides), `no_records` compte, dans les statistiques globales du proxy, une reponse d'un home server deja contacte qui ne correspond a aucune requete en cours (tardive ou jamais sollicitee ; pas dans celles d'un home server precis, comme la source quand le socket de proxy n'est pas dedie : `unauth_proxy_responses` n'existe pas), et `bad_authenticator` une reponse dont la signature est fausse, `coa`/`disconnect` et les options `tcp`/`src` sont refuses), `set ...` hors home_server, `debug ...`, `add/remove client`, `hup`, `inject`, `terminate`, `help`) repondent `not implemented in this simulator` ; (2) le mode interactif (stdin), `-i`, `-n`, `-s`/`-S` (radmin sur TCP), `-D`, `-E` et `-d` hors de `/etc/freeradius/3.0` sont refuses ; (3) `uid`, `gid` du listener de controle sont refuses ; `mode` est evalue (defaut `ro` comme la source ; `ro`, `read-only`, `rw`, `read-write` ; `set ...` refuse en lecture seule avec le texte de la source) ; (4) la socket n'est pas un fichier du VFS : `ls` ne la voit pas et ses permissions ne sont pas evaluees ; (5) `show client list verbose` n'imprime pas `virtual_server`, `src_ipaddr`, `dynamic`, `tls` ni les clients propres a un serveur virtuel.

### [freeradius] radzap : ce qui n'est pas encore fait
**Mesure** (source FreeRADIUS v3.2.x `src/main/radzap`, script `/bin/sh`) : `radzap` est livre tel quel dans `/usr/bin/radzap` et s'execute sur l'interprete du simulateur ; il s'appuie sur `radwho -ZR` et `radclient -f -`, qui envoie un vrai Accounting-Request Stop au serveur. Pour cela, une commande de la forme script (`#!`) trouvee dans le PATH est maintenant executee comme un script (jumeau asynchrone du dispatcher), et `radclient -f -` lit le tube.
**Restent** : (1) `radzap -d` et `-D` sont transmis a `radwho`/`radclient` qui ignorent le repertoire de configuration (seul `/etc/freeradius/3.0` existe) ; (2) le tube vers `radclient` d'un `radwho -ZR` sans session affiche `radclient: Nothing to send.` et sort en 1, comme le vrai ; (3) un script du PATH n'est reconnu que si son premier octet est `#!` (un script sans shebang n'est pas lance par son nom nu, la ou bash le lancerait comme script `sh`).

### [freeradius] RadSec (RADIUS sur TLS) : ce qui n'est pas encore fait
**Mesure** (RFC 6614, `raddb/sites-available/tls`) : un `listen { type = auth+acct port = 2083 proto = tcp tls { private_key_file certificate_file ca_file require_client_cert private_key_password } }` ouvre un vrai serveur TLS 1.3 sur la pile TCP simulee (`RadSecTransport.ts`, un seul codec RADIUS, `TlsServerSession`/`TlsServerChannel`) : poignee de main, verification du certificat client contre `ca_file`, paquets RADIUS en flux, plusieurs requetes par connexion, secret constant `radsec` ; le listener n'ecoute pas en UDP ; les fichiers sont verifies a la lecture de la configuration ; une cle `tls` non geree est refusee en la nommant.
**Restent** : (1) cote client/proxy : `home_server { proto = tcp tls { private_key_file certificate_file ca_file } }` relaye Access-Request et Accounting-Request en RadSec (secret impose `radsec`, port 2083, une entree dans `show home_server list` avec proto tcp, une poignee de main qui echoue vaut un serveur muet) la connexion est gardee ouverte et reutilisee par home server et port (rouverte si elle est tombee ou si le home server a redemarre), `proto = tcp` sans `tls` (RADIUS/TCP proxifie) reste refuse, et aucune commande ne parle RadSec (`radclient` de la 3.2 n'en parle pas non plus : le sondage utilise l'aide `radSecExchange`) ; (2) `client { proto = udp|tcp|tls|radsec|* }` decide de la correspondance selon le transport (`client_find`), un client `tls` n'est servi qu'en TLS et son secret vaut `radsec` par defaut ; une section `tls { }` propre a un client (client.c, listen.c : `client->tls` remplace celle du listener) est lue et evaluee avec la meme grammaire que celle du listener (certificat, CA, versions, `check_cert_*`) ; le vrai serveur ne tire pas de nom de client du certificat ; (3) `tls_min_version`/`tls_max_version` (defaut de la source : 1.2 a 1.2), `check_cert_cn` (valeur litterale) et `check_cert_issuer` sont evalues sur le serveur et sur le home_server, ainsi que `check_crl` et `allow_expired_crl` (CRL lue dans `ca_file`, mode strict sur le certificat du pair ; aussi dans le `tls-config` du module `eap`) ; `cipher_list` (suites TLS 1.2 et moins) et `cipher_suites` (TLS 1.3) sont passes a la pile TLS ; `ocsp { enable url override_cert_url use_nonce timeout softfail }` du `tls` d'un listener ou d'un client est evalue (requete HTTP reelle sur le fil vers le repondeur, `openssl ocsp -port` par exemple ; seul un nom d'hote ne s'y resout pas : l'URL doit porter une adresse IP) ; `verify_depth` (nombre de certificats intermediaires), `check_all_crl` et `ca_path` (repertoire lu a cote de `ca_file`, sur le listener et la section d'un client) sont evalues ; `dh_file` (groupe DH des suites DHE de TLS 1.2, sur le listener et la section d'un client) est evalue ; `ca_path_reload_interval` (relecture de `ca_path` au premier TLS apres l'intervalle) est evalue ; `cache { enable lifetime }` du listener RadSec est evalue (la pile emet un ticket apres une poignee de main complete, avec la duree du cache, le client le presente et reprend ; un ticket ne sert qu'une fois) ; restent absents `name`, `persist_dir` et `max_entries` (refus nomme), la reprise cote EAP est servie pour EAP-TLS simple (`tls-config { cache { enable lifetime } }` du module `eap` : le serveur livre le `NewSessionTicket` dans un tour EAP de plus avant le succes, RFC 9190 section 2.1.2, le pair l'acquitte, puis la presente et reprend en moins de tours ; un ticket ne sert qu'une fois) ; PEAP et TTLS recoivent leur ticket apres l'acceptation de la methode interne (jamais pour une authentification interne echouee), le ticket porte l'utilisateur interne authentifie et une reprise saute la phase interne et agit comme cet utilisateur ; restent absents l'etat `session-state` du vrai serveur (attributs de controle et de reponse conserves d'une session a l'autre), (la reprise PSK avec certificat client, TLS mutuel, est servie : le ticket garde la chaine verifiee du premier certificat ; une connexion proxy reconstruite reprend avec le ticket de la precedente), et `check_cert_cn` avec une expansion `%{...}` est refuse (une poignee de main n'a pas de requete) ; (4) pas de trace `-X` ni de journal propre aux connexions RadSec (`TLS connection accepted`), et Status-Server sur 2083 n'est pas verifie ; (5) un paquet mal forme ferme la connexion sans message.

### [freeradius] radsniff : ce qui n'est pas encore fait
**Mesure** (source FreeRADIUS v3.2.x `radsniff.c`/`radsniff.h`) : `radsniff [-x]* [-q] [-s secret] [-c n] [-p port] -- fichier.pcap` lit les captures ecrites par `tcpdump -w` (les datagrammes RADIUS y portent leurs vrais octets) et imprime pour chaque paquet `<heure> (<n>) <Code> Id <id> <fichier>:<client>:<port> -> <serveur>:<port> +<ecoule>` (reponse : `<-` et `+<latence>` de sa requete, `** noreq **` sans requete), les attributs et `Authenticator-Field` au niveau `-x`, le mot de passe dechiffre seulement avec `-s`.
**Restent** : (1) la capture en direct (`-i`, `-a`, `-m`) est refusee : le simulateur n'a pas de capture continue qu'une commande puisse suivre (ecrire avec `tcpdump -w`, relire avec `radsniff -- fichier`) ; (2) `-w`, `-S`, `-f`, `-e`, `-l`, `-L`, `-r`/`-R` (filtres d'attributs), `-W`/`-T` (statistiques et delai de perte), `-t`, `-P`, `-C`, `-d`/`-D` sont refuses ; (3) au-dela de `-xx` (vidage hexadecimal) est refuse ; (4) l'appariement requete/reponse se fait sur l'identifiant et les extremites, sans detection des retransmissions (`rtx`) ni des identifiants reutilises (`reused`) ; (5) seul Ethernet/IPv4/UDP est lu : IPv6, 802.1Q et le RADIUS sur TCP/TLS ne sont pas decodes ; (6) le nom de l'interface affiche est le chemin du fichier lu (non verifie contre un vrai `radsniff -- fichier`).

### [freeradius] IPv6 : ce qui n'est pas fait
**Mesure** : le serveur sert l'IPv6 pour l'authentification et l'accounting UDP : `listen { ipv6addr = :: }` (ou une adresse) lie le listener en IPv6 (`ipaddr = *` reste IPv4 : un listener ne sert que sa famille, verifiee a la reception), une section `client` ecrite `ipv6addr` (ou `ipaddr` avec une adresse IPv6, prefixe jusqu'a 128) est comparee a la source par plus long prefixe dans sa famille, la reponse repart en IPv6 avec le Response Authenticator habituel, `show client list` ecrit un client IPv6 sans `/128`, une adresse d'une autre famille que la cle est refusee avec les mots de la source. `RadiusServerAgent` et `ClientTable` manipulent maintenant l'adresse du pair (IPv4 ou IPv6).
**Restent** : (1) `radclient` (acct, status, auth PAP/CHAP, serveur ecrit `adresse`, `[adresse]:port` ou nu) envoie en IPv6 ; les chemins CHAP, MS-CHAPv2 et EAP (un tour) du client d'authentification emettent en IPv6 ; `coa`/`disconnect` joignent un NAS en IPv6 (`radclient fd00::1 disconnect`, le routeur Cisco ou Huawei ecoute le 3799 sur ses datagrammes IPv6 locaux et repond en IPv6) ; le NAS Cisco (`radius server NOM / address ipv6 X`) authentifie aupres d'un serveur IPv6 par le meme client RADIUS que l'802.1X (`Dot1xAgent`), et un serveur FreeRADIUS repond depuis l'adresse a laquelle la requete a ete envoyee ; le client RADIUS d'un routeur Huawei joint aussi un serveur IPv6 (authentification et comptabilite, `NAS-IPv6-Address`), mais ce routeur n'a aucune commande de configuration RADIUS : le client se configure par l'agent ; reste en IPv4 la forme `radius-server host` (adresse IPv4 seulement), le client RADIUS des routeurs Huawei ; la comptabilite du NAS (Acct-Start, interim, Acct-Stop) joint un serveur IPv6 sans `NAS-IP-Address` (le datagramme n'a pas de source IPv4) et avec `NAS-IPv6-Address` (RFC 3162, l'adresse que l'hote choisirait a l'emission, depuis laquelle le datagramme part ; le client d'authentification l'ecrit pour le PAP/CHAP simple, les tours EAP et MS-CHAPv2 ; le tour MS-CHAPv2 n'a pas de sonde propre : il emprunte la meme fonction que le tour EAP) ; la machine doit deja connaitre le voisin IPv6 du serveur (un premier datagramme vers un voisin non resolu n'est pas emis par l'hote : `ping -6` d'abord) ; le listener `status` IPv6 est servi ; (2) un `home_server` `ipv6addr` (ou `ipaddr` IPv6) est proxifie : le proxy emet depuis une socket IPv6 qu'il lie sur un port ephemere, apparie la reponse par identifiant, authenticateur et source, la compte (`stats home_server`, `show home_server list|state`) et sonde (`status_check`) comme en IPv4 ; un listener IPv4 et un listener IPv6 du meme port partagent une socket de l'hote ; restent en IPv4 la forme ancienne `authhost = hote:port` d'un realm, l'attribut `NAS-IP-Address` ajoute par le proxy (rien en IPv6) ; (3) RadSec en IPv6 est servi et proxifie (listener `ipv6addr = ::` avec `tls { }`, `home_server` `proto = tcp` `ipv6addr` en TLS mutuel, connexion reutilisee, client `proto = tls` ecrit `ipv6addr`) ; RADIUS/TCP simple (`proto = tcp` sans `tls`) reste IPv4 : son listener est a port fixe et n'est pas lu comme une section `listen` ; (4) le listener `status` et la socket de controle n'ont pas de variante IPv6 ; (5) la source de la reponse IPv6 est choisie par l'hote (route), pas fixee par `src_ipaddr` du client.
### [freeradius] rlm_sql : ce qui n'est pas fait
**Mesure** (source FreeRADIUS v3.2.x `src/modules/rlm_sql/rlm_sql.c`, `raddb/mods-config/sql/main/oracle/queries.conf`) : le module est charge (driver `rlm_sql_oracle` sur une vraie session Oracle Net, validation des reglages), `%{sql:...}` evalue et valide a l'ecriture (commit apres chaque instruction de modification, comme `OCI_COMMIT_ON_SUCCESS`), `sql` dans `accounting` execute les requetes de `accounting { type { start|stop|interim-update|accounting-on|accounting-off { query = ... } } }` dans l'ordre (la premiere qui affecte une ligne met fin au traitement) et `sql` dans `post-auth` execute les `query` de `post-auth { }` (journal `postauth_table`, `%{reply:Packet-Type}` Access-Accept ou Access-Reject selon la section ou le groupe `Post-Auth-Type REJECT`, sonde `probe-freeradius-sql-postauth`) et `read_clients` charge les NAS de la table `nas`, et `sql` dans `session` compte les sessions ouvertes par `simul_count_query` (sonde `probe-freeradius-sql-session`) et `sql` dans `authorize` lit les lignes `id, username, attribute, value, op` des requetes `authorize_check_query`, `authorize_reply_query`, `group_membership_query`, `authorize_group_check_query`, `authorize_group_reply_query` pour en faire les memes entrees que le fichier `users` (sondes `probe-freeradius-sql-accounting` et `probe-freeradius-sql-authorize`).
**Restent** : (1) `simul_verify_query` est evaluee (sonde `probe-freeradius-sql-session`) : un NAS inconnu ou de type `other` est cru sur parole comme `rad_check_ts` de `session.c`, un autre type lance `checkrad`, un script que le simulateur ne modelise pas : le module echoue. `delete_stale_sessions` n'agit que sur `rad_check_ts = 0`, que aucun type de NAS pris en charge ne rend : accepte, sans rien a supprimer. Le signalement multilink (`[MPP attempt]`, exemption par `Port-Limit`) est rendu; (2) les groupes et les profils suivent `mod_authorize` et `rlm_sql_process_groups` de `rlm_sql.c` (v3.2.x, lu) : groupes lus si `Fall-Through = Yes` ou (`read_groups` et pas de Fall-Through), la boucle ne continue que tant que le Fall-Through du groupe est Yes, puis le profil (User-Profile, sinon `default_user_profile`) est traite comme un NOM D'UTILISATEUR dont `group_membership_query` donne les groupes (sondes `probe-freeradius-sql-authorize` et `-profiles`) ; les attributs de reponse des entrees sont appliques par la grammaire du fichier `users` (ajout), la ou `radius_pairmove` remplace pour `:=` ; (3) la construction `map` n'existe PAS dans FreeRADIUS 3.2.x (`src/main/modcall.c` ne la connait pas, `rlm_sql.c` de la branche `v3.2.x` n'a aucun `map_proc`) : elle vient de la 4.0 ; le simulateur vise 3.0/3.2 et la refuse comme le vrai serveur (`Failed to find "map" as a module or policy.`) ; `read_clients` lit `client_query` au demarrage et au rechargement avec la grammaire de clients.conf (sonde `probe-freeradius-sql-read-clients`), mais la colonne `server` (serveur virtuel du client) n'est evaluee que pour refuser un serveur inexistant (le client rejoint la liste globale sinon, meme si le premier listener du serveur nomme une liste `clients =`), un nom d'hote (`ipaddr`, nom de section `client`, `nasname`) est resolu par le resolveur synchrone de la machine (`executor.resolvedHost` : `/etc/hosts` et NSS), sonde `probe-freeradius-client-hostname` ; un nom que seul un serveur DNS connait reste refuse (`Failed parsing client address`) : le vrai serveur le resout par DNS a la lecture, et `loadConfig` est synchrone et appele par huit chemins (demarrage, rechargement, `-C`, `-XC`...), donc il faut pre-resoudre les noms au point d'entree asynchrone, dans `executor.resolvedNames` a la maniere de Linux ; (4) `pool { spare }` et `cleanup_interval` sont evalues comme le gestionnaire de `fr_connection_pool_check` (connection.c) : a chaque requete, au plus une fois par seconde, une connexion est ouverte sous `spare`, ou fermee au-dessus (et au-dessus de `min`) pas avant `cleanup_interval` secondes apres la derniere ouverture, le delai croissant a chaque fermeture ; la file de connexions en attente (`pending`, `max_pending`) n'est pas modelisee, une ouverture etant immediate. `start`, `min`, `max`, `uses`, `lifetime`, `retry_delay` et `idle_timeout` (et les noms 3.0 `num_sql_socks`, `max_queries`, `lifetime`, `connect_failure_retry_delay`) sont evalues (sondes `probe-freeradius-sql-pool` avec horloge injectee et `probe-freeradius-sql-pool-sessions` sur `V$SESSION`).

### [oracle] Data Guard Broker : formes de `dgmgrl` que le simulateur refuse encore
**Mesure** (paire reelle 19.9.1, primaire ORCLCDB et standby ORCLSTB, et le texte de `help <commande>` de dgmgrl 19c, que le simulateur affiche mot pour mot) : le demarrage du broker, CREATE/ADD/ENABLE/DISABLE/REMOVE, EDIT ... SET PROPERTY/STATE/PROTECTION MODE, SHOW, VALIDATE DATABASE, SWITCHOVER, FAILOVER, REINSTATE, le fast-start failover, ses conditions et l'observateur suivent la capture. **Restent**, annonces par `help` et refuses comme une erreur de syntaxe : `EDIT ... RESET PROPERTY`, `EDIT ... RENAME TO`, `EDIT ... SET PARAMETER`, `CONVERT DATABASE`, `MIGRATE`, `EXPORT`/`IMPORT CONFIGURATION`, `SPOOL`, les variantes de `VALIDATE` autres que `DATABASE`, `SHOW CONFIGURATION LAG` et `WHEN PRIMARY IS`, `START OBSERVING`, les membres `FAR_SYNC` et `RECOVERY_APPLIANCE`, `ENABLE FAST_START FAILOVER OBSERVE ONLY`. **Pourquoi** : chacune demande sa propre capture sur une paire de bases (la grammaire est connue, pas les sorties), et far sync, la standby snapshot (`CONVERT`) et la mise a jour (`MIGRATE`) sont des sous-systemes qui n'existent pas encore. Le contenu des fichiers `dr1`/`dr2` et des standby redo logs reste une etiquette ; `ORA-16636` (STOP OBSERVER avec la cible en erreur) et `ORA-16698` (membre ajoute dont LOG_ARCHIVE_DEST_n porte deja SERVICE) ne sont pas produits.

### [logind] loginctl : ce qui n'est pas encore fait
**Mesure** (source systemd v255 `src/login/loginctl.c`, `logind-dbus.c`, `logind-session-dbus.c`, `logind-user-dbus.c`, `logind-seat-dbus.c`, `logind.c`/`logind-core.c`, `bus-print-properties.c`, `format-table.c`, `time-util.c` ; la version est celle que `journalctl --version` et `hostnamectl` annoncent deja, 255) : les verbes, leurs nombres d'arguments, les options getopt, les tables (`list-sessions` a huit colonnes, `list-users` avec LINGER et STATE, `-o json`), les ecrans `*-status` en tables verticales, la sortie des `show-*` dans l'ordre des vtables D-Bus (`-p`, `-P`, `-a`, `--value`, `-p Nom=valeur`), les erreurs de recherche (`No session 'x' known`, `Failed to look up user x: No such process`) et le linger (fichier `/var/lib/systemd/linger/<nom>`) sont ceux de `loginctl` ; `lock-session` et `lock-sessions` fixent `LockedHint`.
**Restent** : (2) les ecrans `session-status` et `user-status` n'affichent pas les lignes de journal de l'unite (`show_journal_by_unit`) ; la liste des processus de la portee est celle des descendants du leader sshd/shell, sans l'arbre de cgroup ; (3) `-H` et `-M` repondent `Failed to connect to bus: Host is down` sans tenter de connexion (meme reponse que `hostnamectl -M`) ; (4) `-s help` ne liste que les douze signaux que le gestionnaire de processus connait, et un signal valide (1 a 64) que le simulateur ne sait pas livrer est accepte sans effet ; tout signal que le simulateur sait livrer, hors `SIGCONT` et `SIGCHLD`, ferme la session (le shell interactif ignorerait `SIGTERM`) ; (5) `Sessions:` de `user-status` et `seat-status` n'est pas replie a la largeur du terminal (`TABLE_STRV_WRAPPED`) ; (6) les valeurs `OnExternalPower=yes` et `RuntimeDirectorySize` (10 % de `MemTotal`) du gestionnaire sont celles que la source calcule pour une machine sans batterie, non confrontees a une capture ; (7) `IdleHint` est toujours `no` : aucune session ne declare d'inactivite.

### [macchanger] les listes de fabricants sont minimales
**Mesure** (macchanger 1.7.0, `src/maclist.c`, `src/main.c`) : la commande existe et suit la source, mais `OUI.list` (3 entrees : Cisco, VMware x2) et `wireless.list` (1 entree : Agere) sont reduites a quelques attributions IEEE : le paquet Debian/Ubuntu, inatteignable ici, livre les listes completes (des dizaines de milliers de lignes). Un `-a`/`-A` tire donc parmi 4 fabricants, et `-s` affiche `(unknown)` pour presque tout. Le noyau n'applique ni `EBUSY` (interface montante) ni les limites des pilotes : seuls root et la validite de l'adresse (ni multicast ni nulle) sont verifies.

### [fortigate-snmp] ifDescr d'un FortiGate est vide par defaut
**Mesure** : `snmpbulkwalk -v2c -c public 192.168.1.1 1.3.6.1.2.1.2.2` sur un FortiGate renvoie `ifDescr.N = ""` : `FirewallSnmp.describeInterface` lit `set description` de l'interface (vide par defaut). Un vrai FortiOS repond le nom de l'interface (`port1`) en ifDescr et l'alias en ifAlias, mais la documentation Fortinet n'est pas atteignable ici : non corrige faute de source (regle 8).

### [nginx] ce que `auth_basic` ne couvre pas encore

`auth_basic` et `auth_basic_user_file` sont portes de nginx 1.24.0 (`ngx_http_auth_basic_module.c`, `ngx_crypt.c`) : phase d'acces avant `proxy_pass` et le contenu, heritage par fusion, `auth_basic off`, 401 avec `WWW-Authenticate`, 403 quand le fichier est illisible, textes du journal d'erreurs, schemas `{PLAIN}`, `{SHA}`, `{SSHA}`, `$apr1$`, `$1$`, `$5$`, `$6$`. **Restent** : (1) les schemas que le simulateur ne sait pas calculer (crypt DES a 13 caracteres, bcrypt `$2y$`) echouent FERMES — l'entree ne correspond pas — au lieu d'etre verifies ; (2) `satisfy`, `allow`/`deny` et `auth_request` n'existent pas, donc la combinaison avec `satisfy any` n'est pas evaluee ; (3) `auth_basic` dans un bloc `limit_except` est accepte par l'analyseur mais `limit_except` n'est pas modelise ; (4) `htpasswd` (paquet apache2-utils) n'existe pas : le fichier s'ecrit avec `openssl passwd -apr1`, dont le condense etait faux jusqu'ici (le prefixe `$1$` etait renomme apres calcul au lieu d'entrer dans le condense) ; (5) `limit_req` existe (voir l'entree suivante) ; `limit_conn` reste refuse comme « connu mais non gere ».

### [rspan] le plan de donnees du SPAN distant n'existe pas

`remote-span` (VLAN), `monitor session N destination remote vlan V` et `source remote vlan V` sont acceptes, affiches (`show monitor session` : `Remote Source Session` avec `Dest RSPAN VLAN`, `Remote Destination Session` avec `Source RSPAN VLAN`, d'apres `official_docs/cisco/ios-xe-catalyst-9600`) et reecrits dans la configuration. **Ils ne font rien sur le fil** : `Switch.emitMirror` ne copie que vers un port de destination local, il n'emet pas la copie etiquetee dans le VLAN RSPAN (inondation sans apprentissage sur les trunks qui l'autorisent) et un commutateur de destination n'en recopie pas le trafic vers son port. Une configuration que le vrai equipement accepte est conservee plutot que perdue a l'import ; le plan de donnees reste a ecrire. Autres limites : `source vlan` (sources de VLAN), `filter`, `encapsulation replicate` et `ingress` ne sont pas modelises, et le VLAN designe n'est pas verifie comme etant un VLAN RSPAN (le texte de refus n'est pas dans les sources lues).

### [bind9-views] ce que les vues de named ne couvrent pas encore

`view "nom" [IN] { match-clients { … }; zone … }` est evalue : la reponse vient de la PREMIERE vue dont `match-clients` (liste d'adresses ou acl nommee) contient le client, un client sans vue est REFUSED, un meme nom de zone peut exister dans plusieurs vues avec un contenu different, et une zone hors vue est refusee des qu'une vue existe (`when using 'view' statements, all zones must be in views`). **Restent**, refuses en nommant l'option (jamais stockes) : (1) toute autre option DANS une vue (`recursion`, `allow-query`, `match-destinations`, `match-recursive-only`, `forwarders`, `also-notify`…) ; (2) `rndc`, le transfert de zone, `NOTIFY` et la mise a jour dynamique agissent sur la PREMIERE vue seulement : `this.store` ne vaut qu'une vue ; (3) `loadedZones`/`loadedFiles` sont indexes par nom de zone, donc deux vues portant la meme zone se partagent le numero de serie rapporte par `rndc zonestatus` ; (4) le cache recursif est unique, alors que BIND en tient un par vue ; (5) la selection compare l'adresse source seulement, jamais l'adresse de destination ni la cle TSIG (`match-clients { key … }`).

### [nginx-limit-req] ce que `limit_req` ne couvre pas encore

`limit_req_zone`, `limit_req` (`burst=`, `nodelay`, `delay=`), `limit_req_status`, `limit_req_log_level` et `limit_req_dry_run` sont portes de nginx 1.24.0 (`ngx_http_limit_req_module.c`) : seau a fuite en millièmes, phase de preacces avant `auth_basic`, une seule comptabilite par requete principale, delai rendu par `PathClock.wait`, textes du journal. **Restent** : (1) l'option `sync` de `limit_req_zone` (nginx Plus) n'existe pas dans 1.24 et est refusee comme parametre invalide ; (2) la zone partagee n'a pas de taille evaluee au-dela du minimum de 8 pages : aucune expulsion (`ngx_http_limit_req_expire`) ni `could not allocate node` ; (3) une zone survit a un rechargement meme si sa definition change, alors que nginx la reconstruit quand la taille change ; (4) la clef `$binary_remote_addr` n'a que les quatre octets IPv4 ; l'IPv6 donne l'adresse en texte ; (5) les journaux des niveaux sous `error` (`delaying request`, niveau `warn`) ne sont pas ecrits : `error_log` n'a pas de niveau modelise.

### [batteries-rouges] ce qui garde rouges les batteries 05 a 11, mesure au dernier passage

**Batterie 03 : verte.** Le cas 148 (teardrop) est refait : `hping3 --frag --mtu 8 -1` emet des fragments VALIDES (un hote les reassemble et repond), la prémisse etait fausse ; `-x`, `-y` et `-g` de hping3 (modes IP brut et ICMP seulement : UDP/TCP sont refuses, pas ignores) posent maintenant MF, DF et le deplacement de fragment sur le fil, un hote IPv4 jette un datagramme dont les fragments se chevauchent (`ReasmFails`, comme Linux >= 4.19) et le FortiGate ne transmet pas le teardrop.

**Batterie 04 : verte.** Restent hors du cas : (1) `diagnose log test` est silencieux et ecrit un enregistrement d'evenement par gravite, parce que la page du manuel dit seulement « Test miglog. » (aucun texte de console lisible dans `official_docs/`) ; (2) les sessions locales du pare-feu (`diagnose sys session list`, connexion `reliable` vers le collecteur) ont des compteurs d'octets et de paquets a zero, la pile TCP ne tient pas de compteur par socket ; (3) le catalogue IOS XE Catalyst 9600 ne contient pas `sflow` : le cas 184 passe par SPAN, le chemin documente ; (4) `config system sflow` de FortiOS (collectors, `sflow-sampler` par interface) n'existe pas : il demande l'encodeur de datagrammes sFlow v5, dont la specification n'est pas dans `official_docs/`, et un echantillonnage par paquet dans le chemin d'acheminement.

**Batterie 05 : 235, 244, 245.** Mesure, une par une. (208 verte : le cas posait VRRP sur un port physique ; le Switch le sert sur une SVI, avec `show vrrp brief` dont la ligne porte `Time Own Pre` avant l'etat, et sert desormais VRRP sur un port route (un port route est une SVI sur un VLAN interne : memes agents, memes vues sous le nom du port) ; le Maitre repond aussi a l'ICMP envoye a l'adresse virtuelle et prend les trames adressees a la MAC virtuelle, ce que seul le routeur faisait. HSRP et GLBP passent par la meme place. (212, 216 vertes) la VRF-lite du Catalyst est reelle : `vrf definition`/`ip vrf`, `rd`, `route-target`, `address-family ipv4`, `vrf forwarding` sur une SVI ou un port route, et le plan SVI cherche une route connectee uniquement parmi les interfaces de la MEME VRF (isolation mesuree par ping) ; `show ip route vrf` et `running-config` la rendent. Restent : les routes statiques par VRF (`ip route vrf`), la fuite de routes entre VRF (`route-target import` est range, pas evalue : l'import/export entre VRF n'echange aucune route) et les protocoles de routage par VRF. (243 verte) `system mtu <1500-9216>` borne les paquets IPv4 commutes (un paquet plus grand est jete, `getGiantsDropped()`) ; l'IPv6 et les trames non IP ne sont pas bornes. (244) `net.ipv4.tcp_fastopen` n'existe pas : un bouton sans le TFO du fil (cookie dans le SYN, donnees dans le SYN, `MSG_FASTOPEN`/`TCP_FASTOPEN_CONNECT`) serait un critere stocke et non evalue. (245) le Catalyst 9600 ne documente `dampening` que pour LACP (`lacp fast-switchover dampening`) : le cas suppose le dampening d'interface d'IOS classique. (235) `set disclaimer enable` sur une politique FortiOS ne redirige aucun trafic HTTP en 302 : le portail captif est une page servie par le pare-feu sur un port d'authentification, a mesurer contre `official_docs/forti-cli-ref-*` avant de l'ecrire.

**Batterie 06 : 254, 271, 277, 290, 292, 293, 300.** Le laboratoire manquait de routes (FortiGate vers le serveur), d'un routeur IPv6 (le « routeur BGP » etait un `CiscoSwitch`, qui n'a ni `ipv6 address` ni BGP : c'est un `CiscoRouter` maintenant) et d'adresses IPv6 valides (`2001:db8:srv::` n'est pas de l'hexadecimal) ; `curl -4`/`-6` existent. Restent, mesures : (254) `ipv6 nd raguard` n'apparait pas dans la reference du Catalyst 9600 (zero occurrence) : la fonction documentee est `ipv6 nd inspection policy` / `ipv6 snooping` (`device-role`), et le Switch n'a aucun IPv6. (256 verte : `ssh` sur une adresse IPv6 litterale fonctionne de bout en bout ; le cas n'avait aucune authentification.) (266) vert : `get router info bgp neighbors <ip> advertised-routes` suit la mise en page de Quagga 1.2.4 (`bgpd/bgp_route.c`), le manuel FortiOS ne donnant que la commande ; le MED et la preference locale ne sont affiches que s'ils existent dans l'attribut. (271) `tcp-forwarding` n'existe pas dans le schema ZTNA FortiOS. (277) `enforce-safesearch` n'est pas dans le profil webfilter. (290) `--http2` demande une libcurl avec HTTP/2, absente (reponse veridique de l'outil). (292) `ntpdc` n'existe pas (le paquet `ntp` du client de mode 7 est retire d'Ubuntu 22.04). (293) CoPP (`police 8000` dans une policy-map de plan de controle) absent du Switch. (300) epreuve composite : depend des precedentes.

**Batteries 08 a 11, mesure au dernier passage (08 : 19 rouges, 09 : 37, 10 : 24, 11 : 26).** Causes communes, une fois les premisses fausses corrigees (fixture TLS de nginx dans la 09, client Oracle Windows dans la 08 via `installOracleInstantClient()`) : (1) commandes FortiOS absentes du schema, que `refuse()` reperait (`tcp-forwarding`, `split-tunneling`, `os-check`, `two-factor email`, `ocsp-server`, `auto-asic-offload`, `spillover`, `ssl.root` dans une politique) : a ajouter schema par schema contre `official_docs/forti-cli-ref-*`, avec un moteur derriere chacune (regle 6). (2) `Get-SmbServerConfiguration`/`Set-SmbServerConfiguration` et `Get-NetAdapterRss` n'existent pas : la page du module SmbShare/NetAdapter n'est pas dans `official_docs/microsoft` (PowerShell 7.6 de base seulement), donc rien n'est ecrit au hasard. (3) fonctions TLS d'`openssl s_client` non portees : ALPN `h2`, agrafage OCSP, `-reconnect`/tickets de session, `KeyUpdate`, suites ChaCha20-Poly1305 et courbes X25519 annoncees (`IMPLEMENTED_GROUPS` dit lesquelles sont reelles), `curl --pinnedpubkey` (option inconnue) ; la reponse `--http2` « libcurl sans HTTP/2 » est veridique. (4) `wg` (WireGuard), `ntpdc`, `show buffers` a la forme attendue, `mac address-table notification mac-move`, Private VLAN, QinQ (`dot1q-tunnel`) et `ipv6 nd raguard` manquent au Switch. (5) ZTNA, SSL-VPN (adresse virtuelle 10.212.134.10, split-tunneling, MFA), GSLB et NLB demandent chacun un moteur. Chaque cas rouge de ces batteries a une cause de cette liste : lancer la batterie et lire le message d'assertion donne la categorie.

**[mac-move] `mac address-table notification mac-move`** est accepte, rendu dans `running-config` et lu par `show mac address-table notification mac-move` (« MAC Move Notification: Enabled », Catalyst 9600), mais ne commande aucune notification : le message `MACFLAP_NOTIF` que le moteur emet est inconditionnel et la trappe SNMP de la MIB de notification MAC n'a pas de source lisible. Commande qu'une vraie machine accepte, rangee et rendue faute de la brique (regle 6, exception nommee).

**[probe-socle-acl-numero-de-sequence]** deux cas de `probe-socle-acl-numero-de-sequence.test.ts` echouent deja sur la base (`expected 673 to be less than 114`, relecture des entrees d'une ACL dans l'ordre de leurs numeros) : mesure, non corrigee ici.

**[smb-server-configuration]** `Get/Set-SmbServerConfiguration` rendent et rangent les 49 reglages de la page Microsoft (module SmbShare, valeurs par defaut de son exemple), mais le fil SMB du simulateur n'en evalue aucun : signature (`RequireSecuritySignature`), chiffrement (`EncryptData`, `RejectUnencryptedAccess`), `EnableSMB1Protocol`/`EnableSMB2Protocol`, `AutoShareServer`, `NullSessionShares`... Commande qu'une vraie machine accepte, rangee et rendue faute de la brique (regle 6, exception nommee). Les pages Microsoft sont lisibles depuis `raw.githubusercontent.com/MicrosoftDocs/windows-powershell-docs` : les cmdlets des autres modules (`Get-NetAdapterRss`...) peuvent se porter de la meme source.

**[ethtool-k]** `ethtool -k` (batterie 10, cas 485) est porte de mkubecek/ethtool `master` (`netlink/features.c`, `common.c` : la balise v5.16 n'est pas lisible d'ici) avec les noms du noyau 5.15 (`net/ethtool/common.c`) et l'etat de la carte e1000 derive de `e1000_main.c` et de `register_netdevice`. Restent : seule la carte e1000 est modelisee (un `lo` ou un autre pilote rendrait le meme jeu), et `ethtool -K` (ecriture) reste refuse. Le jeu reflete le code du noyau 5.15 et non une capture : `rx-checksumming` y sort a `off` parce que le pilote n'inscrit `NETIF_F_RXCSUM` que dans `hw_features` ; une capture d'un vrai e1000 le contredirait peut-etre, et alors la capture gagne.

**[get-netadapterrss]** `Get-NetAdapterRss` (cas 486) : la page Microsoft du module NetAdapter ne liste pas les proprietes de `MSFT_NetAdapterRssSettingData` (page de classe MOF, absente du depot de documentation) : non ecrit.

**Batterie 07 : 315.** (315) l'unite `smbd` (Samba) n'existe pas sur Linux : un serveur SMB Linux demande de partager le gestionnaire du serveur Windows (`SmbServerHandler`) derriere un port etroit (systeme de fichiers, comptes, droits) au lieu d'en ecrire une copie ; tant que ce port n'est pas extrait, aucun partage Samba n'est offert. Les cas 309, 310, 314 sont verts : `smbclient` (samba 4.19.5, `source3/client/client.c`) parle le meme fil SMB que `net use`, avec `-L`, `-U`, `-N`, `-c` (`ls`, `get`, `put`, `mkdir`, `rmdir`, `rm`, `cd`, `pwd`) ; restent la session interactive, `-I`, la recursion `ls`, `mget`/`mput`, `-D`, `-t` et le protocole SMB2 reel (le fil du simulateur est JSON, commun aux deux clients). Les trois cas ont ete refaits avec un compte et un mot de passe : un Windows refuse l'ouverture de session anonyme (`-N`) pour lister ses partages.

### [windows-snmp] ce que le service SNMP de Windows Server ne fait pas encore

`Install-WindowsFeature SNMP-Service` cree le service `SNMP` et l'agent repond sur UDP 161 avec le MEME `SnmpAgent` que `snmpd` et les routeurs ; les communautes, `PermittedManagers` et `RFC1156Agent` sont lues dans le registre a chaque requete (cmd et PowerShell ecrivent le meme registre). **Restent** : (1) `sysDescr` (`Hardware: Intel64 Family 6 Model 85 Stepping 7 AT/AT COMPATIBLE - Software: Windows Version 6.3 (Build N Multiprocessor Free)`) et `sysObjectID` (`1.3.6.1.4.1.311.1.1.3.1.3`) viennent de captures de serveurs reels : aucune page SNMP n'est dans `official_docs/`, a remplacer des qu'une source Microsoft est lisible ; (2) aucune trappe (service `SNMPTRAP`, `Traps\<communaute>`), le droit NOTIFY (2) n'est pas evalue ; (3) `PermittedManagers` compare l'adresse source a chaque entree (adresse ou nom resolu par la table de noms de la machine, pas par le DNS) ; (4) le service n'est offert que sur Windows Server (`Install-WindowsFeature`) : la fonctionnalite optionnelle `SNMP.Client` de Windows 11 n'existe pas ; (5) `Get-Service SNMP` et `sc` rendent le service, mais ni l'`EventLog` « SNMP » ni les echecs d'authentification (evenement 1500-series) ne sont emis.

### [iis] l'authentification IIS est partielle

`WindowsIisRole` pose un defi `401` + `WWW-Authenticate: Basic realm` et verifie les identifiants contre les comptes locaux ou l'annuaire (`resolveLocalOrDomainCredentials`, ouverture de session de type reseau), par site et par emplacement (`Set/Get-WebConfigurationProperty` sur `anonymousAuthentication` et `basicAuthentication`, propriete `enabled`) ; un repertoire sert son document par defaut. **Restent** : les schemas Windows (NTLM, Negotiate/Kerberos, Digest) ne sont ni offerts ni evalues, `Get-WebConfiguration`/`Set-WebConfiguration` generiques n'existent pas, l'echec d'ouverture de session n'ecrit pas l'evenement 4625 cote serveur web, et les noms de fonctionnalites enfants d'IIS (`Web-WebSockets`, `Web-Basic-Auth`, ...) sont des alias de `Web-Server` : installer l'un installe le role, sans la finesse de l'arbre reel.

### [nping] ce que `nping` ne fait pas encore

`nping` est porte de nmap v7.991 (`nping/ArgParser.cc`, `NpingOps.cc`, `ProbeMode.cc`, `NpingTarget.cc`, `libnetutil/packettrace.cc`) : les modes `--tcp-connect`, `--tcp`, `--udp` (privilegie, ou le mode UDP sans privilege), `--icmp` (echo), les options `-p -g -c --delay --rate --ttl --tos --id --df --flags --seq --ack --win --badsum --data --data-string --data-length --icmp-id --icmp-seq -S -e -H -N -q --quiet -h -V`, les lignes SENT/RCVD (celles de `scan/nmap/PacketTrace.ts`, reprises et non copiees), les compteurs et la ligne `Nping done`. Le simulateur annonce nmap 7.94 et `nping` annonce la meme version, alors que v7.991 imprime `7.99SVN` : l'etiquette suit le simulateur, le comportement suit v7.991 (7.94 n'est pas etiquete dans le depot).

**Restent, refuses explicitement et non stockes** : (1) `-v` (niveaux de detail MEDIUM et HIGH de `ippackethdrinfo` : `proto=`, `csum=`, `win=`, `off=`, drapeaux IP) et les lignes `Tx time` / `Rx time` qu'il ouvre ; `-d` et `--debug` ; (2) `--traceroute`, `--arp`/`--rarp`, `-6`, `--echo-client`/`--echo-server`, les options Ethernet, `--mtu`, `-f`, `--ip-options`, `--mf`, `--evil`, `--badsum-ip`, les types ICMP autres que l'echo et leurs champs ; (3) les options TCP (`<mss 1460>`…) ne sont pas rendues dans les lignes RCVD (`tcppacketoptinfo` n'est pas porte, et `PacketTrace.ts` ne le rend pas non plus pour nmap) ; (4) le mode UDP sans privilege n'emet que la ligne SENT : aucune lecture de reponse UDP ; (5) l'ICMP port-unreachable est rendu sans le port (`Port 53 unreachable` demande la lecture du datagramme cite) ; (6) le temps ecoule est celui de `PathClock` plus les attentes, sans latence de traitement.

### [snmpd] ce que l'agent Linux ne modelise pas encore
**Mesure** (source net-snmp v5.9.1 : `agent/snmpd.c`, `agent/mibgroup/mibII/system_mib.c`, `agent/mibgroup/ucd-snmp/loadave.c`, `agent/mibgroup/ucd-snmp/memory.c`, `agent/mibgroup/mibII/vacm_conf.c`, `dist/snmpd.service`) : `snmpd` existe (`devices/linux/snmp/LinuxSnmpdService.ts`, unite `snmpd` = `snmpd -f`, agent `SnmpAgent` reutilise). Repond en UDP IPv4 (161 par defaut, `agentAddress`), `rocommunity`/`rwcommunity` avec source, OID ou `-V` + `view` (avec masque), `sysLocation`, `sysContact`, `sysName`, `sysServices`, sysDescr = uname, sysObjectID net-snmp Linux, ifTable, laTable (UCD), memoire UCD, hrSystemUptime ; SIGHUP recharge ; `systemctl reload` est refuse comme pour l'unite amont (pas d'`ExecReload`).
**Reste** : (1) SNMPv3 : `createUser`, `rouser`, `rwuser` et `engineID` sont evalues ; `engineIDType`, `engineIDNic`, les cles `-l`/`-m`, `usmUser` et le fichier persistant `/var/lib/snmp/snmpd.conf` ne le sont pas, et cote client `-e`, `-Z`, `-3` et l'envoi par `snmptrap -v3` sont refuses ; (2) `com2sec`/`group`/`access`/`rwuser` et les directives `proc`, `disk`, `exec`, `pass`, `extend`, `trapsink`, `informsink`, `trap2sink`, `monitor` donnent un `Unknown token` alors que le vrai agent les accepte ; (3) MIB absentes : ip/tcp/udp/icmp, hrStorage/hrDevice/hrSWRun, ssCpu*, dskTable, laLoadFloat (Opaque), ifXTable, SNMPv2-MIB snmp counters ; (4) SET et GETBULK existent (sysContact/sysName/sysLocation, laConfig) mais aucun autre objet n'est inscriptible ; (5) le `snmpd.conf` du paquet Debian/Ubuntu et ses options de ligne de commande (`-LOw -u Debian-snmp ...`) ne sont pas atteignables : aucun fichier n'est livre, un hote neuf ne repond a personne ; (6) le chemin de recherche des configurations de `-h` est suppose (`/etc/snmp:/usr/share/snmp:/usr/lib/x86_64-linux-gnu/snmp:/var/lib/snmp`), non verifie ; (7) une seule instance, `-f` rend la main, AgentX, `-u`/`-g` : voir `[snmptrapd]`. Le `/etc/snmp/snmpd.conf` du paquet est livre : ses directives `master agentx` (aucun sous-agent ne peut s'inscrire) et `rocommunity6` sont acceptees sans effet, et l'agent ecoute sur `[::1]:161` sans y repondre, faute de transport IPv6.

### [snmptrapd] ce que le demon ne modelise pas encore
**Mesure** (source net-snmp v5.9.1 : `apps/snmptrapd.c`, `snmptrapd_handlers.c`, `snmptrapd_auth.c`, `snmptrapd_log.c`, `snmplib/vacm_conf.c`, `snmplib/snmp_logging.c`, `snmplib/read_config.c`) : `snmptrapd` existe (`src/network/snmp/trapd/`, adaptateur `devices/linux/snmp/LinuxSnmptrapdService.ts`, unite `snmptrapd` executant `snmptrapd -f` comme `dist/snmptrapd.service`). Journalisation syslog par defaut, `-L` e/o/f/F/s/S/n avec priorites, `-A`, `-t`, `-n`, `-F`, formats `%a %A %b %B %N %P %q %t %T %v %V %w %W %y %m %l %h %j %k` avec largeur, precision et `#`, `authCommunity` (type, `-v`, source, OID, `-V` + `view`), `disableAuthorization`, `traphandle` (OID exact, `OID*`, `default`, `-F`), `forward` et `addForwarderInfo` (type `net`), `format`/`format1`/`format2`, `snmpTrapdAddr`, `pidFile`, `logOption`, `outputOption`, `doNotLogTraps`, `ignoreAuthFailure`, INFORM acquitte apres les gestionnaires, v1 converti en v2 comme `convert_v1pdu_to_v2`.
**Reste** : (1) SNMPv3 : `createUser -e` et `authUser` sont evalues pour les traps ; restent `authGroup`/`authAccess`, les INFORM v3 et la retransmission (`forward`) d'une notification v3 ; (2) `forward ... agentx`, `-x`/`-X`, le gestionnaire SQL, Perl embarque ; (3) `-d`, `-D`, `-I`, `-m`, `-M`, `-u`, `-g`, `agentuser`, `agentgroup` sont acceptes sans effet (pas de MIB chargee, pas de changement d'identite) ; (4) transports TCP, UDP/IPv6, unix, DTLS refuses avec `errno 93` (seul `udp:` IPv4 existe) ; (5) `-f` rend la main au lieu de tenir le terminal : `-Lo`/`-Le` n'affichent donc rien (aucun plan de flux) ; (6) une seule instance par machine ; (7) le `/etc/snmp/snmptrapd.conf` du paquet Debian/Ubuntu n'est pas atteignable : aucun fichier n'est livre, la machine rejette donc tout trap tant qu'une regle d'acces n'est pas ecrite ; (8) `-H` n'affiche pas la liste des directives.
**Pourquoi pas ferme** : chaque point demande une brique absente (USM, AgentX, MIB, plan de flux de terminal) qui n'est pas propre a `snmptrapd`.

### [cisco-switch-snmp] ce que l'agent SNMP du `CiscoSwitch` ne couvre pas

Le commutateur porte maintenant le MEME `SnmpAgent` que les routeurs (`Switch.getSnmpAgent`, lie au SVI de gestion : GET sur UDP 161, IF-MIB lue dans les compteurs de port) et emet `linkDown`/`linkUp` (varbinds `ifIndex`, `ifAdminStatus`, `ifOperStatus`) quand l'etat OPERATIONNEL d'un port change, vers les hotes de `snmp-server host` et seulement avec `snmp-server enable traps`. **Restent** : (1) `sysObjectID` `1.3.6.1.4.1.9.1.716` n'est pas source (aucune page dans `official_docs/`) ; (2) `sysUpTime` compte depuis la creation de l'agent, pas depuis le demarrage du commutateur ; (3) les autres traps d'IOS (`config`, `entity`, `stpx`, `port-security`, `mac-notification`, `vtp`) ne sont pas emis ; (4) un port non branche que l'on met en `shutdown` n'emet rien, ce qui est exact (l'etat operationnel ne change pas) : la batterie 04 cas 175 supposait le contraire et coupe desormais un port branche ; (5) l'agent n'est cree qu'a la premiere commande `snmp-server` : un commutateur jamais configure ne repond pas a un GET, comme un vrai.

### [net-snmp] ce que `snmpget` et `snmpgetnext` ne couvrent pas, et les outils absents
**Mesure** (source net-snmp v5.9.1, `apps/snmpget.c`, `apps/snmpgetnext.c`, `apps/snmptrap.c`, `apps/snmpset.c`, `apps/snmpbulkget.c`) : `snmpget` et `snmpgetnext` existent (une requete portant tous les OID, `snmp_fix_pdu` retire l'OID fautif et rejoue sauf `-Cf`, `Timeout: No Response from <agent>.`, `Missing object name` + usage, exit 2 sur un paquet d'erreur), et partagent l'analyseur d'arguments, le formateur de sortie et la session de `snmpwalk` (`NetSnmpClient.ts`).
**Restent** : (1) `snmpdelta` existe comme plan de flux du terminal (`planSnmpdelta`, moteur `SnmpdeltaRun`) : la commande du registre refuse de tourner hors terminal (boucle infinie) ; `-Cl`, `-CF`, `-CP`, `-CT`, `-CS` et `-CL` sont refuses en nommant l'option ; le temps de reference de l'attente initiale est l'horloge de la machine ; `snmptable` existe mais, les machines ne portant aucun fichier MIB (comme un Ubuntu sans `snmp-mibs-downloader`), `get_field_names` ne trouve aucun nom de colonne symbolique et l'outil repond `Was that a table?` sans jamais lire la table : il lui faut une base de MIB chargee (noms, index et colonnes des tables) ; `snmpstatus` existe ; `snmpset`, `snmpbulkget` et `snmpbulkwalk` existent ; (2) `snmptrap` et `snmpinform` existent (portage de `apps/snmptrap.c` et de `snmp_add_var`, net-snmp 5.9.1) mais n'envoient ni Opaque (`U`, `I`, `F`, `D`) ni SNMPv3 ; le type `3` (UInteger32) est emis comme un Gauge32 ; (3) `snmptrapd` existe (voir l'entree suivante) ; (4) `snmpd` existe (entree `[snmpd]`) ; (5) SNMPv3 est refuse (`-v 3`, pas de USM) pour tous les outils du client ; (6) `nping` existe (entree `[nping]`).

## FortiGate battery 11 (hybrid cloud, EVPN, K8s) — 20 red cases measured

30 of 50 pass after the nginx fixtures (517, 522, 525, 528, 530). The rest need engines that do not exist:

- 509-513, 515: BGP L2VPN EVPN address family (route types 2, 3, 5, symmetric IRB, ARP suppression) — no EVPN control plane.
- 526, 527, 548, 550: no JWT validation service (`api-gateway` unit) behind the gateway; 548 and 550 chain it with an Oracle transaction.
- 534: OTLP gRPC collector on port 4317 (HTTP/2 + protobuf) and Grafana are not simulated services.

Fixed along the way: nginx `if ($var = "")` was refused as `invalid condition` because the empty operand was dropped.

## Prometheus stack — limits measured

`node_exporter`, `prometheus` and `alertmanager` are real services on the wire (`src/network/prometheus/`). Not built:

- Prometheus evaluates instant selectors only (`metric{label="v",other!="w"}`); functions, operators, range vectors and `query_range` are refused with `bad_data`.
- Scraping happens when a query or `/api/v1/targets` arrives and the target's `scrape_interval` has elapsed, not on a background timer.
- No rule files and no `alerting:` section: Prometheus never posts alerts to Alertmanager; the Alertmanager only keeps what is posted to it (no routing, silences or receivers).
- node_exporter exposes the cpu, memory, load, boot time, time and uname collectors only.

## Envoy — admin interface only

`systemctl start envoy` answers `/server_info` and `/ready` on 15000 (state LIVE, version, uptime). The field layout comes from the ServerInfo message as remembered, not from a source checkout; there is no listener config, no mTLS between pods, no `/stats`, `/clusters` or `/config_dump`.

## FortiGate VXLAN diagnostics (battery 10 cases 460, 465)

`diagnose sys vxlan device list`, `fdb list <if>` and `fdb stat <if>` are documented by FortiOS 7.4.12 CLI Reference (grammar only, p. 3473-3474), with no output layout in `official_docs/`, so none is implemented rather than guessed. Cases 460 and 465 call `fdb list` without the interface argument and a `diagnose sys vxlan stats` that does not exist in that reference. `VxlanAgent` already holds the MAC table (`listMacTable`) and drops with a reason (no-vni, invalid-vni), emitted as events only, with no counters.

## FortiGate NPU offload — accepted, no model

`set auto-asic-offload` (policy and `config system global`) is stored and rendered, as on a FortiGate-VM where it is accepted and changes nothing; no session is ever marked `npu`/offloaded in `diagnose sys session list` and no hardware path exists to measure. Battery 10 case 484 (np6/np7 offload status) stays out of reach for that reason.

## WireGuard — limits measured

Engine and tools are real (`src/network/wireguard/`, `commands/net/Wg.ts`): Noise IKpsk2 handshake, ChaCha20-Poly1305 transport over UDP frames, cryptokey routing, `wg genkey|genpsk|pubkey|set|show|showconf`. Not built:

- Cookie replies (mac2 / MESSAGE_COOKIE) and handshake rate limiting under load.
- Timers: no periodic persistent-keepalive, no automatic rekey after 120 s, no retry of an unanswered initiation (`REKEY_TIMEOUT`); the engine acts on transmit/receive only.
- IPv4 only: IPv6 allowed-ips and endpoints are refused by the parser; `wg setconf|addconf|syncconf` and `wg-quick` are absent.
- The data plaintext is the simulator's packet codec (`ipsec/packetCodec.ts`), not RFC 791 bytes: nothing interoperates with a real WireGuard peer.
- `fwmark` is stored and shown but marks no outgoing datagram.
- The wireguard-tools clone had no release tag; the version string is Ubuntu 24.04's 1.0.20210914 while the source read was master.
- Battery 10 case 472 expects `nc -u -z` to a closed UDP port not to say "succeeded"; a real `nc -u -z` reports success when no ICMP port-unreachable comes back, and a firewall that drops silently sends none: the premise is false, left red.

- [ipsec] IKE : le moteur IPsec echange des objets `{ type: 'ike', step }` sur UDP 500 (`_sendIkeUdp`), pas des messages ISAKMP en octets : `tcpdump` voit un datagramme UDP opaque, alors que l'imprimeur ISAKMP (IKEv1 phase 1/2, IKEv2) lit deja les vraies captures. Ecrire un codec ISAKMP (en-tete, SA/Proposal/Transform, KE, ID, nonce, hash, notify) et le brancher sur le moteur, en gardant les memes `show crypto isakmp sa`. Vu avec `tcpdump -v` pendant l'etablissement d'un tunnel entre deux routeurs Cisco : seul `UDP, length N` apparait. Non ferme : le codec est un sous-systeme entier.

- [tcpdump] PPP : le lecteur de captures ne prend pas les types de liaison PPP (9), PPP-HDLC (50) et PPP avec direction (166/204) : les points d'entree `pppIfText` et `pppHdlcIfText` existent et lisent les trois captures reelles du depot, mais aucune commande `tcpdump -r` ne les atteint. Le Cisco HDLC (premiere octet 0x0f ou 0x8f) que `ppp_hdlc_if_print` delegue a `chdlc_if_print` n'est pas porte, pas plus que l'IPX et l'OSI que `handle_ppp` imprime par leurs propres imprimeurs : ces protocoles tombent aujourd'hui sur une sortie vide. A fermer en portant `print-chdlc.c`, `print-ipx.c` et le lecteur de ces types de liaison.

- [tests] `tuto-dns-zero-a-heros.test.ts` (groupes H et J) echoue deja sur la base, sans rapport avec tcpdump : `Get-DnsServerResourceRecord -ZoneName horizon.local` rend les enregistrements dynamiques avec une colonne Timestamp datee du jour (`N 11/30/2026 T`) la ou la normalisation du test attend `D`. Vu le 2026-11-30 en rejouant le fichier sur l'arbre mis de cote (`git stash -u`) : 2 echecs identiques. Non corrige ici : la normalisation des dates du test (ou l'horloge du simulateur) est a revoir avec le tutoriel DNS.
- [tests] `new_firewall/fortigate-battery-10-sdwan-vxlan-pqc.test.ts` (9 echecs : 455, 460, 465, 467, 468, 472, 486, 492, 500) et `fortigate-battery-05-ha-vrf-dpi-radius.test.ts` (245, `show` de la detection link-flap d'errdisable refuse par `% Invalid input detected`) echouent deja sur la base, sans rapport avec tcpdump : mesure le 2026-11-30 sur l'arbre mis de cote (`git stash -u`), apres la fusion de `origin/mandeng`. Non ferme : les commandes FortiGate (`diagnose sys sdwan packet...`, VXLAN, MACsec, WireGuard, RSS) et le `show` errdisable viennent d'autres travaux ; a rejouer par leur auteur.

## Battery 09 — what is left red and why (13)

- 416: TLS 1.3 KeyUpdate: `s_client` interactive commands (`K`, `k`, `R`, `Q`) are not wired; on a piped stdin the first byte of the whole buffer decides, as in apps/s_client.c, and the rest of that read is dropped, so the test's premise (`KEYUPDATE` then a request) cannot work on the real tool either.
- 432, 437, 438, 440: FortiGate deep inspection (certificate inspection, SSL exemption lists, domain fronting) not exercised by a passing case; AV, IPS and web filter on decrypted flows are evaluated (434-436).
- The deep-inspection replacement pages (`Web Page Blocked`, `High Security Alert`) and their 403 status are recalled from the FortiOS defaults, not sourced: the CLI reference does not quote them.
- 441, 443, 444: LDAPS on the domain controller, Oracle TCPS with a wallet, WinRM HTTPS listener.
- 445: `s_client -starttls smtp`; the SMTP STARTTLS of `src/network/smtp` runs TLS over its own control frames, not over the TCP stream `s_client` would continue on.
- 450: the master case uses invented units (`nginx-h2`, `oracle-tcps`).

## HTTP/2 — what is served now and what is not

`listen … ssl http2` (nginx 1.24) and `curl --http2` negotiate h2 through ALPN over TLS and run on the existing HTTP/2 framing and HPACK. Not built: h2c (`curl --http2` on `http://` does not send the Upgrade, `--http2-prior-knowledge` stays refused), the nginx 1.25 `http2 on;` directive (the simulator announces 1.24.0), server push, per-stream flow-control tuning knobs (`http2_max_concurrent_streams` and friends are inert).

## Battery 10 — what is left red and why (9)

- 455: `diagnose sys sdwan packet-duplication summary` has no page in `official_docs` (the duplication engine itself is real).
- 460, 465, 492: VXLAN `diagnose sys vxlan fdb list|stat` layouts (see the VXLAN entry above); `stats` without an interface is not a FortiOS command.
- 467, 468: MACsec/MKA on the Catalyst (`mka policy`, `macsec`, `show macsec summary`, `show mka sessions`): no MKA key agreement nor 802.1AE frame protection.
- 472: premise false (`nc -u -z` reports success when no ICMP port-unreachable returns).
- 486: `Get-NetAdapterRss` (NetAdapter module page absent from `official_docs/microsoft`).
- 500: composite of the above (WireGuard is real now, MACsec and VXLAN diagnostics are not).
- Post-quantum TLS: OpenSSL 3.0.13 has no hybrid group, so `-groups X25519MLKEM768` is refused as it is on the real tool; no ML-KEM engine exists, none is needed until the announced OpenSSL version moves to 3.5.

## TCP Fast Open and SYN cookies — knobs without a mechanism

`net.ipv4.tcp_fastopen` (default 1) and `net.ipv4.tcp_syncookies` (default 1) exist and are range-checked, as a real Linux accepts them, but `TcpStack` neither carries data in the SYN (option kind 34, cookie request/exchange) nor answers a SYN flood with cookies. Battery 05 case 244 only reads the knob. Closing it means a Fast Open cookie store on the server socket, the option on the SYN/SYN-ACK, and data accepted before the handshake completes.

## FortiGate OCSP (vpn certificate ocsp-server / setting)
- Evaluated for IKE certificate peers only (`ocsp-status`, `ocsp-default-server`, `ocsp-option`, `strict-ocsp-check`, `unavail-action`, `secondary-url`, peer `ocsp-override-server`). Not modelled: `cert`/`secondary-cert` (responder certificate pinning), `source-ip`, `proxy*`, `interface-select-method`, CRL-first ordering of `enable` versus `mandatory`, SSL-VPN and SSL-inspection peers. A responder URL given by host name is not resolved (the firewall has no resolver) and counts as unavailable. Seen on: probe-fortigate-ocsp-decides-certificate-peers.

## FortiGate two-factor
- Evaluated for the firewall-authentication and agentless SSL-VPN portals (`token_code` form field): `fortitoken` (RFC 6238 TOTP, ±1 step) and `email` (code mailed through `config system email-server`, SMTP port 25, single use, 60 s). `sms` and `fortitoken-cloud` have no channel and refuse the login; the IPsec XAuth path refuses a two-factor user because it cannot ask for the code (a real unit appends the token to the password). Not modelled: `email-server` `port`/`security`/`authenticate`, `user fortitoken` activation, administrator accounts (`config system admin` two-factor), `two-factor-authentication`/`two-factor-notification`. Seen on: probe-fortigate-two-factor-gates-local-users.

## [oracle-net] ce que les chapitres 37 a 40 du livre Oracle laissent ouvert

Mesures sur 19.3 (conteneur, decembre 2026) quand c'est dit ; le conteneur n'etait plus joignable a la fin du lot, ce qui bloque les mesures notees « non mesure ».
- **`UTL_TCP`, `UTL_SMTP` et `HTTPURITYPE` manquent.** Mesure : `utl_tcp.open_connection` sans droit rend ORA-24247 puis ORA-06512 `SYS.UTL_TCP` lignes 19 et
  295. `UTL_HTTP`, `UTL_INADDR` et les ACL sont faits (`UtlNetworkEngine`) ; le reste demande de vraies connexions tenues par la session.
- **`REVOKE EXECUTE ON UTL_HTTP FROM PUBLIC`** refuse l'appel ensuite, mais les textes rendus (ORA-00904 en SQL, PLS-00201 en PL/SQL) sont non mesures.
- **Duree des silences** : `tnsping` vers un port qui se tait rend TNS-12535 au bout de 60 s (mesure), ORA-29276 de meme ; le simulateur repond aussitot.
- **`utl_inaddr.get_host_address` sans parentheses** en SQL n'est pas lu. **Lien `SYS_HUB`** et privileges de lien de GGSYS et GSMADMIN_INTERNAL non semes.
- **`V$VPD_POLICY`** ne porte aucune ligne : le predicat applique n'est pas garde par curseur.
- **Enregistrement d'une instance aupres d'un listener distant** (`REMOTE_LISTENER`) : pas de trame, donc `VALID_NODE_CHECKING_REGISTRATION` est lu et affiche
  sans jamais avoir personne a refuser. `lsnrctl reload` ne remet que les reglages mesures a leur valeur de fichier.
- **Secret de session** : l'echange de mot de passe suit une version simplifiee de O5LOGON (secret par Diffie-Hellman), pas le format de 19.3.
- **`kill %1; wait`** dans bash : le resume de `tcpdump` sort apres l'invite suivante au lieu d'etre attendu.

## FortiGate batteries 06, 08 and 11: 5 tests encode features the simulator does not have

Measured with `npx vitest run` on the four files after the work of other sessions merged (29 failing at the start of the thread, 5 now). Each failure is an absent feature, not a regression:
- 06: FortiGate ZTNA `tcp-forwarding` access proxy (271: the FortiOS 7.4.12 reference documents `config firewall access-proxy` (page 355: vip, client-cert, empty-cert-action, auth-portal, log-blocked-traffic, svr-pool-*) and its `config api-gateway` (page 356 onwards); the simulator answers `unknown configuration path "firewall access-proxy ..."` (`schema/webProxy.ts` says the access proxy is not built). The test's `set vip "wan1"` names an interface where the reference expects a firewall VIP object. Closing it is the schema plus a data plane (a listener on the VIP, client-certificate validation against the CA, forwarding of `tcp-forwarding` services to the real server pool); storing the config alone would break rule 6), webfilter `set safe-search` in `config web` (277: the option list IS sourced, in the FortiOS 6.0.4 reference (`official_docs/forti-cli-ref-60.txt`, "webfilter profile", `config web`): `set safe-search {url | header}` (url: insert the safe search string into the URL; header: insert the safe search header), with `youtube-restrict {none | strict | moderate}` and `log-search` beside it. The schema (`schema/utm.ts`, `WEBFILTER_PROFILE.children` `web`) only has `urlfilter-table`. What is missing is the enforcement: `coreStages.firstBlocking` only returns a verdict (clean or block) and nothing in the pipeline rewrites a request; inserting a URL string or a header changes the TCP payload length, so a rewrite needs sequence-number adjustment on the rest of the connection. Storing the option without that would break rule 6), `police rate percent N` and every other action of the class (set dscp, priority, bandwidth, shape: stored and shown, no queueing or marking is modelled), `match protocol` (no NBAR: the class never matches, which fails closed), `service-policy output` (stored and rendered, nothing is enforced on egress), hierarchical policies, VLAN-based policies on an SVI, and `control-plane` CoPP (the Catalyst 9600 page says `control-plane` is not supported by `show policy-map`; the platform uses system-cpp-policy). `show policy-map interface` prints the service policy, the classes and the conformed/exceeded counters only, not the full counter block of the reference.

### [otelcol] what the OpenTelemetry Collector service does not cover

`otelcol` (the unit name of the upstream package; the batteries said `otel-collector`) receives OTLP/HTTP on 4318 and OTLP/gRPC on 4317 following opentelemetry-proto v1.3.2 (paths, content types, gzip request bodies, 200 empty success response, 400 bad data, unary Export over HTTP/2 with the grpc-status trailer) and counts what it accepts per signal. Not done: reading /etc/otelcol/config.yaml (ports, receivers, processors and exporters are fixed: no pipeline, no exporter, nothing leaves the collector), partial success and the retryable statuses, snappy and zstd request bodies, gRPC compression, TLS on the receivers, the internal telemetry on 8888. The 404/405/415 wording is the Go collector's, recalled, not sourced. HTTP/2 connections now send and receive trailers (Http2Connection), which other HTTP/2 users ignore.

### [envoy-jwt] what the Envoy gateway does not cover

The `envoy` unit reads /etc/envoy/envoy.yaml (static_resources only) and serves its HTTP listeners: routes by prefix to a cluster (first endpoint, a real TCP connection) or direct_response, and the jwt_authn filter with local_jwks providers (issuer, audiences) and prefix rules, with the verdicts and wording of envoyproxy/envoy main (`source/common/jwt`, `jwt_authn/filter.cc`; the simulator announces 1.28.0, which kept jwt_verify_lib outside the tree). Not done: RS384/512, PS*, ES*, EdDSA and HS384/512 (refused as 'Jwt header [alg] is not supported'), remote_jwks and its cache, from_headers/from_params/from_cookies extraction beyond Authorization and access_token, forward, claim_to_headers, requires_any/all, per-route config, header matching and regex routes, load balancing, health checks, retries, TLS listeners, SDS/xDS dynamic configuration and the JWT error counters of the admin interface. The 503 body of an unreachable upstream is recalled, not read in the source files above. The batteries' `api-gateway` unit (and its dummy-signature tokens, which no validator can accept) does not exist: cases 526, 527, 548 and 550 now sign real RS256 tokens against an Envoy gateway, and 548 proxies to an upstream nginx instead of claiming an Oracle transaction.

## Catalyst EVPN — control plane, VXLAN data plane, ARP suppression and MAC mobility built; type 5 and IRB not built

A Catalyst now originates and imports EVPN routes: `l2vpn evpn instance N vlan-based` + `encapsulation vxlan`, `vlan configuration V` + `member evpn-instance N vni VNI`, `interface nve1` (`source-interface`, `host-reachability protocol bgp`, `member vni VNI ingress-replication`) follow the Cisco IOS XE 17.6 EVPN VXLAN configuration guide for the Catalyst 9300 and the `show nve vni` header of the 16.11 guide, both read only through search-engine summaries because cisco.com is unreachable (the guides were not read in full, column widths are not captured). A VLAN bound to a served VNI makes the switch advertise a type 3 route with its VTEP address and a type 2 route per MAC it learns on that VLAN (label = VNI), with the route target asn:evi and the route distinguisher routerId:evi (both are my reading of "auto", not a quoted default); a received route is imported when its route target matches an instance, and the peer VTEP shows in `show nve peers`. The data plane reuses the router's `VxlanAgent` on the Catalyst bridge path (hooks `overlayKnows/overlayEmit/overlayReceive/overlayDeliver` in `Switch`): a frame of a VLAN bound to a served VNI is encapsulated toward the VTEP of its destination MAC (type 2) or replicated to every remote VTEP (type 3, ingress replication) when broadcast, multicast or unknown; a VXLAN datagram on UDP 4789 is decapsulated into the VLAN without being encapsulated again. ARP suppression: the switch records the IP of each MAC seen in an ARP packet of a served VLAN (the hosts' gratuitous ARP included), advertises a MAC+IP type 2 route, and answers an ARP request for an IP carried by a remote type 2 route on behalf of the host; the CLI knob, if any, is not sourced and none is invented. MAC mobility: the MAC Mobility extended community (RFC 7432 section 15) carries the sequence; the duplicate-MAC detection of section 15.1 is built on the algorithm and defaults of FRRouting stable/9.1 (`bgpd/bgp_evpn_private.h`: 5 moves, 180 s, auto-recovery 1800 s; `zebra/zebra_evpn_mac.c` `zebra_evpn_dup_addr_detect_for_mac`), because www.rfc-editor.org is unreachable and the Catalyst 9600 17.15 reference in the repository has no page on it: a MAC superseded, taken over or heard with a higher sequence 5 times in 180 s is flagged duplicate on that switch, no longer advertised by it and no longer installed from remote routes until 1800 s have passed (`CiscoSwitch.isDuplicateMac`, event `evpn.mac.duplicate`, a Logger warning). Differences from FRR, stated: FRR's freeze is optional and off by default, here it is always on; the IOS XE knobs (limit, time, recovery) and syslog text are not sourced, so the values are constants and no command is invented. Replace them with the Cisco page when it is available. Type 5 routes and symmetric IRB are built on the semantics of RFC 9136 as implemented by FRRouting stable/9.1 (the RFC itself is unreachable): `member vni N vrf V` under `interface nve1` binds a layer 3 VNI to a VRF, `address-family ipv4 vrf V` + `advertise l2vpn evpn` under `router bgp` makes the switch originate one type 5 route per connected prefix of the VRF's SVIs (label = L3 VNI, router MAC extended community = the bridge MAC, route target = the VRF export else asn:vni), a received type 5 whose route target matches the VRF import becomes an overlay route of the VRF, and a packet routed in the VRF toward it is encapsulated on the L3 VNI toward the remote router MAC and routed again by the egress switch (probe-catalyst-evpn-type5-symmetric-irb). THE IOS XE SPELLING IS UNVERIFIED against Cisco: it is not in the Catalyst 9600 17.15 reference of the repository. Limits: only connected SVI prefixes are advertised (no static or BGP-learned VRF routes, no `redistribute`, no gateway IP or ESI), the overlay route is looked up on the L3 VNI only when no connected route matches, no `show` page prints the overlay routes, and MAC+IP type 2 routes are not used for host routing (asymmetric IRB). Not built: per-VNI multicast underlay, the DF behaviour of the VXLAN outer packet (the 50 bytes already count in the outer length and the datagram is fragmentable, DF is not set; whether a real VTEP sets DF is not in the Catalyst 9600 17.15 command reference present in the repository, nor the duplicate-MAC thresholds, nor any `show nve` page), `show nve interface nve1 detail` counters (the layout follows Cisco document 200791 and is release-dependent; its packet and byte counters stay zero until a data plane encapsulates frames; battery case 512 also types the NX-OS form `vn-segment`, which IOS XE does not have), `show nve peers` column values (uptime and flags are `N/A`), and the unification of the NVE vocabulary: the router keeps its own `interface nve1` / `show nve vni|peers` (trie, `VxlanAgent` state, a different column layout) beside the Catalyst's (socle, `EvpnFabric`); two renderings of one view that should be reduced to the documented layout on both.

## SafeSearch on clear HTTP — rewritten in proxy mode; flow mode and the yt-* modes are not

`config webfilter profile` / `config web` / `set safe-search url header` and the `config webfilter search-engine` table (hostname, url, query, safesearch, safesearch-str) exist and are evaluated in the deep-inspection proxy: the decrypted GET request is rewritten (string appended in `url` mode, header line inserted in `header` mode) before it is re-encrypted towards the server. Clear HTTP is rewritten too, in proxy inspection mode: a policy whose web filter profile carries `safe-search` has its port-80 connections terminated by `ClearHttpProxy` (a `TcpInterceptor`, like deep inspection), which scans and rewrites through the same `scanDecrypted` path. Limits: a flow-mode policy forwards packets untouched (whether real FortiOS rewrites there is not captured); the default engine table was captured from FortiOS 7.6.2, but the header strings of bing, youtube and vimeo are not in it; `youtube-restrict none|strict|moderate` (header `YouTube-Restrict`, the one YouTube documents) and `vimeo-restrict` (cookie `content_rating`, as the 7.6.7 reference states) are served in proxy mode; what a real FortiGate inserts beyond that is not captured, and the `translate` search-engine mode is served in terminated connections (`regex::` strings and `case::google-translate`, the latter my reading of Google's hostname encoding; the translated URL goes through the same web filter), but not on forwarded clear packets; the `yt-*` modes (yt-scan, yt-channel, yt-pattern, yt-video) have no consumer in the 7.6.7 reference (it has no YouTube channel filter), so there is nothing to evaluate them against; the proxy handles one request per read (no pipelining or chunked reassembly).

### [tcpdump-printers] printers of tcpdump 4.99.5 with no counterpart in the repository
Mesure : `print-*.c` de tcpdump 4.99.5 (clone superficiel hors depot, jamais execute) contre `src/network/devices/linux/network/tcpdump/` : 159 imprimeurs amont, 138 fichiers `Tcpdump*.ts`. 43 noms amont n'ont pas de fichier du meme nom ; 8 ne laissent AUCUNE trace dans le repertoire : `brcmtag`, `ip-demux`, `ipfc`, `lwapp`, `pktap`, `smb`, `sunatm`, `zeromq`. Les 35 autres (`802_11`, `arcnet`, `atalk`, `atm`, `bt`, `calm-fast`, `cip`, `decnet`, `dvmrp`, `ether`, `fddi`, `fr`, `frag6`, `http`, `ip6opts`, `isoclns`, `juniper`, `lane`, `mobility`, `mpcp`, `null`, `raw`, `realtek`, `rt6`, `rtsp`, `sip`, `sll`, `smtp`, `ssh`, `udp`, `vjc`, `vxlan-gpe`, `whois`, ...) ont un mot-cle quelque part ; que chacun soit un vrai imprimeur avec les textes amont n'est pas mesure.
**Pourquoi ce n'est pas ferme** : d'autres sessions ajoutent des imprimeurs, la liste est datee ; refaire la comparaison avant de s'y fier, puis porter chaque imprimeur depuis son `print-*.c` et son fixture 4.99.x.
Les 8 sans trace n'ont aucun PRODUCTEUR dans le simulateur, donc rien a decoder ni a comparer a la sortie reelle : `zeromq` (aucun service ZeroMQ), `pktap`, `brcmtag`, `lwapp`, `sunatm`, `ipfc`, `ip-demux` (types de liaison ou encapsulations qu'aucun equipement simule n'emet). Porter l'imprimeur d'abord, sans producteur, ne serait testable que sur un fichier de capture ecrit a la main ; le brique manquante est le producteur (le service ou l'equipement qui emet ces trames), pas l'imprimeur.

## `diagnose ips anomaly list` — per-meter rows not captured; SafeSearch header strings not captured

Captured on a FortiOS 7.6.2 image (QEMU under TCG, no KVM): `list nids meter:` then `total # of nids meters: N.`; the simulator prints the same two lines with N from the live DoS-sensor meters. The rows printed for N > 0 were not reached (no traffic path into the image, even with a DoS policy configured), so they are not printed: a total without its rows is the one known inconsistency. Closing it: drive traffic through the image (a second interface bridged to the host) and capture a flood meter. Same capture gave the default `webfilter search-engine` table (shipped as `DEFAULT_SEARCH_ENGINES`): bing, youtube and vimeo are `safesearch header` with no `safesearch-str`, so what FortiOS inserts is not known and header mode applies only to an engine that carries a string; `translate` and the `yt-*` modes are accepted and stored as the box lists them (a replayed export must re-accept the defaults) and have no engine behind them. `youtube-restrict`, `vimeo-restrict` and `log-search` of the web filter profile are not built.

### [oracle-views-left] three real security-related dictionary views still absent
Mesure (base Oracle Free 23.26.4, comparaison par nom de vue) : `DBA_JAVA_POLICY` (123 lignes livrees : les permissions Java d'OJVM, que le simulateur ne porte pas), `DBA_SCHEDULER_JOB_ROLES` (26 lignes : la liste des travaux systeme du planificateur avec leurs dates, a deriver de `DBA_SCHEDULER_JOBS` plutot qu'a copier) et `DBA_SYS_PRIVS_ALL` (1021 lignes : les privileges systeme avec leur chemin d'attribution, a deriver du graphe de roles et de `PrivilegeChecker`). Les 27 autres vues manquantes sont ajoutees (colonnes reelles ; vides sauf `DBA_RSRC_CONSUMER_GROUP_PRIVS` et `DBA_RSRC_MANAGER_SYSTEM_PRIVS`, dont les lignes livrees sont reprises).
**Pourquoi ce n'est pas ferme** : une vue vide n'est vraie que si le simulateur n'a aucun objet pour la fonctionnalite ; ces trois-la ont des lignes reelles qui dependent d'etats que le simulateur calcule deja (planificateur, roles) ou ne porte pas (OJVM).

### [net-helpmsg] the rest of the NERR table
`net helpmsg <n>` reads `windows/WinNetMessages.ts`; a number outside the table answers `<n> is not a valid Windows network message number.` (Raymond Chen, devblogs.microsoft.com/oldnewthing/20170919-00). 3515 is attested only by a third-party lookup. The whole NERR table 2102-2719 is in `NerrMessages.ts`. The Win32 system-error table is in `Win32Messages.ts`; where it shares a number with NERR the NERR text wins (unverified against a real box).

## ZTNA access proxy — http and https services served; tcp-forwarding, ssh, samlsp, web-portal, saas not built

`config firewall vip` accepts `type access-proxy`, `config firewall access-proxy-virtual-host` and `config firewall access-proxy` (api-gateway, realservers) exist with the grammar and the refusals captured on a FortiOS 7.6.2 image (`entry not found in datasource`, `There must be at least one api-gateway or api-gateway6.`, `api-gateway must have at least one realserver.`, `Realserver IP cannot be 0.0.0.0 or 255.255.255.255`; `client-cert` and `empty-cert-action` live on the virtual host, not on the proxy). The http and https services are served by composing the VIP, the real servers and the virtual host into the TLS terminator shared with server-load-balance VIPs (`AccessProxyRegistry`, `SslOffload`): client certificate requested and verified against the firewall trust anchors unless the virtual host disables it (`empty-cert-action accept` tolerates none). Battery case 271 asserted a `tcp-forwarding` configuration the real box rejects (`vip` named an interface, `port` sat under `api-gateway`); it now asserts a valid http gateway and the refusal of tcp-forwarding. Not built: `service tcp-forwarding|ssh|samlsp|web-portal|saas` (a FortiClient and an authentication portal; refused in the platform's wording, not stored), more than one api-gateway per access proxy (a TLS session is relayed whole to one real server, so `url-map` routing cannot be told apart; refused), a probe of the client-certificate SUCCESS path (a client certificate signed by a CA the firewall trusts), `server-pubkey-auth`, `https` service server-side `verify-cert`, ZTNA tags and authentication schemes, the `ssl-certificate` of the virtual host (the VIP's is used). Closing the success path needs a way to put a client certificate on a `curl` client (`--cert`) signed by a CA imported with `config vpn certificate ca`.

## Oracle TCPS — served, mutual TLS and CA-signed wallet certificates included; the orapki texts are not built

`orapki wallet create|add -self_signed|add -trusted_cert|export|display` (syntax of the Oracle Database Security Guide, read through search-engine summaries because docs.oracle.com is unreachable), a TCPS endpoint on the listener (`lsnrctl reload` reads `listener.ora` for a `(PROTOCOL=TCPS)(PORT=n)` address and a `WALLET_LOCATION` whose auto-login wallet `cwallet.sso` holds a user certificate, then wraps the Oracle Net session in the TLS server channel), and the client side (`tcps://host:2484/service` or `(PROTOCOL=TCPS)`, trust taken from the wallet that the client's `sqlnet.ora` names; no wallet is ORA-28759, an untrusted certificate ORA-29024, the plain form against the TCPS port is ORA-12541). Battery 09 cases 443 and 450 and battery 10 case 500 were corrected to the real procedure (they started an `oracle-tcps` unit and a `nginx-h2` unit that no machine has, probed the TCPS port with the default TCP protocol, expected `Protocol : TLSv1.3` where the simulator's s_client prints `New, TLSv1.3, Cipher is`, curled an IIS that had no HTTPS binding, and read `dport=` out of a FortiOS session list); they are green. No `orapki` output could be captured (the public Oracle images ship no `oraclepki.jar`), so the banner of a real orapki and its error texts are not reproduced, `wallet display` prints a layout of mine, and a wallet is a JSON record (`ewallet.p12`, `cwallet.sso`), not PKCS#12. `SSL_CLIENT_AUTHENTICATION = TRUE` in the server's sqlnet.ora is served (client certificate requested and verified against the trusted certificates of the server wallet; the client presents the user certificate of its wallet); absent it is off, a choice, since the older Oracle references list TRUE as the default and the current ones state none. sqlplus reaches `tcps://` through the same resolver as tnsping. CA-signed certificates are served: `wallet add -dn … -keysize N` without `-self_signed` stores a pending request, `wallet export -request`, `cert create -wallet CA -request R -cert C -validity D` (signed with the CA wallet's user certificate) and `wallet add -user_cert` (matched to the request by public key, refused when its issuer is not a trusted certificate of the wallet). Not built: password-protected wallets for the listener (only auto-login wallets are read), `SSL_SERVER_DN_MATCH` (the error Oracle raises on a DN mismatch is not sourced). A Windows client is served: `installOracleInstantClient(dir, { administrator: true })` adds `orapki.exe` (the Instant Client does not ship it), the client reads `sqlnet.ora` from `%TNS_ADMIN%` or `<client dir>\network\admin` and the wallet its WALLET_LOCATION names; `readFileForEditor` must NOT be added to `WindowsPC` (the Oracle code duck-types on it to decide that a machine hosts a database), hence `readOracleClientPath`.

## FortiOS differential corpus — 11 answers of the first corpus (19 more excluded as not comparable) (67 of the second, 98 of the VPN/SD-WAN/log/user families corpus) still differ from the real image

`src/__tests__/unit/network-v2/firewall/fixtures/` holds a 303-command corpus (syntax errors, malformed lines, misplaced verbs, bad values) and its transcript captured on a real FortiGate-VM64-KVM v7.6.2 build3462 (the vrnetlab image `eacik8ssrv6/fortigate:v7.6.2` with `-cpu host` replaced by `qemu64` so it boots under TCG, then `ssh -tt admin@127.0.0.1` with `SSH_ASKPASS` answering `admin`, one session for the whole corpus, `config system console / set output standard` first because of the pager; a session takes about 25 minutes to boot and 100 s to log in). `probe-fortios-syntax-differential.test.ts` replays the corpus on the simulator (hints off) and compares answer and prompt. 225 of 298 answers differed before, 70 still do, each listed with its category in `fortios-7.6.2-syntax-known-divergences.json` (a ratchet: an answer that starts to match must leave the list): platform defaults printed by `get` and `show` (the real image prints its whole default configuration and `get` has no quotes around strings), attribute-specific texts and ranges not yet in the schema (`mtu` is hidden until `mtu-override` is set and then answers `command parse error before '<value>'`, `vlanid` and `vdom` and `device` and `gateway` use `node_check_object fail!`, `extport` has its own range sentence, `alias` is capped at 25), `edit 0` on an integer table keeps the key `0` on the real image, `edit` of `config firewall service custom` and `config firewall vip` stayed silent on the first run but printed `new entry` on a second capture (probably a capture race, not modelled), `tcp-portrange` is refused while `protocol` is `IP`, the `diagnose` tree answers `command_cli_diag:6215 no attribute input.`, `execute ping` prints `Usage:` and `Unable to resolve hostname.`, `execute date|time` ignore a malformed argument, and the session-context cases (the last commands ran inside `config system global`, the simulator answered as at top level). `clone` is absent from `config firewall address` on the real image (`Unknown action 0`) but present in `config firewall policy`, and `rename` asks `Do you want to continue? (y/n)` when the target exists, `move` is `Unknown action 0` on an unordered table, and an unterminated double quote starts a continuation prompt `> ` that swallows lines until the next quote: none of these four is modelled yet.
### [exchange-tracking] what the message tracking log still does not write
`Get-MessageTrackingLog`, `Get-TransportService` and `Set-TransportService` (the six `MessageTrackingLog*` settings, all evaluated) read `exchange/MessageTrackingLog.ts`; a server writes `MSGTRK<yyyyMMdd>-<n>.log` with the page's header and `RECEIVE` (SMTP), `DELIVER` (STOREDRIVER), `SEND` (the relay queue hands a message to the next hop), `FAIL` and `DSN` (a refusal by the remote server, an expiry in the queue, a local recipient that is unknown or whose mailbox is full; the DSN built by `smtp/dsn.ts` is delivered to the sender's mailbox and logged), `EXPAND` (a distribution group, the members in related-recipient-address) and `DEFER` (a relay attempt the next hop could not take). Source: Microsoft Learn, Exchange Server 2019, "Message tracking", "Configure message tracking", "Get-MessageTrackingLog". Inferred, not sourced: which of the sources the page lists goes with which event (SMTP for a refusal, QUEUE for an expiry, RESOLVER for an unknown local recipient and for EXPAND, STOREDRIVER for a full mailbox, DNS for a DEFER with no reachable exchanger, SMTP for the other DEFER), the DSN text (`smtp/dsn.ts`, RFC 3464) and its status codes (RFC 3463: 5.1.1, 5.2.2, 5.4.7), and the recipient-status of a DEFER (the reason the queue recorded). Not done: `DUPLICATEEXPAND`, the files of the Mailbox Transport services (`MSGTRKMD`, `MSGTRKMS`; the page spells them `MSGTRMD`/`MSGTRMS` in one place) and `MSGTRKMA`, a transport-rule rejection (no event named for it on the page), `source-context`/`message-info` contents. An unknown local recipient is accepted at RCPT and fails afterwards, where a real Exchange refuses it at RCPT TO with a 550 5.1.1. The build number after `#Version:` is a neutral `15.01.0000.000`: the pages give the format `15.01.nnnn.nnn`, not a value. `Get-TransportService` prints sizes as `10 MB (10,485,760 bytes)` and ages as `30.00:00:00`, from Exchange's usual output, not from a page read here. `Directionality` is `Originating` when the sender is in the organization's domain, `Incoming` otherwise: the page lists the values, not the rule.

### [tests-red-before-this-work] two audit cases fail on the base
`src/__tests__/audit/cmdlet-parametres-completes.test.ts` fails two cases without any change of mine (`new-netfirewallrule` and six sibling cmdlets read `-WhatIf`/`-PassThru` they do not declare; `limit-eventlog` is missing from the alias table). Seen while checking the Exchange change; not mine to close here.

### [rman-event-loop-probe] a timing probe that is red on the base
`probe-oracle-sqlplus-silencieux-et-rman-a-froid.test.ts` ("60 sauvegardes de suite laissent la boucle d'evenements respirer") expects the longest gap of the event loop under 150 ms; on this machine it measures 459 to 646 ms with no change of mine (stash of everything gives 459 ms), alone or in a batch. Measured since (three rounds of the same 60-backup script on one fresh server, gaps of a 5 ms interval recorded): the first round has ONE gap of 361 ms at its first tick and every other gap under 26 ms, the second and third rounds stay under 25 ms. The loop yields between lines as the probe expects; what the probe catches is the synchronous creation of the Oracle instance by the first `rman` of a fresh server (`getOracleDatabase`), a one-time block the 150 ms budget includes. Not closed: making that creation yield needs the instance build to become asynchronous, which every synchronous caller of `getOracleDatabase` would have to follow.

### [chrony-reselect-red] a probe that is red on the base
`chrony-selection.test.ts` ("[fails before] chronyc reselect forgets the selected source until the next sample (U)") expects a source in state `U` right after `chronyc reselect` and reads `+ * +`; it fails with and without the Oracle views work (stash of everything gives the same), alone or in a batch. Not measured further.

### [oracle-supplied-scheduler-jobs] DBA_SCHEDULER_JOBS has none of the 24 jobs Oracle supplies
A real Oracle Database Free 23.26.4 lists 24 jobs of SYS (PURGE_LOG, FILE_WATCHER, CLEANUP_NON_EXIST_OBJ, BSLN_MAINTAIN_STATS_JOB, ...) with DATABASE_ROLE ALL in DBA_SCHEDULER_JOBS and DBA_SCHEDULER_JOB_ROLES; the simulator lists only the jobs a user created. Seeding them needs their actions (DBMS_PDB, DBMS_CACHE, the autotask windows) or a marker that keeps the sweeper from running a job whose package does not exist; neither is built.

## [tests-red-on-base-dec-2026]

Measured red on the base (git stash) while running the Oracle constraint/index/sequence set, and again on 2f8494665 in a clean worktree: `probe-linux-find-arbre-d-expression.test.ts` case "an unknown user" (expects `find: 'zorglub' is not the name of a known user`, the command answers with the typographic quotes `‘zorglub’` that gnulib's `quote()` uses in a UTF-8 locale; which one is right depends on the locale the machine announces, not diagnosed further), `other-commands.test.ts` case 154 (Cisco L2 switch `router bgp 65000` expects a `%` refusal and gets an empty answer) and `tuto-dns-zero-a-heros.test.ts` groups H and J (Get-DnsServerResourceRecord and Get-DhcpServerv4Lease transcripts differ from the tutorial). Diagnosed since: the transcripts carry dates read from the host clock, and the masks of the comparison only cover the day the tutorial was rendered (the render says `12/15/2026 T`, the replay `D`), so the two groups turn red or green with the calendar. Measured again on 3c18f7b3c (git stash, Dec 21 2026), with the same 105 failure lines on the base and on the PowerShell batch built on it: group H fails because `named` runs as pid 40 where the rendered book shows pid 41 (`ss -ulnp`, `named[41]` in syslog), and group K because the background `tcpdump` job is announced `[J] 42` where the book shows `[J] 43`: the PID allocation of the Linux boot moved by one since the tutorial was rendered, and the masks do not cover PIDs; re-rendering the tutorial (or masking PIDs) closes both. `scenario-panne-09-controleur-domaine.test.ts` (two cases, `DC_DISPONIBLE=oui` not printed after the restart, `WARNING: TCP connect to (192.168.10.1…` instead) is red on the same base; it is the gap of the entry « [hote] une sonde synchrone sans reponse ARP bloque la resolution suivante a la meme heure (scenario 9 rouge) ». `probe-oracle-boucle-plsql.test.ts` (the 6000-INSERT loop is timed and exceeds its budget on a loaded machine) and `netcmds-oracle.test.ts` (26 cases) were red on the base too during the SQL*Plus campaign. None of them is touched by the Oracle or tutorial work; not closed.

## [oracle-ddl-coherence-gaps]

Measured against Oracle Database Free 23.26.4 with one script on both sides, not closed yet:
- A procedure, function or package depending on a dropped table stays VALID in `DBA_OBJECTS` (views are derived at query time now); `DBA_OBJECTS.CREATED` of a view is the time of the query, not of its creation.
- `DROP TABLE` does not go through the recycle bin the way Oracle does (BIN$ names, `DBA_RECYCLEBIN`).
- `ALTER SESSION SET` evaluates only `CURRENT_SCHEMA`, `CONTAINER`, `TIME_ZONE` and `NLS_DATE_FORMAT` (plus a `SERVEROUTPUT` that Oracle does not accept there). Any other name, an NLS parameter, a session-modifiable parameter (`OPTIMIZER_MODE`…) or a name Oracle does not know at all, answers "Session altered." and changes nothing; Oracle refuses an unknown option with `ORA-02248: invalid option for ALTER SESSION`. The completion offers only the four evaluated attributes. Closing it needs the list of session-modifiable parameters (`V$PARAMETER.ISSES_MODIFIABLE` on a real instance) and an evaluation for each one accepted.
- `DBMS_SCHEDULER.RUN_JOB(…, FALSE)` runs synchronously; Oracle starts the job in the background (a following `DROP_JOB` fails with ORA-27478 while it runs).

## [oracle-scheduler-gaps]

Measured against Oracle Database Free 23.26.4, not closed yet: a job enabled with a calendar repeat interval and no start date runs once immediately on the real database (first run at enable time, `RUN_COUNT` 1), the simulator waits for the next calendar boundary; `MAX_RUNS` reached leaves the job SCHEDULED/DISABLED on the real database where the simulator says COMPLETED; the failed `RUN_JOB(…, use_current_session => TRUE)` leaves `STATE` DISABLED and `FAILURE_COUNT` 0 on the real database, the simulator says FAILED and counts it; `DBMS_SCHEDULER.RUN_JOB(…, FALSE)` runs synchronously.

### [oracle] V$MANAGED_STANDBY lists no ARCH rows, V$DATAGUARD_STATUS has one message
Measured against Oracle Free 23.26.4: a real primary lists the ARCn and DGRD processes in `V$MANAGED_STANDBY` (7 rows) and 13 messages in `V$DATAGUARD_STATUS` ("Beginning to archive T-1.S-5", "Completed archiving"); the simulator starts no ARCn background process and emits one configuration message. The columns now match; the rows come from events nobody publishes yet (archiver start/finish).

### [oracle] Expression headers, numeric column widths, recycle-bin space in tablespace usage
Measured on Oracle Free 23.26.4: `SELECT -0.25 FROM dual` heads its column `EXPR` where SQL*Plus prints the expression text, and a NUMBER column is as wide as its data where SQL*Plus uses the default numeric width. Tablespace usage now follows the segments (`estimateTablespaceUsedBytes`) but leaves out the BIN$ segments of the recycle bin, which Oracle counts until a purge; index segments are sized with a default key length there. Index segment sizes are fitted to three reference sizes (2000, 20000, 200000 rows) and are approximate in between.

### [oracle] Partitioning: what is evaluated and what is not
Evaluated since the partitioning change (probe `oracle-partitioning-commands-vs-views`, figures measured on Oracle Free 23.26.4): RANGE, LIST, HASH and RANGE INTERVAL routing (ORA-14400, ORA-14402 unless ROW MOVEMENT), `ALTER TABLE ADD/DROP/TRUNCATE/RENAME/MOVE/SPLIT/MERGE PARTITION` with `PARTITION FOR (value)`, `SELECT ... PARTITION (p)`, `CREATE INDEX ... LOCAL`, the partition views and the `TABLE PARTITION`/`INDEX PARTITION` segments. Not evaluated, measured gaps: (1) the HASH function is not Oracle's (measured: the partition of a row is ORA_HASH(key, 2^k-1) with k = ceil(log2 n), a bucket of n or more folded down by 2^(k-1); `ORA_HASH` itself is not implemented and its algorithm is not documented, so it is not guessed), so a row lands in another hash partition than on a real database, and `SYS_Pn` numbers are sequential from 1; (2) Data Pump now exports and rebuilds the partitioning and the indexes and routes imported rows, and SQL*Loader goes through INSERT; a `direct=true` load that bypasses INSERT would still skip ORA-14400 (not measured); (3) `INSERT/UPDATE/DELETE ... PARTITION (p)` and `PARTITION FOR` are evaluated now (ORA-14401, ORA-02149, ORA-14251 for SUBPARTITION); (4) `ALTER TABLE ... MODIFY PARTITION`, `EXCHANGE PARTITION`, subpartitions (COMPOSITE), REFERENCE/SYSTEM/AUTOLIST partitioning, GLOBAL partitioned indexes are still parsed and ignored; partition statistics cover DBA_TAB_PARTITIONS, DBA_TAB_STATISTICS, DBA_PART_COL_STATISTICS, DBA_IND_PARTITIONS and the PARTITION rows of DBA_IND_STATISTICS (`SHRINK_SPACE` no-op branches of `parseAlterTable`); (5) a partition segment is sized from the rows it holds now, so a DELETE shrinks it where Oracle keeps the high-water mark; (6) `DBA_TAB_PARTITIONS.NUM_ROWS`/`BLOCKS` stay empty after `DBMS_STATS.GATHER_TABLE_STATS` (Oracle fills them).

### [oracle] Data Pump: what the job still does not carry
Measured on Oracle 19c 19.9 (probe `probe-oracle-data-pump-measured-on-19c`, same scripts replayed on both sides). (1) `FULL=Y` carries the schemas only: tablespaces, profiles, directories, contexts and the SYS/SYSTEM/AUDSYS dictionary tables that 19c lists are absent; each needs its own creation order on import. (2) A type imported into the database it came from is created, where 19c answers `ORA-02304` because the DDL holds the type's OID: the simulator has no OID on types. (3) A view created in another schema over a table its owner cannot read is `VALID`, 19c marks it `INVALID` (`ORA-39082` at the end of the import): view validity does not evaluate the owner's privileges. (4) Accepted, shown on the command line and without effect: `COMPRESSION`, `ENCRYPTION*`, `FILESIZE`, `NETWORK_LINK`, `FLASHBACK_SCN/TIME`, `TRANSFORM`, `VERSION`, `ATTACH`, `STATUS`; a real job honours them. (5) The job runs in one call, so `DBA_DATAPUMP_JOBS` never shows it `EXECUTING` and Ctrl-C has nothing to attach to. (6) The unloaded size printed for a table is fitted to six measured tables and may differ in the last digit.

### [oracle] Data Pump PARALLEL: the reference edition refuses it
Measured on Oracle Free 23.26.4: `expdp ... parallel=2` answers `ORA-39002: invalid operation` / `ORA-39094: Parallel execution not supported in this database edition.` The simulator announces 19c Enterprise Edition, so it follows the Enterprise rules instead (PARALLEL accepted; `%U` in DUMPFILE expands to 01, 02, ... one file per degree; the tables are spread over the files round-robin; impdp reads every file of the pattern). Nothing runs in parallel in the simulator and the split of tables over the files is not Oracle's (it balances by size). `FILESIZE`, `%L`/`%T` substitutions and `PARALLEL` on impdp workers are not modelled.

### [oracle] textes d'erreur et largeurs de colonnes : le simulateur annonce 19c, la référence mesurée est 23.26.4
Mesuré contre Oracle Free 23.26.4 (comparaison GRANT/REVOKE) : `ORA-00942` cite l'objet (`table or view "SYSTEM"."NOSUCH" does not exist`), `ORA-01919` est `Role 'X' does not exist.` (aligné dans le catalogue), et un propriétaire peut s'accorder un privilège sur son propre objet (`ORA-01749` en 19c). Les en-têtes de colonnes des vues du dictionnaire (`DBA_ROLE_PRIVS`, `DBA_COL_PRIVS`) prennent la largeur déclarée (128) dans un vrai SQL*Plus, celle des données ici.
**Pourquoi ce n'est pas fermé** : le choix 19c / 23ai est global (bannière, tous les catalogues) et non propre à la sécurité ; les largeurs relèvent du rendu partagé déjà noté plus haut (`numwidth`).

## [oracle] sécurité : écarts mesurés contre Oracle Free 23.26.4 non fermés (profils, connexion, audit)
Même script des deux côtés (profils, verrouillage, SET ROLE, GRANT/REVOKE, audit), statement par statement. Fermés : verrouillage à la N-ième erreur (ORA-01017 puis ORA-28000), `LOCKED(TIMED)`, `SET ROLE ALL EXCEPT`. Restent :
(1) l'audit traditionnel (`AUDIT SELECT ON t`, `AUDIT SESSION BY u`) est refusé par la 23ai (`ORA-46401`) et accepté par le simulateur qui annonce la 19c ; même choix global 19c / 23ai que ci-dessus ;
(2) après un `CONNECT` raté, SQL*Plus 23 écrit `Warning: You are no longer connected to ORACLE.` et répond `SP2-0640: Not connected` aux instructions suivantes, le simulateur répond `ORA-01012`; mesuré aussi sur SQL*Plus 19.3 pour un identifiant de connexion inconnu (`connect u/p@nosuchalias` : ORA-12154, la même ligne `Warning: You are no longer connected to ORACLE.`, puis `USER is ""`), où le simulateur garde l'ancienne session (`USER is "SYS"`) ;
(3) un mot de passe expiré à la connexion : SQL*Plus 23 demande `New password:` / `Retype new password:` sur le fil d'un script, le simulateur répond `SP2-0650` ;
(4) `Connected.` est écrit par un `CONNECT` sous `sqlplus -s`, que le vrai client tait.
**Pourquoi ce n'est pas fermé** : (1) relève du choix de version ; (2)-(4) sont le comportement du client en mode script, mesuré seulement ici sur un script lancé par `@fichier`, et à reprendre avec une capture de terminal interactif.

### [lab-lumiere-fortigate-vdom] le lab Lumière ne se rouvre plus sans avertissement
Mesuré (`labs/ecommerce-lumiere-tutorial.test.ts`, « replays every step ... ») : l'import du lab rend 32 avertissements, quatre par FortiGate (FGT-HQ, FGT-DR, FGT-AG1, FGT-AG2) : `config vdom -> command parse error before 'vdom'`, `config system vdom-property -> command parse error before 'vdom-property'`, et `Unknown action 0` pour les `edit "root"` / `next` / `end` qui suivent. Le shell FortiOS refuse ces deux tables sur un boîtier mono-VDOM, comme le 7.6.2 réel ; la configuration exportée dans le lab les contient encore. Échoue aussi sur la base (arbre mis de côté par `git stash -u`, 8 décembre 2026).
**Pourquoi ce n'est pas fermé** : le lab et son tutoriel sont régénérés ensemble à l'étape suivante de la mise en page SQL*Plus ; l'export sera refait à ce moment-là, depuis un FortiGate qui n'écrit plus ces tables.

### [sqlplus] largeur d'une colonne : ce qui reste après l'alignement sur la longueur déclarée
Fermé : `VARCHAR2(n)` large de `n` (plafonné à `LINESIZE`, 4000 compris), NUMBER large de `max(NUMWIDTH, en-tête)`, DATE large du format NLS, TIMESTAMP et INTERVAL larges de 75, un INTERVAL rendu `+01-02` / `+03 04:05:06.000000` à sa précision, RAW large de deux fois sa longueur, repli des colonnes qui ne tiennent pas sur la ligne suivi d'un séparateur d'enregistrement, pagination ligne à ligne (`SET NEWPAGE`, en-têtes, lignes repliées, `RECSEP`, `BREAK`/`COMPUTE`/`SKIP`, sonde `probe-sqlplus-pagination-measured-on-oracle-19c`), et une colonne issue d'une expression large de la longueur déclarée de son type (sondes `probe-oracle-expression-types-measured-on-oracle-19c` et `probe-sqlplus-layout-measured-on-oracle-19c`). Reste, mesuré contre Oracle 19c 19.3 : (1) `SET TAB` démarre à OFF alors que le SQL*Plus Linux de 19c démarre à ON (`t19z.out`, sonde `probe-sqlplus-tab-and-trimout-measured-on-oracle-19c`) : un terminal affiche la même chose, mais `sqlplus -s ... > f` écrirait des blancs là où le vrai écrit des tabulations ; le basculer change la sortie que des centaines de tests comparent blanc pour blanc, et la valeur par défaut dépend de la plateforme (la documentation dit « system dependent ») ; (2) la colonne VALUE de `nls_database_parameters` est déclarée `VARCHAR2(64)` dans `ALL_TAB_COLUMNS`, mais la vue est `substr(value$, 1, 64)` sur une base AL32UTF8 : la requête la décrit à 256 octets et SQL*Plus lui donne toute la `LINESIZE` (200 sous `LINESIZE 200`, `t19q.out`), le simulateur n'a qu'une longueur par colonne de vue et en affiche 64 ; PARAMETER y est un `VARCHAR2(128)`, le simulateur la déclare sur 30 ; (4) une colonne `TIMESTAMP(n)` garde toute la fraction qu'on lui donne : 19c l'arrondit à l'insertion (`TIMESTAMP '2026-12-03 22:11:12.6'` rangé dans un `TIMESTAMP(0)` s'affiche `22.11.13`, et `t3 - ts` entre un `TIMESTAMP(3)` et un `TIMESTAMP` qui ont reçu la même valeur rend `-000000000 00:00:00.000456`, `t20j.out`), le simulateur garde `.6` et rend une différence nulle ; (5) `NLSSORT`, `BFILENAME`, `UNISTR` et les types nationaux ne sont pas typés (voir `[oracle-expression-types]`). ; (6) `DESC` d'un objet absent écrit `ORA-04043: Object x does not exist.` (texte de 23ai, épinglé par `oracle-describe-and-show-vs-real-oracle`), 19c écrit `ORA-04043: object x does not exist` (`t20q.out`) ; de même `ORA-00942` est écrit `table or view "SYSTEM"."NOSUCH" does not exist` (23ai) là où 19c écrit `table or view does not exist` (`wh/all.out`), et le texte 23ai d'`ORA-01722` remplace celui de 19c, et une instruction suivie d'un mot de trop (le contenu de `SELECT 1 AS one` / `FROM dual` lu par `@`, puis `PROMPT y` et `/`, `pl1/all2.out` cas u2) écrit l'`ORA-03049: SQL keyword 'PROMPT' is not syntactically valid following '...'` de 23ai, sur plusieurs lignes, là où 19c écrit `ORA-00933: SQL command not properly ended` (la sonde `probe-sqlplus-block-and-buffer-termination-measured-on-oracle-19c` ne compare de ce cas que le début et la fin) ; (7) `DESC DBA_USERS` ne marque aucune colonne `NOT NULL` (19c : USERNAME, USER_ID, ACCOUNT_STATUS, DEFAULT_TABLESPACE, TEMPORARY_TABLESPACE, CREATED, PROFILE), décrit USER_ID en `NUMBER(10)`, PASSWORD en `VARCHAR2(40)`, LAST_LOGIN en `DATE` (19c : `NUMBER`, `VARCHAR2(4000)`, `TIMESTAMP(9) WITH TIME ZONE`) et ajoute EXTERNAL_SHARD, MANDATORY_PROFILE_VIOLATION et PROTECTED que 19c n'a pas (`t20q.out`) ; (8) le code de sortie d'un `sqlplus` INTERACTIF lancé depuis cmd ou PowerShell (`EXIT 3`, `WHENEVER SQLERROR EXIT`) n'atteint ni `%ERRORLEVEL%` ni `$LASTEXITCODE` : `WindowsTerminalSession` intercepte la ligne `sqlplus` hors de l'interpréteur batch et son `exitSubShell` ne reçoit aucun code (le chemin non interactif, `sqlplus -s ... @f`, le transmet par `runOracleClient`) ; sous Linux le code atteint `$?` dans les deux cas ; (9) le message `O/S Message:` d'un `SPOOL` qui ne peut pas créer son fichier est toujours `No such file or directory` : le port `SqlPlusFileIO.write` ne rend qu'un booléen, alors que 19c écrit `Permission denied` pour un répertoire interdit en écriture (`wh5/e13`) ; (10) sous `TRIMSPOOL OFF`, 19c écrit la ligne `ORA-00942: table or view does not exist ` du fichier de spool avec un blanc final que le terminal (`TRIMOUT ON`) n'affiche pas (`wh9/all.out`) ; la règle qui le produit (toutes les lignes `ORA-` ? le texte du message serveur ?) n'est pas mesurée, le simulateur n'en écrit pas. ; (11) `TTITLE` et `BTITLE` n'existent pas : `TTITLE OFF` est refusé (`SP2-0734`) et `SHOW TTITLE` répond `SP2-0158`, 19c écrit `ttitle OFF and is the first few characters of the next SELECT statement` (`semi/all.out`) ; (12) `SHOW` d'une option inconnue écrit après `SP2-0158` la ligne `Help: https://docs.oracle.com/error-help/db/sp2-0158/` de 23ai, que 19c n'écrit pas (`semi/all.out`), et 23ai l'écrit après toutes les erreurs `SP2-`, pas seulement celle-ci ; (13) un `HOST` sans commande dans un script lu avec l'entrée standard fermée écrit une ligne vide sous 19c (`pr1/h.out`), le simulateur ouvre un shell interactif et n'en écrit pas.
**Pourquoi ce n'est pas fermé** : (1) la valeur par défaut de `TAB` est un choix laissé ouvert ; (8) demande que la session terminal Windows porte un état de dernier code (cmd et PowerShell) qu'un sous-shell puisse écrire en sortant ; (9) demande que le port de fichiers de SQL*Plus rende l'erreur du système de fichiers et non un booléen ; (10) demande d'abord une capture qui isole la règle ; (2) demande que la vue du dictionnaire porte la requête qui la définit, pas seulement ses colonnes ; (4) demande que le stockage d'une colonne arrondisse à la précision du type ; (6) et (7) : le simulateur suit 23ai pour ce texte et ce dictionnaire alors que sa bannière annonce 19c, et d'autres sondes épinglent la version 23ai. (11) demande la mise en page des titres de page (TTITLE / BTITLE, `SQL.PNO`, `SKIP`, `CENTER`…) dans le moteur de pagination ; (12) même raison que (6) ; (13) demande le type binaire dans l'analyseur lexical, l'exécuteur et le moteur de rendu ; (14) demande que le sous-shell sache que son entrée standard est fermée.

### [sqlplus-set-column-bounds] SET et COLUMN FORMAT : ce que la référence 19c ne permet pas de trancher
Mesuré sur le simulateur (sonde `probe-sqlplus-set-and-column-format-measured-on-the-19c-reference`) après la fermeture des refus documentés (SP2-0265 pour toute option ON/OFF, SP2-0268 pour PAGESIZE / NUMWIDTH / LONG non numériques, SP2-0246 pour un FORMAT qui n'est ni `An` ni un modèle numérique de la table 12-1, `WRA` abréviation de `WRAP`). Reste : (1) `SET LINESIZE abc` remet 80 sans rien dire, `SET LINESIZE 0` et `SET LINESIZE 40000` sont rangés tels quels ; la référence dit « 1 to a maximum that is system dependent », seul un extrait de moteur de recherche d'une capture Solaris (OraFAQ, fil 51169) donne `SP2-0267: linesize option 33000 out of range (1 through 32767)`, et LINESIZE accepte le mot `WINDOW` comme NEWPAGE accepte `NONE` : un mot inconnu y répond-il SP2-0268 ou, comme NEWPAGE (`t20*.out`), SP2-0158 suivi de l'usage ? (2) `SET PAGESIZE -1` et `SET PAGESIZE 60000` sont rangés : la référence 19c ne donne aucune borne (un client 4.1 répondait `out of range (2 through 50000)`, mais 19c accepte 0) ; de même les bornes de NUMWIDTH et de LONG ; (3) un format dont le type ne correspond pas à la colonne : `COLUMN sal FORMAT A5` sur un NUMBER affiche `#####` pour 1250.5, `COLUMN ename FORMAT 999` sur un VARCHAR2 réduit la colonne à 4 caractères et replie `SMITH` ; la référence n'en dit rien ; (4) `COLUMN x FORMAT DATE` (élément de la table 12-1 : un NUMBER jour julien affiché `MM/DD/YY`) est accepté mais rendu comme un nombre, la largeur de la colonne n'étant pas documentée ; (5) des retours de la communauté Oracle signalent `9G999G999D99` refusé par SP2-0246 sur une version (bogue selon Oracle) : le simulateur l'accepte ; (6) dans `COLUMN sal HEADING 'x' FORMAT zz`, l'en-tête est appliqué avant que le format ne soit refusé ; (7) les abréviations des options de SET sont écrites trois fois (`SET_OPTIONS_WITH_ONE_VALUE`, le `switch` de `handleSetOne`, celui de `showSettingLine`), et `TIME` (une autre option) figure dans la première comme abréviation de TIMING.
**Pourquoi ce n'est pas fermé** : (1) à (6) demandent une capture d'un client 19c (forums.oracle.com, community.oracle.com et orafaq.com ne sont pas joignables depuis cet environnement, et l'image Docker 19c n'est plus là) ; la règle 8 interdit de fixer une borne ou un texte sur la foi d'un extrait. (7) demande une table d'options unique (nom, plus courte abréviation, lecteur de valeur, rendu de SHOW) qui remplace les trois `switch`, à faire d'un bloc avec les tests de SET et SHOW.

### [acl-port-keywords] une ACE IPv4 rend son port en chiffres, l'IPv6 en mot-cle
Mesure (probe `probe-configuration-entered-twice-is-kept-once`) : `access-list 100 permit tcp any any eq 80` est rendu tel quel dans `show running-config` et `show access-lists`, alors qu'IOS ecrit `eq www` ; la meme ACE dans une `ipv6 access-list` est rendue `eq www` (`aclPortKeyword`). Deux rendus d'un meme fait qui se contredisent selon la famille d'adresses.
**Pourquoi ce n'est pas fermé** : `formatPortSpec` (IPv4) sert aussi d'identite pour retirer une ACE (`no permit ...`) et 33 fichiers de tests tapent ou attendent ces lignes ; le passage aux mots-cles est un changement de rendu a faire d'un bloc, en verifiant chaque mot-cle sur une capture IOS.

### [vrp-ping-timeout-unit] `ping -t` de VRP est lu en secondes
Mesure : `parseHuaweiPing` (`shells/huawei/huaweiPing.ts`), que partagent le routeur VRP et le commutateur Huawei, multiplie la valeur de `-t` par 1000 ; depuis qu'une Vlanif attend le delai d'un echo sans reponse (probe `probe-an-unanswered-svi-echo-waits-its-timeout`), `ping -t 500 10.0.0.1` y attendrait 500 s par echo. Un resultat de recherche cite la reference de commandes des S1720/S2700/S5700/S6720 V200R011C10 (« Ping and Tracert Configuration Commands », EDOC1000178165) : `-t timeout` « ranges from 0 to 65535, in milliseconds. The default value is 2000 » ; le guide de depannage des S (EDOC1000091883) ecrit « The default value is 2s ».
**Pourquoi ce n'est pas fermé** : support.huawei.com n'est pas joignable depuis cet environnement (ENOTFOUND) ; la page n'a pas pu etre lue, et la regle 8 interdit de changer l'unite sur la foi d'un extrait. A fermer des que la page (ou une capture VRP de `ping -t`) est lisible, en verifiant aussi `tracert -w`.

### [oracle-date-subject] un format de date ne sait pas s'il met en forme un DATE ou un TIMESTAMP
Mesure contre Oracle Free 23.26.4 (sonde `probe-oracle-date-format-model-measured-on-oracle-free`) : `TO_CHAR(DATE '2026-01-04', 'DD X')` et `'DD FF'` levent `ORA-01821`, `X` et `FF` n'existant que pour un TIMESTAMP ; `FF` sans chiffre rend la precision du type (9 chiffres pour un litteral TIMESTAMP, 6 pour `SYSTIMESTAMP`) ; `TO_CHAR(SYSTIMESTAMP)` sans format suit `NLS_TIMESTAMP_TZ_FORMAT` ; `TZR` d'un `TIMESTAMP '... Europe/Paris'` rend `EUROPE/PARIS` et `TZD` `CET`. Le simulateur accepte `X` et `FF` dans le `TO_CHAR` d'un DATE, rend toujours 9 chiffres pour `FF`, rend un TIMESTAMP sans format selon `NLS_DATE_FORMAT`, et une region devient son decalage a l'evaluation (`TZR` rend `+01:00`, `TZD` rien). `TZH`/`TZM`/`TZR`/`TZD` lisent bien le decalage que porte la valeur et levent `ORA-01821` sur une valeur qui n'en porte pas. `NLS_DATE_FORMAT` et `TO_DATE`, qui ne lisent que des DATE, refusent bien `X`, `FF` et les elements de fuseau.
**Pourquoi ce n'est pas fermé** : une valeur evaluee (`WallDate`, ou le texte `YYYY-MM-DD HH:MI:SS[.f][ +hh:mm]`) ne porte ni son type, ni sa precision, ni sa region ; le `TO_CHAR` de `ScalarFunctionEvaluator` ne peut donc pas choisir entre `'date'` et `'timestamp'`. Le type statique du premier argument existe maintenant (`expressionType`, `executor/ExpressionTypes.ts`, qui type deja `TO_CHAR` d'un TIMESTAMP avec `NLS_TIMESTAMP_FORMAT`) ; reste a le passer a l'evaluation de `TO_CHAR`, qui ne recoit aujourd'hui que des valeurs.

### [oracle-perf] les sondes de temps Oracle dépassent leur budget depuis les commits Oracle d'origin/mandeng
Mesuré le 6 décembre 2026 sur la même machine (4 cœurs), fichier par fichier, hors de tout autre lot : `probe-oracle-boucle-plsql-et-journal-d-alerte` (6000 INSERT dans un bloc PL/SQL, budget 1500 ms) prend 1758 et 1791 ms sur `origin/mandeng` (666a01801) et passe une fois sur deux ; `probe-oracle-sqlplus-silencieux-et-rman-a-froid` (60 sauvegardes RMAN, budget 150 ms entre deux respirations) prend 180 ms. Sur la branche d'avant ces commits (85d1cf9b6), les deux tiennent leur budget à chaque passage ; l'arbre fusionné se comporte comme `origin`. Dans un lot chargé, `probe-oracle-fenetres-tri-et-resultat-geant` (INSERT … SELECT de 300 000 lignes, 2500 ms) passe aussi au-dessus (2573 ms). Les commits Oracle entrés entre les deux : 96c826ea1 (enregistrements d'annulation de V$TRANSACTION), d9d78fb23, 4ec472e84, 1aa80a64c, 0ea4b3f5c, 2ee2cb6e8 (contraintes différées).
Remesuré le 10 décembre 2026, fichier seul : 2114 et 1644 ms sur la base du commit « un bloc PL/SQL s'exécute à / », 2143 et 2212 ms avec lui (le bloc y est tapé suivi de `/`) — le même bruit, la sonde tombe des deux côtés.
**Pourquoi ce n'est pas fermé** : la mesure est bruitée (un même état passe puis échoue), une bissection demande plusieurs passages par commit ; le coût par INSERT ajouté par l'un de ces commits reste à isoler, sur le moteur qui le porte, avant de toucher aux budgets.

### [oracle-binary-floating] what BINARY_DOUBLE and BINARY_FLOAT still lack

Measured on Oracle Free 23.26.4 (probe `probe-oracle-binary-floating-measured-on-oracle-free-23-26`):
1. **PL/SQL converts a binary floating value to text as a NUMBER.** `dbms_output.put_line(1.5d)`, and `put_line(x)` for `x binary_double`, print `1.5` where the real block prints `1.5E+000` (`3.33333343E-001` for a BINARY_FLOAT, `to_char(x * 2)` gives `3.0E+000`). PL/SQL values carry no type and its expressions have no typer, so the text conversion cannot tell a BINARY_DOUBLE from a NUMBER; the literals, the single precision of a BINARY_FLOAT variable and the value handed to a bind variable are right.
2. **A character function reads a binary floating argument as a NUMBER.** `LENGTH(1.5d)` answers 3 where the real database answers 8 (`1.5E+000`). The implicit conversion is made for `||`, TO_CHAR and a value stored in a character column (INSERT, UPDATE), not for the arguments of the other functions.
3. **Single precision is applied where a BINARY_FLOAT value is stored, converted (CAST, TO_BINARY_FLOAT), returned by a query column, compared, printed or dumped, not after each operation inside one expression**: `(2/3f)*3` is computed in double and rounded once. No measured case differs.
4. **TO_BINARY_DOUBLE with a format model and an invalid string** answers the 19c `ORA-01722: invalid number` of the number-model parser, where 23.26 writes its detailed wording; TO_NUMBER with a model does the same.

### [oracle-expression-types] ce que le typage des expressions ne couvre pas encore
Mesure contre Oracle 19c 19.3 (captures `t19.out`, `t19h.out`, `t19c.out`, `t19b.out`) : (1) la pseudo-colonne `ROWID` et les fonctions `ORA_HASH`, `TO_NCHAR`, `NLS_UPPER`, `NLS_LOWER`, `NLS_INITCAP` repondent `ORA-00904` (le typeur sait deja que `NLS_UPPER(v4)` est `VARCHAR2(16)`, `NLS_UPPER(c3)` `CHAR(12)`, et sur une colonne declaree en caracteres `NLS_UPPER(v5c)` `VARCHAR2` 320/80 C et `NLS_LOWER(c3c)` `CHAR` 192/48 C, captures `t19l.out` et `t19m.out`) ; (2) les types nationaux : un `NVARCHAR2(10)` a `DATA_LENGTH` 20 et `CHAR_USED` `C` (AL16UTF16, longueur en caracteres), `LOWER(nv)` est `NVARCHAR2` 20/10 C, `nv || 'x'` `NVARCHAR2` 22/11 C, `TO_CHAR(nc)` `VARCHAR2` 48/12 C, `SUBSTR(nv, 1, 2)` `NVARCHAR2` 4/2 C ; le simulateur range un NVARCHAR2 comme un VARCHAR2 en octets ; (3) un INTERVAL declare perd sa precision (`DataType` le nomme toujours `YEAR(2)`/`DAY(2) TO SECOND(6)`) et `USER_TAB_COLUMNS` ne rend ni sa longueur ni sa precision (19c : 5/2/0 pour `YEAR(2) TO MONTH`, 11/2/6 pour `DAY(2) TO SECOND(6)`) ; un intervalle calcule (`ts - ts`, `d - ts`, `iym + iym`, `ids + ids`) a `DATA_LENGTH` 24 et une precision de tete 9 (`ids + ids` est `DAY(9) TO SECOND(9)`), et `SYSTIMESTAMP - SYSTIMESTAMP + ts` leve `ORA-01722` la ou Oracle rend un `TIMESTAMP(9)` ; (4) le litteral `''` est `CHAR(0)`, le simulateur le lit comme `NULL` (`VARCHAR2(0)`) parce que l'analyseur le replie en litteral nul ; (5) `DUMP` d'un VARCHAR2 ecrit `Typ=96` (CHAR) au lieu de `Typ=1` ; (6) la conversion d'un nombre en texte suit Oracle (`.5`, 40 caracteres au plus, scientifique a 35 chiffres au-dela) mais un nombre est un double : `1/3` a 16 chiffres la ou Oracle en ecrit 39, et un entier de plus de 17 chiffres perd les suivants .
**Pourquoi ce n'est pas fermé** : chaque point est une brique a part (stockage du jeu de caracteres national, type intervalle porteur de sa precision, ROWID physique, nombre decimal a 40 chiffres) ; les typer sans que le moteur les evalue serait ranger un critere qui n'a pas d'effet.

### [oracle-bc-dates] une date avant l'an 1 se lit mais ne se range pas
Mesure contre Oracle Free 23.26.4 (`todate-all.out`, sonde `probe-oracle-to-date-measured-on-oracle-free`) : `TO_DATE('-5', 'SYYYY')` et `TO_DATE('0005 BC', 'YYYY BC')` donnent l'an -5 (affiche `-0005-12-01` sous `SYYYY-MM-DD`). Le lecteur du modele (`dateFormatModel.parseDateText`) lit bien le signe et l'ere, mais `dateSupport.parseDateText` ecrit l'annee sur quatre chiffres non signes et `WALL_TEXT` n'accepte pas de signe : la valeur produite (`00-5-12-01 …`) n'est relue par rien.
**Pourquoi ce n'est pas fermé** : le texte mural `YYYY-MM-DD HH:MI:SS` est le format de stockage de tout le moteur (comparaison, tri, arithmetique, rendu, Data Pump) ; lui donner un signe touche chacun de ses lecteurs, a mesurer avec l'arithmetique des dates avant J.-C.

### [oracle-views] DML sur une vue jointure, INSERT ... SELECT sous WITH CHECK OPTION, ALTER VIEW ADD CONSTRAINT
Mesuré contre Oracle Free 23.26.4 : (1) une vue jointure dont une table est « key-preserved » accepte `DELETE`/`UPDATE` de ses colonnes (`DBA_UPDATABLE_COLUMNS` : `T_ID` YES, `ID` NO) ; le simulateur répond `ORA-01732` pour toute vue jointure et `NO` à toutes ses colonnes. (2) `INSERT INTO v SELECT …` sur une vue `WITH CHECK OPTION` n'est pas contrôlé (seul `INSERT … VALUES` l'est, `ORA-01402`). (3) `ALTER VIEW v ADD CONSTRAINT … DISABLE NOVALIDATE` (contrainte `P`/`U`/`R` de vue, `VIEW_RELATED = 'DEPEND ON VIEW'`) n'est pas analysé.
**Pourquoi ce n'est pas fermé** : (1) demande de calculer la préservation de clé d'une jointure ; (2) demande un contrôle ligne à ligne après coup avec retour en arrière de l'instruction ; (3) demande un magasin de contraintes porté par une vue.

### [oracle-triggers] compilation des instructions SQL d'un corps de trigger, DBA_TRIGGER_COLS
Mesuré contre Oracle Free 23.26.4 : `create trigger … begin select from; end;` est créé avec des erreurs de compilation (`DBA_ERRORS` : `PL/SQL: SQL Statement ignored` ligne 1 position 7, `PL/SQL: ORA-00936: missing expression` position 14), le trigger est `INVALID` et chaque DML sur la table répond `ORA-04098`. Le simulateur ne vérifie à la création que la syntaxe PL/SQL (`parsePlsql`) ; une instruction SQL statique fautive n'échoue qu'à l'exécution (`ORA-00904`). `DBA_TRIGGER_COLS` ne liste que les colonnes de `UPDATE OF` (Oracle : les colonnes référencées par `:new`/`:old` avec leur usage `NEW IN OUT`, `NEW IN`, `OLD IN`).
**Pourquoi ce n'est pas fermé** : compiler le SQL statique d'un bloc PL/SQL demande de rattacher le parseur SQL (positions d'erreur comprises) au compilateur PL/SQL, ce que ni les procédures ni les paquets ne font non plus ; à faire une fois pour tous les objets stockés.

### [oracle-objects] DBA_SOURCE d'un type, DBA_TABLES.IOT_TYPE, CREATE MATERIALIZED VIEW sans privilège
Mesuré contre Oracle Free 23.26.4 : (1) `CREATE TYPE zzo.ty AS OBJECT (…)` écrit une ligne `TYPE` dans `DBA_SOURCE` (texte tel que saisi) ; le registre de types du simulateur ne garde pas le texte source. (2) `DBA_TABLES` n'a pas la colonne `IOT_TYPE` (`DBA_TABLES` figure encore dans la liste des vues de colonnes différentes). (3) `CREATE MATERIALIZED VIEW` pour un schéma sans `CREATE MATERIALIZED VIEW` répond `ORA-01031` ; le simulateur la crée.
**Pourquoi ce n'est pas fermé** : (1) demande de conserver le texte dans `TypeRegistry` ; (2) fait partie de l'alignement complet des 100+ colonnes de `DBA_TABLES` ; (3) le contrôle de privilège de création d'une vue matérialisée n'est pas câblé.

### [memory] contenu paresseux des fichiers Oracle matérialisés
Mesuré (instantané du tas après un `gc` pris dans un contexte `vm` neuf ; un `gc()` appelé depuis le test ne collecte rien dans vitest) : sur un serveur Oracle avec une table de 15 000 lignes de 100 caractères, l'image de fichier de données tenue par le VFS pèse 3,7 Mo de chaîne et les lignes 1,7 Mo ; le reste du tas mesuré sous vitest est du code transformé et des sourcemaps (330 Mo, absents du navigateur). Les journaux de flashback étaient le poste qui grossissait avec l'usage (192 Mo pour 40 commits, ramenés à 7 Mo par `FlashbackImageStore` et par le partage des lignes de `TableHistory`).
Mesuré ensuite dans un Chromium réel (CDP, tas après `gc`, 15 000 lignes) : les valeurs construites par `rpad`/`||` sont des chaînes concaténées (cordes) que `OracleInstance._redoBuffer` retenait entières, tant qu'aucun log switch ne le vidait : +41 Mo pour 20 commits, +7 Mo une fois les chaînes aplaties à l'entrée du tampon (`flattenRowStrings`) ; la création de la table passe de 163 à 139 Mo. Le même aplatissement n'est pas appliqué aux lignes de `TableHistory` (essayé : sans effet mesurable).
**Pourquoi ce n'est pas fermé** : rendre l'image d'un fichier de données paresseuse (`registerGeneratedFile` du VFS) économiserait de l'ordre d'une fois le volume des lignes, mais ces fichiers sont aussi écrits par RMAN (restauration), par `dd`/`cp`/redirection (sondes de corruption) et relus à l'ouverture ; un fichier généré ne supporte pas ces écritures. À faire avec un modèle « contenu stocké seulement si modifié depuis l'extérieur », après avoir mesuré le tas d'un navigateur réel (le chiffre ci-dessus vient de vitest).

- [oracle-stats] DBA_TABLES.BLOCKS after ANALYZE follows `BlockModel.tableHighWaterBlocks` (minimum 5, payload 7372 bytes). Measured on Oracle Free 23.26.4 with 58-byte rows: 1..100 rows -> 1 block, 300 -> 3, 500 -> 5, 2000 -> 20, 10000 -> 84, 50000 -> 418 (about 119 rows per block, no minimum); the simulator gives 5, 5, 5, 20, 90, 450. Not closed: the same model sizes the extents of DBA_SEGMENTS, so changing it needs both measured together.

- [oracle-sql] Measured on Oracle Free 23.26.4 (150 expressions, 27 still differ): INTERVAL values print as numbers or as their literal (NUMTODSINTERVAL / NUMTOYMINTERVAL missing, timestamp - timestamp gives days as a number, DATE + INTERVAL MONTH is wrong, `systimestamp - systimestamp`), `AT TIME ZONE`, ORA_HASH (Jenkins lookup, source not reached), TZ_OFFSET, REGEXP_LIKE as a select item, TO_CHAR of a NUMBER without a model (Oracle gives up to 39 digits), EXTRACT(SECOND) fraction, SYS_CONTEXT USERENV db_name/instance_name/sid values, the ORA-01722 23ai wording for TO_NUMBER, ROWID pseudo-column in a FROM-less query. Also missing as syntax: PIVOT / UNPIVOT, JSON_VALUE / JSON_QUERY / JSON_OBJECT / JSON_ARRAY, XMLELEMENT, MEDIAN as a window function. The scalar evaluator's switch (`ScalarFunctionEvaluator`) no longer copies the string functions, but still carries its own ABS, ADD_MONTHS, CEIL, COALESCE, DECODE, EXTRACT, FLOOR, GREATEST, LAST_DAY, LEAST, MOD, MONTHS_BETWEEN, NEW_TIME, NEXT_DAY, NULLIF, NVL, NVL2, REMAINDER, ROUND, SIGN, SYSDATE, SYSTIMESTAMP, SYS_CONTEXT, SYS_GUID, TRUNC, USER and USERENV beside the registry (`numericFunctions`, `dateFunctions`, `nullFunctions`, `systemFunctions`); the date ones read the session through the host, so each pair has to be compared before the switch copy goes.

- [oracle-sqlplus-remote-reads] Seen while aligning SHOW ERRORS (December 2026): a SQL*Plus session connected over Oracle Net sends its statements on the wire (`executeOverOracleNet`) but re-binds `this.db` to the remote database object, and SHOW ERRORS (the compilation error store and the last compiled object), SHOW PARAMETER/SPPARAMETER and the completion sources (`SqlPlusSources.ts` reads `getDatabase()` for schemas, relations, users, roles, sequences, procedures; `columnNamesOf`, `describedColumnsOf` and `readableColumnsOf` read the same object) read that object in memory: nothing crosses the network for them. The DBMS_JAVA.SHORTNAME query of SHOW ERRORS JAVA does. DESCRIBE is closed: it asks the server with an Oracle Net Describe call answered by `describeObject` (probe-oracle-describe-over-oracle-net-measured-on-23-26), and an error's code and position come from the server too (probe-oracle-net-error-position-measured-on-23-26). Closing the rest means answering those reads on the wire, through dictionary queries (USER_ERRORS/ALL_ERRORS, ALL_TAB_COLUMNS, V$PARAMETER) sent like any statement or a call of the same kind as Describe; for the completion, without one round trip per keystroke.
- [oracle-json] JSON_VALUE / JSON_QUERY / JSON_OBJECT / JSON_ARRAY / JSON_EXISTS exist with the default behaviour only: the RETURNING, ON ERROR / ON EMPTY and NULL ON NULL tails are parsed and skipped (a criterion stored and not evaluated), JSON_TABLE exists (PATH, EXISTS, FOR ORDINALITY, NESTED PATH, DEFAULT ... ON EMPTY, correlated comma / CROSS / LEFT JOIN) but not the other ON ERROR / ON EMPTY clauses, FORMAT JSON columns or a view over it; filter expressions in paths and JSON_OBJECTAGG / JSON_ARRAYAGG are missing.

- [oracle-sqlplus] Measured on Oracle Free 23.26.4 (script of 60 client commands): `&&y` with no DEFINE should prompt (here ORA-00900 on the ampersand); SET ECHO ON does not echo the commands of a script. (Rechecked in December 2026: the buffer editing commands, the `:B` heading of `select :b from dual` and the DEFINE listing of the built-ins now answer as Oracle, the values of the built-ins following the simulator's 19c identity.)

## FortiOS — visible attributes: 104 still differ from the real image (inventory capture)

Seen with `get` on every table of the schema at its default state (corpus generated from the schema, replayed on the 7.6.2 build3462 image and on the simulator; the lists are compared as sets). Left: attributes that exist only in the simulator (`ssh-kex-algo` family and `vdom-mode` in `system global`, console `mode`/`baudrate`, `vcluster`, `span-*`, `ssh` algorithms…), tables a single-vdom FortiGate refuses (`config vdom`, `config system vdom-property`, `config system nat64`), `tos`/`tos-negate` (real shows them only once `tos-mask` is set) and `ha-mgmt-status` (real hides it in standalone mode; gating it needs `set mode a-p`, and a lone `a-p` unit in the simulator stops forwarding — separate defect). Also: 1288 attributes the real `get` lists that the schema does not declare (184 in `system global`, 107 in `system settings`, 83 in `system interface`…); their types are not readable from `get`.
- [oracle-sqlplus] Measured on Oracle Free 23.26.4 (script of 60 client commands): EDIT is unknown (LIST, CHANGE, APPEND, DEL, INPUT, SAVE and GET exist); SET ECHO ON does not echo the commands of a script.

- [oracle-plan] `EXPLAIN PLAN FOR` and `SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY[(table, statement_id, format)])` answer the measured layout (rows of the plan table, `plan/PlanTable.ts` and `plan/PlanFormatter.ts`), and SET AUTOTRACE prints that table in its `Execution Plan` section. EXPLAIN PLAN resolves the statement it explains (ORA-00942, ORA-00904, ORA-01039 for the objects under a view and for a dictionary view without SELECT ANY DICTIONARY), so AUTOTRACE reaches SP2-0612. Measured on Oracle Free 23.26.4, still open: a MODEL clause is not parsed there (ORA-00900 where Oracle explains it); EXPLAIN PLAN of V$MYSTAT by a user holding only SELECT_CATALOG_ROLE answers `ORA-28113: A virtual private database policy (VPD) predicate error has occurred.` on 23.26, where the simulator explains it; PLAN_TABLE is not a table (`select`/`delete from plan_table` answer ORA-00942), so the plan AUTOTRACE explains stays in the session store where SQL*Plus deletes it, and the `SELECT COUNT(*) FROM SYS.USER_TABLES WHERE TABLE_NAME = 'PLAN_TABLE'` check is not sent. Also open, remeasured on 19.3 (captures cag17, cag32): DISPLAY_CURSOR / DISPLAY_AWR; the sections of ALL and ADVANCED (Query Block Name / Object Alias, Outline Data, Column Projection, Query Block Registry), both accepted and printed as TYPICAL; the plan hash value; cost, rows and bytes, which are the simulator's own estimates (real: a full scan of a small table costs 3, `(%CPU)` is 25 on a sort above it, rows follow the selectivity of the predicate, bytes the average length of the columns read); everything the cost decides, that is the MERGE JOIN and the join order, an index range scan chosen for BETWEEN or `<`, an EXISTS turned into a join with its index access, the FULL SCAN / FAST FULL SCAN choice of COUNT(*) on a large table; the predicates of joins; the note `estimated index size: 65536  bytes` of CREATE INDEX; MERGE, which is explained as a bare SELECT STATEMENT; the 'adaptive plan' Note. All of it needs an optimizer cost model, a subsystem of its own. Columns of PLAN_TABLE left null or simplified (measured on 19.3): OBJECT_ALIAS, OBJECT_INSTANCE, QBLOCK_NAME, PROJECTION, and OTHER_XML without `qb_registry` nor `outline_data`.
- [oracle-dictionary-access] Measured on Oracle Free 23.26 (December 2026): the dictionary has no PUBLIC synonyms in the simulator. `select count(*) from dba_objects where owner = 'PUBLIC' and object_type = 'SYNONYM'` (and the same count in DBA_SYNONYMS) is 7966 there, 0 here; `DBA_OBJECTS` lists GLOBAL_NAME and DBA_USERS as a SYS VIEW plus a PUBLIC SYNONYM, DUAL as a SYS TABLE plus a PUBLIC SYNONYM, and V$SESSION only as a PUBLIC SYNONYM (the view is SYS.V_$SESSION), where the simulator lists the SYS object alone and calls V$SESSION a SYS VIEW. The names resolve because the catalog serves every dictionary view to every schema directly, not through a synonym; the rows are what is missing, and adding them changes every count over DBA_OBJECTS/DBA_SYNONYMS a lab reads, so it needs its own measurement of which synonyms 19c creates.

- [oracle-sqlplus-store] Measured on SQL*Plus 19.3 (December 2026): `STORE SET file` writes the SET variables to a script (`Created file /tmp/lp/st1.sql`); the simulator answers SP2-0734, so only the restricted-mode refusal (`-R 2` / `-R 3`: SP2-0738 "store") is reproduced. The SET variables the file holds must be the ones the session evaluates (rule 6), so STORE waits for the SHOW/SET list above.
- [oracle-sqlplus-windows-profiles] The site and user profiles (glogin.sql, then login.sql from ORACLE_PATH) run on the Linux client and server; the Windows client (`sqlplus` in cmd or PowerShell) runs neither: its glogin.sql lives under `ORACLE_HOME\sqlplus\admin` and its user profile is searched in the SQLPATH registry entry, which the Windows client of the simulator does not model yet.
- [oracle-sqlplus] SHOW options (measured on Oracle Free 23.26.4, rechecked in December 2026): every option of the real client is answered since probe `probe-sqlplus-show-all-and-abbreviations-measured-on-23-26` (STORE is not a SHOW option at all, the real client answers SP2-0158 too). The options whose SET is still refused with SP2-0158 are answered with the value the simulator honours, which is their default: APPINFO, AUTOPRINT, AUTORECOVERY, COLINVISIBLE, COPYCOMMIT, COPYTYPECHECK, EDITFILE, EMBEDDED, ERRORLOGGING, ESCCHAR, EXITCOMMIT, FLAGGER, FLUSH, FULLCOLNAME, HISTORY, INSTANCE, JSONPRINT, LOBOFFSET, LOBPREFETCH, LOGSOURCE, LONGCHUNKSIZE, MARKUP, NETTIMEOUT, PAUSE, ROWLIMIT, ROWPREFETCH, SECUREDCOL, SHIFTINOUT, SHOWMODE, SQLCONTINUE, SQLNUMBER, SQLPLUSCOMPATIBILITY, STATEMENTCACHE, TIME, XMLOPTIMIZATIONCHECK and the obsolete CLOSECURSOR, DOCUMENT, MAXDATA, XQUERY; their SET is the gap (SP2-0158 where the real client accepts the value).

- [oracle-object-columns] Measured on 19.3 (December 2026, scripts nz, ob, oj, oc, ob1, oc1, od1). A column of a user type has its owner, its length and its hidden columns, a type that does not compile is INVALID with its errors, and ALTER TYPE changes attributes, limits and rows. Still different: (1) the object columns of the dictionary itself have a DATA_LENGTH of 48, 64, 304, 2437 or 4408 for which no rule is documented; (2) the hidden column of a function-based index keeps the internal number it got when the index was created, the simulator numbers it after the columns added since; (3) object tables (`CREATE TABLE t OF type`), REF columns and `UNIQUE (x.m)` on an attribute are not parsed; (4) a function whose body reads an attribute that ALTER TYPE dropped recompiles without PLS-00302 (the PL/SQL analysis does not follow the attributes of a user type); (5) DBMS_METADATA.GET_DDL on the storage table of a nested table raises ORA-31603 with a different ORA-06512 stack; (6) the sizes in KB that expdp prints for collections are estimated from the scalar rule (9 KB measured for a table of three collections, 6.4 KB printed); (7) an exported topology replays the alterations before the tables, so the hidden columns of an attribute added later are numbered with the others.
- [oracle-types] Measured on Oracle Free 23.26.4: INTEGER columns report DATA_PRECISION null and DATA_SCALE 0 (the simulator keeps 38 and cannot tell INTEGER from NUMBER(38)); `INTERVAL DAY(2) TO SECOND(3)` is refused by the type parser (precisions inside INTERVAL are not parsed; Oracle gives DATA_LENGTH 11, precision 2, scale 3); DESCRIBE of a built-in package (DBMS_OUTPUT...) is refused with ORA-04043 (user packages are right; Oracle lists the built-in ones from the package specification, which the simulator does not carry); DESCRIBE of dictionary views lacks NOT NULL flags and several widths (DBA_USERS.PASSWORD is VARCHAR2(4000), USER_ID NUMBER, LAST_LOGIN TIMESTAMP(9) WITH TIME ZONE).

- [oracle-sql] Measured on Oracle Free 23.26.4, still different after the argument-count series: the count is checked when the call is evaluated, so `select substr('a') from t` over an EMPTY table is not refused (Oracle refuses at parse time); `where number_col = 'x'` raises ORA-01722 in Oracle even on an empty table (the simulator converts per row); `insert into t (a,b,c,x) values (1,2,3)` is ORA-00947 in Oracle (value count before column resolution), ORA-00904 here; the position of the `*` marker in the echoed statement is column 0 for many errors where Oracle points at the offending token.

- [oracle-errors] Error marker (`*` under the echoed statement), measured on Oracle Free 23.26.4, still at column 0 or misplaced in the simulator for: ORA-00918 (ambiguous column), ORA-01438 / ORA-01722 (under the offending value or literal), ORA-01407 in UPDATE is under the column but ORA-01438 in UPDATE is under the value, and ORA-00001 / 02290 / 02291 sit under the statement verb. The positions that are right are produced by commands/ErrorPosition.ts from the statement text and the message, not by the thrower: a thrower that knows the offset should pass it (DatabaseError.position) instead of widening that module.

- [oracle-errors] Syntax errors now carry Oracle's code for 21 measured shapes (see oracle-syntax-errors-vs-real-oracle); every other parser failure still prints `ORA-00900: invalid SQL statement: <parser wording>`. The mapping is by the parser's message text in commands/ErrorPosition.ts (syntaxErrorMessage): a typed error code on ParserError, set where the parser knows which clause it was reading, would replace it.

- [oracle-params] Measured on Oracle Free 23.26.4, still different: `alter system set processes=5 scope=memory` prints ORA-02097 then ORA-02095 (the simulator only ORA-02095); the accepted ALTER SESSION parameter list is the instance parameter store plus a short fixed list (OracleDatabase SESSION_ONLY_PARAMETERS), Oracle accepts every parameter with ISSES_MODIFIABLE = TRUE and rejects the others with ORA-02096; boolean parameters are not type-checked (ORA-02017 covers integers only); SHOW PARAMETER / V$PARAMETER carry only the session NLS_DATE_FORMAT, not the other NLS_* a session can set.

- [oracle-sql] `select 1 end from dual` is refused (the alias rule excludes END because it closes CASE); Oracle accepts it. Column aliases follow V\$RESERVED_WORDS (RESERVED and RES_SEMI) since the alias-word series; table aliases (parseOptionalAlias) still accept only IDENTIFIER tokens, so a keyword such as TYPE or LOCKED used as a TABLE alias is refused where Oracle accepts it.

- [oracle-storage] Measured on Oracle Free 23.26.4: tablespaces are BIGFILE by default there (ORA-32771 on a second ADD DATAFILE, V$TABLESPACE.BIGFILE YES, FILE# 20) while the simulator creates smallfile ones; `ALTER DATABASE DATAFILE ... RESIZE` below the size the used blocks allow is ORA-03214 (minimum blocks, 784 for a 10M file holding nothing) and an ADD DATAFILE / ADD TEMPFILE under the minimum size is ORA-03214 too (139 blocks), neither limit is modelled; the ORA-01516 text of the 23ai container ends with 'in the current container', the simulator keeps the 19c wording.

- [oracle-transactions] Measured on Oracle Free 23.26.4, not closed: `SET TRANSACTION READ ONLY` followed by an INSERT printed `1 row created.` on the real container (the simulator refuses with ORA-01456); V$TRANSACTION.USED_UBLK is 1 for any small transaction (the simulator uses ceil(urec / 80)); undo record counts of triggers, LOB columns and partitioned tables are not measured.

- [oracle-stats] Measured on Oracle Free 23.26.4, not closed after the METHOD_OPT / histogram series: with more distinct values than the SIZE the simulator builds an approximate histogram (HYBRID with n equal-count buckets, no ENDPOINT_REPEAT_COUNT, TOP-FREQUENCY never chosen); the default METHOD_OPT is `FOR ALL COLUMNS SIZE AUTO`, which on the real database creates histograms only for columns recorded in COL_USAGE$ (the simulator never does); the preferences are modelled as measured on 19.3 and METHOD_OPT, CASCADE and STALE_PERCENT decide; the others (PUBLISH and pending statistics, ESTIMATE_PERCENT and the sample size, TABLE_CACHED_BLOCKS and the clustering factor, INCREMENTAL, DEGREE, GRANULARITY, NO_INVALIDATE, OPTIONS, CONCURRENT, AUTO_TASK_*) are stored and shown like the real server does, without effect on what is gathered; EXPORT_*_PREFS / IMPORT_*_PREFS and the statistics tables (STATTAB) are not modelled.

- [oracle-ddl] The text of a CHECK constraint is serialised from the AST (`a > 0`) where Oracle keeps what was typed (`a>0`) in USER_CONSTRAINTS.SEARCH_CONDITION. Measured on Oracle Free 23.26.4 with `constraint zt_ck check (a>0)`. Not closed: the parser holds tokens, not the source string, so the written text of a constraint cannot be sliced (the CREATE VIEW text is attached by the caller). Also open: the numbering of SYS_Cnnnnnn constraint names (008906 on the real database, 010041 here) is cosmetic.

- [oracle-privileges] Every real user carries `GRANT INHERIT PRIVILEGES ON USER <name> TO PUBLIC` (a row in DBA_TAB_PRIVS, USER_TAB_PRIVS_MADE of that user, ALL_TAB_PRIVS). Measured on Oracle Free 23.26.4 right after CREATE USER. Not modelled: adding it would shift every count of DBA_TAB_PRIVS in the suite; it needs the grant created with the user and the existing expectations reviewed. Also open: ORA-41900 `missing UPDATE privilege on "OWNER"."T"` is the 23ai wording where the simulator (19c banner) answers ORA-01031; the error marker of that error sits one column in.

## FortiOS — a new interface needs `set vdom` (measured, not closed)

On the real 7.6.2 image `config system interface` / `edit "nope"` / `next` answers `Attribute 'vdom' MUST be set.` (code 1); the simulator defaults `vdom` to `root` and accepts. Dropping the default makes 55 lab tests fail (labs, LACP, tunnel, VXLAN tutorials create interfaces without a vdom), so each of those labs must first state its vdom; the same default hides `set device "nope"` and `set extintf "nope"` divergences (the simulator creates the interface the real box refuses).
- [oracle-types] LONG dictionary columns (USER_IND_EXPRESSIONS.COLUMN_EXPRESSION, DBA_VIEWS.TEXT, DBA_CONSTRAINTS.SEARCH_CONDITION...) print 80 wide in SQL*Plus on a real Oracle; the simulator declares them VARCHAR2(4000) and sizes the column from the data. Measured with `select index_name, column_expression from user_ind_expressions`. Not closed: switching the declared type to a LONG moves DESCRIBE and the column fixtures; needs a LONG base type in the dictionary column helper first.

- [oracle-sql] Measured on Oracle Free 23.26.4 (select/DML battery, user c##zx), not closed (an expression made of literals only is now folded and sized by its value, `rtrim('xx  ')` is VARCHAR2(2); a column wider than LINESIZE is item (1) of `[sqlplus] largeur d'une colonne`): (3) the header of a character column narrower than its title is cut to the column width (`nvl2(...) n2` prints `N`), the simulator widens the column to the header; (4) `LISTAGG(...) OVER ()` and MIN/MAX/LISTAGG as analytic functions are refused (ORA-00904); (6) REGR_* and PERCENTILE_* as analytic functions (OVER) are not evaluated.

- [oracle-plsql] Measured on Oracle Free 23.26.4 (PL/SQL battery, user c##zy), not closed: (1) a block that calls a routine with the wrong arguments, a function as a procedure or an invalid unit fails at COMPILE time in Oracle (`ORA-06550: line 1, column 27:` + `PLS-00306 ...` + `PL/SQL: Statement ignored`, nothing runs, marker under the call) - the simulator raises PLS-00306/PLS-00221 when the statement runs, with `ORA-06512`, because the PL/SQL AST carries neither line nor column; (2) PLS-00905 (object is invalid) and PLS-00230 (OUT parameter with a default) are not raised; (3) PLS-00103 lists what was expected after the offending symbol and gives the column of the symbol (`1/53`), the simulator says `unexpected ';' in expression` at 1/1; (4) `pragma exception_init(e, -1403)` is refused by Oracle (PLS-00701), accepted here; (5) `CALL p(null)` on an OUT parameter is PLS-306 in Oracle.

- [oracle-views] Measured on Oracle Free 23.26.4: of the 451 views of the column ratchet (probe-oracle-view-columns-vs-real-oracle), 240 still differ after V$LOGFILE, V$VERSION, V$INSTANCE and 44 CON_ID-only views were aligned; the fixture lists them. Notable: V$DATAFILE lacks 24 real columns (CREATE_BYTES, BLOCKS, RFILE#...), V$SESSION lacks 47, V$SQL 93, V$PROCESS 17 and has four invented columns, V$PARAMETER lacks DEFAULT_VALUE/ISPDB_MODIFIABLE/UPDATE_COMMENT/HASH. Each needs its values computed from the engine, not filled with NULL. Also open: DBA_DATA_FILES.RELATIVE_FNO and the datafile sizes of the seeded database, V$TABLESPACE/DBA_TABLESPACES BIGFILE (YES on the 23ai Free image, NO here: smallfile default of 19c).

- [oracle-partition] Measured on Oracle Free 23.26.4 (partition battery, user c##zp), not closed: rows exchanged `WITHOUT VALIDATION` that do not belong to the partition move to the partition of their key, where Oracle keeps them in the exchanged one (rows carry no partition of their own); `GLOBAL PARTITION BY ...` indexes are refused as a syntax error; DELETE on a table whose unique index is unusable raises ORA-01502 even when no row matches (Oracle raises it when it needs to maintain the index).

## FortiOS — attributes of the simulator that the real VM image does not have (resynchronised corpora)

The two resynchronised corpora (1115 answers, 93 differences kept in their ratchets) show that the simulator accepts attributes the real image answers `command parse error before` to: `ssh-kex-algo`/`ssh-enc-algo`/`ssh-mac-algo`/`ssh-hostkey-algo` of `system global`, `mode`/`baudrate`/`fortiexplorer` of `system console` (hardware console), `span-dest-port`/`span-direction` of the software switch, and others listed in the ratchets. They are used by existing probes (SSH algorithm negotiation, switch SPAN), so each needs its owner decided: gate it on the platform, or recognise that a newer FortiOS has it.
`fortios-tables{0,2,3}` (captured on the real 7.6.2 image, kept under /tmp of the session that made them, not committed) lose their context at the first `edit` the real box refuses (the `fortitoken` table wants a serial number, others are absent in single-vdom mode) and every later answer then describes the wrong table. Regenerate them with an `end`/`end` resynchronisation before each `config`, keep only the blocks whose `config` line was accepted by both sides, then commit them as the tables 1 and 4 corpora are.
- [oracle-transactions] Measured on Oracle Free 23.26.4 (transaction battery, user c##zt), not closed: (1) `SET TRANSACTION ISOLATION LEVEL SERIALIZABLE` and `ALTER SESSION SET ISOLATION_LEVEL = SERIALIZABLE` are validated but do not change what a statement sees (no snapshot at transaction start, no ORA-08177 on a concurrent update); (2) in a READ ONLY transaction started on a table created seconds before, Oracle answers ORA-01466 (the snapshot is older than the DDL) where the simulator reads the table; the same ORA-01466 for AS OF TIMESTAMP right after the DDL; (3) V$TRANSACTION lacks 40 real columns (UBAFIL, START_SCNB, SES_ADDR, FLAG, SPACE, PTX, PRV_XIDUSN...) and carries NAME at the end instead of after PTX; (4) COMMIT COMMENT and COMMIT WRITE are accepted and, as on Oracle for a local transaction, leave no trace - COMMIT COMMENT is only visible in DBA_2PC_PENDING for an in-doubt distributed transaction.

- [oracle-columns] Measured on Oracle Free 23.26.4 (column features, user c##zf), not closed: MODIFY ... VISIBLE gives the column the next COLUMN_ID in Oracle (it moves to the end of SELECT *), the simulator keeps its position; a virtual column is stored when its row is written instead of computed on read, so changing the type of a base column does not recompute it and an index on it holds the stored value; the identity sequence is named ISEQ$$_<table>_<column>, Oracle names it ISEQ$$_<object id>; INVISIBLE is not honoured by SET COLINVISIBLE ON (DESC and SELECT * stay without it), nor DEFAULT ON NULL FOR INSERT AND UPDATE (DEFAULT_ON_NULL_UPD).

- [oracle-tables] Measured on Oracle Free 23.26.4 (table kinds, user c##zf), not closed: DBMS_STATS on a global temporary table gathers shared statistics (19.3 keeps them per session, `USER_TAB_STATISTICS.SCOPE` = SESSION, and leaves NUM_ROWS null in USER_TABLES); the size printed by expdp for a table is up to 0.05 KB off the real one; an IOT has no overflow or mapping table and its key index carries a counter, not the object id, in SYS_IOT_TOP_n; ALTER TABLE ... READ ONLY is not checked by TRUNCATE, DROP COLUMN or MERGE (ORA-12081 / ORA-12081 on DDL); a CTAS does not copy the NOT NULL constraints of its source; USER_INDEXES of an IOT lacks the TABLE_NAME-level details (PCT_THRESHOLD, INCLUDE_COLUMN); materialized view logs (`WITH ROWID`, ORA-12014 when the master has no primary key) and FAST REFRESH ON COMMIT are not modelled.

- [oracle-sqlplus-report] Measured on Oracle Free 23.26.4 (report batteries, table rp). Closed: the COMPUTE lines of a row that wraps over several linesize groups (cut per group, a record separator under RECSEP WRAP only), WORD_WRAPPED values printed at the left, the BREAK value reprinted only on the first printed line of a page, a page holding nothing but SKIP lines kept open (probe `probe-sqlplus-wrapped-compute-and-page-breaks-measured-on-23-26`), the break column reprinted at the top of a new page and a BREAK with the same `ON` twice (measured again in that probe's witness), SET TRIMOUT, SET TAB, the blank lines around every feedback message and the FEEDBACK 6 default, HEADSEP multi-line headings, JUSTIFY, quoted UNDERLINE/HEADSEP/RECSEPCHAR, RECSEP, SPACE, numeric COLUMN FORMAT width, BREAK (with SKIP), COMPUTE (with LABEL), CLEAR BREAKS|COMPUTES|COLUMNS, COLUMN TRUNCATED|WRAPPED|WORD_WRAPPED and its listing (see [oracle-sqlplus-column]), TTITLE/BTITLE with a NEW_VALUE or OLD_VALUE variable and the page they frame (measured on 19.3, see [oracle-sqlplus-titles]).

[tcpdump] REJEU DES CAPTURES DU DEPOT DE TESTS 4.99.4 (457 captures de `tests/TESTLIST`, 394 hors fixture rejouees sous aucun drapeau, `-v` et `-x` contre le vrai tcpdump 4.99.4 : 1182 comparaisons, 152 ecarts avant les lots, 0 apres) : fermes ici : la longueur donnee aux imprimeurs applicatifs UDP (le datagramme borne par ce que le paquet IP contient), l'ordre des ports applicatifs TCP de print-tcp.c, la longueur et la troncature de LLDP, les TLV 802.1/802.3/IANA de print-lldp.c, le Register de PIMv2, l'auto-RP Cisco (UDP 496), `RT6` imprime avant la lecture de la longueur, les octets de liaison consommes par MACsec, et le partage de print.c entre les imprimeurs qui longjmpent (HSRP, DTP, IGRP, IPComp, OTV, timed, zephyr, VRRP, Kerberos v4, RESP, NFS, rx, lecteur d'octets de BABEL/ISAKMP/DECnet/DCCP/GEONET, test de longueur RFC 3948) et ceux qui font goto trunc (GRE), le dump apres LLC/SNAP d'une trame 802.3 inconnue, l'en-tete TCP plus long que la capture (print-tcp.c), les fragments IPv4 non initiaux (print-ip.c), `IP6 version error`, MPLS octet par octet (Ethernet 0x8847/0x8848 hors chemin type, UDP 6635), un enregistrement plus court qu'un en-tete Ethernet, une microseconde non signee, DLT 19. DOUBLON A FERMER : le chemin type `frame.mplsStack` (CaptureFrame.ts) et `mplsPrint` (TcpdumpMpls.ts) decrivent tous deux une pile d'etiquettes ; les appels `mpls:` de chdlc/ppp/gre/juniper passent encore par `innerEncapsulatedText(0x8847)`, a reprendre sur `mplsPrint`. Fermes aussi : les sept captures 802.11 et radiotap (print-802_11.c : radiotap, AVS, PRISM, `-H`, trames de gestion, de controle et de donnees, WEP, LLC/SNAP derriere ; 476 comparaisons de captures fabriquees et mutees contre le vrai tcpdump 4.99.4, `probe-tcpdump-ieee802-11-printer-measured-on-4.99.4.test.ts`), ARP/RARP portes par LLC/SNAP imprimes par print-arp.c meme mal formes, le dump de `[|llc]` que llc_print fait sans consulter `-x`/`-q`. Fermes dans ce lot : BGP IPv6/RT-constraint/AIGP/ATTR_SET/PMSI/multicast-VPN/MDT, `[|pimv2]`, somme VRRPv3 et adresses IPv6, ICMP tronque, somme UDP de NTP au -v, RADIUS garde ce qu'il a imprime, RIP imprime avant le controle de longueur, charge UDP lue jusqu'a la fin du paquet IP pour TOUS les imprimeurs applicatifs UDP (sonde `probe-tcpdump-udp-application-clip-measured-on-4.99.4`, 745 comparaisons contre le vrai tcpdump, 93 couples de ports du depot de tests avec la longueur UDP et la longueur IP coupees), horodatage NTP a zero seconde sans date, `[truncated-option]` IPv4.

## FortiOS — the real command set is far larger than the simulator's (measured on 48 levels of `get`, `diagnose`, `execute`)

`fixtures/fortios-7.6.2-command-tree.json` holds the words the real 7.6.2 image offers for `?` after 48 prefixes. The real box offers 716 words the simulator does not have: 28 root `get` branches, 58 `get firewall` tables, 90 `get system` tables, 48 `diagnose` families (`wad`, `sniffer` variants, `fortitoken`, `ips`...), 68 `execute` commands, 71 under `diagnose sys`, 41 under `diagnose firewall`, 24 under `diagnose wad`. The reverse is pinned by `probe-fortios-command-tree-differential.test.ts`: the simulator offers 8 words the real image does not (single-VDOM hides `vdom`, `nat64`, `vdom-property`, `diagnose sys checkused`; the real `execute log` has no `delete`, `delete-all` or `roll`). Each missing word needs its output read on the real box before it is declared on the socle; none was guessed.

- [oracle-sqlplus-show] Measured on Oracle Free 23.26.4 (SHOW battery b27/b28, then the batteries of probe `probe-sqlplus-set-terminator-case-suffix-cmdsep-measured-on-23-26`). Closed: SQLTERMINATOR, SQLCASE, SUFFIX, CMDSEP, ARRAYSIZE and SQLPREFIX, SET and SHOW (SQLPREFIX: probe `probe-sqlplus-sqlprefix-measured-on-23-26`). Not closed: the SET of the options listed there is refused. Measured for the next ones: SET SHOWMODE ON reads BOTH and prints `old: <SHOW line>` before and `new: <SHOW line>` after each SET option, but nothing for ECHO, DESCRIBE or SERVEROUTPUT, and for COLSEP the 23.26 client prints the NUMFORMAT lines, so each option needs its own measurement; LNO counts the lines printed on the current page of query output (`lno 14` before any query under PAGESIZE 14, `lno 5` after a one-row query, `lno 7` after the last page of a seven-row query under PAGESIZE 5, PROMPT does not move it; `lno 4` after a one-row query under FEEDBACK OFF, `lno 12` after six rows and their feedback; a query with no rows starts again from the page size, `lno 23` and `pno 0` under PAGESIZE 20; under PAGESIZE 0 only the rows count, `lno 3` for three rows and their feedback; a DDL or DML message adds three lines, but the first one after PAGESIZE 0 went from 3 to 20 under PAGESIZE 14, which no rule above explains) and PNO is the page number (`pno 0` before any query, after no rows and under PAGESIZE 0, `pno 4` after four pages); the rules are not settled enough to implement. With CMDSEP set, a line that starts a SQL statement is split too and the statement piece goes on into the following lines as buffer lines (`select 1 a from dual;` under CMDSEP ON is left unterminated); the simulator splits it the same way, but the errors the real client then prints are 23ai parser messages (ORA-03048) and `select 3+4 c from dual;` under CMDSEP `+` answers ORA-00900 on `c from dual`, which the simulator does not reproduce, so no fixture pins it. The 23.26 server accepts a statement ending with `;` (a `;` typed while another terminator is set reaches it, and `execute immediate 'select 1 from dual;'` returns 1); 19c was not measured, no fixture relies on it. SHOW PARAMETER db_name prints ORCL where the container has FREE (deliberate 19c identity).

- [oracle-scheduler] Measured on Oracle Free 23.26.4 (b32): DBMS_SCHEDULER.ENABLE on a job with no schedule starts it at once (the job reads RUNNING, then DISABLED/SUCCEEDED, and every run adds a row to USER_SCHEDULER_JOB_RUN_DETAILS, DBMS_SCHEDULER.RUN_JOB included); the simulator keeps it ENABLED/SCHEDULED until its sweep and records no run for RUN_JOB made from a session. The STATE column is 20 characters wide in the real view, 15 here. A view text that holds `select *` is stored expanded by 23ai (`select "A","B" from t1`, TEXT_LENGTH 22), 19c keeps it as typed. USER_OBJECTS in the real database also lists the two SYS_C indexes of a table with a primary key and a materialized view (here one index only).

## FortiOS `config router` family measured against the real image

The routers corpus (`fortios-routers-corpus.txt`, captured on FortiOS 7.6.2 build3462) replays 201 lines of `config router`; 16 answers still differ
(`fixtures/fortios-7.6.2-routers-known-divergences.json`, first replay: 86). Closed: address-keyed `edit` refuses a non-address key (ospf area, bgp neighbor),
a bgp `end` with neighbors and no `set as` is accepted, and the measured attributes `update-timer`, `timeout-timer`, `garbage-timer`, `default-metric`,
`max-out-metric` (rip), `abr-type`, `auto-cost-ref-bandwidth`, `default-information-originate` (ospf), `keepalive-timer` (bgp), `ebgp-enforce-multihop`
and `interface` (bgp neighbor) exist. These attributes are STORED AND RENDERED, not enforced: the RIP, OSPF and BGP engines do not read the timers, the
ABR type, the reference bandwidth or the multi-hop flag yet (a command the real image accepts but this engine cannot honour, kept so that an imported
configuration is not lost). Still open: the `holdtime-timer`/`weight` range wording (`or =0`, `or =4294967295`), `as`/`remote-as` messages,
`key-chain` `accept-lifetime`, `router access-list` `wildcard` refused when `prefix` is set, `get router info rip database`,
and the real vocabulary of 129 bgp-neighbor, 23 ospf, 37 bgp and 18 ospf-interface attributes (captured with `set ?`), most of which are absent.

## FortiOS UTM family measured against the real image

The utm corpus (`fortios-utm-corpus.txt`, 125 lines replayed on FortiOS 7.6.2 build3462) has 15 answers that differ at the second pass
(`fixtures/fortios-7.6.2-utm-known-divergences.json`; first replay: 27). Closed from `set ?` and `get` captured on the real image: the scalar attributes and enumerations of
`webfilter profile` (and its `web` branch), `antivirus profile`, `dnsfilter profile`, `application list` and its entries' `category`, with their real defaults; and an `unimplemented`
attribute now checks the value shape first (a bad enum is a parse error, as on the real image) before the refusal. These attributes are STORED AND RENDERED, not enforced: no engine reads
`options`, `ovrd-perm`, `post-action`, `wisp`, the `*-log` flags, `mobile-malware-db`, `strip-ech`, `unknown-application-*`, `deep-app-inspection` and the like yet.
Still open: `urlfilter-table` and `domain-filter-table` are range-checked integers here and references on the real image (`entry not found in datasource`); `ips sensor`
entry `severity` is not validated (`user define attr severity parse operator return error`); the real image refuses a second `ssl-ssh-profile` (`Return code -4`) and the
whole `config firewall ssl-ssh-profile` branch differs; `get` of these tables lacks the real child objects (`override`, `ftgd-wf`, per-protocol `http`/`ftp`/... blocks, `dns-translation`).
The last 91 corpus lines were not captured (the real session ended after `config firewall ssl-ssh-profile`).

## FortiOS interface secondary addresses are not modelled

`set secondary-IP enable` and `config secondaryip` (an `edit <id>` table of `ip` addresses under a `system interface` entry) are refused as unknown attribute and
unknown path. The battery 10 lab (`fortigate-battery-10-sdwan-vxlan-pqc`) types them for `wan1`; the refusal cascades (`edit 1` answers `Unknown action 0` and drops the
`wan1` object uncommitted, the following `next`/`end` are refused) and the lab only worked because `show` and `get` with a path used to be accepted inside a config
context, which the real image refuses. Not closed: a secondary address needs a second `IPAddress` on the interface, route and ARP ownership for it, and the
`config secondaryip` table with its own validation read from the real image. Rewriting the lab without those lines broke 11 other battery 10 cases that depend on the lax state.

## FortiOS `router static` vrf visibility and service custom timers

The real `get router static <id>` lists `vrf : unspecified` only for a blackhole route and `set vrf` is refused otherwise; the simulator now does the same. Also stored and rendered but not enforced by any engine: the `firewall service custom` timers
(`tcp-halfclose-timer`, `tcp-halfopen-timer`, `tcp-timewait-timer`, `tcp-rst-timer`, `udp-idle-timer`), `helper` (free text, not validated against the real helper list),
`check-reset-range`, `udplite-portrange`, and the router static `preferred-source`, `dynamic-gateway`, `sdwan-zone`, `dstaddr`, `internet-service*`, `link-monitor-exempt`, `tag`.
Their ranges come from the FortiOS reference, not from a capture. Firewall address `get` still lacks `tagging`, `allow-routing` and `fabric-object` (the last two exist as
unimplemented attributes that the real box accepts).

The `vrf` attribute of `router static` exists only for a blackhole route, as measured (`set vrf 1` on a gatewayed route is `command parse error before 'vrf'`); `probe-fortigate-vrf` now uses a blackhole route.

## FortiOS schedules, shapers and objects measured against the real image

The utm2 corpus (`fortios-utm2-corpus.txt`, 95 lines of the 104 typed from `ssl-ssh-profile` on; the answers after `config firewall multicast-address` drifted and are not kept)
has 15 answers that differ (`fixtures/fortios-7.6.2-utm2-known-divergences.json`; first replay: 28). Closed: `set uuid` shown for schedule, service group and addrgrp entries; the
`Invalid time value` / `node_check_object` refusal of a schedule time; onetime `expiration-days` (0-100, default 3 from the FortiOS reference, not captured); `traffic-shaper` `diffservcode`
only when `diffserv` is enabled; `address6` `invalid ipv6 prefix` (-8); addrgrp `allow-routing`; the `next` refusals of an ippool without `startip` and an empty service group.
Still open: the vip `Attribute 'extintf' MUST be set.` check (it broke 22 battery cases whose labs create VIPs with no external interface; fix those labs first), the address6 `::/0` confirmation,
onetime `next` accepted by the real box with `start` unset, `show` of a shaper after refused values (the simulator prints values set to their default, the real box does not: a first attempt to hide
them broke more than 20 tests asserting the opposite), and the whole `ssl-ssh-profile` branch (a second profile is refused with `Return code -4`, `Unknown action 0` after it).

## FortiOS log and user setting attributes stored but not enforced

Added from `get` and `set ?` captured on FortiOS 7.6.2: `log setting` (resolve-port, log-user-in-upper, fwpolicy6-implicit-log, extended-log, local-in-policy-log, local-out-ioc-detection, daemon-log,
neighbor-event, brief-traffic-format, user-anonymize, expolicy-implicit-log, log-policy-comment, rest-api-set/get, long-live-session-stat, extended-utm-log), `log disk setting` (status, ips-archive, quotas, maximum-log-age,
upload, the three warning thresholds, max-log-file-size 1-100, roll-schedule, roll-time, diskfull), the new `log eventfilter` object (16 category flags) and `user setting` (auth-type, auth-cert, auth-ca-cert, auth-http-basic,
auth-ssl-allow-renegotiation, auth-src-mac, auth-on-demand, auth-portal-timeout, radius-ses-timeout-act, the blackout and lockout counters, per-policy-disclaimer, the SSL version and signature settings, default-user-password-policy).
No engine reads them: the logger does not apply the eventfilter categories, the disk-log settings do not drive rolling or the full-disk action, and the authentication portal ignores the lockout counters. The ranges of the quotas,
`maximum-log-age` (0-3650), the three thresholds (1-100), `auth-portal-timeout` (1-30), `auth-blackout-time`, `auth-invalid-max` and `auth-lockout-threshold` come from the FortiOS reference, not from a capture; the real
`max-policy-packet-capture-size` default is 100, the simulator keeps 0 because `applyPolicyCaptureSize` and its tests read it.

## FortiOS IPsec attributes stored but not evaluated, and image-specific proposals

`vpn ipsec phase1-interface` `mode` (main, aggressive) and `phase2-interface` `src-addr-type` / `dst-addr-type` (subnet, range, ip, name, subnet6, range6, ip6, name6) were added from the real image
(`get` and `set ?`). The IKE engine negotiates main mode only and reads the selectors as subnets, so `aggressive` and the other proxy-id types are stored, rendered and not honoured.
The real trial image offers only the `des-*` proposals (`set proposal aes128-sha256` is a parse error there) and hides `pfs` on phase 2; that restriction comes from the image, not from FortiOS 7.6.2,
and is deliberately not copied (families corpus cases 8, 20 and 21 keep diverging for that reason).

The real `log memory global-setting max-size` answers `invalid input. (min:10485760, max:104532992)` to `abc` and to 4294967296; the simulator refuses a non-integer and a value above 4294967295, and still accepts a value
below 10485760 or above 104532992, because about twenty tests (conserve mode, memory log thresholds, SNMP traps) use `max-size` as their memory-pressure lever with sizes outside that window (a few kilobytes to shrink the buffer, gigabytes to exhaust RAM). The bounds are not enforced until those tests use a legal size.

`config log threat-weight` exists (status, the four connection scores, the `level` object with low/medium/high/critical) from the real `get`; the enumeration of the scores (disable, low, medium, high, critical)
and the 1-100 range of the levels come from the FortiOS reference, not from a capture (only `set level bogus`, `config log threat-weight` and `end` are captured). Stored and rendered, not enforced:
no engine computes a threat score from these settings, and the `web`, `malware`, `ips`, `geolocation` and `application` sub-tables of the real object are absent.

## `config user fsso` is refused on purpose; the real vocabulary is measured

`get` and `set ?` on FortiOS 7.6.2 give the entry: name, type (default), server/port (8000)/password and the same triplet for 2 to 5, logon-timeout 5, ldap-server, group-poll-interval 0, user-info-server, ssl,
source-ip, source-ip6, interface-select-method, vrf-select. The simulator refuses the whole table (`unimplemented`, no collector agent and no logon event source exist), which is why families corpus cases 245-248
(`set server 999.9.9.9` accepted, `port` 1-65535, `password` accepted) keep diverging. Storing the entry without a collector would be a criterion nobody evaluates (CLAUDE.md rule 6); the alternative the rule allows,
storing and rendering a configuration the real box accepts so that an imported topology keeps it, is a decision to take before adding the attributes.

## FortiOS system objects (corpus `fortios-sysobj-corpus.txt`, 23 answers listed)

Measured against FortiOS 7.6.2 build3462. Not closed: access profile `admintimeout` / `admintimeout-override` (the administrative session timeout is not read from the profile); The tables `config system automation-trigger|action|stitch` are stored and rendered with the real grammar but nothing runs a stitch yet (an event engine is missing: accepted by the real box, stored here by the rule-6 nuance; the event log id catalogue behind `logid` is the eleven ids the simulator emits); `set remote-auth`, `allow-remove-admin-session` and `dhcp server` `timezone-option` / `auto-configuration` / `ip-mode` (their effect belongs to the remote-authentication and DHCP engines); api-user `schedule`, `cors-allow-origin`, `peer-auth` and `api-key` shape; link-monitor `get` full attribute list; the real box seeds a `fortilink` DHCP server with id 1 and `edit 0` behaves differently there.

## FortiOS system settings (corpus `fortios-sysglobal-corpus.txt`, 25 answers listed)

Measured against FortiOS 7.6.2 build3462. Accepted by the real box, stored and rendered here, read by no engine yet (rule-6 nuance): the tables `system fortiguard`, `system central-management` and `system replacemsg-group`; the global settings `language`, `ssl-min-proto-version`, `admin-ssh-v1`, `daily-restart`, `check-reset-range`, `wireless-controller`, `traffic-priority`, `gui-ipv6`, `remoteauthtimeout`, `ldapconntimeout`, `proxy-auth-timeout`, `refresh`, `admin-console-timeout`, `management-vdom`; the sysinfo `engine-id`, `engine-id-type`, `append-index`, `non-mgmt-vdom-query`. `system snmp user` exists but REFUSES `auth-no-priv` and `auth-priv`: the agent has no SNMPv3 user-based security model, and storing credentials nobody checks would be worse than refusing them. Not closed: duplicate SNMP community name (-5, needs the sibling entries in the commit context), the single-address form of an SNMP host `ip`, HA `hbdev` interface check at `set` time, the `ntpserver` attribute set, `get system ntp` and `get system snmp sysinfo` listings, `admin-server-cert` node check, `admin-https-redirect` gate, entries `g1`/`u1` left by an earlier capture on the real box.

## FortiOS users (corpus `fortios-users-corpus.txt`, 26 answers listed)

Measured against FortiOS 7.6.2 build3462. Missing: the expiry and history attributes of `user password-policy` are stored but not evaluated (only the complexity rules are, through the local user `passwd-policy`), the predefined local user `guest` and the groups `Guest-group` and `SSO_Guest_Users`, LDAP `ca-cert`, `search-type`, `server-identity-check` and the `port is set to default 636.` notice of `secure ldaps`, group `http-digest-realm` and `config guest`, user `auth-concurrent-override`, the FortiToken existence check (-651 / -7522) of a local user.

## FortiOS firewall tables absent (corpus `fortios-fwobj2-corpus.txt`, 102 answers listed)


`firewall multicast-policy`, `multicast-address` and `router multicast / multicast-routing` are built (`MulticastPolicies`, `Firewall.forwardMulticast`): a group datagram (outside 224.0.0.0/24, not IGMP) that arrives on an interface where the source passes the reverse-path check is replicated to the `dstintf` of the first matching policy, only when an IGMP membership report for the group was heard on that interface within 260 s and not followed by a leave, TTL decremented, `snat`/`snat-ip`/`dnat` applied, MAC 01:00:5e from the (translated) group; `dstaddr` resolves against the six predefined multicast ranges and the user ones. The forwarding rules are the documented FortiOS multicast-routing behaviour, NOT measured on the container (no second host to receive on). Measured gaps: PIM neighbours and rendezvous points are not consulted (`config router multicast / config pim-sm-global`, `config interface / set pim-mode` are absent), `set ?` does not mark the mandatory attributes with `*` and lists in alphabetical order (a rendering gap of every table, not of this one), `auto-asic-offload` is stored and has no effect (no hardware offload is modelled), `utm-status enable` and `logtraffic all` are refused with their reason.
`firewall interface-policy` is built (`InterfacePolicies`, `Firewall.monitorOnInterface`, sharing `inspectPassively` with the sniffer): an IPv4 packet received on the monitored interface that matches srcaddr/dstaddr/service is inspected with the application, IPS, antivirus and web filter profiles and a security event is logged. Whether the real box can also BLOCK from an interface policy is not measured, so it only logs; DSRI, CASB, email filter, DLP and `logtraffic all` are refused with their reason.
`firewall wildcard-fqdn custom|group` are built (`DnsObservations`, address kind `wildcard-fqdn`): a policy `dstaddr` naming one matches a destination only once the firewall has forwarded a DNS answer (A and AAAA records, over IPv4 or IPv6 transport, TTL honoured) for a name that fits the pattern. Not measured on the container (the real learning path is not reachable there).
`firewall ip-translation`, `ippool6` and `vip6` accept the real vocabulary and the checks the box makes at `next` (end below start, overlap, mandatory start/end/mapped address, NPTv6 prefixes), and are stored and rendered; NOTHING TRANSLATES with them, which the real box would: the simulator carries no SCTP traffic (`ip-translation`) and the IPv6 data plane has a hook for NAT64 only, no NAT66/NPTv6 stage (`ippool6`, `vip6`). The `config quic` block of a vip6 is stored and rendered after the other attributes (the real box prints it between `color` and `nat66`); nothing reads it. A policy that names a vip6 is therefore matched as a plain address object and does not translate.
The uncovered-families corpus (`fortios-uncovered-corpus.txt`, 271 lines of 24 schema paths) leaves 50 answers listed in `fortios-7.6.2-uncovered-known-divergences.json`: the `get` layouts of dns-database, geoip-override, dhcp6 server, session-ttl, ips custom and global, dlp sensor, certificate ca, local and ocsp-server and static6 (the simulator prints a shorter attribute set than the real box), `show` defaults the real box prints (geoip-override `country-id "A0"`, ca `range global`, saml `digest-method sha1`, vpn ssl settings `servercert`/`port`, the phase1 default proposals), the predefined `vpn ssl web portal` entries, the `user fortitoken` serial-number check, the SAML attributes (only a stub exists), the `-4 reached the maximum number of entries` answer of profile-protocol-options, and the `end` return codes of the few commit checks that carry a code of their own.
`router static6` stores `blackhole`, `dynamic-gateway`, `sdwan-zone`, `dstaddr`, `link-monitor-exempt`, `bfd`, `weight`, `priority` and `tag` as the real box does, and the IPv6 route installation reads none of them (a blackhole route is installed through an empty device).
`user saml` accepts the real vocabulary and its `next` checks (entity-id, single-sign-on-url, idp-entity-id, idp-single-sign-on-url, idp-cert) and is stored and rendered; no SAML service-provider exists, so nothing reads it. The `ips global` tuning knobs (database, traffic-submit, anomaly-mode, session-limit-mode, socket-size, engine-count, sync-session-ttl, deep-app-insp-*, exclude-signatures, packet-log-queue-depth, ngfw-max-scan-range, av-mem-limit) are stored and rendered and read by no engine (only `fail-open` is); the real `get` also prints `socket-size : 128 (MB)` and a nested `tls-active-probe` block that are not reproduced. `vpn certificate ca` follows the real vocabulary (`ca`, `ssl-inspection-trusted`, scep-url, est-url, source-ip, ca-identifier, fabric-ca): the invented `certificate` and `trusted` attributes were removed, scep/est/fabric are stored and read by nothing.
Captured on FortiOS 7.6.2 build3462: (`ipmacbinding` is built: its setting and table decide on real frames; `ssl setting` and `auth-portal` accept the real vocabulary and are stored, rendered and read by no engine yet: the deep inspection keeps no certificate cache and no portal consults `auth-portal`) (a capture profile on an interface). Each needs the engine behind it before its grammar is declared: the captured transcript is the contract (rule 6).

## Attributes the real 7.6.2 build does not carry, masked here (decision of the owner: follow 7.6.2 to the letter)

Captured with `set ?` on FortiOS 7.6.2 build3462 and now REFUSED here with `command parse error before '<attribute>'`, through the `absentOnThisBuild` gates of `schema/visibility.ts`: `config firewall local-in-policy` `ha-mgmt-intf-only`; `config system console` `mode`, `baudrate`, `fortiexplorer` (only `output` and `login` remain); `config log setting` `log-invalid-packet`; `config system email-server` `reply-to`; `config system global` `ssh-kex-algo`, `ssh-enc-algo`, `ssh-mac-algo`, `ssh-hostkey-algo` and `strong-crypto` (the SSH server of this build has no configurable algorithm list, so a legacy IOS or VRP client is refused at key exchange, as the matrix probe now expects); `config system settings` `inspection-mode`; `config system vxlan` `learn-from-traffic`; `config webfilter search-engine` `charset`; `config webfilter profile` and `config dnsfilter profile` `unclassified-action`.

The engines behind some of them stay in the code and are now unreachable from the command line: the HA management interface exemption of a local-in policy (`SecurityRule.haMgmtInterfaceOnly`, `localInVerdict`), `LogSettings.logsInvalidPacket`, the SSH algorithm preference lists read from the global settings. They exist on other FortiOS builds; if a second build profile is ever modelled, the gates become conditions on the build instead of `absentOnThisBuild`. Tests that exercised them through the CLI were rewritten on the real behaviour or retired (probe-interface-de-gestion-ha, fortigate-local-in-policy6, fortios-cli-basics-reste, the SSH algorithm probe, the SSH matrix, probe-ssh-depuis-une-cli-vers-le-pare-feu).

`firewall proxy-address` is built for the criteria the explicit web proxy can decide on a real request (host-regex, url with host/path/query, method, header). Its types `category` (FortiGuard), `ua`, `src-advanced`, `dst-advanced` and `saas` exist on the real box and are REFUSED here with the reason, since nothing decides them: a category needs the rating service, a user-agent family needs the browser signature table the real box ships, advanced groups need `proxy-addrgrp`. Not built either: `proxy-addrgrp`.

- [oracle-sqlplus-column] Measured on Oracle Free 23.26.4 (b40, then the batteries of probe `probe-sqlplus-column-options-measured-on-23-26`). Closed: FOLD_BEFORE / FOLD_AFTER / NEWLINE (records cut into line groups, a heading height per group), ALIAS (COLUMN, LIKE and BREAK ON resolve it, COMPUTE does not), LIKE copying every attribute, ENTMAP, the minimum abbreviation of every option, the refusals that leave the column untouched (SP2-0158, SP2-0311, SP2-0052), CLEAR of an undefined column (SP2-0046) and a line continued with `-` (the hyphen becomes a blank, the next line is appended as typed). Not closed: a NOPRINT column followed by a FOLD_BEFORE column prints, on the real client, an empty first line per row and a blank heading line, while the simulator drops the fold with the hidden column; `column b entmap format a3` answers `SP2-0642: SQL*Plus internal error state 2540, context 2:0:0` and `Unsafe to proceed` before refusing "a3", where the simulator refuses "format" as an ENTMAP value (an internal error of the client, not reproduced); ENTMAP is stored and listed as the real client accepts it, but it only acts on SET MARKUP HTML, which the simulator does not have (see [oracle-sqlplus-show]).

- [oracle-tablespace] Measured on Oracle Free 23.26.4 (b41/b44): the free space of a new permanent tablespace is the file minus 776 blocks (`user_blocks` = blocks - 772) on the BIGFILE default of that container; the simulator reports the whole file as one free extent and USER_BYTES = bytes - 65536. ORA-03214 (`The specified file size is smaller than the minimum blocks 784.`) refuses a permanent file under 784 blocks; the simulator accepts 1 KB. ORA-32771 (`cannot add file to bigfile tablespace`) follows the bigfile default. V$TABLESPACE TS# numbering differs (15 vs 5). Not chased: they depend on the 23ai bigfile default the 19c banner does not share; to settle with a 19c capture.

- [oracle-users] Measured on Oracle Free 23.26.4 (b45): `SELECT * FROM user_ts_quotas` of a user whose quota on USERS was set to 0 keeps a row `USERS 0 0 0 0 NO` where DBA_TS_QUOTAS has none; the simulator drops the row. DBA_PROFILES lists LOGICAL_READS_PER_CALL (and the whole KERNEL set) in the real view; checked against the simulator list. SYSTIMESTAMP carries microseconds on the real box, milliseconds here (host clock resolution).

- [oracle-dbms-output] Measured on Oracle Free 23.26.4 (b50-b53): after a DBMS_OUTPUT.GET_LINE on an empty buffer the real box answered status 0 with an empty line in one measured block (C of b57) where the simulator answers status 1; `PUT_LINE(boolean)` and `PUT_LINE(systimestamp)` are refused by the real compiler (PLS-00306 with ORA-06550 at the argument, the whole block rejected), the simulator prints them; a three-part unknown name (`select abc.def.ghi from dual`) is reported with its last two parts only and the marker under the second.

`firewall internet-service-custom` is built: a policy with `internet-service enable` and `internet-service-custom "<name>"` matches on the destination AND the protocol and ports of each entry (the pairs are not crossed), through the address and service matchers that already exist; such a policy needs neither `dstaddr` nor `service`. The FortiGuard side of the Internet Service (`internet-service-name`, `-id`, `-group`, `-fortiguard`) stays refused: it needs the database the real box ships. IPv6 entries (`addr-mode ipv6`, `dst6`) are not built.

- [oracle-flashback-bounds] Measured on Oracle Free 23.26.4 (b63-b65): SYS gets ORA-08185 for FLASHBACK TABLE.

- [oracle-nls] Measured on Oracle Free 23.26.4 (b70-b81): the NLS settings are one validated object per session (`nls/NlsSettings.ts`, tables read from the container: V$NLS_VALID_VALUES, per-territory defaults, ISO currency codes, day/month/meridian names of the 85 languages) read by the NLS views, SHOW PARAMETER, TO_CHAR / TO_NUMBER (G, D, L, U, C, third argument), the `||` operator, the SQL*Plus display of NUMBER and DATE, and the Day / Month / Dy / Mon / AM / AD names. Still not DECIDED by the settings: NLS_SORT / NLS_COMP in ORDER BY and comparisons, NLS_CALENDAR, NLS_LENGTH_SEMANTICS on column creation, the language of the messages (`Session wurde geandert.`, ORA-12705 text), the CONCAT function and the other implicit number-to-text conversions that have no session in reach, SQL*Plus COLUMN FORMAT masks, TO_DATE reading localised names, the dotted meridian (A.M.) and its case variants in a non-English language (real French prints `AM Am AM AM` for `AM Am am A.M.`), the column width of a date format whose names are longer than the English ones, the marker position of ORA-12702 in a number TO_CHAR (real: column 0; the date TO_CHAR marks the FROM table, which is what the simulator does for both), ORA-01856 for TO_DATE with a BC date (the simulator builds a garbled year), the ISDEPRECATED flag of V$NLS_VALID_VALUES, the calendar names. NLS_INSTANCE_PARAMETERS lists NULLs for unset parameters like the real box (unmeasured per parameter).
`firewall sniffer` is built: an enabled sniffer makes its interface a passive tap that inspects every IPv4 frame it receives (whoever it is addressed to) with the application list, IPS sensor, antivirus, web filter and file filter profiles it names, through the same `inspectedFlowOf` and `firstBlocking` as a policy, honours the host, port and protocol filters, and LOGS the security event without ever forwarding or answering. Refused with the reason: IPv6, non-IP, VLAN, DSRI, IP threat feed, DoS anomaly, email filter, DLP and `logtraffic all`. The interface is not required to be in sniffer mode (the real box asks for `ips-sniffer-mode`).

- [oracle-nls] Measured on Oracle Free 23.26.4 (b70-b76): the NLS settings are now one validated object per session (`nls/NlsSettings.ts`, tables read from V$NLS_VALID_VALUES) read by NLS_SESSION_PARAMETERS, V$NLS_PARAMETERS, V$PARAMETER and SHOW PARAMETER, but they do not yet DECIDE anything beyond the date and timestamp formats: NLS_NUMERIC_CHARACTERS and NLS_CURRENCY in TO_CHAR, NLS_DATE_LANGUAGE day and month names, NLS_SORT / NLS_COMP in ORDER BY and comparisons, the language of messages (`Session wurde geandert.`, ORA-12705 text), NLS_LENGTH_SEMANTICS on column creation. V$NLS_VALID_VALUES does not carry the ISDEPRECATED flag (36 TRUE rows on the real box) nor the calendar names; NLS_INSTANCE_PARAMETERS still lists NULLs for the unset parameters (the real box prints the same, unmeasured per parameter).

- [oracle-nls-sort] Measured on Oracle Free 23.26.4 (b82-b86): ORDER BY, the comparison operators (with NLS_COMP LINGUISTIC or ANSI), LIKE, DISTINCT, GROUP BY, MIN / MAX and NLSSORT follow NLS_SORT (`nls/Collation.ts`: BINARY_CI lower-case fold, BINARY_AI accent and case fold, linguistic sorts through the ICU collation of the language). Only FRENCH, GERMAN, SPANISH, SWEDISH and GENERIC_M were measured; the other linguistic sorts (DANISH, ITALIAN, POLISH, TURKISH, the 176 names in all) are mapped to an ICU locale or to the generic collation without a measurement. SWEDISH orders `É,e,é` where the simulator orders `e,É,é` (ties inside a primary group follow Oracle's own secondary rules), the key bytes of a linguistic NLSSORT are not Oracle's, NLSSORT answers a RawValue whose DUMP says Typ=96 instead of Typ=23, `nlssort(null)` under TO_CHAR is not refused with ORA-00932, a UNION / INTERSECT / MINUS under NLS_COMP=LINGUISTIC is collated without a measurement, REGEXP_LIKE is accepted in a SELECT list (ORA-00920 on the real box), `upper('straße')` gives STRASSE where Oracle keeps ß and `initcap('élan')` lowercases the accented first letter.

- [oracle-sql-functions] Measured on Oracle Free 23.26.4 (b87-b88): CAST(SYSDATE AS VARCHAR2(3)) is ORA-01801 on the real box (a DATE value is a text in the engine, so the cast cannot tell it from a string), the 23ai wording of ORA-01438 / ORA-01722 under CAST is not reproduced (the simulator announces 19c), TO_CHAR of an integer above 2^53 loses digits (JavaScript number), ASCIISTR, COMPOSE and RATIO_TO_REPORT do not exist, the ORA-01722 error marker of an implicit text-to-number conversion is column 0 (the real box points inside the expression).

- [oracle-analytics] Measured on Oracle Free 23.26.4 (b91-b96): AVG / STDDEV / VARIANCE print 17 digits where Oracle prints 38 (JavaScript double), KEEP (DENSE_RANK ...) OVER (...), NTH_VALUE ... FROM LAST / IGNORE NULLS, LISTAGG ... OVER (...), DISTINCT inside an analytic call, an analytic function in an ORDER BY or a HAVING, the CONCAT function with a DATE (only the || operator formats it), the SQL*Plus error marker of ORA-30482.

- [oracle-rowid] Measured on Oracle Free 23.26.4 (b98): ROWID is a hidden column of every table loaded by a statement that mentions it (extended 18-character format built from the data object id and a per-table row serial that an UPDATE carries over), and a target of UPDATE / DELETE. Not closed: a rowid compared with a text that is not a rowid is ORA-01410 on the real box, silently false here; a rollback that restores copies of the rows gives them new serials; ALTER TABLE ... MOVE / SHRINK keep the rowid; UROWID columns and a ROWID column type with its width; rowids of rows seen through a view or an inline view are not exposed.

### FortiOS branches absent from the simulator (measured on 7.6.2 build3462)

`config ?` on the real box lists 37 branches; the simulator has 14. Absent: alertemail (setting), authentication (rule, scheme, setting), automation (setting), casb, diameter-filter, dpdk, emailfilter, endpoint-control, extension-controller, ftp-proxy (explicit), icap (profile, server, server-group), report (layout, setting), rule, sctp-filter, ssh-filter, switch-controller, videofilter, virtual-patch, voip, waf, wanopt, wireless-controller, ztna. `fortios-absent1-corpus.txt` (473 lines, 46 paths) pins the absent state: 467 answers differ and move out of `fortios-7.6.2-absent1-known-divergences.json` as each table is built. Each needs the engine behind it before its grammar is declared (rule 6); the captured transcript is the contract.

Built from that list (real vocabulary, checks at `next`, measured on 7.6.2): `alertemail setting`, `authentication setting|scheme|rule`, `ftp-proxy explicit`, `automation setting`, `report setting`, `dpdk global`, `endpoint-control settings`, `wanopt settings`, `icap server|server-group|profile`, `ssh-filter profile`, `sctp-filter profile` and their children. They are STORED and rendered as the real box does, and read by no engine: no alert email is sent, no authentication rule or scheme is applied to traffic, no ICAP request leaves, no SSH channel is filtered, no SCTP chunk is inspected, no report is generated, no DPDK or WAN-optimization tunnel exists. `authentication rule` is left unordered (the real `move` support is not measured).

Also built from the absent-branches list, vocabulary generated from the real `set ?`, `set <attribute> ?` and `show full` (stored, read by no engine): `videofilter keyword|profile|youtube-key`, `emailfilter block-allow-list|bword|dnsbl|fortishield|iptrust|mheader|options`, `dpdk cpus`, `casb attribute-match|profile|saas-application|user-activity`, `ztna reverse-connector|traffic-forward-proxy|web-portal|web-proxy`, `wanopt auth-group|cache-service|content-delivery-network-rule|peer|remote-storage|webcache`, `endpoint-control fctems` (seven predefined ids). Still absent: `voip profile`, `emailfilter profile`, `wanopt profile`, `waf profile`, `report layout`, `ztna web-portal-bookmark` and the child tables of the generated ones (videofilter profile `filters`, casb `attribute`, `saas-application` input/output attributes, ...). Known small gaps of the generated tables: the unmeasured reference targets of free-text attributes, defaults that the real box prints in `show` for singletons (dpdk global, wanopt settings), `uuid` attributes that the simulator fills in while the real box leaves them empty.

`voip profile` (sip, sccp), `emailfilter profile` (imap, pop3, smtp, msn-hotmail, gmail), `wanopt profile` (http, cifs, mapi, ftp, tcp), `waf profile` (signature, constraint and its thirteen children, method, address-list) and `report layout` (page, header, footer) are built from the same capture (stored, read by no engine). Their table children that stay invisible while empty (waf `url-access`, `exception`, voip `msrp`, emailfilter `external` ...) are not declared. `get` prints the object children nested under their header, as the real box does.

Absent-branches corpus: every answer matches the real 7.6.2 except three whose captured text is truncated by the fixture tool (emailfilter profile and report layout `get`, ztna web-portal `get`). `ztna web-portal-bookmark`, `casb profile saas-application`, `casb user-activity match` (with `tenant-extraction`) and `wanopt content-delivery-network-rule rules` (with `content-id`) are built; the deeper children that are invisible while empty (match `rules`, rules `match-entries` and `skip-rules`, the saas-application `input-attributes` defaults) are not declared. The real box used for the captures keeps a `casb saas-application sa` that a `casb profile` still references.

Uncovered-families corpus, 24 answers left (`fortios-7.6.2-uncovered-known-divergences.json`): the predefined `vpn ssl web portal` entries (full-access, tunnel-access, web-access) and the `-4 reached the maximum number of entries` they cause, the `-4` of `firewall profile-protocol-options` at `edit 0`, `ips global` (`get` prints `socket-size 128 (MB)` and a nested `tls-active-probe` block, `show full-configuration` prints 0 for the two deep-app-insp settings that `get` prints as 86400/100000), the random `ENC` of a local certificate `password`, the SSL-VPN default port (the real 7.6.2 shows `port 443`; the simulator keeps 10443 because the portal would collide with the HTTPS administration port), the phase1 default proposals, and the `get` of dns-database (children rendered after the attributes of the real order). `user fortitoken` refuses a serial that does not read FT + 8 or more capitals/digits (`Wrong FortiToken serial number`, -651); only the refusal of `zz1` and `0` was measured, the positive shape is a guess. `dlp sensor` is accepted (name, match-type, comment, an empty `entries` child) and read by no engine.

Second absent-branches corpus (`fortios-absent2-corpus.txt`, 73 paths of diameter-filter, extension-controller, rule, switch-controller, virtual-patch and wireless-controller): 51 paths are built from the real vocabulary (stored, read by no engine: there is no FortiSwitch, FortiAP, FortiExtender or WAF engine), 169 answers stay listed in `fortios-7.6.2-absent2-known-divergences.json`: the 22 paths whose entry has table or object children (switch managed-switch, lldp-profile, location, wtp, wtp-group, wtp-profile, extender, extender-profile, fortigate-profile...), whose key is not the guessed one (rule fmwp|otdt|otvp, switch acl, auto-config, initial-config, ptp, qos, security-policy, switch-interface-tag, vlan-policy), or whose captured answer was stored truncated. `hotspot20` and the other sub-branches are not covered.

- [oracle-view-columns] Measured on Oracle Free 23.26.4 (b120): the column lists of the 239 ALL_/USER_ views the simulator answers were compared with the reference (fixture extended from 481 to 706 views, 319 known different): the generic USER_ derivation dropped no OWNER (it now follows the 81 USER_ views that keep one, `views/userViewsKeepingOwner.ts`), DBA_OBJECTS carries the 13 trailing columns of 23ai, DBA_SYNONYMS / DBA_SOURCE / DBA_COL_COMMENTS ORIGIN_CON_ID. 99 views of that list still differ by missing columns (SCHEDULER and Streams families, ALL_LOBS, ALL_TAB_COLS SENSITIVE_COLUMN that the 23ai box does not have, USER_DEPENDENCIES SCHEMAID, USER_DB_LINKS PASSWORD, USER_FREE_SPACE, USER_IND_COLUMNS owners) and are listed in the fixture.
## FortiOS absent2 — leftovers after the switch-controller/wireless-controller lot

- `switch-controller remote-log`: the real refusal of a third entry is `Command fail. Return code -4 (reached the maximum number of entries)` and `get` of the table prints `name: syslogd   status: disable` on one line; the simulator refuses with `-61` and prints the name alone. The `maxEntries` refusal text of the navigator is the vdom one, not the table-specific one.
- `wireless-controller wtp`: the real box accepts `edit "zz1"` then answers `Invalid wtp-id: zz1` / `-651` at `next`; the simulator has no wtp table (the entry key is a serial, validated against the FortiAP model list).
- `switch-controller` branches `acl`, `auto-config`, `initial-config`, `ptp`, `qos`, `security-policy` and `rule` `fmwp`/`otdt`/`otvp` are branches with deeper sub-paths on the real box (`no object` / `incomplete command`); the simulator answers `command parse error`.
- Mandatory-attribute messages that are table-specific on the real box (`SN must have 16 bytes length.`, `VAP type not set.`, `Onboarding VLAN cannot be empty`) are still the generic `Attribute 'x' MUST be set.`.

## FortiOS swctl corpus — leftovers

- `switch-controller initial-config template`: `unset vlanid` is refused on the real box with `Cannot unset vlanid ...... there is no default vlanid value for this template`; the simulator accepts it.
- `switch-controller security-policy 802-1X`: a `set user-group` naming an unknown group answers `node_check_object fail! for name <x>` (-651) on the real box, the simulator the generic `entry not found in datasource` (-3).
- `rule fmwp|otdt|otvp`: branches of IPS/OT signature tables (`incomplete command` / `no object`); not declared.
- The predefined entries of the qos/ptp/auto-config tables (voice-dot1p, voice-qos, pse …) are seeded by name only; their attribute values are not reproduced.
- `user group`: the real box also ships the predefined `Guest-group` (member `guest`, a predefined `user local`); only `SSO_Guest_Users` is seeded.

- [oracle-sqlplus-display] Measured on Oracle Free 23.26.4 (battery of 60 SET / SHOW / COLUMN / DEFINE commands, December 2026): `SET NULL (null)` sizes a NULL column to 1 character on Oracle (the text wraps one letter per line), the simulator prints it in full; DEFINE listings come out of Oracle with a TAB where the padding crosses a tab stop (`DEFINE X<TAB>       = "10"`, the name padded to 15 columns), the simulator pads the name to 12 with spaces, and a test (`oracle-sqlplus-buffer-vs-real-oracle`, ACCEPT) pins 12 spaces after an `v: ` prompt prefix, so the width cannot be changed without emitting the tab itself; Not closed: the DEFINE tab emission is a terminal-rendering question.
- `wireless-controller wtp`: only the id check is modelled; the several hundred attributes of a managed FortiAP are not.

- [oracle-view-types] Measured on Oracle Free 23.26.4 (DESC of 783 views, the fixture of probe-oracle-view-columns-vs-real-oracle plus every registered view, PDB FREEPDB1 and CDB$ROOT for the views only the root has, December 2026): the lengths of the character columns and the precision of the number columns now come from the real dictionary for every family, V$, GV$, SYS. and X$ included (views/realColumnTypes.json, 592 views; OracleCatalog applies it on every path). 484 columns still declare a type of another CLASS (347 in DBA_/ALL_/USER_, 122 in V$/GV$, 15 elsewhere): 92 VARCHAR2 for a RAW (TRANSACTIONID, ADDR), 76 DATE for a TIMESTAMP WITH TIME ZONE and 41 for a TIMESTAMP, 66 VARCHAR2 for a NUMBER and 25 NUMBER for a VARCHAR2, 31 VARCHAR2 for a CLOB, 28 for an INTERVAL DAY TO SECOND, 22 for a CHAR, 18 for an NVARCHAR2, 16 for a JSON, 15 NUMBER for a RAW, 14 TIMESTAMP(6) for a TIMESTAMP(6) WITH TIME ZONE (the audit views), 8 VARCHAR2 for a SYS.GRANT_PATH; changing the class changes the VALUE the column carries (a timestamp string, a raw, a number), so each needs its view to produce the right value, not an overlay. DATA_DEFAULT, SEARCH_CONDITION and the TEXT of DBA_VIEWS are already LONG.

## FortiOS getbranch corpus — leftovers

- 124 tables of system, router, firewall, log, user, vpn, webfilter, antivirus, ips, application and dnsfilter were generated from the real `set ?` / `set <attr> ?` / `show full` (schema/absentBranches.ts). Their nested `config` children (system sflow collectors, and four others) and the predefined entries the real box ships (accprofile prof_admin, automation-action/stitch, storage Virtual-Disk, ssl-ssh-profile deep-inspection, webfilter profile default, address EMS_ALL_UNKNOWN_CLIENTS …) are not modelled.
- The real box keeps entries left by earlier corpora (zz1, lm1, g1, api1 …); `get` of those tables differs for that reason alone.
- Tables whose `edit` key is not a name or an integer (internet-service-addition, traffic-class, ips-urlfilter-dns, speed-test-schedule …) and the view-only `get` paths (checksum, info, session6, proute, iprope, vendor-mac-summary) are not declared.
- The `log` branches fortianalyzer2/3, fortianalyzer-cloud, fortiguard, null-device, tacacs+accounting*, webtrends and `system lldp`, `system autoupdate`, `firewall ssh` are branches over deeper paths, not declared.

- [oracle-table-blocks] Measured on Oracle Free 23.26.4 (tables of 28-byte rows, December 2026): DBA_TABLES.BLOCKS follows the data blocks (1 row 1, 501 rows 3, 5000 rows 23, 50000 rows 232; the simulator now agrees, StatisticsManager / BlockModel.tableDataBlocks) and DBA_SEGMENTS.BLOCKS the extents that hold them plus a header block (1 row 8, 5000 rows 24 in 3 extents, 50000 rows 256 in 17 extents). The segment model (BlockModel.tableHighWaterBlocks, 9 bytes of overhead per row and 3 header blocks) was calibrated on 105-byte rows (2000 rows 40 blocks, 20000 rows 384) and gives 32 blocks for 5000 rows of 28 bytes: one formula for the row overhead fits neither set, so the per-row overhead must depend on the row (long varchar2 values, the 1-byte or 3-byte length prefix). ANALYZE's AVG_SPACE is within 1 byte of Oracle (header 114 bytes, 1.66 per row); its EMPTY_BLOCKS counts the simulator's segment, so it matches for small tables only (6 and 4 for 1 and 501 rows, 8 for the 5000-row table where Oracle says 0).
- system dns: timeout, retry, dns-cache-limit, protocol, root-servers, server-select-method, alt-*, fqdn-*, hostname-* are stored and rendered but the resolver does not read them yet.

- [oracle-tablespaces] Measured on Oracle Free 23.26.4 (a tablespace and data file battery, December 2026): `ALTER DATABASE DATAFILE ... RESIZE` under the size the file can shrink to is ORA-03214 (`The specified file size is smaller than the minimum blocks 135.` for a 5 MB file that held a segment elsewhere); the simulator resizes to anything. The minimum is the high-water mark of the file plus its header, which needs per-file extents (the simulator allocates per tablespace). On this Free, `CREATE TABLESPACE` without SMALLFILE is BIGFILE (DEFAULT_TBS_TYPE) and a second file is ORA-32771; the simulator makes smallfile tablespaces by default.
- system sdwan: speedtest-bypass-routing, duplication-max-*, neighbor-hold-down, app-perf-log-period, neighbor-hold-boot-time and fail-detect are stored and rendered, not read by the SD-WAN engine.
- get: a table child lists, per entry, the key and several attributes on one line (router rip redistribute, sdwan members, flow-tracking); only the key is rendered.

- [oracle-sqlplus-display-describe] SET DESCRIBE DEPTH, INDENT and ANNOTATION are stored and shown by SHOW DESCRIBE, as Oracle does, but DESCRIBE has no nested object column to cut at a depth or to indent here, and no annotation to print (23ai SQL annotations are not modelled): the three settings have nothing to act on yet. LINENUM is evaluated for tables and views (a 5 wide number, the name column 10 narrower); a procedure's argument list is unnumbered on Oracle as here.

- [oracle-roles] Measured on Oracle Free 23.26.4 (a users/roles/privileges battery, December 2026): after `GRANT C##R TO C##R` (accepted on the CDB root) `DROP ROLE C##R` answers ORA-00604 + ORA-01422 (a recursive query returned several rows); the simulator drops the role. It looks like an artefact of this container's dictionary rather than a documented behaviour, so it is not reproduced; the simulator also runs as a non-CDB, hence ORA-65096 on plain user and role names is never raised.

- user fsso: the agent attributes (server/port/password 1-5, logon-timeout, ldap-server, ssl ...) are stored and rendered; no collector agent exists, so no identity is learned (the table name stays unimplemented).
- The real 7.6.2 image offers only des-* proposals on `vpn ipsec phase1-interface` and null-md5 on phase2 (no AES), refuses `volume-ratio` on sdwan members and answers `Failed to send command. errno: 107` / `link-monitor daemon is not running.` to several `diagnose sys sdwan|link-monitor` commands. These come from the trial image, not from FortiOS 7.6.2; the simulator keeps the documented behaviour and the corresponding families entries stay in the known list.
- `execute log delete`, `delete-all` and `roll` are absent from the real 7.6.2 trial image (no disk log: `command parse error`); the simulator keeps them because other probes model a disk-equipped unit. `diagnose log kernel-stats` (per-fgtlog counters) and the `diagnose debug application miglogd` level table are not modelled.
- NAT66 (corpus `nat6`, 70 known divergences): (1) `config firewall vip6` `server-load-balance` and `access-proxy` types (server-type, ldb-method, monitor, realservers, ssl-*) are absent; (2) NAT66 data plane now exists (vip6 DNAT, policy `nat`/`ippool6` overload and NPTv6); still missing: central-snat-map `type ipv6`, NDP answers for on-link pool addresses and vip6 external addresses (labs route an off-link prefix through the firewall), ICMPv6 error payload rewrite, vip6 matched by its mapped address rather than the external one in policies; (3) central-snat-map lacks orig-addr6, dst-addr6, nat-ippool6, nat64, port-preserve; (4) vipgrp6 `member` should be a reference to vip6 (`entry not found in datasource`), uuid not validated; (5) the real `show` omits an attribute whose value equals the default even when typed explicitly (`set protocol tcp`, `set color 0`, `set type overload`), while the simulator prints it; changing this globally broke 30 probes encoding explicit-default output, so it needs a per-attribute measurement; (6) real stores IPv6 canonically (`2001:db8:1::0` shows `2001:db8:1::`); (7) vip6 `show` order differs (mappedip before portforward) and the `quic` child sits between `color` and `nat66` in `show full`/`get`.
- central-snat-map: `port-preserve` is accepted and rendered as the real box does but not evaluated (it is always on in the pool allocator).
- Corpus `ifaces` (36 known divergences): (1) the interface-subnet address and the VLAN default role lan now exist; still missing in `show`: `device-identification enable`, `snmp-index`, the attribute order, and the fact that the simulator's factory ports carry role lan where the real VM has none (so an SD-WAN member probe on such a port would be refused on a box that had created their address); (2) a VLAN `mtu` above the parent's is refused (`MTU size not valid. Should be in the range of 68 - 1500.`); (3) `set type redundant`, `aggregate` member checks (`node_check_object fail! for interface-name`); (4) virtual-wire-pair and zone `member`/`interface` accept only interfaces without an IP/role (rule not sourced); (5) dhcp server commit checks (`Regular(Ethernet) DHCP servers cannot be created on interfaces that do not have a static IP address.`, `Netmask cannot be 0.0.0.0.`, `value must be set!`); (6) sdn-connector `Invalid or missing tenant ID in configuration.` ordering; (7) the real box already carries a dhcp server 1 and an sdwan zone `z1`.
- `diagnose test authserver ldap <server> <user> <password>` answers the usage line and the invalid-server wording like the box, but the LDAP bind itself is not sent over the wire from the FortiGate (the box answers `authenticate '<user>' against '<server>' failed!` when the server is unreachable); `match-vip-only` is absent from the real 7.6.2 policy (parse error even on a deny policy) while documented and probed elsewhere, so it stays available on deny policies only.
- `redundant` interfaces (type accepted, members stored, no failover evaluated), interface `member` eligibility (the real box refuses an interface in use: `node_check_object fail! for interface-name port1`), DHCP option entry needs a value (`value must be set!`), sdn-connector tenant check, zone member eligibility.
- Corpus `mgmt` (8 known divergences): wccp `server-list` takes [ip mask] pairs (`must use [ip mask] pairs`, code 3) and the table `get` rows differ; custom-language `filename` must name an existing file (`Invalid file.`); `end` on `system probe-response` asks `Do you want to continue? (y/n)` (the answer eats the first character of the next line on the box); `config host` under speed-test-server. The pty of the real box also swallows the first character after such a prompt, which polluted an earlier capture.
- Predefined profiles are now seeded from the real box (`schema/predefinedProfiles.ts`, generated from `show full-configuration` of webfilter/antivirus/ips/dnsfilter/application/ssl-ssh/protocol-options/accprofile): only the top-level settings and the first level of child blocks are kept (1799 nested lines skipped: filters, entries, rate limits, certificate lists); children the simulator does not declare (imap, pop3, smtp, mapi, nntp, ssh, cifs) are dropped. Still missing: the predefined address objects (EMS_ALL_UNKNOWN_CLIENTS, login.microsoft.com, gmail.com…), addrgrp `G Suite`, automation actions and stitches, user `guest`, geoip-override 0.
- Predefined address objects are seeded from the real box (addresses, address6 SSLVPN_TUNNEL_IPv6_ADDR1, wildcard-fqdn custom) except the two dynamic EMS tag addresses (the simulator's address type has no `dynamic` with sub-type); names with a space (`G Suite`…) are seeded now that Tab completes and quotes them. The simulator's ObjectStore does not know these objects: a policy naming gmail.com matches nothing on the wire.
- The TFTP client no longer recurses once per block (each next DATA/ACK is sent from a microtask): a transfer of about a hundred blocks overflowed the synchronous UDP delivery stack and silently stalled (`execute backup config tftp` with a password on a config of 60 KB).
- Failing before this work, outside the FortiOS scope and left as found: `audit/cmdlet-parametres-completes.test.ts` (PowerShell cmdlets reading -whatif/-passthru without declaring them, alias `limit-eventlog`) and `cisco-huawei-dynamic-tab-completion.test.ts` (`interface Fa` lists nine ports instead of one type).
- `firewall vip6` of type server-load-balance (ldb-method, server-type, monitor, realservers) is stored and rendered like the box but nothing balances IPv6 sessions: there is no IPv6 real-server pool (the IPv4 one, `RealServerPool`, is address-typed); `access-proxy` type is still the static-nat attribute set. The box's `address6` table names its any-address `all` (and carries `none`); the simulator seeds `all`, `none` and `all6` in address6 and the IPv4 `all` object matches both families, but the object store still has one namespace for address and address6 names, so the real `all` of address6 and the IPv4 `all` are one object.

- Predefined `system automation-action` (10 entries), `system automation-stitch` (9) and `system automation-trigger` (22) of the real 7.6.2 box are not seeded: the simulator's automation schema lacks action types (quarantine-forticlient, quarantine-fortinac, fortiexplorer-notification, system-actions), the trigger attributes (trigger-type, event-type, report-type, logid, the `fields` child) and the shipped triggers the stitches name, so a seeded stitch fails its own replay. `get` of automation-action also appends `action-type` to each row (`getListColumns` exists for that). Corpus getbranch carries the divergences.

- FortiGate NTP: the factory unit now holds `ntpsync enable` and `server-mode enable` as explicit settings (spec field `factorySettings`) and `unset` falls back to disable, as on the 7.6.2 box. The factory `interface "fortilink"` is NOT seeded because the simulator has no fortilink interface, so an export would not replay; `ntpserver` must demand `server` at `end` (corpus sysmisc 122) and `edit` in `session-ttl` port refuses a key out of 0-65535 (83).

- `config log syslogd setting` `source-ip`: the box accepts a valid address, the simulator refuses it as unimplemented (the syslog agent has no per-collector source address). The invalid-address wording now matches the box (`node_check_object`, -8). Closing it needs the syslog agent to bind a source address per collector.

- SSL-VPN `tunnel-mode` / `ipv6-tunnel-mode` of `vpn ssl web portal` are stored and rendered as the real 7.6.2 box accepts them (the shipped `full-access` portal carries both enabled) but nothing builds a tunnel: there is no FortiClient-shaped client. `vpn ssl settings` carries about fifty attributes now; most (ciphersuite, reqclientcert, http-compression, url-obscuration, check-referer, tunnel-addr-assigned-method…) are stored and rendered, only status, port, servercert, source-interface, idle-timeout and the authentication rules act. The real box also limits the portal table to the shipped `full-access` entry on this trial (`edit "p1"` answers -4), `https-redirect enable` prints a warning, and `vpn ssl web realm` does not exist yet (corpus vpnssl).

- `file-filter profile` rules: the simulator's rule carries `protocol` http-get/http-post/ftp/…, `file-type` as a closed enum of magic numbers and an `action` per rule, and the file-filter engine reads exactly those; the real 7.6.2 box has `protocol` http/ftp/smtp/imap/pop3/cifs, `action` log-only|block, `direction`, `password-protected` (yes|any) and `file-type` as a datasource reference (corpus utm3 lines 91-98). Aligning the schema means reworking what the engine reads (rule protocol per direction, password-protected archives, the file-type table), not renaming attributes.

- [oracle-merge-view] Measured on Oracle Free 23.26.4 (a read-only view battery, December 2026): `MERGE INTO <view> ...` is accepted as a target (here a read-only view reaches the ON-clause check, `ORA-38104: Columns referenced in the ON Clause cannot be updated`); the simulator answers `ORA-00942` because MERGE does not resolve a view as its target. The ROWID quoted by ORA-30926 has the real shape but not the real value (object-id counter and block numbering differ).
- SD-WAN shipped configuration: the 7.6.2 box ships the zone `virtual-wan-link` and five health checks (`Default_DNS`, `Default_Office_365`, `Default_Gmail`, `Default_Google Search`, `Default_FortiGuard`) in `system sdwan`; the simulator has none, so `get system sdwan` lacks them (corpus getbranch 100). Seeding them is not just data: the SD-WAN engine would start probing every seeded health check, which changes the probe counts and timing that the SD-WAN tests assert. They need a seed flagged "present but not probing until a member exists" before they can be shipped.

- [oracle-container-clause] `GRANT` and `REVOKE` accept `CONTAINER = ALL|CURRENT` and discard it: the PDBs of the simulator share one schema namespace (see the known limits), so a common grant and a local one cannot differ yet. Measured on Oracle Free 23.26.4 (a trigger battery, December 2026); `CONTAINER = ALL` for a local grantee is ORA-65030 on the real server and is not refused here.

- [oracle-sql-errors] Measured on Oracle Free 23.26.4 (a syntax-error battery of 40 statements, December 2026), still different: an unterminated quoted string (`select 'abc from dual;`) is `ERROR:` + `ORA-01756` and the simulator runs it as a literal; a duplicate table alias (`from dual a, dual a`) and an ambiguous column (`from dual a, dual b`) are `ORA-00918: <COLUMN>: column ambiguously specified - appears in <TABLE> and <TABLE>` (the column names the TABLES, not the aliases; the simulator's column metadata carries only the aliases, so it says `column ambiguously defined`); an unknown SQL*Plus command (`foo bar;`) is `SP2-0042: unknown command "foo bar" - rest of line ignored.` where the simulator prints SP2-0734.

- `system dhcp server`: the 7.6.2 box prints in `show full` attributes the simulator does not model (`mac-acl-default-action` is there; missing: `forticlient-on-net-status`, `wifi-ac-service`, `wins-server1/2`, `next-server`, `timezone-option`, `server-type`, `auto-configuration`, `dhcp-settings-from-fortiipam`, `shared-subnet`, `vci-string`, per-range `uci-match`) and creates a server only on an interface with a static address (`Regular(Ethernet) DHCP servers cannot be created on interfaces that do not have a static IP address.`, -236, corpus ifaces 156). Measured on the shipped fortilink server. The interface `show` order (`snmp-index`, `role`, `device-identification` placement, `type vlan` implied by `vlanid`; corpus ifaces 50 and 61) is also open: it needs the interface spec reordered against many export-replay tests.

- [oracle-mview-log-options] `DBA_MVIEW_LOGS` now has the 20 columns of the real view (b116/b117, December 2026), and records the filter columns and INCLUDING NEW VALUES of `CREATE MATERIALIZED VIEW LOG`; the purge columns (PURGE_ASYNCHRONOUS, PURGE_START, LAST_PURGE_*) are constant and nothing purges a log. `DBMS_JOB` has no job table in the simulator, `DBA_JOBS`/`USER_JOBS` have their 18 columns and no rows.

- [oracle-index-constraint] Measured on Oracle Free 23.26.4 (an index battery, December 2026), still different: `ALTER TABLE ADD CONSTRAINT ... PRIMARY KEY (b)` over columns that already carry another index (a bitmap index here) is ORA-01408 `such column list already indexed`, the simulator adds the constraint; `ALTER INDEX ... SHRINK SPACE` on an index in the SYSTEM tablespace is ORA-10635 (the simulator accepts it).
- `user tacacs+` `authorization`: the 7.6.2 box accepts it (corpus app 285), the simulator now stores and renders it, and no login path asks a TACACS+ server for command authorization, so it has no effect. Closing it needs the TACACS+ authorization exchange after authentication on the remote-auth path.

- [fortios differential corpora] Register of what the known-divergence lists still hold (237 entries over 12 corpora; the lists themselves, in `fixtures/fortios-7.6.2-*-known-divergences.json`, name each case with its real and simulated first line). Causes, measured:
  - live data of the reference box, not reproducible: ARP rows, session lists, performance counters, date and time, `mgmt-csum`/`ha-nonsync-csum`, per-user `id` counters, random ENC secrets;
  - state of the reference box: pollution entries (`zz1`, `1`, `c1`, multicast `m1`) left by earlier captures, `port1` in DHCP mode, no log disk (so `execute log delete|delete-all|roll` are absent there), a trial image (DES-only IPsec, limited portal table);
  - models still to build: application entries identified by number (`category`, `risk`, `vendor`, `technology`, `behavior`, `popularity`, `log`, `log-packet`, `rate-*`, `session-ttl`, `quarantine`), the ips sensor attribute set with its `filter`/`override` children, `user fsso`, the ips `decoder`/`rule`/`rule-settings` databases, `router policy` `tos`/`tos-mask`/`internet-service-id`, the `system dhcp server` attributes listed above, the interface `show` order and auto `snmp-index`, the `get firewall vip` attribute set (`quic`, `nat44`, `nat46`...), a set-time warning channel (`set doh enable`), `get firewall proute`/`vendor-mac-summary` formats;
  - the `all6` address the simulator ships and the real unit does not (more than ten tests use it).
  No corpus exists for Cisco, Huawei or Linux: there is no reference box or capture for them.

- [oracle-sqlplus-titles] TTITLE and BTITLE are closed, measured on a 19.3 client (old and new forms, COL/TAB/SKIP/BOLD/FORMAT, SQL.PNO/LNO/SQLCODE/USER/RELEASE, NEW_VALUE/OLD_VALUE, page padding before the bottom title, listings; probe `probe-sqlplus-ttitle-btitle-measured-on-19-3`). REPHEADER and REPFOOTER are closed too (probe `probe-sqlplus-repheader-repfooter-measured-on-19-3`). Not closed: BREAK ... SKIP PAGE with titles, not measured; and a PAGE written after the text, `repheader left 'a' page` (measured on 19.3 and 23.26): the listing keeps `left 'a' page` without the page flag, and the next query prints `a`, then blank lines to the end of the page, then its rows with no NEWPAGE line and no column headings, where the simulator prints `apage` as text followed by the headings and the rows. One capture is not enough to tell what that trailing word does to a footer or under titles, so it is not reproduced.
- [oracle-client-charset] The client character set of NLS_LANG converts for SQL*Plus and RMAN (probe `probe-client-character-set-measured-on-19c`: US7ASCII, WE8ISO8859P1, WE8MSWIN1252, WE8ISO8859P15, tables read with UTL_RAW.CONVERT on 19.9.1). Not converted, seen while closing it: (1) every other character set is taken as Unicode (the seven hundred sets of NLSRTL need their own table each); (2) `expdp`, `impdp` and `sqlldr` do not convert (the CHARACTERSET clause of a control file neither): what they do was not captured; (3) a value of the database is a JavaScript string, so a byte sequence that is not UTF-8 (`CHR(233)` in AL32UTF8, `Typ=1 Len=1: 233` on 19c) is stored as U+FFFD; (4) `NCHR` does not exist, for want of a national character type.
- [oracle-sqlplus-host] Measured on a 19.3 client (December 2026): HOST runs its command through `/bin/sh` (`host echo z&y` answers `/bin/sh: y: command not found` on Oracle Linux, where /bin/sh is bash); the simulator runs it through its bash and prints `bash: y: command not found`. On the Ubuntu the simulator models, /bin/sh is dash, whose wording differs again (`sh: 1: y: not found`); closing it needs a `sh` that answers as dash, not a reworded message.
- [oracle-sqlplus-parse-error] Measured on a 19.3 client (December 2026): a buffer `select 1 v from dual` followed by the line `c/1/'&t'/` run with `/` answers `ORA-00933: SQL command not properly ended` under the `*` of line 2; the simulator answers `ORA-00900: invalid SQL statement: Unexpected token: /`, the parser's own wording leaking into an ORA- message. `syntaxErrorMessage` (ErrorPosition.ts) maps some parser errors to Oracle's and not this one.
- [oracle-sqlplus-show-all] SHOW ALL follows the 19.9 list (probe `probe-sqlplus-show-all-and-abbreviations-measured-on-19-9`, recaptured on 19c: the 23.26 client had JSONPRINT, NETTIMEOUT and DESCRIBE ANNOTATION that 19c lacks) except two lines: `lno` and `pno` are not printed (see [oracle-sqlplus-show]); CON_ID is 0 on the non-CDB 19c, 1 here.
- `router policy6`: the whole entry (input-device, src, dst, gateway, output-device, tos, tos-mask, negate flags) is stored and rendered as the 7.6.2 box does (corpus app 245) but no pipeline stage evaluates it: policy routing exists for IPv4 only (`policyRouteStage`, PolicyRouteTable). Closing it needs an IPv6 policy-route table and stage after the IPv4 one.

- `application list` entry `session-ttl` (corpus app 61): FortiOS applies it when the flow is identified, i.e. on the first payload packet, after the session was installed with the policy/service/vdom timeout (`sessionTimeoutFor`, coreStages). The UTM stage has no handle on the installed session today; closing it needs the session table entry to be reachable from `utmStage` so that the matched entry can rewrite `timeoutSec`. `risk`, `vendor`, `technology`, `behavior`, `popularity`, `protocols` need a signature database carrying those fields (the simulator's signatures carry a name only); `rate-*` needs a per-flow rate tracker; `quarantine` needs the banned-user list.

- [oracle-parameters] Measured on Oracle Free 23.26.4 (a parameter battery, December 2026), still different: V$PARAMETER of NLS_DATE_FORMAT has an empty VALUE (the real default is unset, the simulator says DD-MON-RR); the container runs PROCESSES=200 / SESSIONS=322 where the simulator ships 300 / 472; `SHOW PARAMETER cursor_sharing` reads the session value after ALTER SESSION (the simulator keeps no session value for non-NLS parameters); `SHOW PARAMETER nls_date` also lists NLS_DATE_LANGUAGE; `ALTER SYSTEM SET open_cursors = -1` is ORA-02017 (the simulator stops on the minus sign) and the pair ORA-02097 + ORA-02095 is only reproduced for PROCESSES (the other static parameters measured, DB_BLOCK_SIZE, answer ORA-02095 alone; which parameters get the pair is not sourced). Careful when probing the real container with ALTER SYSTEM: a battery that wrote `processes=300` to its spfile had to be put back to 200.
- `router rip` `redistribute` `isis`: the 7.6.2 box has the entry and accepts `status enable`; the simulator stores and renders it, and the RIP engine has no IS-IS route source, so nothing is redistributed. Closing it needs an IS-IS source in the routing table the RIP engine reads.

### [oracle] ALTER DATABASE with an option the engine does not know is accepted
Measured on Oracle 23.26.4 (container `ora`, through RMAN): `alter database foo;` and a bare `alter database;` answer `ORA-02231: missing or invalid option to ALTER DATABASE`, `alter database datafile 4 online;` on a file the container does not have answers `ORA-01516`. `OracleParser.parseAlterDatabase` ends in a generic fallback that stores the words, and `InstanceAdminExecutor.executeAlterDatabase` answers `Database altered.` to whatever no regular expression matched (criterion stored, not evaluated, rule 6). Not closed here because the fix is a table of every ALTER DATABASE option the engine implements, to be written from the 23ai reference before refusing the rest.

- [fortios corpus misc] Families measured on the 7.6.2 box that the simulator does not have at all (every line answers `command parse error` or `Unknown action 0`): `config router isis` (is-type, auth-mode-l1, metric-style, redistribute-l1, default-originate, adv-passive-only, overload-bit), `config router ospf6` (router-id, default-information-originate, default-metric 1-16777214, abr-type, auto-cost-ref-bandwidth 1-1000000, spf-timers, bfd, log-neighbour-changes, `area` keyed by IPv4 id, `ospf6-interface` with interface/area-id/cost 0-65535/priority 0-255/hello/dead), `config log fortianalyzer setting` attributes (server, upload-option, reliable, serial, source-ip), `config log webtrends setting` server, `system fortisandbox` attributes (server, ssl-min-proto-version, enc-algorithm, source-ip, email check), `system link-monitor` (addr-mode, server-config, update-cascade-interface, diffservcode), `system vxlan`/`geneve` attribute sets, `system vdom-link` type ppp. The 91 known divergences of the `misc` corpus name each line; OSPFv3 exists as an engine for Cisco/Huawei and is the natural brick for ospf6.
### [rman] one value per parameter where RMAN keeps one per device type
**Measured** (RMAN 19.9, container ora19, the script of `probe-rman-configuration-records-measured-on-rman-19c`): after
`CONFIGURE DEFAULT DEVICE TYPE TO SBT;`, `CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE DISK TO 2;` answers
`... FOR DEVICE TYPE DISK TO 2;`, and SHOW ALL keeps the DISK lines of CONTROLFILE AUTOBACKUP FORMAT, DEVICE TYPE, DATAFILE and
ARCHIVELOG BACKUP COPIES, then adds their SBT_TAPE defaults (`CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE SBT_TAPE TO 1; # default`);
the channel clauses keep `DEVICE TYPE DISK`. The simulator answers `... FOR DEVICE TYPE SBT_TAPE TO 2;` and renders each of these
lines with the default device, DISK replaced by SBT_TAPE; V$RMAN_CONFIGURATION shows the same `SBT_TAPE TO 2`, since it reads the
same lines.
**Why it is not closed**: `RmanConfig` holds one value per parameter (`datafileBackupCopies`, `archivelogBackupCopies`,
`controlfileAutobackupFormat`, `channelFormat`/`channelOptions`) and `configurationLines` renders it with the default device. A value
per device type changes its readers (`BackupCommand` duplexing, piece size, rate and format, `RestoreSystemCommands` autobackup formats,
`ValidateCommand` rate), which must take the value of the device the job runs on. Found while adding V$RMAN_CONFIGURATION; until
then the record keys of these parameters are device-agnostic, so the view and SHOW ALL agree.

### [rman] valid forms the real RMAN 23.26.4 accepts and the simulator still answers `unknown command`
Measured by running 57 forms through `rman target /` in the container `ora` and the same through the simulator (the other 26 of the 83 refused forms are refused by the real tool too: `list backup by file summary`, `list database`, `list backup keep`, `validate backup of ...`, `show cf ...`). Still unknown here: `list backup of database completed after '...'`, `list archivelog from time '...'` and `LIKE '...'`, `list restore point all`, `list expired copy`, `list recoverable backup`, `list backup recoverable`, `list backup of pluggable database x` (RMAN-06813 on the real one), `list backup of spfile`, `report unrecoverable database`, `report schema at time|scn ...` (a stack on the real one), `crosscheck copy of controlfile|archivelog ...` (only DATAFILE and TABLESPACE are done), `backup copy of database`, `backup datafilecopy all`, `backup device type disk database`, `backup recovery files`, `backup db_recovery_file_dest`, `restore archivelog sequence|until sequence|from time ...`, `restore archivelog all preview`, `restore spfile to pfile '...'`, `show auxname|db_unique_name|rman output|cf autobackup`, `set command id|echo|encryption|decryption|archivelog destination|backup copies`, `validate archivelog all|pluggable database|copy of database|recovery area|recovery files|controlfilecopy all` (the real tool prints RMAN-06184 `duplicate object in backup specifier: DC 0` for the last one; `recovery files` skips backup sets with RMAN-06917), `validate database root`. Each needs its real transcript before it is written (rule 8); the sweep script is a ten-line loop over `docker exec ora rman target /` fed through stdin.

- [oracle-lob] Measured on Oracle Free 23.26.4 (b143, b144): `COALESCE(clob_column, 'z')` is refused with `ORA-00932: expression ('z') is of data type CHAR, which is incompatible with expected data type CLOB`; the simulator answers the row. `RPAD(x, 5000)` / `LPAD` in SQL return at most 4000 characters (standard MAX_STRING_SIZE) whereas the simulator returns 5000 (the helper is shared with PL/SQL, which allows 32767 and needs a context flag); `SELECT id FROM z_l a JOIN z_l b ON ...` with an ambiguous `id` is `ORA-00918: ID: column ambiguously specified - appears in  and` in 23ai (empty names, a real quirk) and `ORA-00918: column ambiguously defined` here; the LOB comparison check runs before name resolution so an ambiguous select over a LOB key answers ORA-22848.
Measured by running 57 forms through `rman target /` in the container `ora` and the same through the simulator (the other 26 of the 83 refused forms are refused by the real tool too: `list backup by file summary`, `list database`, `list backup keep`, `validate backup of ...`, `show cf ...`). Still unknown here (done since: double-quoted time literals and ORA-01858 / ORA-01861 / RMAN-06539 for LIST, CROSSCHECK and RESTORE ARCHIVELOG FROM|UNTIL TIME, probe `probe-rman-archivelog-time-literals-and-restore-tails-measured-on-rman-23`; LIST ARCHIVELOG FROM|UNTIL TIME and LIKE, LIST RESTORE POINT ALL, LIST EXPIRED COPY, LIST BACKUP OF PLUGGABLE DATABASE|SPFILE|... COMPLETED, REPORT UNRECOVERABLE DATABASE, REPORT SCHEMA AT TIME|SCN, CROSSCHECK selections): (`list copy ... recoverable` with datafile copies or a control file copy present, and `list expired copy [of ...] recoverable` where RECOVERABLE overrides EXPIRED, are done, probe `probe-rman-list-copy-recoverable-with-copies-measured-on-rman-23`; the real tool lists an AVAILABLE copy under `expired ... recoverable`, cause unknown), `list backup recoverable summary` (a syntax error on the real one that lists the filter keywords), `crosscheck copy of controlfile|archivelog ...` (only DATAFILE and TABLESPACE are done), `backup copy of database` with only some files copied backs nothing up in the real tool (measured, done, `probe-rman-backup-copy-of-partial-measured-on-rman-23`; why the database form differs from the datafile and tablespace forms is not known, and the `including` lines of a set follow size order, undiscriminated in the lab), `restore archivelog all preview`, `restore archivelog from time`, `show rman output` (23ai only), `set encryption|decryption` (stored criteria need an encryption of the pieces first; `set echo` is done, probe `probe-rman-batch-echo-and-set-echo-measured-on-rman-23`), `set archivelog destination|backup copies` inside a RUN block, `allocate channel for maintenance`, `transport tablespace`, `convert` (the three refusals are done, probe `probe-rman-convert-refusals-measured-on-rman-23`; the success forms are not measured: they need a read-only tablespace or database and write converted files), `validate pluggable database`, `validate database root`. Each needs its real transcript before it is written (rule 8); the sweep script is a ten-line loop over `docker exec ora rman target /` fed through stdin.

### [rman] incomplete commands: the table covers what was walked, not the whole grammar
`core/measuredIncompleteCommands.ts` holds 2594 prefixes of BACKUP, RESTORE, RECOVER, LIST, REPORT, CROSSCHECK, DELETE, CHANGE, VALIDATE, SHOW, SET, BLOCKRECOVER, ALLOCATE and RELEASE whose `prefix;` the real RMAN 23.26.4 refuses at the semicolon (`found ";": expecting one of: "..."`, column = length + 1). It was generated by a breadth first walk of the expecting lists through `rman target /` (three words, two for DELETE and CHANGE, a fourth word for LIST, REPORT, CROSSCHECK, VALIDATE and SHOW; the continuations of complete parents were added by a second pass). Not covered (a RUN block now applies the same table, the body keyword list and the refusal of LIST and the other forbidden verbs, sonde `probe-rman-run-block-syntax-measured-on-rman-23`; the stored-script path keeps its own check): deeper prefixes, the values (`found "identifier"` after a value), prefixes that crash the real client (`backup xml backup`, `backup datapump`, ...), prefixes whose completion would execute a heavy command (`backup database`), CONFIGURE, CATALOG, DUPLICATE, SWITCH, and the lists inside a RUN block or a stored script. Regenerate the table rather than editing it.


- `router ospf6` (corpus misc 246-283): the whole CLI branch is now accepted, validated and rendered as on the 7.6.2 box (attributes, `area`, `ospf6-interface`, `redistribute`), but nothing starts an OSPFv3 process from it. OSPFv3 exists as an engine for the Cisco and Huawei routers (`src/network/ospf*`); wiring a firewall instance needs an interface/area bridge like `FirewallRouting.applyOspf` has for OSPFv2, and an IPv6 route installation path. `passive-interface`, `summary-address` and the other attributes the box prints (`show full` of the real unit) are not modelled yet.
- [oracle-synonyms] Measured on Oracle Free 23.26.4 (b147): `SELECT ... FROM user_synonyms` connected as SYS lists about a hundred synonyms SYS owns itself (C##DSY, DBMS_AUDIT_MGMT, KU$_*, OJDS$*, ORA_*, XMLDOM...); the simulator lists only the user-created ones. The status of a synonym is INVALID only for a dropped sequence target here; a dropped procedure, package or view target is not tracked.

- `router isis` (corpus misc 232-245): the branch is accepted, validated and rendered (attributes, isis-net, isis-interface, summary-address/6, redistribute/redistribute6 with the five protocols), the defaults come from the FortiOS reference where the capture is truncated, and no IS-IS process runs: the simulator has no IS-IS engine at all. `isis-interface` models only status, circuit-type and metric (the box has many more), and `redistribute` isis on the OSPFv3/RIP side stays stored only for the same reason.
- [oracle-indexed-expression-rewrites] Measured on 19.3 (script lb): the dictionary text of an indexed expression also shows rewrites the simulator does not do: `next_day(d, 'MONDAY')` is kept as `NEXT_DAY("D",2)`, `to_number('12') + id` as `12+"ID"`, and `n'x' || t` as `U'x'||SYS_OP_C2C("T")`. Not closed: the national literal needs its own type in the parser (it is read as an ordinary string), and constant folding is known from these single cases only.

- `system fortisandbox` (corpus misc 198-209): the attribute set of the 7.6.2 box (forticloud, inline-scan, server, source-ip, interface-select-method, vrf-select, enc-algorithm, ssl-min-proto-version, email, ca, cn) is accepted, validated and rendered, and no file submission to a sandbox exists, so the settings have no effect. The box answers `Unknown host: <name>` when `server` cannot be resolved (needs the firewall's own resolver at set time) and a family-mismatch line for `source-ip`; `enc-algorithm` accepts default and low on the trial image (high is refused there).
- [oracle-join-view-dml] DML through a join view (UPDATE / DELETE / INSERT, USER_UPDATABLE_COLUMNS) follows the key-preserved table rule measured on Oracle Free 23.26.4 (b153-b156) only for an explicit column list over inner joins with ON equalities on qualified columns; a view with `*`, an outer or NATURAL join, or an unqualified column is still refused as not updatable (ORA-01732). The rule applied is the pairwise one (a table is key-preserved when every equality joining it equates a unique key of the other side); Oracle also accepts an UPDATE of a column of a non key-preserved table here, which the simulator reproduces, but it was not measured whether that always holds.

- [oracle-dependencies] Measured on Oracle Free 23.26.4 (b157): `USER_DEPENDENCIES` lists `STANDARD` (PACKAGE, HARD) for a PL/SQL unit that calls a built-in such as `UPPER`; the simulator lists only the tables it touches. The `PLS-00103` compile errors of a trigger carry the line/column of the offending token inside the body (`1/30`) and the full "Encountered the symbol ... when expecting one of the following" text; the simulator reports `1/1` and a short "unexpected ';' in expression".

- `log fortianalyzer setting` (corpus misc 6-15): the attribute set of the 7.6.2 box (shown only while `status enable`) is accepted, validated and rendered, and there is no FortiAnalyzer transport (no OFTP session, no log upload, no reliable channel), so nothing is sent. The box also prints `Unknown host: <name>` when `server` does not resolve (corpus misc 8), which needs a set-time warning channel and the machine's resolver. The generic fix to `get` that prints an empty secret as nothing (the box prints `*` only when a value is stored) applies to every table.
- [oracle-plsql-compile] Only the PLS-00103 contexts measured (missing `;`, expression expected after `:=` or an operator, `END` for `END LOOP`, end of file after `END`) carry Oracle's "expecting one of the following" list; any other PLS-00103 keeps the short text of the simulator's parser.

- `router bgp redistribute` / `redistribute6` (corpus misc 285): the five predefined entries (connected, rip, ospf, static, isis) are rendered as the box does, and `connected` and `static` of the IPv4 table are evaluated (the engine originates them with origin incomplete, filtered by the entry's route-map, recomputed at every advertisement). The `rip`, `ospf` and `isis` sources and the whole `redistribute6` table are stored only: BGP here has no IPv6 address family, and a BGP speaker cannot yet take routes from the RIP/OSPF engines of the unit.
- [oracle-conversions] Measured on Oracle Free 23.26.4 (b162): `TO_NUMBER('12,5','99D9')` is `ORA-01722` with the ORA-03302 detail (the group separator is not accepted where the model has only D), the simulator answers 125; `CAST(date AS NUMBER)` is `ORA-00932: expression is of data type DATE, which is incompatible with expected data type NUMBER` (the 23ai wording; the catalogue only carries the older "inconsistent datatypes: expected %s got %s" template, which Oracle still prints in other contexts), the simulator answers ORA-01722 with a JavaScript date string.

- [oracle-insert-view] Measured on Oracle Free 23.26.4 (b163): `INSERT INTO (SELECT id FROM t) VALUES (7)` inserts into the table behind the inline view; the simulator refuses it with ORA-00903.

- [oracle-select] Measured on Oracle Free 23.26.4 (b164): the old outer-join syntax `WHERE e.mgr = m.id(+)` is not parsed (the simulator answers ORA-00936; Oracle returns the left-joined rows); `SELECT ... AS OF TIMESTAMP (SYSTIMESTAMP - INTERVAL '1' MINUTE)` on a table created seconds ago is `ORA-01466: unable to read data - table definition has changed` (caret under the table), the simulator answers the current rows; GROUP BY tie order (`ORDER BY c DESC NULLS LAST` with equal counts) follows Oracle's hash order, the simulator keeps the first-seen order.

- [oracle-select] Measured on Oracle Free 23.26.4 (b164): the old outer-join syntax `(+)` is handled only for a two-table FROM list with the marker on one table (a three-table list is left unchanged); `SELECT ... AS OF TIMESTAMP (SYSTIMESTAMP - INTERVAL '1' MINUTE)` on a table created seconds ago is `ORA-01466: unable to read data - table definition has changed` (caret under the table), the simulator answers the current rows; GROUP BY tie order (`ORDER BY c DESC NULLS LAST` with equal counts) follows Oracle's hash order, the simulator keeps the first-seen order.

- [oracle-tablespace] Measured on Oracle Free 23.26.4 (b169): the minimum size of a TEMPFILE is 139 blocks (`ORA-03214: The specified file size is smaller than the minimum blocks 139.`) and a BIGFILE UNDO tablespace takes 1m; neither floor is modelled (only the 784-block floor of a permanent BIGFILE is).

- [oracle-alter-view] Measured on Oracle Free 23.26.4 (b170): `ALTER VIEW v DROP CONSTRAINT c` and `ALTER VIEW v ADD CONSTRAINT c PRIMARY KEY (id) RELY DISABLE NOVALIDATE` are accepted (the constraint then shows in USER_CONSTRAINTS with type P, status DISABLED, RELY); the simulator parses only ALTER VIEW ... COMPILE. `SELECT *` is frozen at creation for a single-table view only (a join or a view mixing stars keeps the star).

- [oracle-index-stats] LEAF_BLOCKS and CLUSTERING_FACTOR computed at CREATE INDEX / REBUILD are the statistics heuristic of the simulator, not Oracle's: measured on Oracle Free 23.26.4 (b172) 1000 rows of `'x'||level` give LEAF_BLOCKS 3 and CLUSTERING_FACTOR 115 (simulator 2 and 133), an index on `mod(level,3)` gives AVG_DATA_BLOCKS_PER_KEY 3 and CLUSTERING_FACTOR 9 (simulator 1 and 9).

- [oracle-plsql-runtime] Measured on Oracle Free 23.26.4 (battery b173): inside PL/SQL, `SQLERRM` of ORA-01422 ends at "requested number of rows" with no " (1)" suffix (the simulator's catalogue text carries it), and `sql%rowcount` read before any DML of the block is 0 on Oracle but keeps the previous statement's count here. Not closed: the catalogue text is shared with the top-level rendering, which must be re-measured first.

### [rman] BACKUP clauses the real RMAN 23.26.4 accepts and the simulator answers `unknown command`

Measured by running 20 BACKUP forms on one tablespace in the container `ora` and comparing each line against the simulator (probe `probe-rman-backup-clauses-measured-on-rman-23`). Still not built (`FILESPERSET n` is done for DATABASE, TABLESPACE, DATAFILE and incremental level 0/1, probe `probe-rman-filesperset-measured-on-rman-23`; what is left of it: the real tool also cuts per container, which the single-container lab does not model, and `BACKUP ARCHIVELOG ... FILESPERSET n` is accepted and ignored on a single channel: measured 5 logs with n = 2 as sets of 1, 2 and 2 logs and 7 logs with n = 3 as 2, 3 and 2, the cut following the log sizes, which the simulator does not vary, so the rule is not derivable yet): `INCLUDE CURRENT CONTROLFILE` is done for DATABASE/TABLESPACE/DATAFILE (control file set first, then the datafile set; not measured for incremental forms); the automatic control file and SPFILE set after datafile 1 is done, see `probe-rman-system-set-with-datafile-one-measured-on-rman-23`, and not measured for incremental backups), `NOT BACKED UP SINCE TIME 't'` is done for DATABASE/TABLESPACE/DATAFILE (`probe-rman-not-backed-up-since-measured-on-rman-23`; the `NOT BACKED UP n TIMES` skip rule of the simulator was not confirmed by the real tool, which backed a just-backed-up file up again with `n = 1`), `DISKRATIO n`, `NOEXCLUDE`, `KEEP UNTIL TIME ... RESTORE POINT rp` (needs a restore point store), and `BACKUP ... DATAFILE n` forms of the same. Each clause is to be evaluated by the engine when built, not stored.

- [oracle-system-collections] Measured on Oracle Free 23.26.4 (b174): `sys.odcinumberlist(1,2)` (and ODCIVARCHAR2LIST, ODCIDATELIST, ODCIRAWLIST) raise ORA-00904 here; they are registered in the type registry only, not constructible in PL/SQL. Also `MERGE ... WHEN MATCHED THEN UPDATE ... DELETE WHERE` on a row it just updated answers ORA-08006 on Oracle and merges here, and AS OF TIMESTAMP right after CREATE TABLE answers ORA-01466 on Oracle.

- [oracle-plsql-diagnostics] Measured on Oracle Free 23.26.4 (b175): A second `close` of a REF cursor is ORA-01001 on both, but ORA-06511 from `open c; open c;` carries an extra `ORA-06512: at line 2` here missing.

- `linux differential corpora` (probe-linux-coreutils-differential, ubuntu:24.04, LANG=en_US.UTF-8): 25 lines of `coreutils` and 110 of `shell` still differ from the real container. (1) Quoting style, closed for cp/mv/du/diff (ASCII `quoteaf`) and ls/mkdir/touch/find/sleep/whoami/uname/du -d (locale quotes), as measured on the container; still the simulator's old style for od, mktemp, timeout, nice, install, split, mknod, fmt (the measured wording is in the known list). The older probes were made quote-insensitive; their `target ...: Not a directory` and `No such file or directory` cp/mv wording is right for coreutils 9.4 (22.04 says `is not a directory`). (2) Not reproduced: mawk usage and `line 2: missing }` wording, `awk`-less syntax error wording of `bash -c` at end of file (`line 2` where the simulator says `line 1`) and of redirections/`for`/`case`/`select`/`function` without operand (`near unexpected token \`newline'`), `let a=` error token, `declare -A` listing of BASH_ALIASES/BASH_CMDS, job control builtins (`wait`, `jobs -z`, `fg`/`bg` without job control, `disown`), `hash -z`, `history` argument errors, `pushd` wording, `dirs -z`, `ulimit` usage, `exec` of a missing command, `command -z`, `hexdump`, `ldd`, `column`, `mount`/`umount`/`dmesg` option errors as a normal user, `who -z` status, `w`/`free`/`top`/`locale`/`hostname` usage texts, `nohup`/`timeout`/`nice` of a missing command, `chattr`/`setfacl`/`curl`/`wget` usage texts, `stat` error ordering, `tar tzf` on a non gzip file.
- [oracle-window-on-dual] Measured on Oracle Free 23.26.4 (b182): analytic functions over a FROM DUAL select (`select row_number() over (order by 1) from dual`, `first_value(1) over ()`, `ratio_to_report(1) over ()`, `rank() ...`) are ORA-00904 here: the FROM-less path evaluates the call without a window. The checks that need a table (ORA-30485, ORA-30486) are measured and enforced on tables only.
### [rman] BACKUP ... NOT BACKED UP without a count or a time is accepted and ignored

`BACKUP DATABASE NOT BACKED UP;` backs every file up again (measured in the `rmanLab` lab after one full backup: all files listed as input). The 19c BACKUP reference says the clause keeps only the files RMAN "has never backed up for the same device type", without looking at checkpoints, and suggests it to back up the data files added since the last backup. Not closed because the line RMAN prints for a file it skips this way is not in the 19c pages reached (the BACKUP page shows only the `SINCE TIME` line, `skipping datafile 1; already backed up on 18-JAN-13`); a capture of `backup database not backed up` after one backup settles it, and the skip then reuses the engine's notBackedUp path with a count of 1 and no checkpoint condition.

- [oracle-sequence-currval] Measured on Oracle Free 23.26.4 (b184): `select s.currval, s.nextval from dual` after a first NEXTVAL answers the NEW value for both columns (NEXTVAL is evaluated first whatever the order of the select list); the simulator answers the previous value for CURRVAL. Descending cycling sequences without MINVALUE (ORA-04016?) were not measured.
- [rman] `MAXPIECESIZE` (channel, CONFIGURE or ALLOCATE) writes ONE set with N pieces for BACKUP DATAFILE, TABLESPACE and DATABASE (probes `probe-rman-maxpiecesize-one-set-measured-on-rman-23`, `probe-rman-allocate-options-and-database-pieces-measured-on-rman-23`); the archived log backups take the same path but were not measured against the real tool. How the real tool counts pieces (file 19 of 21 MB gave 4 pieces of 3 MB: used blocks, not file size) is not modelled: the simulator cuts the sum of the file sizes. `ALLOCATE CHANNEL` option `rate` is evaluated for BACKUP, VALIDATE and BACKUP VALIDATE (probe `probe-rman-channel-rate-measured-on-rman-23`: the throttle is the file size divided by the rate, where the real tool divides what a backup reads, but exactly what a validate reads; RESTORE and RESTORE ... VALIDATE print no throttle line on the real tool); `maxopenfiles`, `parms`, `send`, `input`, `connect` and `to` are accepted and ignored. `%s` and `%U` print the backup set KEY where the real tool prints SET_COUNT, a separate counter that the autobackups and copies also advance (key 21 against set count 23 in the measurement).
- [oracle-sequence-cycle-descending] Descending cycling sequences without MINVALUE (ORA-04016?) were not measured on Oracle Free 23.26.4; the simulator accepts them.

- [rman] Maintenance channels: `allocate channel for maintenance device type disk|sbt` is done (probes `probe-rman-maintenance-channels-measured-on-rman-23`, `probe-rman-maintenance-sbt-and-connect-measured-on-rman-23`): SBT stops with RMAN-03009 / ORA-19554 / ORA-27211, `connect '...@alias'` with RMAN-12001 / 10008 / 10003 and ORA-12154 naming tnsnames.ora, the channel name counts the attempts, `allocate channel <name> device type disk` outside a RUN block is the measured syntax error. Not built: a `connect` string that does resolve (no tnsnames alias is read), and the SBT library path of `parms`.
- `linux shell corpus` (probe-linux-coreutils-differential, `shell`): the job control lines (`wait`, `jobs -z`, `fg`, `bg`, `disown`) are replayed by the reference as `bash -c`, which has no job control (`fg: no job control`), while the simulator terminal is an interactive shell (`fg: current: no such job` is what an interactive bash prints); they stay in the known list as a mode difference, not a defect. A capture through an interactive pty would settle them.

- [oracle-constraint-rely] Measured on Oracle Free 23.26.4 (b186): `ALTER TABLE ... MODIFY CONSTRAINT c RELY` is accepted (and RELY/NORELY is shown by DBA_CONSTRAINTS.RELY); the simulator refuses it as an unexpected token. The RELY state is not modelled.
- [rman] `list recoverable` followed by `until`, `to restore point` and `high` continuations after `recoverable` are not parsed (core/listBackupGrammar); the stray words after `list recoverable backup[set] [of ...]` are done (probe `probe-rman-list-report-show-synonyms-measured-on-rman-23`).
- [rman] LIST/SHOW forms measured valid on 23.26.4 and still `unknown command` here (the `device type` clause, `list recoverable archivelog|backup`, `list foreign archivelog all`, `list datafilecopy all`, `list expired datafilecopy all`, RMAN-06142 for `list device type x archivelog|copy` and the `show auxiliary channel|compression using|encryption for tablespace|using` forms are done, probe `probe-rman-list-report-show-synonyms-measured-on-rman-23`): `list copy recoverable` with datafile copies present is done (probe `probe-rman-list-copy-recoverable-with-copies-measured-on-rman-23`; left: `of controlfile` with a control file copy present, and `list expired copy recoverable`, where the real tool lists an AVAILABLE copy, cause unknown), `show raftlog deletion policy` and `show incremental for availability machine` are 23ai/26ai forms (`CONFIGURE RAFTLOG DELETION POLICY TO NONE; # default` is in the 26ai SHOW ALL): the simulator announces 19c, whose grammar does not carry them, so it refuses them as 19c does (a 19c capture of the wording is the only open point, not a missing feature). `show rman output` is NOT one of them: RMAN 19.3 accepts it (see `[rman-tutorial]` (11)). Done since: the datafilecopy name/like/tag/key forms, `list raftlog all`, the LIST option conflicts (probe `probe-rman-list-option-conflicts-and-copy-tails-measured-on-rman-23`).

- `nft` (nftables 1.0.2): only `list ruleset|tables|table`, `flush ruleset`, the options and the refusal of a lone unknown word are read; the rule language (`add table|chain|rule|set`, `-f file`, `-j`, `-a`) answers `not supported by this simulator`. The kernel store is the one of iptables (LinuxIptablesManager), which knows neither nft tables and hooks of its own nor nft expressions: a subsystem of its own.

- [rman] VALIDATE forms still open after `validate archivelog|recovery area|recovery files|copy of database|controlfilecopy all|database root` (probe `probe-rman-validate-recovery-files-measured-on-rman-23`): `validate archivelog all` and `validate recovery files` with archived logs are done (probe `probe-rman-validate-archived-logs-measured-on-rman-23`); the recovery-area forms with a log INSIDE the recovery area, a log missing from disk, datafile copies or backup sets present answer `unknown command` (output not measured); `validate database|tablespace ... section size` and the forms after a valid size (`section size 1m foo`) (`validate datafile n section size m` is done, probe `probe-rman-validate-section-size-measured-on-rman-23`: 128 blocks per section for `1m` on files of 896 and 4480 blocks, the 545 once recorded here was not reproduced), `validate controlfilecopy 'name'` of a copy that EXISTS (an absent name is done, probe `probe-rman-validate-controlfilecopy-list-copy-recoverable-measured-on-rman-23`). Done since: `validate database skip inaccessible|readonly` (evaluated; the container has no file to skip, so the skipped-file output is not a transcript, and a combination of both clauses is not measured) and `validate pluggable database <name>` of a name that does not exist (RMAN-06813; a lab with real pluggable databases would need their datafiles tagged by container).

- [rman] BACKUP of copies and of the recovery area (probe `probe-rman-backup-of-copies-measured-on-rman-23`): `backup recovery files` (RMAN-06603 `TO DESTINATION option must be specified` on disk), `backup recovery area|db_recovery_file_dest` and `... to destination '...'` (the simulator answers `unknown command`). Measured on a throwaway container (RMAN 23.26.4, ARCHIVELOG, recovery area on, autobackup ON, a CDB): without TO DESTINATION the command prints `specification does not match any datafile copy in the repository` and `... any backup set in the repository` and fails with RMAN-06603; with it, it backs up in this order the archived logs not yet backed up (`annnn` set), each datafile copy (`including datafile copy of datafile 00004 in backup set`, one `nnndf` set per container under `<dest>/<DB>/<container guid>/backupset/...`), then each backup set as backup pieces (`input backup set: count=N, stamp=S, piece=1` / `backup piece <path>` / `piece handle=<dest>/<DB>/backupset/<date>/o1_mf_nnnnf__<id>_.bkp`, which add a copy to the original set in LIST BACKUP SUMMARY); a second run prints `skipping archived logs of thread 1 from sequence 1 to 2; already backed up`, `skipping datafile copy <path>; already backed up 1 time(s)` and `skipping backup set key N; already backed up 1 time(s)`. `BACKUP ... TO DESTINATION` itself is done (probe `probe-rman-backup-to-destination-measured-on-rman-23`); `BACKUP BACKUPSET` (all, keys, from tag, completed, not backed up, delete input, format, to destination) is done (probe `probe-rman-backup-backupset-measured-on-rman-23`; its `count=` is the set key, the real one is the control file RECID); the empty classes are announced in the order archived log, datafile copy, backup set before the work, and 06603 comes after those notices; `BACKUP RECOVERY AREA|FILES|DB_RECOVERY_FILE_DEST [TO DESTINATION]` is built from those three selections (probe `probe-rman-backup-recovery-area-to-destination-measured-on-rman-23`). What is left: one set per container (CDB), the archived-log class (the simulator archives outside the recovery area, so it is always empty there and its skip lines are written by symmetry with the measured range text), the set skip count (copies minus one in the recovery-area form, copies in `backup backupset ... not backed up`, both measured, the reason of the difference unknown), and `backup copy of ... plus archivelog`.

- [rman] RESTORE ARCHIVELOG PREVIEW (probes `probe-rman-restore-archivelog-preview-measured-on-rman-23` and `...-backup-sets-measured-on-rman-23`): a selected log backed up but missing from disk (the set listing narrowed to the needed logs, then the copies on disk), `preview summary` and `preview recall` are built; `preview validate` and `validate` with logs missing from disk are built from the same transcript, and the container's old incarnation copies of the same sequences (kept on disk next to the current ones) are not reproduced.
- `linux release coherence`: the simulator announces Ubuntu 22.04 (`/etc/os-release`, `openssl version` 3.0.2, sed 4.8 usage text in some places) yet its bash builtins carry the 5.2.21 help topics and its coreutils/find probes pin coreutils 9.4 and find 4.9 (Ubuntu 24.04). The differential corpora use ubuntu:24.04 as reference because most of the code follows it; the network corpus masks the version strings of BIND (9.18.12) and iptables (1.8.7), which stay those of 22.04, while iproute2 6.1.0 and net-tools 2.10 are those of 24.04, as `dpkg -l` says.

- `application list` and `ips sensor` entries (corpus app): the box accepts, and the simulator now stores and renders, attributes it cannot honour yet: `risk`, `log-packet`, `rate-count`/`rate-duration`/`rate-mode`/`rate-track`, `session-ttl`, `quarantine`/`quarantine-expiry`/`quarantine-log` on an application entry and on an IPS entry; `log-packet`/`log-attack-context`, `extended-log`, `block-malicious-url`, `scan-botnet-connections` on an IPS sensor. Missing bricks: a per-key rate tracker over matched signatures, the banned-user list the policies consult, a packet capture store behind log records, and a FortiGuard feed. The application ids of the box (2414 entries, `set application ?`) are not shipped: only HTTP.BROWSER 15893, SSL 15895, SSH 16060, FTP 15896 and SMTP 16074 are known and evaluated; any other id never matches (fails closed). The popularity, vendor, technology, behavior and protocols filters of an application entry are stored; an entry using only them never matches. Still open in the corpus: `set protocol 6` answers a parse error before `protocols` (the socle abbreviates attribute names, the box does not), `ips custom` `rule-id` is shown by `show full` and the real attribute is `id`, `set signature bogus` is refused by the simulator at once where the box reports at the end of the edit, `set severity bogus` of a custom signature is not validated.
- [rman] CONFIGURE forms measured on 23.26.4 and still unbuilt (probe `probe-rman-configure-validation-and-tape-measured-on-rman-23` covers the rest): `configure device type sbt [backup type to ...] [parallelism n]` is stored as `'SBT_TAPE'` beside the disk line (the simulator stores it on the disk line); (`configure device type disk backup type to compressed backupset|copy` is done, probe `probe-rman-configured-backup-type-measured-on-rman-23`: the type applies to BACKUP DATABASE|TABLESPACE|DATAFILE, its effect on ARCHIVELOG, INCREMENTAL and RESTORE was not measured); `configure auxname ... all clear` (the numeric form and the quoted file name, whose lookup error is measured, are done, probe `probe-rman-configure-auxname-measured-on-rman-23`; the clone's other consumers of AUXNAME, TSPITR and RECOVER, are not built); `configure exclude clear` is a syntax error expecting "for"; `configure default device type to tape` stores 'TAPE'; `configure raftlog deletion policy` is 23ai-only; `configure rman output to keep for n days` is accepted by 19.3 and needs the V$RMAN_OUTPUT retention first (see `[rman-tutorial]` (11)). The syntax errors of malformed CONFIGURE statements are `found "x": expecting one of: ...` on the real tool, never `unrecognized CONFIGURE clause`.
- [rman-probe-hygiene] Every `configure ...` typed on the reference container `ora` persists; clear it in the same batch (the probes of this stretch compare `show all` before and after).
- [rman] BACKUP ARCHIVELOG ALL across incarnations, measured on 19c (throwaway copy, five incarnations): one backup set per incarnation (sequences 19-22 of incarnation 2, then sequence 1 of incarnation 4, then sequences 1-2 of incarnation 3, then the log archived by `current log archived`), where the simulator writes one set holding every incarnation's logs; the order of the sets is not understood. LIST BACKUP OF ARCHIVELOG SEQUENCE n across incarnations is not measured and still matches every incarnation.
- [rman] THREAD after an SCN range, measured on 19c (throwaway copy): `list backup of archivelog from scn 1 thread 1` is `found "thread": expecting one of: "all, application, archivelog, backed, by, completed, controlfile, database, database root, datafile, device, foreign, for, guid, incarnation, like, pluggable, recoverable, spfile, summary, tablespace, tag, until, ;"` (column 38) and `backup archivelog from scn 1 thread 1` `found "thread"` with the 19c BACKUP list (column 30, `... skipinaccessible, spfile, tablespace, tag, to, until, (, ;`); the simulator refuses both as `unknown command` (the measured continuation tables, taken on 23.26, have no entry after `list backup of archivelog from scn <n>` nor `backup archivelog from scn <n>`). RESTORE ARCHIVELOG FROM SCN 1 THREAD prints the 23.26 list where 19c prints a shorter one (no `exclude`, `file`, `plugin dblink`, `plugin file`, `raftlog`, `transport file`, `transport list`, `xml file`), as every RESTORE list of those tables does.
- [oracle-resetlogs-alert] OPEN RESETLOGS measured on 19c writes `RESETLOGS after complete recovery through change N` when the recovery applied all the redo (`recover database until cancel` on a consistent database), `Archived Log entry 4 added for T-1.S-22 ID 0xb42d3313 LAD:1`, `Resetting resetlogs activation ID 3022861075 (0xb42d3313)`, `Setting recovery target incarnation to 3`, `Thread 1 opened at log sequence 1` and `  Current log# 1 seq# 1 mem# 0: <member>`; the simulator always writes `RESETLOGS after incomplete recovery UNTIL CHANGE N` and the activation ID without its hexadecimal form, and none of the other lines. With CONTROLFILE AUTOBACKUP ON (the 19c default) the open also writes a control file autobackup (`Control autobackup written to DISK device`, handle `.../dbs/c-<dbid>-<yyyymmdd>-00` without a recovery area, listed by LIST BACKUP SUMMARY); the simulator writes autobackups only at the end of RMAN jobs.

- [rman] SBT_TAPE configuration measured on 23.26.4: once `configure device type sbt ...` is typed, SHOW ALL and SHOW DEVICE TYPE list the `'SBT_TAPE'` line beside the disk line, add `FOR DEVICE TYPE SBT_TAPE` lines for the autobackup format and the datafile and archivelog copies, while RMAN-06908/06909 belong to the FREE edition and are not printed; after `configure device type sbt clear` the session still lists `CONFIGURE DEVICE TYPE SBT_TAPE PARALLELISM 1 BACKUP TYPE TO BACKUPSET; # default` (unquoted). Done: probe `probe-rman-configure-tape-device-measured-on-rman-23` (the backup type of the tape device does not yet decide the default of BACKUP DEVICE TYPE SBT, which fails on the missing media library anyway).
- [rman] MAXSETSIZE measured on 23.26.4: a datafile larger than MAXSETSIZE (BACKUP clause or CONFIGURE) is RMAN-03002 + RMAN-06183 `datafile or datafile copy <path> (file number n) larger than MAXSETSIZE`; `backup ... maxsetsize unlimited` is a syntax error expecting an integer; the way files are distributed over several sets under the limit (40 MB + 7 MB + 21 MB under 50 MB gave three sets, in the order 11, 7, 19) depends on used blocks and is not known.

- [rman] MAXSETSIZE: the RMAN-06183 refusal of a datafile larger than the limit is done (BACKUP clause and CONFIGURE, probe `probe-rman-maxsetsize-measured-on-rman-23`); `backup ... maxsetsize unlimited` is a syntax error expecting an integer on 23.26.4 and is not refused here yet; the way files are distributed over several sets under the limit (40 MB + 7 MB + 21 MB under 50 MB gave three sets, in the order 11, 7, 19) depends on used blocks and is not known.

- [rman] Several channels: BACKUP is spread over them (probe `probe-rman-parallel-channels-measured-on-rman-19-ee`); VALIDATE, BACKUP VALIDATE, CROSSCHECK, DELETE, RESTORE and RECOVER announce every channel but still work on the first, measured on 19.3 EE (one `Crosschecked N objects` line per channel, pieces dealt in list order, one restore set per free channel). In progress. Also open: `BACKUP (DATAFILE 1 CHANNEL d1) (DATAFILE 3 CHANNEL d2)` and `BACKUP DATAFILE 5 CHANNEL ORA_DISK_2`, valid on 19.3, refused here.
- [rman] SECTION SIZE: BACKUP DATAFILE, TABLESPACE and DATABASE are done (probes `probe-rman-section-size-measured-on-rman-23`, `probe-rman-database-section-size-measured-on-rman-23`; one set with N pieces per sectioned file, sections of size/8 KB blocks, minimum 4 blocks; the order and texts are those of 19.3 Enterprise Edition, on one or several channels, incremental levels and AS COPY included, probe `probe-rman-parallel-channels-measured-on-rman-19-ee`). Not built: the per-container split of a CDB, and `validate database|tablespace ... section size` (`validate datafile n section size` is done, probe `probe-rman-validate-section-size-measured-on-rman-23`; a size that is not a whole number of blocks is cut down for VALIDATE and not measured for BACKUP).

- `families` capture on a freshly booted 7.6.2 unit (second box `fg2`, one replay): 34 known divergences against 32 on the previous capture, so the previous capture was kept. The sdwan lines (`diagnose sys sdwan member`, `health-check`, `neighbor`) answer `Failed to send command. errno: 107` there too: the corpus enables SD-WAN and queries it immediately, while the daemon needs a few seconds to start (measured with a pause: the daemon answers like the simulator); the real answer therefore depends on a start-up delay the simulator, which answers at once, does not have.


- [oracle-synonym-recompile] Measured on Oracle Free 23.26.4: a synonym invalidated by DROP TABLE stays INVALID in USER_OBJECTS after the table is recreated, until the synonym is used or compiled (a select through it makes it VALID); the simulator derives the status from the target's existence, so it answers VALID at once. Needs a stored invalid mark cleared on use or ALTER SYNONYM COMPILE.

- [oracle-trigger-on-sys-table] Measured on Oracle Free 23.26.4: CREATE TRIGGER on a table owned by SYS is ORA-04089 (cannot create triggers on objects owned by SYS), caret under the trigger name; the simulator accepts it. About 45 tests in 8 files (oracle-declencheurs-dml, oracle-trigger-dictionary, oracle-container-clause-and-trigger-errors-vs-real-oracle, oracle-dependencies-vs-real-oracle, oracle-object-management, oracle-phase4, oracle-plsql-calls-vs-real-oracle, oracle-plsql-compile-errors) build their trigger labs on SYS-owned tables, so the refusal needs those fixtures moved to a user schema first; the refusal was written, the probe passed, and it was withdrawn for that reason.


- [oracle-unit-invalidation-remaining] Invalidation of stored units follows DROP of tables, views, sequences, procedures, functions and synonyms and ALTER TABLE DROP COLUMN of a column the unit reads, and recompiles on ALTER ... COMPILE or on execution. Not done: MODIFY COLUMN, RENAME COLUMN and ADD COLUMN effects on units (only views follow RENAME COLUMN), package specifications are never recompiled against their dependencies, and a package body recovers from the pending references recorded at invalidation, not from a full recompile of its text.

- [oracle-index-stats] Measured on Oracle Free 23.26.4 (battery b26): `ANALYZE INDEX i VALIDATE STRUCTURE` fills the session view INDEX_STATS (NAME, HEIGHT, LF_ROWS, DISTINCT_KEYS, ...); the simulator accepts the statement and answers ORA-00942 on INDEX_STATS. The physical columns (LF_BLKS, BTREE_SPACE, PCT_USED...) depend on a block layout the simulator does not model; HEIGHT, LF_ROWS, DISTINCT_KEYS, MOST_REPEATED_KEY could be derived from the rows.

- [oracle-segment-extents] Measured on Oracle Free 23.26.4 (battery b27): USER_TABLES.BLOCKS/EMPTY_BLOCKS after ANALYZE of a 1000-row table of 58-byte rows are 13/3 on Oracle and 9/6 here (same total, the block model puts the high-water mark lower).

- [oracle-cross-schema-privileges] Measured on Oracle Free 23.26.4 (battery b34, a user holding INSERT only on another schema's table): `CREATE INDEX zi ON owner.t (id)` is ORA-41900 `missing INDEX privilege on "OWNER"."T"` (caret under `t`); the simulator ignores the schema of the table in CREATE INDEX (the index and the table are looked up in the current user's schema, ORA-00942 on `"CURRENT_USER"."T"`). `SELECT ... FOR UPDATE` without SELECT is ORA-41900 naming SELECT (the simulator names READ); `FLASHBACK TABLE owner.t TO BEFORE DROP` is ORA-01031 before the recycle bin is consulted (the simulator answers ORA-38305).

- [oracle-hidden-parameters] Measured on Oracle Free 23.26.4 (battery b37): `ALTER SESSION SET "_nope" = 1` is ORA-02248 (the underscore parameter does not exist); the simulator treats every name starting with an underscore as an existing hidden parameter and answers ORA-02096. A real list of hidden parameter names (X$KSPPI) is needed before the lookup can be strict; the broker keeps its own hidden parameters (`_dg_broker_config`, `_dg_broker_command`) in the same store.


- [oracle-expression-typing] CASE/COALESCE of CHAR and NUMBER branches (ORA-00932), NVL(number, 'text') (ORA-01722), ADD_MONTHS of a non-date string, `cross join ... on` and SAMPLE out of range on DUAL are closed on 19c (probe `oracle-expression-typing-19c-vs-real-oracle`). GREATEST and LEAST follow the first argument's type (probe `oracle-greatest-least-19c-vs-real-oracle`). Still open, measured on 19c: `select a from t as of timestamp sysdate - 1` on a table created seconds ago is ORA-01466 (the simulator ignores AS OF before the creation time). The typing is checked at evaluation time on literal-typed branches, not by a static pass over the whole tree.

- [rman-catalog] Measured on RMAN 23.26.4 (probe `probe-rman-catalog-measured-on-rman-23` covers the prompt for `catalog start with` and `catalog recovery area`, ORA-19801, missing-file stacks, syntax errors; probe `probe-rman-uncatalog-and-recatalog-by-name-measured-on-rman-23` the uncatalog and re-catalog of a control file copy and of a backup piece by name, the `tag` refusal and the `on default channel` wording until a command of the session opens a channel). Also done (probe `probe-rman-datafilecopy-name-and-archivelog-uncatalog-measured-on-rman-23`): `change datafilecopy '<p>' uncatalog`, `catalog datafilecopy ... tag`, `change archivelog all uncatalog` and the RECID/STAMP of `catalog archivelog`; a datafile copy is written under exactly the FORMAT name (the simulator used to add `.df<n>`), and a second copy to an existing name stops with ORA-19504/ORA-27038 under RMAN-03009 on the channel. Cataloging a path that is already cataloged replaces its record under a new RECID for datafile copies and archived logs (measured: one record remains), so the shared-name case of `change archivelog '<name>' uncatalog` does not arise there; the same replacement was not measured for control file copies and backup pieces. Left: only a path the session itself uncataloged is re-cataloged (the real tool reads the identity from the file header, which the simulator's files do not carry); `LinuxRmanContext.getSpfileParam('db_recovery_file_dest')` falls back to `ORACLE_CONFIG.FRA` when the parameter is empty, so the ORA-19801 branch of `catalog recovery area` is reachable only through a stub.

Measured on a real 19.0.0.0.0 Enterprise container (image doctorkirk/oracle-19c, non-CDB) against the simulator: ORA-00942 names the object (`table or view "S"."T" does not exist`, 19c: `table or view does not exist`), ORA-01722 appends the `unable to convert string value containing ...` text and the `ORA-03302` detail line (19c: `invalid number`), ORA-00001 appends `on table ... columns (...)` and the `ORA-03301` detail line (19c: bare `unique constraint (S.C) violated`), and the SP2/`Help:` conventions follow 23ai. Everything measured before this entry was taken on Oracle Free 23.26.4; the structure (carets, order of errors, dictionary content) mostly holds, the wording does not. Not closed: the 23ai texts are encoded in many probes (`*-measured-on-oracle-free`), so the switch is a campaign of its own, to be driven by 19c batteries (`ORA=ora19 cmp.sh bN`).

- [rman-nocatalog] Measured on RMAN 23.26.4, not closed: `report unrecoverable pluggable database <pdb>` is accepted. Done: `list db_unique_name of database|all` works without a catalog and prints the DB Key of the CURRENT incarnation (3 on `ora`, 2 on a container with two incarnations), and the DB Key column of `list incarnation` is the incarnation key without a catalog (probe `probe-rman-db-key-without-catalog-measured-on-rman-23`; the layout with a recovery catalog is unmeasured and keeps the old constant `1`). `list backup ... by backup [summary]` is done (probe `probe-rman-list-backup-by-backup-measured-on-rman-23`). Probe `probe-rman-for-db-unique-name-and-report-unrecoverable-scope-measured-on-rman-23` covers the rest of that batch.
## [oracle-19c-wording] Other 23ai texts still present where the target is 19c

ORA-00942, ORA-01722, ORA-00001, ORA-00979 and ORA-30562 now speak 19c (measured on 19.9, probe `oracle-19c-wording-vs-real-oracle`). The rest of the messages measured on Oracle Free 23.26.4 earlier in this campaign have not been re-measured on 19c: the `Help:` line (23ai only) is still printed by some paths, ORA-00932/ORA-01722 typing of CASE/COALESCE/NVL/GREATEST, `AS OF` (ORA-01466) and the SAMPLE caret are listed under `[oracle-expression-typing]`. The statistic catalogue (`statistics/SystemStatistics.ts`: STATISTIC#, CLASS, STAT_ID, DISPLAY_NAME), the one-statement deltas, the redo written at COMMIT, the NOPRINT-only output and the CASE typing that folds only a constant equality were measured on 23.26 (probe `probe-oracle-session-statistics-measured-on-23-26`); the statistic numbers in particular change between releases, so they are the first to replay. Replay every older battery with `ORA=ora19 cmp.sh bN` and fix the differences one family at a time.

- [rman-recover] Measured on RMAN 23.26.4 (container ora, database OPEN, no usable backup; read-only forms), not closed after probes `probe-rman-recover-forms-measured-on-rman-23` and `probe-rman-recover-until-bounds-measured-on-rman-23` (RMAN-20208, RMAN-06555/06556, ORA-01124 of a whole-database recover on an open database): `recover database until sequence <absent>` is `until cancel` in the real SQL text (the simulator maps an absent sequence to the current SCN), the checkpoint of a MOUNTED database after a restore is not modelled (the bound check only runs on an OPEN database), NOREDO on a mounted database is still refused, a tablespace of several online files names which file (only the first is assumed). Also: `restore controlfile|spfile validate` read the autobackup (`starting validation of datafile backup set` ... `piece handle=... tag=...`), and the container prints `datafile N will be created automatically during restore operation` for files created after the last backup.


- [oracle-public-synonyms] Measured on the real 19.9 container (battery b46): DBA_OBJECTS lists the PUBLIC synonyms of the dictionary (CAT, COL, DICT, DICTIONARY, IND, SEQ, SYN, TAB and the thousands of others) and the SYS views behind them; the simulator lists none of them, so `select object_type, owner from dba_objects where object_name in ('TAB','CAT')` answers no rows where the real box answers one VIEW owned by SYS and two PUBLIC synonyms. Not closed: the enumerator has no registry of dictionary synonyms to read from, and inventing a subset would make DBA_OBJECTS, DBA_SYNONYMS and name resolution disagree.
- [rman-batch] Measured on RMAN 23.26.4 and not closed (probe `probe-rman-batch-echo-and-set-echo-measured-on-rman-23` covers stdin and cmdfile echo, SET ECHO, the closing lines): the `RMAN Client Diagnostic Trace file` line the real tool prints after each error stack and `RMAN Command Id` lines, and the exact count of `RMAN Client Diagnostic Trace file` lines. Done: the echo of piped input follows 19c (probe `probe-rman-piped-input-echo-measured-on-19c`); a cmdfile is parsed before it runs (a syntax error on any line shows the lines up to it and runs nothing), the first runtime failure ends it, blank lines are numbered (probe `probe-rman-cmdfile-parse-and-stop-measured-on-rman-23`); statements spread over several lines are not pre-parsed.

- [rman-filesperset] FILESPERSET is built for datafile, tablespace and database backups (probe `probe-rman-filesperset-measured-on-rman-23`; files go largest first to the least loaded set that has room, sets are listed by decreasing load, RMAN-06018 on a duplicate, RMAN-06580 with AS COPY). Not built: the per-container grouping of a CDB (a set never mixes CDB$ROOT and PDB files on the reference container; the simulator's database is not a CDB), and `backup archivelog ... filesperset n`.

- [rman-list-archivelog] Measured on RMAN 23.26.4 (container ora; probes `probe-rman-list-archivelog-tail-measured-on-rman-23` and `probe-rman-list-archivelog-filters-measured-on-rman-23` close the syntax errors, DEVICE TYPE, LIKE, COMPLETED and TAG) and not built: `list archivelog ... recoverable` lists the logs a recovery from the oldest backup would need (on the container it equals ALL, so no discriminating case was measured). It answers `unknown command` here.

- [rman-session] Measured on RMAN 23.26.4 and not built (probe `probe-rman-session-utility-commands-measured-on-rman-23` covers the rest): `debug on` prints a long fixed trace (DBGSQL/DBGRCVMAN/DBGMISC lines) and keeps tracing every later command; `@file` of a file that exists runs it in piped input (done, probe `probe-rman-batch-echo-and-set-echo-measured-on-rman-23`) and in the interactive sub-shell it reuses that layout (a tty capture was not made); `send` with an allocated channel is done (probe `probe-rman-run-block-channels-and-send-measured-on-rman-23`), and jobs run in a block name the first allocated channel (Free edition: no parallelism, RMAN-06908/06909 once per session; the Enterprise spread over several channels is not measurable here); `spool log to '<file>'` with piped input prints `Spooling for log turned off` and `Recovery Manager23.26.4.0.0` in a garbled form after the next prompt.

- [rman-plus-archivelog] `backup tablespace|datafile ... plus archivelog` WITHOUT validate is built by symmetry with the measured validate forms (three commands); its output with real pieces was not captured (a capture needs hundreds of MB of archived log backups on the container).

- [sqlplus-prompt-eof] Measured on 19c (battery b60): `select '&&zz' from dual` in a script run with no terminal input prints `Enter value for zz:` then `SP2-0546: User requested Interrupt or EOF detected.` and leaves SQL*Plus; the simulator reads the NEXT SCRIPT LINE as the answer. Not closed: the prompt source (stdin versus the script) is not modelled in the batch reader.
- [rman-set-accepted-unevaluated] (`SET BACKUP COPIES n` is evaluated since `probe-rman-backup-copies-measured-on-rman-23`, restore included; what is left of it: `V$BACKUP_PIECE.PIECE#`; the failover to the second copy when the first copy's file is gone is measured and built: `errors found reading piece` + `failover to piece`, CROSSCHECK marking the piece EXPIRED) `SET ARCHIVELOG DESTINATION TO '<dir>'`, `SET AUTOLOCATE ON|OFF` and `SET NOCFAU` inside a RUN block, and `SET ENCRYPTION ON|OFF [IDENTIFIED BY pw [ONLY]] …` / `SET DECRYPTION IDENTIFIED BY pw[, pw]` outside one (the password is neither stored nor checked: no backup is encrypted by it, no restore asks for it; the real echo also masks the password as `*`) answer `executing command: SET …` as the real tool does (measured on RMAN 23.26.4) but change nothing: RESTORE ARCHIVELOG does not write to the directory, neither autolocate nor the no-autobackup-on-resync flag is read. A real machine accepts them, so they are stored-and-ignored rather than refused; each needs the engine behaviour behind it.

- [rman-list-filter-combinations] Done (probe `probe-rman-list-filter-combinations-measured-on-rman-23`): `list copy ... tag foo [recoverable]` for every scope, archived log copies with a tag print nothing, `list backup of database not backed up`, `list backup|copy of datafile 1 2` and `list backup of tablespace users 5` stop with the keyword lists of the real parser, `list db_unique_name all` is `of database`. Left: `list copy of tablespace users 5` and the stray words other than `not` after `of database` were not measured (the list of `list backup of database not` also names `root`, `skip`, `identifier` and the two string kinds, which a plain word probably shares).

- [rman-prefix-battery] Three batteries of 2,688 statements each (every prefix of INCOMPLETE_COMMANDS followed by `foo bar baz;`, `'x' bar baz;` and `5 bar baz;`) run on RMAN 23.26.4 and on the simulator; what is left differs on 45, 43 and 9 statements (1.7%, 1.6%, 0.3%); a fourth battery typed inside `run { ... }` (`run { <prefix> foo bar baz; }`) differs on 55 (2.0%): the same forms plus the in-block grammar (`switch database` is refused inside a block: `found "database": expecting one of: "datafile, tempfile"`; `blockrecover` is now a verb). Open: `db_file_name_convert` / `file_name_convert` forms (the odd-pattern RMAN-06588 and the stray word after a parenthesized list of RESTORE DATABASE are done, probe `probe-rman-restore-file-name-convert-measured-on-rman-23`; the DUPLICATE forms, `file_name_convert` as a DUPLICATE keyword (syntax error at column 34 on the real tool) and the evaluation of even lists are not), `blockrecover ...` (verb not implemented), the real tool accepts `rman output`, `plugin dblink|file`, `transport file`, `xml file` as keyword pairs the measured lists omit (the scan exempts `service`, `plugin`, `xml`, `rman`, `blockrecover`, `transport`, `logseq`), and a few statements that reach the engine (`restore database file_name_convert ...`). The statement files and the real transcripts are not kept in the repository; regenerate the batteries from `INCOMPLETE_COMMANDS` to measure again (`core/measuredIncompleteCommands.ts` carries the three value tables: VALUE_CONTINUATIONS, QUOTED_VALUE_CONTINUATIONS, INTEGER_VALUE_CONTINUATIONS).

- [rman-until-restore-point] `until restore point <name>` is built for RESTORE/RECOVER DATABASE|TABLESPACE|DATAFILE and `run { set until restore point x; }` (probe `probe-rman-until-restore-point-measured-on-rman-23`). `restore controlfile|spfile ... until restore point` is built (RMAN-06749 before the TO-clause check, FROM AUTOBACKUP keeps RMAN-06496 first; `until scn n` before the resetlogs SCN is RMAN-20208 but the lab's incarnation cannot be compared with the container's). `restore archivelog until restore point` is the measured syntax error. Not built: `flashback database ... undo|auxiliary destination|plugin` forms (`flashback database to scn|before|sequence|time|restore point ... [preview|validate header]` is built and measured on a throwaway container, probe `probe-rman-flashback-database-measured-on-rman-23`; the guaranteed-restore-point preview and a real flashback that reaches the target on a MOUNTED database were measured only in their success lines, and the database then needs ALTER DATABASE OPEN RESETLOGS), (the stray word after the value of UNTIL on restore/recover and on set until is done, probe `probe-rman-until-value-stray-word-measured-on-rman-23`).

- [rman-blockrecover] BLOCKRECOVER DATAFILE n BLOCK m[, ...] [DATAFILE ...] [FROM BACKUPSET|DATAFILECOPY|TAG 't'] is built with the lines measured on RMAN 23.26.4 on a really zeroed block (probes `probe-rman-blockrecover-forms-measured-on-rman-23`, `probe-rman-blockrecover-restore-lines-measured-on-rman-23`): a block that is not corrupt prints only the two media recovery lines, a corrupt one restores from the backup set (or the datafile copy) then recovers, an unknown tag or a missing copy stops with RMAN-06026 + RMAN-06023. `blockrecover ... restore until time|scn|sequence` is built (probe `probe-rman-blockrecover-restore-until-measured-on-rman-23`; a sequence with no known archived log applies no bound, and `until scn` is only compared with the RESETLOGS SCN, not with the backup bound of a set it cannot rank). `blockrecover tablespace ... block` is a syntax error in both, and the simulator repairs a FILE (its storage has no addressable blocks), reads only the first piece of a multi-piece set (3 of 4 pieces on the container) and does not know which block is corrupt, only that the file has a row in V$DATABASE_BLOCK_CORRUPTION.

- [rman-newname-switch] SET NEWNAME (datafile, tablespace and database scopes, %b and %f), the restore to the new name (written there, catalogued as a tag-less datafile copy), `switch datafile n|all` inside a RUN block (rename, copy consumed, old file catalogued as a copy, `datafile n switched to datafile copy` + `input datafile copy RECID= STAMP= file name=`) and the outside-a-block syntax errors are measured on a throwaway container and built (probe `probe-rman-set-newname-restore-and-switch-measured-on-rman-23`). A restore whose source is an existing datafile copy (newest checkpoint wins, a copy winning a tie, a file covered only by copies restored from the copy, DELETE BACKUP leaving the copies) is built (probe `probe-rman-restore-from-datafile-copy-measured-on-rman-23`; a mixed restore is measured: the copy first, then the sets in the order they were taken, probe `probe-rman-restore-datafile-list-measured-on-rman-23`; not measured: the order of the skip lines for RESTORE DATABASE). Not built: `set newname ... to new` / `%U` formats; `restore database file_name_convert` with an even list is accepted and, measured on the same container, NOT applied to a restore from a backup (the real destination stayed the current name), so nothing to evaluate there; the recover and ONLINE steps of the full sequence depend on archived logs the lab does not hold.

- [rman-recover-lines] The lines of a successful RECOVER after a RESTORE are measured on a throwaway container (RMAN 23.26.4, probe `probe-rman-recover-lines-measured-on-rman-23`): `starting media recovery`, `archived log for thread 1 with sequence N is already on disk as file P` per log, `recovery status time_needed <time of the restored backup>`, `archived log file name=<first log> thread= sequence=`, `media recovery complete`; they are built (no `recovering tablespace` line any more). Not derived: why the real tool names the FIRST log on the last-but-one line (two transcripts, three logs each) and the real elapsed time (`00:00:00`, the simulator's is a figure from the bytes read). `recover database` on a mounted database with logs to restore from backup, `recover ... until` and RMAN-06054 in the lab (the sim lab requires a log switch after the backup, the container needs none) have no transcript yet.

- [rman-restore-preview] Measured on RMAN 23.26.4 (container ora; `restore ... preview` and `validate` are read-only) and not built: `recover database preview summary` (two more lines than the plain preview on the container; the plain form is built, its archived-log table and `no backup` lines are not exercised because the simulator's checkpoint is never older than the last log), `restore archivelog all preview` with archived logs missing from disk, and for `restore controlfile preview` the archived-log selection (the logs listed on the container are those after the control file checkpoint; the simulator uses the same rule, unmeasured when none qualifies). The channel lines of a first command in a session differ: the real tool prints `allocated channel` at the top and `using channel ORA_DISK_1` after the backup sets, a later command prints `using channel` at the top only; the simulator prints it at the top of both. `up to` without an archived log, and with `until scn`, is unmeasured.

- [rman-configure-accepted-unmeasured] The accepted CONFIGURE forms are built (probe `probe-rman-configure-accepted-forms-measured-on-rman-23`). Unmeasured: the position of the EXCLUDE and AUXNAME lines in SHOW ALL relative to DB_UNIQUE_NAME, and SHOW ALL with default device type SBT (whether the DISK lines stay next to the SBT_TAPE ones as they do for an unknown device name).

- [oracle-identity-sequence-name] Measured on 19c (battery b65): the DATA_DEFAULT of an identity column is `"SYS"."ISEQ$$_<object id>".nextval` with the numeric object id of the system-generated sequence; the simulator names it `ISEQ$$_<TABLE>_<COLUMN>` so the text differs. Not closed: the sequence's object id is not allocated from the dictionary object counter.

- [oracle-timestamp-zones] Measured on 19c (battery b66) and not closed: `to_timestamp_tz(..., 'YYYY-MM-DD HH24:MI:SS TZH:TZM')` is unknown to the simulator (ORA-00904), `<timestamp> AT TIME ZONE 'Asia/Tokyo'` is ORA-00923, and FROM_TZ with a region renders the offset where the real box keeps and prints the region name (`... PM ASIA/TOKYO`). Timestamp-with-time-zone values are plain text carrying an offset, so a region cannot be kept. Also open: `sys_context('USERENV','NOSUCH')` is ORA-02003 on the real box (the simulator answers NULL; turning it into an error needs the full list of USERENV parameters first), and ROWID text encodes the object id and block of the real file layout (`AAAR+WAAB...`).

- [oracle-materialized-views] Measured on 19c (battery b71): creating a materialized view over a table whose primary key is in the select list creates an index named SYS_Cnnnnnn on the container (listed by USER_OBJECTS, the simulator creates none); `dbms_mview.refresh('NOPE')` for an unknown name answers `ORA-20000: ORA-01031: insufficient privileges` plus an eight-line ORA-06512 stack through SYS.DBMS_SNAPSHOT_KKXRCA, where the simulator answers ORA-12003. Not closed: the stack lines come from internal package line numbers that no source gives.
- [rman-syntax-battery] Measured on RMAN 23.26.4 with batteries of incomplete clauses and `<statement> foo bar baz;` tails (probes `probe-rman-backup-syntax-errors-measured-on-rman-23`, `probe-rman-rarely-typed-syntax-errors-measured-on-rman-23`, `probe-rman-first-stray-word-and-echo-measured-on-rman-23`) and not built: `release channel foo bar baz` at top level (the real tool refuses `foo` itself with `expecting one of: ";"`, column 17, while inside a RUN block the name is valid) and `validate database foo, bar` (valid with a comma list, `unknown command` here) differ; `restore|recover|validate database foo bar baz` is done (probe `probe-rman-database-name-stray-word-measured-on-rman-23`; `switch database`, `sql` and `configure device type` already matched); the `set decryption identified by x` echo: after it the real tool echoes a bare `RMAN> ` for every following statement; the extra echoed token of a rejected statement is measured only for the prefixes listed in `core/batchEcho.ts` (restore|recover|validate|switch|backup database, print|replace script, configure device type, crosscheck backupset|backuppiece|copy, delete backuppiece|controlfilecopy). `list failure` is refused by 23.26 (Data Recovery Advisor is desupported there) and kept for the 19c personality.
- [rman-command-line] Measured on RMAN 23.26.4 and not built (probe `probe-rman-command-line-and-no-target-measured-on-rman-23` covers the usage table, RMAN-00552/00556/00701, checksyntax, nocatalog and the no-target stack): `msgno` is built, piped input, command files and the interactive sub-shell (probe `probe-rman-msgno-measured-on-rman-23`: a catalogue of the 141 message numbers of a 51-statement capture on 23.26.4, rows of a table take the number of their section; a message the capture did not show stays without prefix), `trace=<file>` writes the debug trace, `rman target / debug` prints a 400-line DBGMISC/DBGSQL trace, a run with `log=<file>` prints `RMAN> 2> ` on the terminal, and after a CONNECT TARGET statement the real tool prints `using target database control file instead of recovery catalog` at once (22 probes feed their transcripts through a CONNECT line that real RMAN never sees, so the simulator keeps printing the notice at the first repository command). The usage and the errors are checked by the batch/piped path and by the interactive terminal (`RmanShell` ends at launch with the usage, e2e `rman-measured-forms`).

- [rman-run-block-syntax] Measured on RMAN 23.26.4 and not built (probe `probe-rman-run-block-syntax-errors-measured-on-rman-23` covers the rest): the incomplete-statement lists of a block differ from the top-level ones for `allocate channel` and `switch datafile` only as far as measured; the others reuse the top-level table.

- [oracle-lateral] Measured on 19.9 (batteries b83-b85), not reproduced: `OUTER APPLY` and `LEFT JOIN LATERAL ... ON 1 = 1` over `(select id x from dual where id > 1)` answer NO row at all (not even the left rows), and the null-extended column of an OUTER APPLY whose inline view is empty prints with a width-1 header (`ID X` / `-`). Both look like server defects on that shape; a normal OUTER APPLY over a table is reproduced. `select * from t cross apply nope` is ORA-00904 "NOPE" on 19.9 and ORA-00900 here. Also measured, not built: the MODEL clause (ORA-03049 here), XMLELEMENT, `UNPIVOT` over columns of mixed datatypes (ORA-01790 on 19.9, the simulator unpivots them).

## [oracle-constraint-named-unique-or-check] A constraint named UNIQUE or CHECK

Measured on 19.3 (ig, ib): `create table zd (a number, constraint unique (a))` is ORA-00907 and `alter table zc add constraint unique (a)` ORA-01735, each at the opening parenthesis or just after it; the same with `check (a > 1)` is ORA-02438 at the last parenthesis. The simulator answers ORA-00904. The two codes of the first form depend on how the 19c grammar backs out of the clause, which two samples do not reveal.

## [oracle-scheduler] DBMS_SCHEDULER corners measured on 19.9 and not reproduced

Measured in batteries b89-b92: `run_job` with `use_current_session => FALSE` starts the job in a slave and its run-details row may appear after the next query, where the simulator is synchronous; the `BYMONTH`, `BYMONTHDAY`, `BYMINUTE`, `BYSECOND` and `INTERVAL` value errors of `repeat_interval` were not measured, so they still fail only at the first run (ORA-27419).

## [oracle-audit-views] Audit view rendering measured on 19.9 and not reproduced

`select sel, ins, upd, del from user_obj_audit_opts` is rendered by SQL*Plus on 19.9 with columns 9 characters wide (`SEL       INS`) although `desc` reports VARCHAR2(3); the simulator renders 3. The cause was not found (the dictionary view probably declares a wider expression type than `desc` shows). Measured in battery b94.

## [oracle-maintained-objects] Oracle-maintained accounts and public grants measured on 19.9 and not reproduced

Battery b101: Oracle 19.9 lists 33 Oracle-maintained accounts in DBA_USERS (ANONYMOUS, APPQOSSYS, AUDSYS, CTXSYS, DBSFWUSER, DIP, DVF, DVSYS, GGSYS, GSM*, LBACSYS, MDDATA, MDSYS, OJVMSYS, OLAPSYS, ORACLE_OCM, ORDDATA, ORDPLUGINS, ORDSYS, OUTLN, REMOTE_SCHEDULER_AGENT, SI_INFORMTN_SCHEMA, SYS$UMF, SYSBACKUP, SYSDG, SYSKM, SYSRAC, WMSYS, XDB…) with their statuses (LOCKED, EXPIRED & LOCKED); the simulator lists SYS, SYSTEM, DBSNMP, PUBLIC-less demo accounts only. DBA_TAB_PRIVS holds 43379 rows for PUBLIC alone on 19.9 and none in the simulator. The 19c dictionary has no DELETE_CATALOG_ROLE in this image although the documentation lists it; the simulator keeps it.

## [oracle-trigger-on-sys] CREATE TRIGGER on a SYS-owned table is accepted; 19c refuses it

Measured on 19c 19.9 (battery b112): `create or replace trigger t before insert on sys_owned_table ...` answers `ORA-04089: cannot create triggers on objects owned by SYS` with the caret under the trigger name; the simulator creates it. Both creation paths (`OracleExecutor.executeCreateTrigger` and `OracleDatabase`'s regex path) end in `defineTrigger`, so one check there closes it, plus the catalogue entry and an `ErrorPosition` case for 04089. Not closed because about 38 existing tests across eight files (oracle-declencheurs-dml, oracle-trigger-dictionary, oracle-phase4, oracle-object-management, oracle-container-clause-and-trigger-errors, oracle-dependencies, oracle-plsql-calls, oracle-plsql-compile-errors) build their labs on SYS-owned tables and would first have to move to a user schema.

## [sqlplus-undeclared-returning-bind] SP2-0552 of a RETURNING list names the first bind

Measured on 19c 19.9 (battery b113): SP2-0552 names the last undeclared bind of `returning ... into :a, :b` (B) where the simulator names the first (A).

## [sqlplus-show-and-column-listing] SQL*Plus gaps measured on 19c (battery b114) and Free 23.26

`COLUMN` with no argument lists the column formats; the SHOW PARAMETER and SHOW SPPARAMETER built-ins (`name_col_plus_show_param` a36, `value_col_plus_show_param` a30, `NAME_COL_PLUS_SHOW_SPPARAM` a29, `VALUE_COL_PLUS_SHOW_SPPARAM` a28, `SID_COL_PLUS_SHOW_SPPARAM` a8) are seeded and drive the layout. Still open:
- `columnListing` writes a literal tab (`COLUMN\t name`, `FORMAT\t a36`) whatever SET TAB says; 23.26 writes `COLUMN   name` under SET TAB OFF and the tab only under SET TAB ON. Many tests pin the tab under the simulator's TAB OFF default, so the listing has to move together with the default below;
- `SHOW TAB` reads `tab ON` by default on 19c, `tab OFF` here, and switching the default would put tabs in every report the tests read.

## [oracle-spfile-file-store] The spfile on disk is rewritten from the changed parameters only

Measured (simulator, Dec 2026): `initOracleFilesystem` writes a 24-line `spfileORCL.ora`; after `ALTER SYSTEM SET open_cursors=400 SCOPE=SPFILE` the file holds one line, `*.open_cursors=400`. `OracleFilesystemSync` subscribes to `oracle.instance.parameter-changed` and renders a per-device map that starts empty, so every parameter the seed wrote is lost. Three writers render the same file with two quoting rules: the static seed text in `database.ts` (`initOracleFilesystem`), `OracleFilesystemSync.writeSpfile` (`/[a-zA-Z]/`) and `renderParameterFile` (`/[^0-9.+-]/`, sorted, used by CREATE SPFILE/PFILE). The instance's `_spfileParams` is the model the file should render, but it carries entries that are not parameters (`oracle_home`, `oracle_sid`, `oracle_base`, `archive_log_mode`) and every NLS setting as an empty string, which CREATE PFILE FROM MEMORY also writes (real Free writes 132 lines, defaults commented `# … default value`, and no `spfile=`, `*_dump_dest` or `dg_broker_config_file*` line; the last three are now excluded). Not closed in the SHOW PARAMETER change because the RESTORE SPFILE chapters of the RMAN tutorial are where it bites, and they will close it. `syncAlertLogToDevice` in `database.ts` is the same kind of legacy twin of the adapter (whole-file rewrite against the adapter's append), still used by three test files.

## [oracle-home-tnslsnr] the listener program is announced but absent

`lsnrctl start` prints `Starting /u01/app/oracle/product/19c/dbhome_1/bin/tnslsnr: please wait...` and the process table shows `tnslsnr`, but `$ORACLE_HOME/bin/tnslsnr` is not on disk (measured on Free 23.26: `751 oracle:oinstall`). Not added with the other programs of `ORACLE_HOME_PROGRAMS`: a stub there is dispatched to a built-in of the same name, and there is no `tnslsnr` command to run when a user types its path.

## [oracle-oradebug] oradebug beyond setmypid / tracefile_name

`oradebug setmypid` attaches the session's own server process and `tracefile_name` names its trace file (`ORA-00074` before, as on 23.26). `SETOSPID` and `SETORAPID` answer a fixed `Oracle pid: 1, Unix process pid: 1000, image: oracle@localhost` whatever pid is given and attach nothing, and `DUMP`, `EVENT`, `SHORT_STACK`, `SUSPEND`/`RESUME` answer `Statement processed.` without writing anything to the trace file, which itself is never created on disk.

## [oracle-json-xml-functions] JSON aggregates, JSON_EXISTS placement and the SQL/XML functions (battery b118)

Measured on 19c 19.9: `JSON_ARRAYAGG(n ORDER BY n)` and `JSON_OBJECTAGG(k VALUE v)` are aggregates (the simulator answers ORA-00907), `JSON_EXISTS` in a select list is `ORA-40458: JSON_EXISTS used outside predicate` (the simulator answers TRUE), and XMLELEMENT/XMLATTRIBUTES/XMLAGG/XMLQUERY/XMLSERIALIZE/XMLROOT/XMLTABLE/EXTRACTVALUE and the XMLTYPE constructor are all unparsed (ORA-00907 or ORA-00904). The JSON clause family (ON NULL, WITH WRAPPER, DEFAULT/ERROR ON EMPTY, IS JSON, JSON_MERGEPATCH) was closed in the same battery.

## [oracle-flashback-model] Flashback query, MODEL clause, display width of analytic results

Measured on 19.9, not closed:
- `SELECT … AS OF TIMESTAMP` on a table created seconds ago answers its rows; the real server refuses with ORA-01466 until the table definition is older than the undo window allows.
- The `MODEL` clause (`DIMENSION BY … MEASURES … RULES`) is ORA-03049 here.
- A numeric column built from `DECODE(…, NULL, …)` or an analytic function over it wraps onto its own line on the real SQL*Plus (wider derived column) where the simulator pads it on one line; the values are identical.

## [oracle-index-stats-model] INDEX_STATS beyond a single sequentially filled index

`ANALYZE INDEX … VALIDATE STRUCTURE` fills `INDEX_STATS` from a model calibrated on three real 19.9 captures (100 sequential rows; 5000 rows on a VARCHAR2 key; 5000 rows on a (NUMBER, DATE) key): entry length = key bytes + 11, 7996 bytes per leaf block, 8028 per branch block, `BTREE_SPACE`, `PCT_USED` and `BLKS_GETS_PER_ACCESS` follow from those. Measured differences left:
- an index filled in non-ascending key order splits its leaf blocks (real: 16 leaf blocks for 80000 bytes, model: 11), so `LF_BLKS`, `BR_ROWS`, `BTREE_SPACE`, `PCT_USED` and `BLOCKS` differ for it;
- `storedValueLength` counts the Oracle NUMBER mantissa as ceil(digits/2) without aligning pairs on the decimal point (120 is 1|20, two bytes, not one), 81 bytes in 114851 on the 5000-row capture;
- `BR_ROWS_LEN` is 13 bytes per branch row, real values are 17.8 and 10.9 (prefix truncation);
- `ROWS_PER_KEY` and `BLKS_GETS_PER_ACCESS` are IEEE doubles, the real server prints 40 digits.

## [sqlplus-accept-in-script] ACCEPT reads the next input line

Measured on 19.9: in a script piped to SQL*Plus, `ACCEPT y PROMPT 'x'` reads its value from the input stream, i.e. the NEXT line of the script, which is therefore not executed as a command (the rest of the script after it ran with the shifted input in the real capture). The simulator's ACCEPT does not consume a following script line. Not closed because the script runner would need an input-line source shared with the prompt.

## [oracle-table-blocks-model] Table block counts of DBMS_STATS / ANALYZE and the rowid block number

Measured on 19.9 (8 KB blocks, ASSM, PCTFREE 10, one NUMBER and one VARCHAR2(w) column filled by one INSERT … SELECT):
- rows per block is floor(7273 / (AVG_ROW_LEN + 5)): 100000 rows of AVG_ROW_LEN 56 fill 839 blocks (119 rows each), 10000 rows of 15 fill 28, 10000 rows of 205 fill 295. `BlockModel.tableDataBlocks` uses 7372 and the simulator's ROWID encoder (`RowId.encodeRowid`) puts 100 rows in every block starting at block 128, so `DBMS_ROWID.ROWID_BLOCK_NUMBER` counts 10 distinct blocks for 1000 rows of 58 bytes where the real server has 9;
- `USER_TABLES.BLOCKS` is the data blocks plus 0 to 3 ASSM bitmap blocks that no capture lets us predict (1000 rows of 55: 9 used, 12 reported; 10000 rows of 205: 295 and 295), the simulator reports the data blocks alone; `EMPTY_BLOCKS` and `AVG_SPACE` after ANALYZE (3 and 3088 for the 1000 rows of 58) are not modelled either (the simulator answers 6 and 1449);
- `USER_SEGMENTS.BLOCKS` follows the extent ladder (8, 16, 32, 48, 384, 896 blocks measured) which `allocateExtents` already reproduces.

## [oracle-hash-functions] ORA_HASH, DBMS_UTILITY.GET_HASH_VALUE, DBMS_CRYPTO.HASH in SQL, UTL_I18N.RAW_TO_CHAR

Measured on 19c 19.9 (b132): `ora_hash('abc')` = 1194017796, `ora_hash('abc',10,5)` = 8, `dbms_utility.get_hash_value('abc',1,1000)` = 797 are ORA-00904 here; the algorithms are undocumented, so none is guessed (rule 8). `dbms_crypto.hash(raw,2)` answers in SQL on the real server while the simulator only serves it from PL/SQL through the package registry; `utl_i18n.raw_to_char` is missing. Not closed: the SQL evaluator does not consult `builtinPackageRegistry`.

## [oracle-rename-objects] ORA-08004 caret

Measured on 19c 19.9 (b135/b137): the caret of ORA-08004 in a plain SELECT moves with the cursor's history on the real server (column 1, the expression, or the table), so it is not modelled. ORA-02003 (invalid USERENV parameter) behaves the same: the caret was under the FROM table in one run and at column 1 in the next.

## [oracle-profile-rollover-release] PASSWORD_ROLLOVER_TIME is listed by DBA_PROFILES

Measured on 19c 19.9 (b138): `DBA_PROFILES` has no `PASSWORD_ROLLOVER_TIME` row (the limit came with release update 19.12) and the simulator lists it, with the rollover itself implemented (`PasswordManager`, `SecurityEngine`). Everything else of the user, profile, role, quota and grant battery matched. Not closed: hiding the row would leave an enforced limit invisible, removing the feature is a decision for the release the simulator announces.

## [oracle-modify-partition-attributes] ALTER TABLE MODIFY PARTITION clauses are validated, not applied
Measured against 19.9 (b151): `MODIFY PARTITION px …` now refuses a missing partition (ORA-02149) but the attributes after the name (READ ONLY, INDEXING, COMPRESS, DEFAULT ATTRIBUTES, ADD/DROP VALUES, REBUILD UNUSABLE LOCAL INDEXES) are consumed without effect. `MODIFY SUBPARTITION` and `MODIFY LOB` are still swallowed whole. Not closed: needs a per-partition read-only flag read by DML and the partition views.

## [oracle-quoted-identifiers] A quoted identifier loses its case

Measured on 19c 19.9 (b167/b168): `create table "mixedT"`, `create view "mixedV"` and `create sequence "mixed"` are stored and listed in upper case (`MIXEDT`, `MIXEDV`, `MIXED`) where the real dictionary keeps `mixedT`, `mixedV`, `mixed`, and `select "mixed".nextval` must match the case exactly. The lexer folds every identifier and every storage key is upper-cased, so the fix crosses the lexer, the parser, the storage keys and every view; not closed because it touches all of them.

## [oracle-dictionary-view-dml] DML on a data dictionary view

Measured on 19c 19.9 (b172): `delete from dba_users` is ORA-01752, `update dba_users` and `insert into dba_users` ORA-01779 (the view joins several tables), `delete from dba_tables` and `update user_tables` ORA-02030 (built on fixed tables), `delete from dba_objects` ORA-01732. The simulator answers ORA-00942 for all of them: each dictionary view's answer follows its real definition, which the simulator does not carry. Only the V$, GV$ and X$ fixed views are closed (ORA-02030).

## [oracle-error-logging-direct-path] LOG ERRORS on a direct-path insert

Measured on 19c 19.9 (b177/b178): with `/*+ APPEND */`, the unique-constraint errors are raised instead of being logged. The simulator has no direct-path insert, so the hint changes nothing there.

## [oracle-function-calls-per-fetch] How often SQL calls a stored function

Measured on 19.3 (scripts of `fixtures/oracle-19-3-output-of-triggers-and-functions`): a DETERMINISTIC function called on a column forgets its answers at each fetch (first row alone, then by ARRAYSIZE), so `select f(a)` over `1,0,1,0,1` calls it for 1, 0, 1 where the simulator calls it for 1, 0; `CREATE INDEX` on a function calls it once per row, the simulator never does; and a predicate without column (`WHERE f(5) = 5`) is evaluated once, not once per row. A query is evaluated whole here (`selectFromTableSteps`); the first point needs the client's ARRAYSIZE on the server side.

## [oracle-dependencies-after-drop-table] DBA_DEPENDENCIES after DROP TABLE

Measured on Oracle 19c (b191): after `DROP TABLE t` (recycle bin on), a view and a synonym over `t` stay listed in DBA_DEPENDENCIES with REFERENCED_NAME the recycled `BIN$...==$0` name. The simulator keeps the synonym row with the original name and loses the view row. Not closed: the recycle-bin object is not named in the dependency graph.

## [oracle-rownum-with-index-ordered-scan] ROWNUM next to an ORDER BY that an index satisfies

Measured on Oracle 19c (b200): `select * from (select id, rownum rn from t order by id desc) where rownum <= 3` on a table with a primary key on `id` answers rn 1, 2, 3 (the optimizer reads the index in descending order and ROWNUM is assigned in that order, no sort); the simulator assigns ROWNUM in heap order before the sort (rn 9, 8, 7). The same query on a table with no usable index is the heap-order answer on both. Not closed: the simulator has no access-path choice that decides the order rows are produced in.

## [oracle-stored-function-error-in-sql] Two leftovers next to the stored-code error frames

The ORA-06512 frames of stored procedures and functions, in a block and in a SQL statement, are closed. Still open: `create or replace package body` with an undefined identifier prints no `Errors for PACKAGE BODY` on `show errors`, and two parsers read the trigger `FOLLOWS` clause (`OracleParser` and the regex in `OracleDatabase.createTrigger`); the second should be closed into the first.

## [oracle-hierarchical-quirks] Three hierarchical-query answers of 19c not reproduced

Measured on Oracle 19c 19.9 (ora19, battery b209):
- `select lpad(' ', 2*(level-1)) || nm nm … connect by … order siblings by nm` answers ORA-00976: `nm` in ORDER SIBLINGS BY is
  the select alias of an expression containing LEVEL. The simulator answers the tree.
- `select * from dual, lateral (select 1 z from dual)` answers ORA-00918 (column ambiguously defined); the simulator answers a row.
- `with t(n) as (select 1 from dual) search depth first by n set o select * from t` (SEARCH on a non-recursive element) answers
  a result whose column is named `1` and has no `O`; the simulator names it `N`.
Not closed: each needs the exact rule of the 19c name-resolution pass, which the three samples do not reveal.

### [oracle-number-display-and-raw-function-results]
Measured on 19c: `to_char(123456789012345678)` loses digits (JS double, 19c keeps 38); a NUMBER near 1E-130 prints `1.0000E-130` where 19c prints `1.000E-130`; `to_char(utl_raw.cast_to_raw('a'))` returns `61` where 19c answers ORA-00932 (the type of a function result is not RAW in `typeOfExpression`); `validate_conversion('abc' as varchar2)` without a size should be ORA-00906. Not closed: they need a decimal NUMBER representation and function return types.

### [oracle-format-error-backtrace]
Measured on 19c: inside an exception handler DBMS_UTILITY.FORMAT_ERROR_BACKTRACE returns "ORA-06512: at line N" lines (and "at "OWNER.UNIT", line N" for stored units); the simulator returns an empty string. FORMAT_ERROR_STACK is now real (the error text and a newline) but is still declared three times: PlsqlInterpreter, ScalarFunctionEvaluator and packageFunctions return '' for the SQL-side callers. Not closed: needs the PL/SQL call stack with line numbers.

### [oracle-sqlplus-autotrace-wire]
Measured on Oracle Free 23.26 with SET AUTOTRACE STATISTICS: the three SQL*Net counters (`bytes sent via SQL*Net to client`, `bytes received via SQL*Net from client`, `SQL*Net roundtrips to/from client`) move with every client call, as in the simulator, but their values differ: the real client fetches by ARRAYSIZE (2 roundtrips for a one-row query, the last fetch answering ORA-01403), piggybacks an autocommit on the statement call, and its byte counts are TTC packet sizes; the simulator counts one roundtrip per Oracle Net call (a separate COMMIT call under SET AUTOCOMMIT ON) and measures its own request/response encoding with the NS data framing (`oracleNetTraffic`). Not closed: the Oracle Net calls of the simulator are not TTC, so its sizes cannot be Oracle's.

### [oracle-unused-columns-and-boolean-column]
A BOOLEAN table column is ORA-00902 invalid datatype in 19c (a 23ai feature); the simulator still accepts it (kept in NATIVE_COLUMN_TYPES so that existing labs keep working). Not closed.

## [oracle-timestamp-regions-and-at-time-zone]

Measured on 19c: a timestamp keeps a region name (`timestamp '2024-05-17 13:45:56 Europe/Paris'` displays `EUROPE/PARIS`, `from_tz(ts, 'Europe/Paris')` too) and `ts AT TIME ZONE 'UTC'` / `'+05:00'` converts the instant. The simulator stores a zoned timestamp as wall text plus numeric offset, so the region is lost, the literal with a region is refused (ORA-00900) and `AT TIME ZONE` is not parsed (ORA-00923). `ts || ''` renders the stored text instead of NLS_TIMESTAMP_FORMAT. Not closed: needs a region designator in the stored text and a parser production for AT TIME ZONE.

## [oracle-full-join-row-order]

Measured on 19c: `natural full join` / ANSI FULL OUTER JOIN emits the right-only rows before the left-only ones (1 x, 3 y, 2); the simulator emits left-only first. The real order is the plan's (hash join full outer), so only the order differs.

## [oracle-type-body-source]

Measured on 19c: `create type body` adds a `TYPE BODY` row set to USER_SOURCE and a dependency row in USER_DEPENDENCIES. The simulator records the source of the type specification only (TypeRegistry.setSource), not the body. Not closed: the body is executed from its own store and has no dictionary row.

## [oracle-user-commits-statistic] V$SYSSTAT 'user commits' after DDL and the missing DBMS packages measured on 19.9

Measured on 19.9 (q115, q116): `user commits` of V$MYSTAT rises by one after CREATE TABLE, CREATE INDEX, ALTER TABLE ADD, COMMENT, GRANT, CREATE VIEW, TRUNCATE, DROP TABLE (the first), CREATE TABLE and CREATE USER/DROP USER, and not after CREATE SEQUENCE, CREATE SYNONYM, DROP INDEX, ALTER TABLE DROP COLUMN, DROP VIEW/SYNONYM/SEQUENCE, ANALYZE, DROP TABLE PURGE of a freshly created table; no rule that explains the pattern was found, so the simulator counts only explicit COMMITs. Also not reproduced (q117): `ORA_HASH`, `DBMS_UTILITY.GET_HASH_VALUE` (algorithms not published), `UTL_RAW.CAST_FROM_NUMBER`/`CAST_TO_NUMBER`, `UTL_INADDR.GET_HOST_NAME`, `DBMS_XPLAN.FORMAT_NUMBER`, the ORA-06512 stack of `DBMS_METADATA.GET_DDL` of a missing object, `DBMS_LOB.ISTEMPORARY`, and the length 0 of an empty temporary LOB (the PL/SQL layer reads '' as NULL).

## [oracle-xml-and-match-recognize] XMLType, XMLELEMENT/XMLAGG/XMLQUERY/XMLTABLE, MATCH_RECOGNIZE and CAST(MULTISET ...) measured on 19.9 and absent

Measured in battery q122 (19.9): `xmlelement`, `xmlagg`, `extractvalue(xmltype(...))`, `xmltype(...).extract(...).getstringval()`, `xmlquery`, `xmltable`, `match_recognize` and `cast(multiset(select ...) as sys.odcinumberlist)` all run on 19c and are refused here (ORA-00907, ORA-00904, ORA-00900). The documents need an XML parser and an XPath subset the project does not carry; MATCH_RECOGNIZE needs a row-pattern engine. Not started.

- [oracle-json-serialize-scalars] JSON_SERIALIZE: a numeric argument is ORA-00932 on 19c (sim returns NULL) and the ERROR ON ERROR caret sits under the clause on 19c (sim: column 1). Measured q138.
- [oracle-dump-expression-types] DUMP(SYSDATE|CURRENT_DATE|DATE literal) is Typ=13 Len=8 and DUMP(SYSTIMESTAMP) Typ=188 Len=20 on 19c; the simulator prints the column forms (Typ=12/96). LNNVL in a select list prints an empty value on 19c, FALSE here. Measured q141.

- [oracle-alter-tablespace-options] ALTER TABLESPACE forms measured on 19c that the simulator refuses with ORA-02142 where the real server answers its own error: DEFAULT STORAGE and MINIMUM EXTENT (ORA-25143 on a locally managed tablespace), FLASHBACK ON (ORA-01126 while open), DATAFILE OFFLINE (ORA-01145 without archivelog), TABLESPACE GROUP (ORA-10915), SHRINK SPACE KEEP (ORA-12916). DEFAULT COMPRESS is accepted by 19c and stored nowhere here. Measured q154.
- [oracle-undo-free-space] DBA_FREE_SPACE of a 5M undo tablespace is 2883584 on 19c (undo segments hold space), 4194304 here. Measured q151.

- [oracle-object-types-runtime] Constructors in a SQL select list now work (`nt(1,2,3)` prints `NT(1, 2, 3)`, ORA-02315, ORA-01722, q275). Still missing: the object value header `OT(1,'X')(A, B)`, object columns (`create table t (o ot)`, header `O(A, B)`), attribute access `t.o.a` and `ot(1,'x').a` (ORA-00923/ORA-00904), `table(t.n)` on a column, UPDATE of an object column, and constructors in PL/SQL. Collection types of a scalar now work in PL/SQL and in TABLE(). Measured q160.
- [oracle-number-precision-in-to-char] to_char(1/3) and PL/SQL concatenation of 1/3 print 16 digits here and 40 on 19c (`.3333333333333333333333333333333333333333`): NUMBER is a double. Measured q157.






- **[oracle-sqlplus-set-continuation]** Measured on 19c (q184): `set underline -` followed by `set colsep '|'` joins the two lines and takes the rest of the line as the VALUE of underline (`string beginning "set colsep..." is too long`), so the colsep is not changed; the simulator splits the joined line into two SET options and applies the colsep. SET with several options on one line is real, but a string-valued option takes the rest of the line.


- **[oracle-alter-session-caret]** Measured on 19c (q190): the caret of ORA-01435 / ORA-01821 raised by ALTER SESSION is indented to the offending token, and ORA-00942 on a multi-table FROM points at the table that is missing; the simulator puts the caret at column 1 or at the first table. Not closed: ErrorPosition has no case for these.

- **[oracle-mview-log-objects]** Measured on 19c (q193): `CREATE MATERIALIZED VIEW LOG ON t1` creates the tables MLOG$_T1 and RUPD$_T1 and the index I_MLOG$_T1 (USER_OBJECTS lists them, and the log is a real table that collects the changed rows); a fast refreshable view also gets SYS_C index(es). The simulator records the log in the catalog only (USER_MVIEW_LOGS answers, USER_OBJECTS and SELECT * FROM MLOG$_T1 do not). Not closed: the log is a counter of pending changes, not rows, so FAST refresh does not read it.

- **[oracle-external-table-leftovers]** What an external table still does not do against 19.3: `ORACLE_HIVE` and `ORACLE_HDFS` answer like a server without Hadoop client, `ORACLE_BIGDATA` reads text and CSV files only: a Parquet, ORC or Avro file cannot be produced here.
- **[oracle-cluster-statistics]** Measured on 19.3 (script mm): after `ANALYZE CLUSTER ... COMPUTE STATISTICS`, `DBA_CLUSTERS.AVG_BLOCKS_PER_KEY` is filled (39 for 20 keys of 100 rows inserted in turn), every table of the cluster shows the blocks of the cluster, and `AVG_ROW_LEN` counts 20 more bytes than for an ordinary table; the simulator leaves the first null and gives each table its own blocks. `VALIDATE STRUCTURE CASCADE` right after a cluster was filled answered `ORA-01499` once on the measured server. Not closed: the figure depends on how the rows of one key chain across blocks, and rows have no block of their own here.
- **[oracle-supplied-view-texts]** Measured on 19.3 (scripts mt, my, na, nf): `DBA_VIEWS.TEXT` of the `V_$` and `GV_$` views is the real one, that of the `DBA_`, `ALL_`, `USER_` and `CDB_` views is a stand-in (`DBA_USERS`: 4085 characters there). Not closed: the real texts read base tables (`SYS.USER$`, `SYS.TS$`...) that are not modelled here. A user who holds only `SELECT ANY DICTIONARY` does not see `DBA_USERS` in `ALL_VIEWS` there, does here. `ALTER VIEW v_$instance COMPILE` answers `View altered.` there and `ORA-00942` here.
- **[oracle-cluster-ctas-predicate]** Measured on 19.3: `CREATE TABLE ... AS SELECT ... FROM clustered_table WHERE key = 1` while the cluster index is missing dies with `ORA-00600 [25027]`; the simulator creates the table, as 19.3 does without the predicate. Not reproduced on purpose: it is a fault of the server.

- **[oracle-dbms-package-surface]** Measured on 19c (q200, q201): DBMS_UTILITY.GET_HASH_VALUE is a mixing function (`('abc',0,2^30)` is 120275972, `('a',0,2^30)` 29220167, the raw value is reduced modulo hash_size and shifted by base, hash_size 0 is ORA-29261, above 2^31-1 ORA-01426) that the simulator lacks; DBMS_ASSERT.SCHEMA_NAME (ORA-44001, case sensitive) and SQL_OBJECT_NAME (ORA-44002 stacked on ORA-44004) need the catalog, which the pure SQL function table cannot reach; UTL_RAW.XRANGE, DBMS_LOB.ISOPEN/ISTEMPORARY and UTL_INADDR (ORA-24247 without an ACL) are missing; a DBMS_LOB.WRITE/TRIM sequence on a temporary CLOB that the simulator accepts is ORA-06502 at DBMS_LOB line 1149 on the real server. Not closed: needs the algorithm of the hash (not derivable from outputs) and a catalog-aware function hook.

- **[oracle-flashback-before-creation]** Measured on 19c (q208): `SELECT ... AS OF TIMESTAMP (SYSTIMESTAMP - INTERVAL '1' MINUTE)` on a table created seconds before is `no rows selected`, not ORA-01466 (the simulator raises it whenever the timestamp precedes the last DDL); the rule that decides ORA-01466 on the real server (undo and SCN to time mapping granularity of about 3 seconds, the DDL SCN against the query SCN) is not measured. Not closed: one sample does not give the rule.

- **[oracle-sequence-scale-session]** Measured on 19c (q216): `CREATE SEQUENCE ... SCALE [EXTEND|NOEXTEND]` and `SESSION`/`GLOBAL` are accepted (SCALE_FLAG/EXTEND_FLAG/SESSION_FLAG Y in USER_SEQUENCES, a scalable NEXTVAL is a 6-digit instance+session prefix followed by the value, 34 digits with EXTEND: 1.0127E+33), the simulator refuses them as an unexpected token (KEEP/NOKEEP is now stored and shown). Not closed: a scalable value exceeds the 15 digits of a JavaScript number, so NEXTVAL needs an arbitrary-precision number first.

- **[oracle-view-comma-join-dml]** Measured on 19c (q219): a view over a comma join (`from t, t t2 where t.id = t2.id`) is a join view: INSERT and UPDATE of its columns are `ORA-01779: cannot modify a column which maps to a non key-preserved table` (caret under the column), where the simulator answers ORA-01732 (its join-view classifier needs explicit JOIN ... ON, so the key-preserved test never sees WHERE equalities). Not closed: keyPreservedAliasesOf reads ON conditions only.

- **[oracle-password-prompts-script-mode]** Measured on 19c (q227): in a script run (`sqlplus @file < /dev/null`), the forced password change after `CONNECT` to an expired account prints `New password: ` and `Retype new password: `; the simulator prints neither. Not closed: the prompt text belongs to the terminal layer and the script path does not pass through it.

- **[oracle-plsql-call-with-member-access]** Measured on 19c (q235): `begin foo(1).x qux; end;` is parsed by Oracle as an assignment target and the error lands on `qux` (column 16); the simulator stops at the `.` (column 13).

- **[oracle-collect-without-cast]** Measured on 19.3 (nv): `COLLECT(x)` that is not wrapped in `CAST` prints a type name generated by the server (`ST00001…=('X')`), `COLLECT(x) OVER ()` is accepted, and `nt(1, 2)(1)` answers ORA-03001. The simulator prints the elements without a name, refuses `OVER` (ORA-00904) and answers ORA-00923. Not closed: the generated name comes from an algorithm that no Oracle page describes.
- **[oracle-plsql-char-padding]** Measured on 19c (nq): a PL/SQL value of type `CHAR(n)` (a variable, a collection element, an attribute) is padded with blanks to n; the simulator keeps it as written. Not closed: the padding must go with the blank-padded comparison of CHAR in PL/SQL, which the interpreter does not have, or every comparison of a CHAR variable with a literal would change.

- **[oracle-lob-strictness]** Measured on 19c (q237, q241): `rawtohex(blob_column)` is ORA-00932 (expected - got BLOB; the simulator converts), `dbms_lob.getlength(null)` is ORA-06553 PLS-307 (too many declarations match; the simulator answers NULL), and `dbms_lob.read` into a buffer shorter than the amount is ORA-06502 "character string buffer too small" followed by `ORA-06512: at "SYS.DBMS_LOB", line 1081`; the simulator reports the first line only. Also `dbms_lob.trim(c, 0)` leaves an empty CLOB that is not NULL in 19c (`nvl(c,'<null>')` prints an empty string); the simulator stores '' as NULL. Not closed: LOB values are plain strings with no locator identity or type.

- **[oracle-grant-common-inherited]** Measured on 19c (q243): in DBA_ROLE_PRIVS, DBA_SYS_PRIVS and DBA_TAB_PRIVS the grants made at installation carry COMMON = YES and INHERITED = YES (125 of 157 role grants, 838 of 933 system privileges, 6734 object privileges), the ones made afterwards NO/NO; the simulator prints NO/NO everywhere. Not closed: the grant records of BaseCatalog (engine level, vendor-agnostic) carry no origin, and a handful of installation grants (MDSYS, OLAP_*) are NO on the real image, so the flag cannot be derived from the grantee.
- **[oracle-boolean-misuse-stored-units]** Measured on 19c (q249): the BOOLEAN misuse checks (`BooleanMisuse.ts`: PLS-00306 for PUT_LINE/`||`/TO_CHAR, PLS-00382 for a boolean assigned to a NUMBER/VARCHAR2) run for anonymous blocks only; a stored procedure, function or trigger with the same source still compiles VALID. The check is a flat name-to-type map, so shadowed variables of another type are not distinguished.
- **[oracle-hash-and-xplan-functions]** Measured on 19c (q251): `ORA_HASH('abc')` = 1194017796, `DBMS_UTILITY.GET_HASH_VALUE('abc',1,1000)` = 797, `DBMS_XPLAN.FORMAT_TIME_S(5)` = `00:00:05`, `FORMAT_NUMBER(1234567)` = `1234K`, `FORMAT_SIZE(2048)` = `2048` are ORA-00904 in the simulator. The hash algorithms are not documented, so they are not reproduced from memory. `dba_indexes` also omits the `SYS_IL…$$` LOB index of a CLOB column (q246).
- **[oracle-obj-audit-opts-display-width]** Measured on 19c (q256, q257): `select sel, ins from dba_obj_audit_opts` renders those columns 9 wide in SQL*Plus although `desc` reports VARCHAR2(3); the simulator renders 3. The cause (the dictionary view's expression type) is not identified, so the width is not changed.
- **[oracle-snapshots-cr-operations]** Measured on 19c (q259, q260): `DBA_SNAPSHOTS.CR_OPERATIONS` of a FAST/FORCE view turns VALID once a complete refresh has run (`dbms_mview.refresh(..,'C')`); the simulator keeps REGENERATE. `NEVER REFRESH` and `START WITH/NEXT` (TYPE NEVER, REFRESH_MODE PERIODIC, NEXT, REFRESH_GROUP) are not modelled by the materialized-view catalog.
- **[oracle-scheduler-cross-schema-errors]** Measured on 19c (q266): when SYS acts on a job owned by another schema, `set_attribute('u.j','repeat_interval','garbage')` is ORA-27465 (`invalid value garbage for attribute REPEAT_INTERVAL`, trace lines 3310/3099), a duplicate `create_job` is ORA-27477 with no DBMS_ISCHED trace, and `run_job(.., use_current_session=>true)` of a raising job appends `ORA-06512: at line 1` then DBMS_ISCHED 242 / DBMS_SCHEDULER 566. The owner's own session gets ORA-27412 and the trace (as the simulator does everywhere). The simulator has no notion of the acting user differing from the job owner here.
- **[oracle-sqlplus-pause]** Measured on 19c (q274): `SET PAUSE ON` is stored and rendered but does not stop output at page ends (no terminal to answer the prompt in a script).
- **[oracle-sql-call-conversion-error-origin]** Measured on 19c (q278): `select f('a') from dual` with a NUMBER parameter is ORA-01722 (conversion in the SQL layer, caret on the argument). The simulator maps every ORA-06502 character-to-number error escaping a stored function to ORA-01722, so a conversion failing INSIDE the function body (real: ORA-06502 plus ORA-06512 trace) is also reported as ORA-01722. The conversion of arguments should be done before the call, on the parameter types.
- **[oracle-lob-locator-write-through]** Measured on 19c (q286): `select c into l from t for update` then `dbms_lob.append/writeappend/trim(l, …)` modifies the table row on a real database; the simulator's PL/SQL CLOB variable is a plain string, so the row is unchanged. Also: `dbms_lob.read(l, 2, 2, x)` with a literal for the IN OUT amount is PLS-00363 on 19c; `to_clob('x')||'y'` is a CLOB-wide column (80); `rpad('x',5000,'x')` in SQL is truncated to 4000.
- **[oracle-analytic-misc]** Measured on 19c (q293): `agg KEEP (...) OVER (PARTITION BY ... ORDER BY ...)` is not applied when the window has an ORDER BY.
- **[oracle-ora-hash]** Measured on 19.3 (kl): `ORA_HASH('abc')` = 1194017796, `ORA_HASH('a')` = 29220167, `ORA_HASH('b')` = 2672171179, `ORA_HASH(x, m)` is that value modulo m+1, and `DBMS_UTILITY.GET_HASH_VALUE(x, base, size)` is `base` + that value modulo `size` (the empty string: 808551768 modulo 2^30). Neither function exists here. Blocked by the hash itself, which Oracle does not publish: Bob Jenkins's lookup2 and lookup3 were tried with the usual seeds, byte orders, terminators and length places, and none gives these values.
- **[oracle-to-number-error-caret]** Measured on 19c (q295): `select to_number('12.5','99'), to_number('1e3'), to_number('1e3','9.9EEEE') from dual` is ORA-01722 with the caret on the START of the failing `to_number(` call; the simulator's ErrorPosition case 01722 guesses the first non-numeric literal (here the format of the third call).
- **[oracle-number-precision-40-digits]** Measured on 19c (q306): NUMBER arithmetic keeps 38-40 significant digits (`to_char(1/3)` is `.333333333333333333333333333333333333333`, `to_char(123456789.123456789)` is exact); the simulator computes with JavaScript doubles (`.3333333333333333`, `123456789.12345679`). A decimal engine for NUMBER is needed.
- **[oracle-returning-into-bind-conversion]** Measured on 19c (q308): `update t set v = 'u' where id = 501 returning v into :x` with `:x` declared `var x number` is ORA-01722 (caret on RETURNING's INTO bind… column of the clause); the simulator stores the text in the NUMBER bind without error.
- **[oracle-view-display-width]** Measured on 19c (q309, same cause as oracle-obj-audit-opts-display-width): `user_tables.CACHE` and `.DEGREE` are VARCHAR2(5) and VARCHAR2(10) in `desc` but SQL*Plus shows them 20 and 40 wide (the view's cursor metadata is wider than the declared column). The simulator draws the declared width.
- **[oracle-plsql-cursor-edge-cases]** Measured on 19c (q313, q314): `open c();` on a parameterised cursor puts the PLS-00306 caret on `c` (statement ignored on `open`), the simulator puts both on `open`; a second `open c;` of an open cursor prints ORA-06512 twice in 19c, once here; two `put_line` on one line give the PLS-00306 caret on the offending call in 19c, on the first call here (the AST carries no column); `raise_application_error` with a message over 2000 bytes is cut and SQL*Plus wraps the word at linesize, here the full text and an ORA-06512 line are printed.
- **[oracle-hidden-index-column-numbering]** Measured on 19c (q333): a column added AFTER a function-based index takes the internal id following the hidden SYS_NCnnnnn$ columns (E is 8 after hidden 6 and 7), and the hidden names keep their numbers until a drop renumbers them; the simulator derives hidden ids from the column count at read time, so E is 6 and the hidden columns 7 and 8. Not closed: needs the creation order of ordinary and hidden columns stored per table.
- **[oracle-dependencies-by-object]** Measured on 19c (q337/q338): USER_DEPENDENCIES is kept by object, not by text. After ALTER TABLE t RENAME TO t2 the views, the %ROWTYPE function, the procedure and the trigger still depend on the table (now T2) and the procedure keeps its SYS_STUB_FOR_PURITY_ANALYSIS row; after DROP PROCEDURE p1 the package body keeps its row to P1. The simulator derives the rows from the SQL text of each unit (dba_dependencies.ts), so a renamed or dropped target loses them. Not closed: needs dependency edges stored when a unit is compiled.
- **[oracle-timestamp-region-and-at-time-zone]** Measured on 19c (q342-q345): TIMESTAMP WITH TIME ZONE keeps the zone as written (`FROM_TZ(ts,'Europe/Paris')` prints `EUROPE/PARIS`, `'UTC'` prints `UTC`, `TZR TZD TZH:TZM` print `EUROPE/PARIS CET +01:00`), a literal `timestamp '2024-07-05 10:00:00 Europe/Paris'` is accepted, and `expr AT TIME ZONE zone` converts (`timestamp '2024-01-05 10:00:00 +02:00' at time zone 'UTC'` is `05-JAN-24 08.00.00.000000000 AM UTC`). The simulator stores an offset only (prints `+01:00`), refuses the region literal (ORA-00900) and has no AT TIME ZONE (ORA-00923). Not closed: needs the zone name carried by the value and a postfix operator in the expression parser.
- **[oracle-sys-package-hash-and-seed]** Measured on 19c (q346/q347): `dbms_utility.get_hash_value('abc',1,1000)` is 797, `ora_hash('abc')` 1194017796 and `ora_hash('abc',10,5)` 8, `dbms_random.seed(42)` is accepted, and `owa_util.get_cgi_env('x')` raises ORA-06502 from SYS.OWA_UTIL; the simulator has no GET_HASH_VALUE (ORA-00904), no DBMS_RANDOM.SEED (PLS-00201) and no OWA_UTIL. Not closed: the hash algorithms are proprietary and no source is reachable; a seeded generator could not reproduce Oracle's sequence.

## [su-login] what `su -` still does not do like util-linux 2.39

`su -`/`su -l`/`su --login` now clears the environment, keeps `TERM`, sets `HOME`, `SHELL`, `USER`, `LOGNAME`, takes `PATH` from `ENV_PATH`/`ENV_SUPATH` of `/etc/login.defs` (util-linux `logindefs.c`; the stock lines are those of ubuntu:24.04), changes to the home directory and reads `/etc/profile`, `/etc/profile.d/*.sh` and `~/.profile`; a non-login `su` keeps what the caller exported (probe `probe-su-login-reads-the-profiles-like-util-linux`). Measured and not closed: (1) the login shell's `$0` is `bash`, util-linux execs it as `-bash`, so `echo $0` and `shopt login_shell` differ; (2) a non-login `su` sets `USER`/`LOGNAME` for every target, util-linux leaves them alone for a target of uid 0, and `-m`/`-p`/`--preserve-environment` are not parsed; (3) `pam_env` (`/etc/environment`, `/etc/security/pam_env.conf`) is applied through the shell startup files rather than by the PAM session; (4) `LinuxMachine.openShellSession(user)` opens a session as the user without reading any login profile, so a terminal opened directly as `oracle` has no `ORACLE_SID` while `su - oracle` has it; (5) in the tutorial engine, `exit` typed inside an interactive `su -` does not pop the su frame of the replay session. (6) an error raised by the command of `su -c` is printed bare (`/u01/…/dbca: Permission denied`), where bash, run by su as `bash -c`, prefixes it with the shell name and `line 1:`; the interpreter has no notion of a `-c` script name and line yet.

## [tutorial-render] the rendered prompt is not the simulator's prompt

The tutorial renderer prints `[oracle@srv-ora ~]$` / `[root@srv-ora ~]#` before each shell command; the terminal of the simulator prints `oracle@srv-ora:~$` / `root@srv-ora:~#` (`formatBashPrompt`). A learner who compares the two sees two different machines. Not closed: changing the renderer regenerates every rendered tutorial (Lumière, DNS, RMAN) and their tests compare the rendered text; it is planned with the RMAN tutorial's next section.

## [oracle-topology-export] what the export of an Oracle database does not carry

The topology export (`OracleDelta`) carries users, objects, data (Data Pump dump), roles, grants, profiles, tablespaces and parameters. It does not carry the log mode (ARCHIVELOG), the RMAN configuration (`CONFIGURE`), the backup pieces and archived logs known to the control file, nor the redo sequence and SCN. A lab saved after `ALTER DATABASE ARCHIVELOG` and a few backups reopens in NOARCHIVELOG with an empty RMAN repository. The RMAN tutorial works around it with "Si vous reprenez ici" boxes that replay the missing steps; closing it needs the control-file records in the delta.

## [rman-tutorial] gaps measured while preparing the RMAN tutorial, to close chapter by chapter

Measured on the "Refuge" lab (`src/labs/rmanZeroToHero`), not closed yet, each to be fixed with its probe in the chapter that shows it: (2) `RESTORE ... VALIDATE` reads a level-1 piece where a level-0 is needed. (3) datafiles show a few kilobytes in `ls -l`. (5) of several enabled local `LOCATION=` destinations only the first receives the archived log (`localArchiveDestination`), where ARCn writes one copy per destination and `V$ARCHIVED_LOG` lists one row per copy (`DEST_ID`). (7) `CATALOG ARCHIVELOG` takes the thread and sequence from the file name (`1_<seq>_…`), where RMAN reads them from the file header, so a log renamed by the operator is catalogued under the wrong sequence. (8) an archived log written by the simulator carries the datafile images of the switch, so its size grows with the database rather than with the redo generated (a real idle switch writes 4096 bytes). (9) with no Oracle instance behind it, `LinuxRmanContext` still answers a fixed list of sequences `[1, 2, 3]`. (10) the statement terminator, measured on RMAN 19.3.0.0.0 (container o19c, captures through a pty and through stdin) and built (probe `probe-rman-statement-terminator-19c`), leaves five gaps: (a) 19.3 does not echo piped commands (every stdin capture shows a bare `RMAN> ` before the output), where the simulator echoes them as 23.26.4 does; the batch probes measured on 23.26 and the tutorial engine both read that echo, so switching the default needs those probes re-measured on 19.3 first; (b) a syntax error inside a pending multi-line statement is raised at the `;`, its line and column mapped back to the physical line, where 19.3 raises it as soon as the bad token is read (`show default device type` then `exit` stops at line 2 and the following `;` gets its own `found ";"`); only a statement whose first word is unknown is cut short at once; (c) the `expecting one of` lists differ: 19.3's in-block list starts `"advise, allocate,` and carries `repair` and `report` before ending at `switch, "`, its top-level list ends at `quit, recover, register, release"`, where the simulator prints the 23.26 constants (`RMAN_SCRIPT_BODY_KEYWORDS`); (d) under `SET ECHO ON`, 19.3 echoes the text left after a `;` on its own line (` show`) before running it, the simulator echoes the next physical line only; (e) `spool log to f` with no `;` sends the following prompts to the file, so the terminal shows them run together on one line; not modelled. (11) `SHOW ALL` lacks `CONFIGURE RMAN OUTPUT TO KEEP FOR 7 DAYS; # default` (19.3 prints it between the COMPRESSION ALGORITHM and the ARCHIVELOG DELETION POLICY lines), and `SHOW RMAN OUTPUT` / `CONFIGURE RMAN OUTPUT TO KEEP FOR n DAYS` / `CONFIGURE RMAN OUTPUT CLEAR` are refused where 19.3 accepts them (`new RMAN configuration parameters:` … `successfully stored`, `old RMAN configuration parameters:` … `successfully reset to default value`). The setting governs how long `V$RMAN_OUTPUT` keeps the lines of past sessions, and `V$RMAN_OUTPUT` (`views/v_rman_output.ts`) is still invented (two made-up lines per backup, not the lines RMAN printed), so the configuration cannot be accepted before the view holds the real output lines (rule 6). (12) with two channels allocated in a block, 19.3 Enterprise Edition runs the backup on both (`channel c2: starting full datafile backup set` beside c1's) and releases both at the end (`released channel: c1`, `released channel: c2`), with no RMAN-06908 warning; the simulator follows the Free edition measured on 23.26.4 (the first channel runs everything, RMAN-06908/RMAN-06909, only c1 released in the output) although it announces a 19.3 banner. (13) the entries of `/etc/fstab` are not mounted when a lab is opened: `mount -a` is the only way, and chapter 6 of the book tells the reader to type it at each opening, where a real Ubuntu mounts an `auto` NFS entry at boot (systemd's fstab generator, `remote-fs.target`). Not closed in chapter 6: opening a lab has no boot step after which the NFS server of the same lab is known to be up. (14) a FORMAT that gives two pieces of one set the same name (a fixed name with MAXPIECESIZE or SECTION SIZE, or the copies of a duplexed piece) gets an invented `.p<i>` / `.c<copy>` suffix (`RmanJobEngine`, piece loop), where RMAN adds no suffix; what 19.3 answers (ORA-19504/ORA-27038 on the second piece, or a refusal before writing) has not been captured, and the 19c reference container is gone. (15) retention choices the 19c pages leave open, made without a source (probe `probe-rman-retention-keeps-the-level-0-its-level-1-needs`): (a) a standalone SPFILE backup set is counted against the other SPFILE-only sets, so a control file autobackup that carries the SPFILE never makes it obsolete; (b) `REPORT OBSOLETE` prints a control file copy as a `Backup Set` with its `Backup Piece`, where Example 3-22 only shows the `Datafile Copy` row; (c) `REPORT NEED BACKUP REDUNDANCY n` counts a KEEP backup as one of the n (the obsolescence ignores it, as the BACKUP page says of NOT BACKED UP); (d) the SCN below which archived logs are obsolete is the oldest checkpoint of the retained backups, read-only files included, so the old backup of a read-only tablespace keeps every later log; each wants a capture on a 19c RMAN before it is changed. (16) restore choices left open while preparing chapter 13 (probe `probe-rman-restore-preview-names-the-backups-restore-uses`): (a) `RESTORE DATABASE` restores an intact read-only datafile, where the 19c RESTORE usage notes say RMAN examines a read-only file (it exists, is readable, has the correct checkpoint) and does not restore it when all three hold; `SKIP READONLY` is not parsed either; (b) the `Media recovery start SCN` of `RESTORE ... PREVIEW` is the lowest checkpoint of the backups chosen, a read-only file's frozen checkpoint included, without a 19c capture to confirm it; (c) `RESTORE ... PREVIEW` lists only the archived logs still on disk, where the page says it reports the backups and archived logs RMAN could use, so a log needed for recovery that survives only in a backup set is not shown. (17) piece damage, measured while preparing chapter 13 (probe `probe-rman-validate-catches-a-piece-damaged-in-place`): (a) the line that follows `ORA-19870: error while restoring backup piece <path>` for a piece that fails its check is still `ORA-19501: read error on file "<path>"`, a shortened text (the 19c error page reads `read error on file "string", block number string (block size=string)`), and whether a restore conversation reports a bad block with ORA-19501 or ORA-19599 (`block number string is corrupt in string string`, whose page names a backup or a copy) is not sourced: it wants a 19c capture of `VALIDATE BACKUPSET` on a piece damaged with `dd`; (b) a write that lands past the materialised content of a file whose size is only declared (the body of an RMAN piece beyond its image, about the first 470 KB of the Refuge level 0, or the tail a `dd if=/dev/zero` declared) is lost, because the VFS cannot tell a hole of zeros from bytes it does not model: a piece damaged beyond its image still validates, so chapter 13 damages a kilobyte inside the image; (c) the 19c RESTORE usage notes describe a restore failover ("If a backup piece ... is inaccessible or if a block is corrupted, then RMAN performs restore failover" to another copy, then to previous backups), and "Validating Database Files and Backups" says RESTORE ... VALIDATE is identical to a real restore: the simulator's RESTORE skips a damaged set without a word, and RESTORE ... VALIDATE stops on it with the ORA-19870 stack instead of falling back to the previous backup; what RMAN prints when it fails over is not sourced.

- [tutorial-console-prompts] `src/labs/tutorial/consolePrompts.ts` rebuilds the FortiOS and IOS prompt of each tutorial line by replaying `config`/`edit`/`end`/`enable`/`interface`… itself, a second copy of what `CiscoIOSShell` and the FortiOS shell already know (their own prompt after each line). The SQL*Plus and RMAN steps of the same engine now carry the prompt the subshell reported (`TutorialPart.prompt`, read with `getPrompt()` before each line); the network-console steps go through `executeCommandInSession`, which returns no prompt, so the renderer guesses it. A submode the replay does not list (`IOS_SUBMODES`) gets a wrong prompt in the book while the simulator shows the right one. To close: let the session path report the prompt after each command and drop the replay. Found while merging the RMAN tutorial engine change with the FortiGate tutorial; not closed there because that book was being written concurrently.

- [router-vlan-subinterface-twin] `Router` tags and untags its 802.1Q sub-interfaces itself (`Router.sendFrame` derives the parent from the name before the dot and the VID from `port.encapsulation.vlan`; `Router.handleFrame` + `findSubinterfaceForVlan` strip the tag) instead of going through `layers/link/vlan/VlanSubInterfaces.ts`, which EndHost (Linux, Windows) and the FortiGate now share. Two writings of one rule, and the Router one is the more permissive: a frame tagged with a VID no sub-interface carries is processed as if it had arrived untagged on the parent (ARP learned, echo answered), where the Linux kernel, EndHost and the FortiGate drop it before ARP/IP. Not closed in the FortiGate change because the Router registrations are spread over Cisco `encapsulation dot1Q`, Huawei `dot1q termination vid` (with its own ARP-broadcast gate) and the importer.

- [windows-ipconfig-secondary-addresses] `ipconfig` and `ipconfig /all` print only the first IPv4 address of an adapter, where `netsh interface ip show addresses` lists the second one added by `netsh interface ip add address` (measured on Ethernet0 with 192.168.10.70 and 192.168.10.71: netsh shows both, ipconfig shows .70 alone). Two views of one store that disagree (rule 3). Not closed because the layout a real ipconfig uses for several addresses on one adapter has not been captured here; WinIpconfig.ts pushes one `IPv4 Address`/`Subnet Mask` pair at its three sites.

- [tftpd-hpa-command-line] The tftpd-hpa unit starts `/usr/sbin/in.tftpd --listen --user tftp --address :69 --secure /srv/tftp` whatever `/etc/default/tftpd-hpa` says: `systemctl status` and `ps` keep showing `--secure` after the file is changed to `--secure --create`, while the server (LinuxTftpdService, which parses the file) does create files. The Ubuntu init script builds the command line from TFTP_USERNAME, TFTP_ADDRESS, TFTP_OPTIONS and TFTP_DIRECTORY; the service manager has no EnvironmentFile/variable substitution for a unit's ExecStart, which is the brick missing.

## [sudo-1-9-9] what sudo still does not do like sudo 1.9.9 (jammy 1.9.9-1ubuntu2)

The command line is now read by a port of `src/sudo/parse_args.c` (`iam/SudoCommandLine.ts`: getopt with `+` and the long options, `VAR=value` interleaved, the mode and flag checks, the usage wrapped by `lbuf.c`), and every reader of a sudo line (executor, planner, `hostOperandsInLine`) goes through it (probe `probe-sudo-reads-its-command-line-like-sudo-1-9-9`). Measured and not closed:

1. **Options parsed, then refused with the usage as a build without them would**: `-A`, `-B`, `-b`, `-C`, `-D`, `-g`, `-h host`/`--host`, `-p`, `-P`, `-R`, `-r`, `-t`, `-T`, `--preserve-env=list`, `-e`/`sudoedit`, `-V`, `-ll` (`sudoCarries`, `sudoWithoutCommand`). Each needs its brick: an askpass program, a bell, a background job owned by the target, a descriptor table to close from, a chroot, a group switch for the target, a prompt escape expander (`%u %h %p`), SELinux contexts, a command timeout, sudoedit's temporary copies, the version banner of sudo and of the sudoers plugin, and the long listing format.
2. **Accepted but not evaluated**: `-E` (the environment is never reset: no `env_reset`, no `SUDO_USER`/`SUDO_UID`/`SUDO_GID`/`SUDO_COMMAND`, `PATH` is not replaced by `secure_path`), `-H`, and a `VAR=value` operand is applied without being checked against `setenv`/`env_keep`/`env_check` (`sudoers.c` `validate_env_vars`). Rule 6: these are stored and not decided; closing it needs the environment policy of `env.c`.
3. **No timestamp cache** (`timestamp.c`): `sudo -n` succeeds without a password on the `executeCommand` paths, where sudo answers `sudo: a password is required`, and tests pin that (`linux-lan-ssh-suite`, `ssh alice sudo -n whoami`); `-k`/`-K` have nothing to drop; the interaction planner does not ask a password for `sudo -l` (`listpw=any` does), while the SSH subshell does.
4. **The `sudo -l` Defaults line is a constant** (`listSudoPrivileges`): it is not read from `/etc/sudoers`. The seeded `/etc/sudoers` is not jammy's either (the package ships `Defaults env_reset`, `mail_badpass`, `secure_path=…`, `use_pty`, `%admin ALL=(ALL) ALL`, `@includedir /etc/sudoers.d`; the simulator seeds no `Defaults`, no `%admin` and `#includedir`). Real output also escapes `:` in `secure_path` (`secure_path=/usr/local/sbin\:/usr/local/bin…`) and wraps the line with `lbuf`.
5. **An unknown runas user** (`sudo -u nobodyx id`) prints `sudo: unknown user nobodyx` but, unlike `log_warningx`, writes nothing to the syslog.
6. **Prefix strippers that still read a sudo line by hand**, ignoring its options (`sudo -u alice vi f` is not seen as an editor launch): `LinuxTerminalSession` (the five sites that strip `sudo ` before deciding an interactive launch), `editorLaunch.ts`, `lessLaunch.ts`, `LinuxStreamPlans.ts`, `LinuxCommandRegistry.ts`, the transfer and script regexes of `LinuxMachine`, the prompt regex of `SshInteractiveSubShell`, `SQLPlusSession`'s `INTERACTIVE_HOST_LAUNCHER` and the executor's `extractCommandHead`. Each must ask `sudoRunCommand` (rule 2); not closed in the parser change because each site decides a different launch and needs its own probe.
7. **The refusals print on standard output** (`admitSudo`, `sudoListingRefusal`, `validateSudo`): sudo writes `… is not in the sudoers file.`, `Sorry, user … is not allowed to execute …` and `sudo: unknown user` on standard error, so `sudo cmd 2>/dev/null` hides them on a real machine and not here. The refusal record carries `output` only; giving it `stderr` touches every caller of `admitSudo`.
8. **`sudo -i <network command>` on the asynchronous path** (ping, ssh, curl… through the network runner) runs the command directly as the target: no login environment, and the audit names the command rather than `/bin/bash -c …`.

### [syslog] les numeros des categories syslog sont ecrits cinq fois
`network/syslog/types.ts` (`SYSLOG_FACILITY`) est la table de reference, et `LinuxLogManager` la lit. A cote, chaque outil reecrit
les numeros avec son propre vocabulaire : `LoggerTool` (`FACILITIES`, noms de `logger -p`, avec `security` et `mark`), `JournalctlTool`
(`FACILITY_NAMES`, noms de `--facility`, 12 a 15 en chiffres), `TcpdumpSyslog` (`FACILITIES`, noms que tcpdump imprime : `kernel`, `ntp`,
`console`) et `AudispPlugins` (mots `LOG_AUTHPRIV`... de `audisp-syslog`). Vu en corrigeant la categorie des lignes de PAM (authpriv, 10).
**Pourquoi ce n'est pas ferme** : les vocabulaires different vraiment d'un outil a l'autre ; il faut deriver chaque table de la reference
en gardant ses alias et ses noms propres, et chaque outil a ses sondes a relancer, hors du changement qui a revele le doublon.

## [fail2ban-0-11-2] what fail2ban still does not do like the jammy package (0.11.2-6)

The sshd jail is now a port of 0.11.2 (probe `probe-fail2ban-as-ubuntu-0-11-2-ships-it`): it reads `/etc/fail2ban` in configreader.py's order with `[DEFAULT]`, `[INCLUDES]` and `%(name)s` interpolation, `str2seconds` durations, `ignoreip`/`ignoreself`, the lines of its `logpath` through the normal/ddos/extra/aggressive regexes of `filter.d/sshd.conf`, failmanager.py tickets, and bans through `iptables-multiport`. Measured and not closed:

1. **One jail only.** The agent runs the `sshd` jail; any other section a reader enables in `jail.local` (`[nginx-http-auth]`, `[recidive]`…) is read and ignored, and `banaction`/`action`/`filter` are not evaluated (the iptables-multiport action and the sshd filter are hard-wired). Rule 6: to close, one agent per enabled jail, the filter read from `filter.d/<name>.conf` (Python regexes, with `<HOST>`, `<F-*>` tags and `(?(cond)…)` groups, translated at load) and the action from `action.d/<name>.conf` (`<tag>` substitution and the `[Init?family=inet6]` sections).
2. **The package ships 2 of the 92 files of `filter.d` and 2 of the 63 of `action.d`** (those the sshd jail reads, verbatim from the deb): `ls /etc/fail2ban/filter.d` shows a short list. Closing (1) needs the rest anyway.
3. **No startup lines in `/var/log/fail2ban.log`** (`Starting Fail2ban v0.11.2`, `Creating new jail 'sshd'`, `Added logfile`, `maxRetry`, `findtime`, `banTime`, `Jail 'sshd' started`…, server.py/jail.py/filter.py): only Found/Ignore/Ban/Unban/Restore Ban are written. The texts are in the 0.11.2 source; not ported in the chapter 13 change.
4. **A duration that `str2seconds` cannot evaluate** (`bantime = soon`) leaves the jail out silently; fail2ban refuses it with a configuration error whose exact wording was not traced.
5. **`fail2ban-client -h`** prints the options and the trailer but not the `Command:` table (`protocol.py` printFormatted).
6. **The multi-user rule of `_mergeFailure`** (a nofail line counts when several users were tried in one connection) is ported, the rest of the mlfid cache (`maxlines` > 1, `prefregex` of other filters) is not, since only the sshd filter with `maxlines = 1` runs.

## Windows Server (mesures du livre « Administrer et sécuriser un serveur Windows »)

### [windows] droits utilisateur, jeton et UAC : ce qui n'est pas encore évalué
Les droits d'ouverture de session (types 2, 3, 4, 5, 8 et 10), `SeBackupPrivilege`/`SeRestorePrivilege`
(`robocopy /B` et `/ZB`), `SeTakeOwnershipPrivilege` (`takeown`), `SeSystemtimePrivilege` et
`SeTimeZonePrivilege` décident. Restent, faute de source ou de protocole :
(1) le changement d'utilisateur de la console (`setCurrentUser`) ne passe par aucune ouverture de session ;
(2) `tzutil /s` n'exige pas son privilège : le texte de son refus n'est pas sourcé ;
(3) `robocopy /B` vers un partage n'emporte pas l'intention de sauvegarde (SMB simulé sans cette option) ;
(4) l'avertissement de `schtasks /create` quand le compte n'a pas le droit de lot n'est pas écrit : le
texte de `SCHED_S_BATCH_LOGON_PROBLEM` est connu, sa place dans la sortie ne l'est pas.

### [windows] icacls : /save, /restore, /substitute, /findsid, /verify, /setintegritylevel
`icacls` parcourt l'arborescence (`/t`, `/c`, jokers), change le propriétaire et remet l'héritage, mais refuse
ces six options (`Invalid parameter`). La page `windows-commands/icacls` ne donne ni le format du fichier de
`/save` ni les lignes que `/findsid` et `/verify` écrivent ; il faut une capture. Le niveau d'intégrité demande
en plus que les objets NTFS en portent un.

### [windows] Bureau à distance : textes non sourcés et options non évaluées
Constat (livre, chapitre 11) : l'écouteur `RDP-Tcp`, le droit `SeRemoteInteractiveLogonRight`, le
bureau qui passe sur le fil chiffré, `qwinsta`/`quser`/`logoff`/`tsdiscon` et l'audit 4778/4779 sont
réels. Restent :
(1) Les boîtes de `mstsc` ne sont sourcées qu'en partie. La ligne « These credentials will be used to
connect to … » de la boîte d'identification n'est pas reproduite ; « The logon attempt failed » et le
texte du compte verrouillé ne viennent que de fils de questions-réponses ; toute autre cause d'échec
CredSSP rend le générique « Your credentials did not work ». Il n'y a pas d'avertissement de
certificat : le client accepte le certificat de n'importe quel serveur (`allowUntrustedPeer`), et un
nom que le résolveur ne connaît pas donne la boîte « can't connect » au lieu de « Remote Desktop
can't find the computer », dont le texte n'est pas sourcé.
(2) `tsdiscon` refusé imprime `Error [5]: Access is denied.` par analogie avec `logoff`, sans
transcription ; sur une session inconnue il n'imprime rien (code de sortie 1). `qwinsta <filtre>`
ignore son argument : le libellé d'un filtre sans correspondance n'est pas sourcé. `logoff` tapé à la
console sans argument imprime la ligne d'usage de l'ancien `logoff`.
(3) `/server:` et `/v` de `logoff`, `tsdiscon`, `quser` et `qwinsta` ne sont pas évalués : agir sur un
autre serveur demande l'interface RPC de MS-TSTS, absente.
(4) `mstsc.exe`, `quser.exe`, `tsdiscon.exe` et `cmdkey.exe` ne sont pas dans `WinPrograms` (tailles de
fichier non sourcées) : `where mstsc` ne les trouve pas. `cmdkey` n'existe pas : seule la ligne
`CMDKEY: Credential added successfully.` est sourcée, ni la mise en page de `/list` ni la sortie de
`/delete` ne le sont.
(5) Une reconnexion n'écrit pas de 4624 (une capture montre parfois un type 7 à la reconnexion, non confirmé).

### [windows] `whoami` : ce que les formats ne disent pas encore, et un `getmac /fo list` écrit à part
Constat : `whoami /user|/groups|/priv|/all` accepte `/fo table|list|csv` et `/nh`, et plusieurs
sections dans le même appel (page whoami d'official_docs ; mise en page de la liste d'après une
capture de `whoami /all /fo list` ; ligne d'en-tête CSV lue par `ConvertFrom-Csv`). Restent :
(1) Les libellés d'une valeur de `/fo` inconnue, de `/nh` avec `/fo list` et de `/fo` sans section ne
sont pas sourcés : ils répondent par l'`ERROR: Invalid argument/option - 'x'.` générique des outils
en ligne de commande. (2) Avec `/nh` en tableau, le titre de section (`GROUP INFORMATION` et ses
tirets) reste imprimé : aucune capture ne dit s'il disparaît aussi. (3) `/upn`, `/fqdn`, `/logonid`
et `/claims` sont refusés, et `/all` n'imprime pas la section `USER CLAIMS INFORMATION` d'un Windows
réel : rien ici ne porte de revendication Kerberos ni d'identifiant de session lisible. (4) Le rendu
« libellé : valeur » de `whoami` et de `schtasks` est partagé (`WinListFormat.renderListBlock` :
deux-points collé au libellé, valeurs alignées deux colonnes après le plus long) ; `tasklist` écrit
le sien en dur, à la même largeur sauf pour `/svc`, et `getmac /fo list` aligne les deux-points
(`Transport Name  :`). Faute d'une capture de `getmac /fo list` et de `tasklist /svc /fo list`, ni
l'un ni l'autre n'a été basculé sur le rendu partagé.

### [windows] PowerShell writes to a dead mapped drive without the .NET IOException shape

Measured on a mapping whose reconnection fails with 1326 (password changed on the server, session
closed): `New-Item -ItemType File Z:\nouveau.txt` and `-ItemType Directory Z:\Dossier` print
`New-Item: The user name or password is incorrect.`, and `Set-Content Z:\clients.csv x` prints the
same text with no `Set-Content:` prefix at all. Sourced so far: .NET 10
`src/libraries/Common/src/System/IO/Win32Marshal.cs` (tag v10.0.0), whose default case appends
` : '<path>'.` to the system message, and PowerShell 7.6.0 `FileSystemProvider.cs`: a file is
created through `FileStream` and its `IOException` is written as `NewItemIOError`, so the file case
reads `New-Item: The user name or password is incorrect. : 'Z:\nouveau.txt'.`; a directory first
goes through `ItemExists(path, out error)`, whose `GetFileSystemInfo` reads `FileInfo.Attributes`
and lets the `IOException` escape, so `SessionStateContainer.NewItem` wraps it as
`NewItemProviderException` ("Attempting to perform the NewItem operation on the '{0}' provider
failed for the path '{1}'. {2}"). Not closed: the wrapping helper (`NewProviderInvocationException`,
SessionState.cs) and the content writer's open path (`FileSystemContentReaderWriter`) are not yet
read, and the three cases share one fix in the file system adapter.

### [windows] SMB: what is still not modelled once signing is negotiated

Signing is negotiated (`RequireSecuritySignature` on the server, `-RequireIntegrity` on a mapping,
`--client-protection` on smbclient), `-RequirePrivacy` encrypts a mapping, both survive a redial, and
`Get-SmbConnection` reads `Signed`. What remains, each measured while closing that:
- `EnableSecuritySignature` is stored and has no effect. That is right for SMB 2 and later (Microsoft
  Learn, "Overview of SMB signing": the setting does nothing unless SMB1 is used), but an SMB1
  session (`EnableSMB1Protocol $true`, dialect NT1) is not signed either way: SMB1 signing is not
  modelled.
- Samba's own `server signing` (smb.conf) is not read: an `smbd` never demands signing.
- `Set-SmbClientConfiguration` takes the settings whose default the Get-SmbClientConfiguration page
  prints, and only `RequireSecuritySignature` decides; the four sampling parameters of SMB compression
  have no sourced default and are refused.
- A persistent mapping's `-RequireIntegrity` / `-RequirePrivacy` are not written under
  `HKCU\Network\<letter>`: they hold for the session's redials, not across a reboot.
- Event 1003 of `Microsoft-Windows-SmbServer/Operational`, logged when an unencrypted access is
  refused, does not exist (neither the channel nor the message text could be sourced).
- Format-file layouts are not reproduced: `Get-SmbShare` and `Get-SmbSession` fit their columns to the
  content where the format file fixes widths of 30, and `Get-SmbMapping` prints its four properties as
  they are named (`LocalPath`, `RemotePath`, `UserName`) where the New-SmbMapping example shows three
  labelled columns, `Status`, `Local Path`, `Remote Path`. The example comes from HTML, whose
  whitespace cannot be trusted for widths; a captured transcript is needed.

### [oracle-dictionary-synonyms] the dictionary's public synonyms resolve but DBA_SYNONYMS does not list them

Seen while adding RECYCLEBIN: `DICT`, `TAB`, `CAT` and now `RECYCLEBIN` are special names in
`OracleCatalog.queryCatalogView`, so `SELECT * FROM recyclebin` works, but no synonym is stored for them
and `SELECT owner, synonym_name, table_owner, table_name FROM dba_synonyms WHERE synonym_name IN
('RECYCLEBIN','DICT','TAB')` answers `no rows selected`. Oracle 19c 19.3 answers PUBLIC DICT → SYS
DICTIONARY, PUBLIC RECYCLEBIN → SYS USER_RECYCLEBIN, PUBLIC TAB → SYS TAB and SYSTEM TAB → SYS TAB
(capture kept outside the repository), and a real catalogue holds thousands of PUBLIC synonyms (one per
`V$` view, `USER_`/`ALL_` view and PL/SQL package). Not closed: seeding them would change every count
of DBA_OBJECTS / DBA_SYNONYMS the tests pin, and the special names would then have to resolve through
the stored synonym instead of beside it.

### [ssh] the interactive Windows `ssh` parses its command line apart from the client invocation

Seen while closing `[windows-ssh-display-paths]`: `ssh` typed at the Windows terminal prompt goes
through `WindowsTerminalSession` (`parseSshCommandLine`, then `sshPathOfWindowsPath` on each `-i`),
while `ssh` run by `WindowsPC.openOutgoingSsh` goes through `resolveClientInvocation` and
`SshClientSettings`. Two readings of one command line: the interactive one reads no `ssh_config`
(`-F`, `%USERPROFILE%\.ssh\config`, `__PROGRAMDATA__\ssh\ssh_config`), and `sshPathOfWindowsPath` roots
every `-i` at the drive: `ssh -i ~/cle host` at the prompt looks for `C:\~\cle` and `-i cle` for `C:\cle`,
where Win32-OpenSSH expands `~` to the profile and resolves a relative name against the current
directory. To close: let the
interactive path take its identities, known_hosts files and options from `resolveClientInvocation`, as
the exec path does. Not closed in the same change because the interactive path carries its own
prompt flow (password and passphrase answered by the terminal), which the exec path drives through
`ScriptedTerminalIO`; merging them is its own piece of work.

### [windows] `net user /logonpasswordchg` is refused, and its source is not in the repository

Seen while writing chapter 10 of the Windows Server book: `net user sophie /logonpasswordchg:yes`
answers `The command syntax is invalid.` (NET HELPMSG 3500). The option exists on a real Windows
("user must change password at next logon"), but the `net` commands are not part of the
`official_docs/microsoft` windows-commands reference, so neither the option grammar, nor how
`net user` renders the account afterwards, nor what an SMB session setup answers for such an account
(STATUS_PASSWORD_MUST_CHANGE, NTSTATUS 0xC0000224, is the likely status) can be sourced from here.
Not implemented for that reason (rule 8); the book does not use it. To close: a capture of
`net user <name>` after `/logonpasswordchg:yes`, and of `smbclient` against such an account.

### [windows] `secedit /analyze` and `/validate` print the syntax

The database of `secedit` is real (`/import`, `/configure`, `/export /db`, `/generaterollback`,
`/overwrite`), but `/analyze` only writes its result to a log, and `/validate` answers with a text: neither
the lines of `scesrv.log` nor the sentences of `/validate` are in the windows-commands pages. A capture
of both on a real machine closes it.

### [powershell] gaps measured while writing chapter 11 of the Syslog book, not closed in its batch

Measured on a WindowsPC with PowerShell 7.6 while the module gate, the process execution policy and
the scheduled `pwsh -File` action were implemented (probes `probe-windows-ps7-module-path-and-binding-messages`,
`probe-windows-execution-policy-command-line-and-enums`, `probe-windows-scheduled-pwsh-file-task`).
The book does not rely on any of them.

- **Five modules of the 7.6 build are not in the inventory.** PSReadLine, PackageManagement, PowerShellGet,
  Microsoft.PowerShell.PSResourceGet and ThreadJob ship under `$PSHOME\Modules` but none of their commands
  exists here, so `Get-Module -ListAvailable` does not list them; the Windows modules (NetTCPIP, SmbShare,
  Defender...) print an empty version, and `ssh.exe` 0.0.0.0. Blocked by: no public source gives the
  versions a Windows Server 2022 build ships.
- **PSWindowsUpdate is not gated.** `Get-WindowsUpdate` and `Set-WUSettings` answer on every
  machine although they belong to a gallery module (README of mgajda83/PSWindowsUpdate); Posh-SYSLOG
  is now gated by the module path, PSWindowsUpdate is not. Labs of other books call them without
  installing the module; closing it needs those labs to install it first.
- **`pwsh -Command` typed at cmd.exe is read by a second evaluator.** `PowerShellCmdShim.ts` decides
  statement by statement whether the engine or its own small evaluator answers: a lone automatic
  variable (`pwsh -Command "$PID"`, `"$HOME"`) prints nothing because the shim looks it up in its own
  variables, `$Host.Name` prints nothing, and `pwsh -Command "1+1"` is handed to cmd.exe (`'1+1' is
  not recognized…`); `Write-Output $PID` answers through the engine. The shim is a second PowerShell
  beside `PSRuntime` (rule 2). To close: give the whole `-Command` text to the engine of the child
  process and keep the shim only for what cmd.exe itself parses.
- **`Group-Object -AsHashTable`.** `1,2,1 | Group-Object -AsHashTable` returns the groups as an
  `Object[]` rendered as `Count Name Group`; PowerShell returns one hashtable keyed by value
  (GroupObjectCommand.cs, `-AsHashTable`).
- **The principal of a scheduled task is not an object.** `(Get-ScheduledTask -TaskName X).Principal`
  is empty for a task registered with `-User SYSTEM`, and `Get-ScheduledTask X | Format-List *`
  shows only `TaskPath`, `TaskName` and `State` (the CIM instance has `Actions`, `Triggers`,
  `Principal`, `Settings`, `Author`, `Description`, `URI`…). Events 100/102 do name the principal.
- **The identity of a task's script.** The spawned task process is always `NT AUTHORITY\SYSTEM` in
  the process table, whatever `-User` says, and the script itself runs with the interactive
  session's identity (`whoami` inside it answers the logged-on user). The token of the principal
  should decide both.
- **Unsourced fields of the Task Scheduler events.** What `{ActionName}` holds in 200/201 is not
  stated by the manifest (the simulator writes the whole command line); whether `{Path}` of 129 is
  the image as written in the action (`pwsh.exe`, what the simulator writes) or its resolved full
  path is not attested either. A capture of a real Operational log closes both.
- **The Process scope of the execution policy is a PowerShell variable.** SecuritySupport.cs keeps
  it in the `PSExecutionPolicyPreference` ENVIRONMENT variable, so a child process inherits it and
  `$env:PSExecutionPolicyPreference` reads it; the simulator keeps it in a session variable
  (`PROCESS_POLICY_VARIABLE`, `executionPolicy.ts`).
- **The refusal of `pwsh -File` under Restricted** is not checked against a capture (the text the
  ConsoleHost prints for a script it may not load, and its exit code).
- **Send-SyslogMessage (Posh-SYSLOG 4.1.5).** The Verbose stream follows the module's source line by
  line, the Debug stream is missing (it needs the count of `GetAllNetworkInterfaces()`); `-Transport
  TCPwithTLS` is refused with a text of the simulator's own; and the refusals that the .NET classes
  would raise are written in texts of the simulator: `The syslog client is not available on this
  device.`, `The network path to '…' is not reachable.`, `Unable to resolve the syslog server…`,
  `'…' is not an IP address.`, and `No connection could be made because the target machine actively
  refused it 10.0.0.50:514.` (the real one is a `MethodInvocationException` from `TcpClient.Connect`
  naming the dual-mode endpoint `[::ffff:10.0.0.50]:514`, shown in ConciseView with the script
  position). To close: the exception texts of System.Net.Sockets (`SR.resx` of dotnet/runtime) and a
  MethodInvocationException rendering.
- **`eventcreate` writes an event without data.** `(Get-WinEvent … eventcreate event).Properties.Count`
  is 0; the real event carries its description as its one insertion string.
- **Missing-parameter literals.** `ParameterBindingMessages.missingMandatoryMessage` is now the one
  writer of the message of the binder, but 205 sites still spell `Cannot process command because of
  one or more missing mandatory parameters:` by hand, and 13 of them (ActiveDirectoryCmdlets.ts,
  ExchangeCmdlets.ts, GroupPolicyCmdlets.ts) join the names with `, ` and name every parameter,
  given or not (rule 2, rule 12). To close: let those cmdlets declare their mandatory parameters and
  let the binder refuse.
- **`Get-Help` of a module command written in TypeScript.** `Get-Help Send-SyslogMessage` prints
  `SYNTAX Send-SyslogMessage [<CommonParameters>]` and `Displays help for the Send-SyslogMessage
  cmdlet.`, the fallback of `GetHelpCmdlet` (`MiscCmdlets.ts`) for any cmdlet without a rendered
  page; both texts are the simulator's own. The real command is the function of
  `public/Send-SyslogMessage.ps1`, and PowerShell builds its help from that function's comment block
  (HelpCommentsParser.cs v7.6.0, `BuildXmlFromComments`): the synopsis, the description, the two
  examples, the notes and links, one SYNTAX line per parameter set (`RFC5424`, `RFC3164`,
  `BuildSyntaxForParameterSet`), positions given by positional binding, enum values in braces
  (`Syslog_Severity`, `Syslog_Facility`, `Syslog_Protocol`, `SslProtocols`) and each parameter's
  description taken from the `#` comment above its declaration (`DetermineParameterDescriptions`).
  `FunctionHelp.ts` renders a single syntax line and knows neither parameter sets nor those
  descriptions. To close: read the function from the module folder the gate found, parse it, and
  give `helpObject` the parameter sets and descriptions; for a cmdlet without help, render the
  partial help of HelpDisplayStrings.resx rather than an invented description. The book reads the
  help from the module file instead.
- **The FileSystem view prints no colour, and its blank lines are not sourced.** `Get-ChildItem` now
  prints the `children` view of FileSystem_format_ps1xml.cs (probe `probe-filesystem-children-view`),
  but `NameString` colours directories and executables through `$PSStyle.FileInfo` on a real 7.6
  console, which the simulator does not emit; and the two blank lines before `Directory:` and the one
  after it are the simulator's (the group header comes from the formatter's group-by, whose line
  layout is not in the format file). A captured 7.6 console closes the second.


### [rman] a piece RMAN cannot create: the causes the VFS decides alone have no OS line yet
**Measured** while writing chapter 7 of the RMAN book (probe `probe-rman-piece-create-errors-and-autobackup-sequence`). A piece is now refused with
`RMAN-03009`, `ORA-19504`, `ORA-27040`, then `Linux-x86_64 Error: n: …` and `Additional information: 1` when the cause is one the oracle-side DAC
checks of `LinuxMachine.createFileAsOracle` name: EACCES (13), ENOENT (2), ENOTDIR (20), EISDIR (21). The name already taken is EEXIST and gives ORA-27038.
Three causes still print the two ORA lines without an OS line:
- `VirtualFileSystem.writeFile` refuses a write for its own reasons (a read-only mount, a full disk, an immutable file, a protected symlink) and answers
  only `false`. The errno it would set (EROFS 30, ENOSPC 28, EPERM 1, EACCES) is not reported. Each command that wants the message re-derives it today:
  `TemporaryFile`, `TruncateCommand`, `touch`. The fix is a write that returns its errno, shared by those callers and by `createFileAsOracle`.
- An OMF directory that `ensureDirectory` cannot create (`makeDirectoryAsOracle` returns a boolean). The real stack for that case is not measured.
- `VFS_WRITE_ERROR` / `VFS_READ_ERROR` still map onto the invented `RMAN-19625` in `RmanError.ts`, on the exception paths (`String(e)`) and on a datafile
  shipped over Oracle Net (`ORA-17628`). Those should become message stacks like the piece-create path.
**`%F` beyond `ff`**: QQ counts the day's autobackups in hexadecimal from `00`. The 19c formatSpec page gives `FF` as the maximum, without saying
what the 257th autobackup of the day does; the simulator writes a three-digit `100`. Not measured.

### [rman] archived log deletion policy: two cases are still treated as NONE
**Measured** while closing the `BACKED UP n TIMES TO DEVICE TYPE` case (probe `probe-rman-archivelog-deletion-policy`). That case is now evaluated by
`DELETE ARCHIVELOG`, `DELETE COPY OF ARCHIVELOG`, `BACKUP … DELETE INPUT` and, as a default `NOT BACKED UP n TIMES`, by `BACKUP ARCHIVELOG`. Two still are not:
- `TO APPLIED ON ALL STANDBY` on a database that has a standby. Without a `SERVICE` destination the 19c reference says the policy IS `NONE` ("If no
  valid standby database exists, then RMAN uses TO NONE as the policy"), so that case is right. With a standby, the primary does not know what the
  standby applied: `OracleInstance.recordTransportSuccess` keeps the shipped sequence only, and the RFS answer to `ShipRedo`
  (`OracleNetServerHandler.receiveRedo`) carries nothing back. The missing brick: the RFS answer returns the standby's `appliedSequence` (the MRP applies
  on receipt), the primary keeps it per destination, and a log not yet applied is kept with `RMAN-08120: warning: archived log not deleted, not yet
  applied by standby`.
- `DELETE OBSOLETE`. The CONFIGURE page names it among the deletion commands that obey the policy, while the DELETE page says it does not use the policy
  to decide what is obsolete. An obsolete log that the policy protects is still deleted. Not closed because where RMAN prints the `RMAN-08138` pair in
  a `DELETE OBSOLETE` output (in the listing, or among the deletions) is not sourced.

### [linux] les outils de comptes n'entrent pas dans une autre racine (`-R CHROOT_DIR`, `-P PREFIX_DIR`)

Mesure : `useradd -R /srv/racine tim` et `useradd -P /srv/racine tim` (shadow 4.8.1, `libmisc/root_flag.c` et `prefix_flag.c`) sont refuses,
avec les controles d'argument de la source (option repetee, chemin relatif, repertoire absent) mais sans que la base de comptes de
`/srv/racine/etc` soit lue. `unable to chroot to directory` y est donc une limite du simulateur, pas une reponse de la source.
**Pourquoi ce n'est pas ferme** : aucun processus du simulateur n'a de racine propre (`chroot(2)` n'existe pas, `VirtualFileSystem` n'a qu'une
racine et `LinuxUserManager` ne lit que `/etc`) ; il faut une racine par processus, dont `chroot`, `sshd ChrootDirectory` et `lastlog -R`
seraient aussi les lecteurs. C'est un sous-systeme.

### [oracle] `orapki` manque dans `$ORACLE_HOME/bin`

`orapki` s'execute, mais `ls /u01/app/oracle/product/19c/dbhome_1/bin` ne le montre pas : les programmes de ce repertoire portent des modes releves (`ORACLE_HOME_PROGRAMS`), et aucun
listing lu ne donne celui d'`orapki` (un script, pas un binaire edite par les makefiles, donc le 0751 des autres ne se deduit pas). Bloque par l'autorite : a poser des qu'un `ls -l`
d'une vraie installation est disponible.

### [linux] au demarrage, les adresses et les routes posees a la main sont gardees ; `halt` coupe l'alimentation

Mesure : `ip addr add 10.0.0.2/24 dev eth0` puis `reboot` rend encore l'adresse, ou un vrai noyau repart sans elle et la recoit de
`/etc/netplan` ou d'un bail. Tout le reste de la memoire (parametres du noyau, `/run`, regles netfilter, processus, points de montage) est bien perdu.
De meme `halt` arrete la machine comme `poweroff`, alors qu'une machine reelle reste sous tension, processeur arrete.
**Pourquoi ce n'est pas ferme** : l'export d'une topologie ecrit les adresses des ports, pas des fichiers netplan, et l'import les relit comme un demarrage :
perdre l'adresse au boot demande que chaque adresse posee par l'interface graphique ou par un laboratoire soit d'abord ecrite dans la configuration persistante,
et que tous les laboratoires livres soient repris. C'est un chantier, pas une correction. Pour `halt`, `Equipment` ne connait que deux etats, allume et eteint.

## [FortiGate] Restes de la preparation des chapitres 18 a 29 du livre

- `router static6` / `set sdwan-zone` est range et rendu sans installer de route : les membres SD-WAN n'ont pas de plan de donnees IPv6 a qui le confier
  (chantier de la taille d'un sous-systeme).
- Partage de charge entre routes statiques de meme distance et de meme priorite (`v4-ecmp-mode`) : les deux routes sont dans la table, la premiere
  porte tout le trafic. Bloque par la regle 8 : aucune page Fortinet ne donne la fonction de hachage qui repartit les adresses source.
- `config system automation-action` : les types qui parlent a un service absent du simulateur (FortiAnalyzer, FortiClient EMS, fonctions des
  nuages publics, Slack, Teams) et le declencheur `incoming-webhook` (API REST du pare-feu) sont ranges et rendus comme sur la vraie machine,
  sans effet.
- `set ebgp-multipath` : une seule route apprise par prefixe est gardee par `RouteTable`, donc l'attribut est refuse et non range.

## [FortiGate] Trois restes de la preparation des chapitres 20 a 25 du livre

- `diagnose test authserver local <groupe> <compte> <mot de passe>` : la reference CLI 7.6.2 donne la syntaxe, aucune source accessible ne montre le
  texte de la reponse (guide d'administration 7.6.2 lu en entier, `community.fortinet.com` non joignable). Bloque par la regle 8.
- Les 32 entrees `config ssl-exempt` des profils `deep-inspection` et `custom-deep-inspection` livres sont vides (`edit 1` / `next`) : la capture
  d'origine ne portait que leurs numeros. Leur contenu reel (categories, FQDN generiques) demande une capture de `show full-configuration` 7.6.2.
- `execute vpn certificate local export tftp <nom> p12 ...` est refuse en le disant. L'encodeur existe (`src/network/pki/der/Pkcs12Der.ts`, l'import
  `p12` s'en sert) ; ce qui manque est la source du mot de passe du fichier : ni la reference CLI ni le guide 7.6.2 ne disent s'il est demande a
  l'ecran ou lu dans `config vpn certificate local` / `set password`.
- [http] HTTPS sur un lien a pertes : `Http1ClientSession` attend l'accuse de reception de sa requete (`whileUnacknowledged`), mais la poignee de main TLS
  et `TlsClientChannel` sont synchrones : un segment TLS perdu rend encore `curl: (35)` ou `(52)` au lieu d'attendre la retransmission. Fermer cela
  demande une poignee de main TLS asynchrone de bout en bout (client, serveur, proxy FortiGate). De meme, une REPONSE perdue apres que la requete a ete
  acquittee n'est pas attendue : un serveur muet et un serveur dont la reponse est perdue sont indistinguables sans le delai de `-m`.
  L'attente s'arrete a cinq retransmissions (environ six secondes sur un LAN Linux) la ou un vrai noyau insiste un quart d'heure.
- [fortios] `config system dns-database` : une entree `MX`, `NS`, `PTR` ou `PTR_V6` est acceptee mais n'est pas servie. Ni la reference 7.6.7 ni le guide
  7.6.2 ne disent lequel de `hostname` et `canonical-name` porte le nom publie, ni quel nom possede l'enregistrement ; `A`, `AAAA` et `CNAME` sont servis.
  Bloque par l'autorite. `set mode resolver` (present en 7.6.7, resolution depuis les serveurs racine) n'est pas offert : la version annoncee est la 7.6.2.
- [fortios] `diagnose sys ntp status` n'imprime pas les compteurs `S:` et `T:` du vrai boitier : la capture 7.6.2 les montre (`S:0 T:6`), aucune source
  accessible ne dit ce qu'ils comptent.

### [windows] Defender : ce que l'antivirus stocke sans l'evaluer, et ce que `MpCmdRun` n'imprime pas

- `MpCmdRun.exe -Scan` et `-SignatureUpdate` agissent mais n'impriment rien : aucune capture complete de leur sortie console n'a pu etre retrouvee dans la documentation de Microsoft, et l'ecrire de memoire serait deviner. Bloque par l'autorite.
- `CloudBlockLevel`, `MAPSReporting`, `PUAProtection`, `EnableNetworkProtection`, `EnableControlledFolderAccess` et les regles ASR sont acceptes, ranges au registre et relus, sans effet : ils demandent le service en ligne de Microsoft, un catalogue de reputation ou l'interception des appels d'un programme, trois sous-systemes qui n'existent pas ici.
- La synchronisation automatique de WSUS et ses regles d'approbation (`SynchronizeAutomatically`, `CreateInstallApprovalRule`) ne sont pas exposees sur l'objet de `Get-WsusServer` ; le livre passe par une tache planifiee.

### [linux] timedated, localed et polkit : ce que le portage de systemd 249 laisse de cote

- **Le clavier de la console et celui de X11 ne se convertissent pas l'un l'autre.** `set-keymap` et
  `set-x11-keymap` de systemd passent par `kbd-model-map` (`keymap-util.c`), mais Debian et Ubuntu
  remplacent cette lecture par la leur (`Use-Debian-specific-config-files.patch`). Le texte du correctif
  est hors d'atteinte d'ici (salsa.debian.org, git.launchpad.net et sources.debian.org refusent) : le
  simulateur garde un seul clavier, `/etc/default/keyboard`, et `--no-convert` ne change rien.
- **`timedatectl ntp-servers` et `revert`** demandent systemd-networkd pour un lien ; ils sont refuses.
- **`/usr/share/zoneinfo` n'a pas de fichiers TZif.** `ln -sf /usr/share/zoneinfo/X /etc/localtime` ne
  change donc pas le fuseau ; `timedatectl set-timezone` et `/etc/timezone` le changent. C'est un arbre
  de plusieurs centaines de fichiers binaires a produire depuis la base IANA.
- **Le nom du fichier `ntp-units.d` du paquet chrony** n'est pas connu ici ; la liste des unites NTP est
  dans `LinuxTimedatedPlatform.ts` (`NTP_UNITS`).
- **`hwclock --directisa`** est accepte et passe par `/dev/rtc0`, comme sur une machine ou le bus ISA
  n'est pas accessible ; le numero PNP du pilote dans `/sys/class/rtc/rtc0/name` et le numero majeur de
  `/dev/rtc0` (attribue dynamiquement par le noyau) ne viennent pas d'une capture.
- **polkit** : les lignes que polkitd ecrit lui-meme au journal manquent ; un `systemctl` lance par un
  script sur un terminal recoit le refus au lieu de la question ; dans `a; b`, une question refusee pour
  `a` saute celles de `b` ; `enable --now a b` accorde pour une partie des unites abandonne tout le
  `--now`. Les questions sont posees AVANT la ligne, parce que l'executeur est synchrone.
- **`systemctl --now enable x`** est lu comme `list-units`.
### [oracle] Catalogue de recuperation RMAN : ce que le schema ne porte pas encore
`CREATE CATALOG` cree 29 tables et 29 vues RC_ (formes relevees sur 19.3). Manquent, face au vrai schema : les vues des copies proxy
(`RC_PROXY_*`), des PDB (`RC_PDBS`, `RC_PLUGGABLE_*`), les agregats `RC_BACKUP_*_SUMMARY` / `RC_BACKUP_*_DETAILS`, les vues des fichiers
corrompus (`RC_BACKUP_CORRUPTION`, `RC_COPY_CORRUPTION`) et les tables XML. Interroger l'une d'elles repond `ORA-00942`.
**Pourquoi ce n'est pas ferme** : la cible n'a pas la source — ni copie proxy, ni dictionnaire par PDB (les PDB partagent un seul espace de
schemas) — et le calcul des agregats du vrai catalogue vit dans le paquet `DBMS_RCVMAN`, livre chiffre : il n'a pas ete mesure.
Les catalogues prives virtuels (`GRANT CATALOG`, `CREATE VIRTUAL CATALOG`) repondent comme un catalogue ou VPD n'est pas active
(`RMAN-07543`, mesure p37) ; l'activer demande `dbmsrmanvpc.sql`, non mesure.

### [oracle] Un RMAN lance en lot garde la boucle d'evenements plus de 150 ms
`probe-oracle-sqlplus-silencieux-et-rman-a-froid.test.ts`, cas « 60 sauvegardes de suite laissent la boucle d'evenements respirer » : le plus
long silence mesure est de 452 ms seul dans son processus, avant comme apres le catalogue de recuperation (`git stash`). La borne du test
est 150 ms ; reste a profiler si c'est le cout du premier demarrage de l'instance ou une sauvegarde qui ne rend pas la main.

### [linux] chronyd ne remplace pas une source devenue injoignable
Un nom est resolu au demarrage et reessaye tant qu'il manque (`ChronyNameResolution`), mais ni `NSR_HandleBadSource` (nouvelle resolution d'une
source muette, au plus toutes les 7 x 2^9 s), ni la directive `refresh`, ni `chronyc refresh` ne relancent la resolution d'un nom deja resolu, et un
`pool` garde au plus `maxsources` adresses au lieu d'en essayer le double. **Pourquoi ce n'est pas ferme** : `ntp_core.c` decide qu'une source est
mauvaise d'apres des compteurs que l'agent NTP partage ne tient pas.

### [netfilter] les programmes `iptables-legacy` manquent
Le paquet iptables de jammy enregistre `/usr/sbin/iptables-legacy` (priorite 10) a cote de `iptables-nft` (20) dans les groupes `iptables` et
`ip6tables` (postinst 1.8.7-1ubuntu5.2) ; `update-alternatives --display iptables` n'en montre qu'un (sonde
`probe-update-alternatives-of-dpkg-1-21.test.ts`). **Pourquoi ce n'est pas ferme** : legacy et nft tiennent deux jeux de tables distincts dans le
noyau, tous deux traverses par les paquets ; `LinuxIptablesManager` n'en tient qu'un, et poser les programmes sans le second jeu mentirait.

### [linux] `mail` : trois commandes de mailutils 3.14 ne sont pas portees

`edit`, `visual` (et les echappements `~e`, `~v`) ouvrent un editeur au milieu du dialogue, et `variable` imprime la table
descriptive des variables ; la commande repond `Unknown command` et l'aide ne les annonce pas. **Pourquoi ce n'est pas ferme** :
un dialogue (`RunningDialog`) ne sait rendre la main qu'a une question, pas a un autre programme plein ecran.


### [powershell] deux requetes web identiques dans une meme instruction

Entre deux requetes web identiques attendues dans une meme instruction, un effet de bord ne se voit pas dans la seconde
reponse (`latestReply`). **Pourquoi ce n'est pas ferme** : cela vient du rejeu des instructions, un chantier a part.

### [vrp] `ssh client first-time enable` est accepte et ignore

Mesure le 2026-12-23 : depuis un `router-huawei` neuf, `stelnet 10.0.0.2` accepte la
cle d'hote inconnue sans condition, et `RouterManagementService` jette
`ssh client first-time ...`. La reference Huawei (« SSH Configuration Commands »,
S220/S310 V600R023C00, lue par extraits de moteur de recherche) dit la fonction
desactivee par defaut : sans elle, le client STelnet echoue a la premiere connexion.

Bloque par l'autorite : les textes exacts de l'echec et des questions d'enregistrement
de la cle ne sont pas lisibles (`support.huawei.com` repond 403 aux acces automatises,
et les pages de `info.support.huawei.com` y renvoient). Deposer le PDF de la reference
AR dans `official_docs/` permet de le fermer.

### [oracle] Deux colonnes de sauvegarde ne suivent pas encore 19c, a cause du code RMAN et des labs

Mesure sur 19.3 (ora19) le 2026-12-24 en posant les vues `V$BACKUP_*_DETAILS` / `_SUMMARY`. (1) `V$RMAN_BACKUP_JOB_DETAILS.*_DISPLAY` rend `0.00K`
la ou `dbms_rcvman.num2displaysize` cadre sur neuf caracteres (`    0.00K`) ; `displayedSize` (`views/_backupDetails.ts`) le fait pour les nouvelles
vues. (2) `V$BACKUP_PIECE.COMPRESSED` et `V$BACKUP_SET_DETAILS.COMPRESSED` rendent toujours `NO` : l'evenement publie par
`src/terminal/subshells/rman/` a la fin d'un morceau ne porte pas la compression. **Pourquoi ce n'est pas ferme** : (1) elargit les colonnes
`FORMAT a8` ecrites dans `src/labs/rmanZeroToHero` et (2) se corrige dans `rman/**` ; ces deux repertoires etaient en cours de modification par
d'autres au moment de la mesure.

### [oracle] `oerr` se tait sur les codes que le simulateur ne connait pas

`oraus.msg` de 19.3 pese 6,3 Mo : `src/database/oracle/messages/errorMessageFile.json` ne porte que les entrees des codes cites par le simulateur, ses
tutoriels et ses docs, plus `dbv`, `lrm`, `nl` et `opw` en entier. Un autre code reel ne rend rien, la ou 19c rend son entree. **Pourquoi ce n'est pas
ferme** : le volume du fichier dans le paquet livre au navigateur.

### [oracle] Refus de syntaxe SQL dont le code ou le curseur differe encore de 19.3

Mesure le 2026-12-25 sur 19.3 (six corpus rejoues des deux cotes) ; l'instruction est refusee des deux cotes, seul le detail differe.
`ROW_NUMBER() OVER w` : ORA-30484 en 19.3, ORA-00923 ici. `(id = 1) IS TRUE` : ORA-00933 en 19.3, ORA-00908 ici. `DUMP(1 IS TRUE)` : ORA-00907 contre
ORA-00908. `JSON{...}` : ORA-40445 contre ORA-00923. `SELECT ... EXCEPT SELECT` : le curseur est sous le second `SELECT` en 19.3, sous `EXCEPT` ici.
Trois instructions sont acceptees ici et refusees en 19.3 : `WIDTH_BUCKET(date, 1, 10, 5)` (ORA-00932), `ABS((SELECT MAX(date) ...))` (ORA-00932) et
`CALL dbms_session.set_sql_trace(TRUE)` (ORA-06576). **Ce qui bloque** : l'analyseur decide le code au premier jeton fautif, ou Oracle poursuit
l'analyse ; il faut un typage des sous-requetes scalaires avant l'execution pour la deuxieme.

### [oracle] `dbv` : ce que le simulateur ne sait pas de ses blocs

Mesure sur 19.3 (captures cag9, cag22, cag23). Le simulateur garde l'image d'un fichier et les plages abimees, pas les octets de chaque bloc : les valeurs de
l'en-tete d'un bloc ecrase et les sommes de controle sont derivees de l'adresse du bloc, et le SCN de chaque page est celui du point de controle du fichier
(19c a un SCN par bloc). Un bloc 1 abime rend, dans 19c, toutes les pages suivantes `Bad header` avec un numero de fichier faux ; ici seul ce bloc est
declare corrompu. `dbv blocksize=512` sur un journal en ligne declare chaque page corrompue ou en flux dans 19c ; ici `start read (-1)`. **Pourquoi ce n'est
pas ferme** : il faudrait des blocs reels sur le disque simule.

### [oracle] Ce que les chapitres 8 a 22 du livre d'administration ont rencontre et n'ont pas ferme

Releve en decembre 2026 sur le conteneur 19.3 et sur le simulateur ; aucun chapitre ne s'appuie dessus. Pas ferme faute de temps ou parce que c'est un
chantier de sous-systeme, comme indique.
- **`DBMS_XPLAN.DISPLAY_CURSOR` manque** (ORA-00907 sur `format =>`), avec `GATHER_PLAN_STATISTICS`, E-Rows et A-Rows. L'executeur ne suit pas le plan : il
  ne sait pas ce que chaque operation a rendu. Le chapitre 18 le dit au lecteur. Chantier.
- **Rapport AWR** : `awrrpt.sql` et `DBMS_WORKLOAD_REPOSITORY.AWR_REPORT_TEXT` n'existent pas, et aucun instantane horaire n'est pris tout seul. Le chapitre 19
  le dit. Chantier.
- **Resource Manager** : `switch_time`, `switch_elapsed_time`, `CANCEL_SQL` (ORA-00040), `active_sess_pool_p1` et `max_idle_blocker_time` sont ranges et affiches, pas
  appliques. Il n'y a pas de processeur a partager dans la simulation, et `max_idle_blocker_time` demande une vraie file d'attente de verrous. `utilization_limit` : meme etat. Le chapitre 21 avertit le lecteur.
- **Chaines de calendrier** (`scheduler/CalendarEvaluator.ts`) : 16 des 420 expressions aleatoires capturees sur 19.3 ne donnent pas la meme reponse, listees dans
  `probe-oracle-calendar-strings-measured-on-19-3`. Onze tiennent plusieurs `BYTIME` : 19.3 ajoute alors une date qu'aucune clause ne permet. Cinq combinent `BYMONTH`
  et `WEEKLY`/`HOURLY` : 19.3 perd l'alignement en sautant des mois. La regle interne n'est pas documentee et les captures n'en donnent pas une seule.
- **Verrous de ligne** : un UPDATE en conflit dans un bloc PL/SQL ou par une connexion Oracle Net echoue tout de suite (ORA-00054) ; `WAIT n` rend ORA-30006
  sans attendre ; ORA-00060 n'est pas ecrit dans le journal d'alerte. L'executeur est synchrone.
- **Cout de l'optimiseur** : un parcours complet de 60 000 lignes coute 216 pour 223 en 19.3, sans part de CPU. Mesure aussi sur 19.3 : `id in (3,4)` sur une cle passe par `INLIST ITERATOR`,
  une auto-jointure sur la cle primaire est eliminee, `z like 'b%'` et `z <> 'c'` gardent toutes les lignes d'une colonne a une seule valeur, et les conjonctions d'un filtre sont triees
  par cout. Ici : parcours complet, `NESTED LOOPS`, 1 ligne, ordre du texte. Chantier : la formule de cout d'Oracle n'est pas publiee.
- **Vues et colonnes** : `V$UNDOSTAT` est vide ; `V$SYSTEM_EVENT` ne range pas toutes les classes d'attente.
  `DBMS_XPLAN.DISPLAY_CURSOR` n'imprime pas les sections `Query Block Name`, `Outline Data` et `Column Projection` des formats `ALL` et `ADVANCED` : le nom d'un bloc fusionne
  (`SEL$58A6D7F6`) est un hachage qu'Oracle ne publie pas. Avec `gather_plan_statistics` ou `STATISTICS_LEVEL = ALL`, les colonnes `Starts`, `A-Rows`, `A-Time` et `Buffers` manquent :
  l'executeur ne compte pas les lignes par operation du plan, il faut l'instrumenter. `DBA_UNDO_EXTENTS` montre les deux extensions d'une base neuve et ne grossit pas avec les transactions ; `DBA_SEGMENTS` ne liste
  pas les segments `TYPE2 UNDO` ; `V$LOCK` n'a pas le verrou `AE` (mode 4) que chaque session de 19.3 tient. Il faut un vrai stockage de l'annulation.
- **`DBMS_SPACE.SPACE_USAGE`** ne rend rien ; les segments d'index gardent la taille de pointe de la table apres `TRUNCATE` ou `MOVE`.
- **`CREATE DATABASE` / `DROP DATABASE`** : 19.3 rend ORA-01501 + ORA-01100 et ORA-01586 sur une base ouverte ; ici ORA-00900. `DROP DATABASE` demande un effacement reel des
  fichiers en `MOUNT EXCLUSIVE RESTRICT`. `ALTER TABLESPACE … RETENTION GUARANTEE` est range et affiche, pas applique : il n'y a pas de stockage de l'annulation a reserver.
- **`SELECT … AS OF`** dans les secondes qui suivent un CTAS rend ORA-01466.

### [oracle] DBMS_SESSION.SLEEP n'attend qu'a l'invite SQL*Plus
**Mesure** : `exec dbms_session.sleep(5)` tape dans un terminal retient l'invite cinq secondes et la file de travaux tourne pendant ce
temps. Deux chemins rendent la main tout de suite : un script (`sqlplus … <<EOF`, `@fichier` lance par `executeCommand`), et un SLEEP
appele DANS une procedure stockee ou une fonction. **Bloque par** : ces deux chemins sont synchrones de bout en bout
(`settle(processLineSliced(…, Infinity))` et `PlsqlInterpreter.drive`) ; les faire attendre demande de rendre l'appel d'un
sous-programme et le flux d'un script interruptibles, un chantier a l'echelle du moteur.

### [oracle] CREATE EDITION et CREATE ROLLBACK SEGMENT sont inconnus du simulateur

**Mesure** (19.3 reelle) : `create rollback segment rzz` repond `Rollback segment created.`, `create edition ezz` repond `Edition created.` et `alter session set
edition = ezz` change `SYS_CONTEXT('USERENV','CURRENT_EDITION_NAME')`. Le simulateur refuse les deux creations en `ORA-00901` et les suppressions en `ORA-00950`.
**Pourquoi ce n'est pas ferme** : une edition demande de versionner chaque vue, synonyme et unite PL/SQL. Un chantier par objet, a mener dans son propre lot.

## [oracle-xml-leftovers] What the XML functions still do not answer like 19.3

Measured on 19.3 (scripts lj, lk): `xmlparse(content '<a' wellformed)` fails with OCI-31011 when the value is printed, the simulator raises ORA-31011; the generated `<?xml encoding=...?>` names the database character set of the measured server (US-ASCII), the simulator writes UTF-8. Not closed: WELLFORMED needs an unparsed XMLTYPE value (a value is its text here), and only one database character set was measured.

- `openssl s_client -security_debug` and `-security_debug_verbose` are accepted and print nothing. Measured on openssl 3.0.13: every line is one call of the libssl security callback (`security_callback_debug`, apps/lib/s_cb.c), and the number and the order of the lines are the internal call order of libssl (the version is asked three times, the cipher list is walked several times). Not closed because reproducing it means porting the call graph of ssl/t1_lib.c and ssl/statem, not one command. `-dtls*` ends in a refused connection: the simulator has no DTLS stack (a subsystem of its own).
- `openssl s_server`: `-unix` and `-dtls*` are refused in the simulator's own words (no stream socket of the UNIX domain behind the TLS engine, no DTLS stack); `-nextprotoneg` (NPN), `-serverinfo`, `-stateless` (cookie of the HelloRetryRequest), `-strict` (certificate checks of tls1_check_chain), `-security_debug` are read and have no effect. Each one is an extension of the TLS engine, not of the command.
- `openssl s_server -srpvfile`: the SRP suites are listed by `openssl ciphers` and never negotiated. Measured on openssl 3.0.13: the real server ends in a segmentation fault at the first ClientHello of an SRP client (three runs out of three, known and unknown user), because `set_up_srp_verifier_file` (apps/lib/tlssrp_depr.c, the same text in 3.0.2) hands the library the address of one of its own parameters. There is no exchange to compare with, so none is written; the simulated server answers `no shared cipher`.

### [windows] Ce que des ports ouverts d'un controleur de domaine ne font pas encore

Releve le 2026-12-26. 464 (changement de mot de passe Kerberos, RFC 3244) et 9389 (services web d'annuaire) ecoutent, appartiennent au bon processus et
se ferment avec leur service, mais n'echangent rien ; 138 (datagrammes NetBIOS) recoit sans repondre, et le nom `<1B>`/`<1D>` d'un explorateur de reseau
n'existe pas. Les regles SORTANTES du groupe `Active Directory Domain Services` et le groupe `DNS Service` ne sont pas crees : leurs noms internes
n'ont pas ete trouves dans une source publique. **Pourquoi ce n'est pas ferme** : trois protocoles entiers (kpasswd, MS-WSDS,
MS-MAIL/BROWSER) et des noms de regles sans source.
