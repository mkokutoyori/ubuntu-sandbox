# Partie 3 : Services réseau et inspection {.part}

::: part-intro
Un pare-feu ne fait pas que filtrer : c'est aussi, très souvent, le serveur qui distribue les adresses, répond aux questions de nom et donne l'heure. Dans cette partie, nous allons d'abord rendre le réseau **autonome** avec DHCP, DNS et NTP, puis nous irons **regarder à l'intérieur des paquets** : filtrage web, filtrage de fichiers et état des bases de signatures.
:::

## DHCP, DNS et NTP : un réseau autonome

Jusqu'ici, nous avons donné à la main une adresse à chaque machine. Pour trois postes, cela va. Pour cinquante, c'est un cauchemar, et pour des visiteurs qui branchent leur ordinateur dans la salle de réunion, c'est tout simplement impossible. Il nous faut trois services d'infrastructure, que le FortiGate sait fournir lui-même :

| Service | Question à laquelle il répond |
|---------|-------------------------------|
| **DHCP** | « Quelle adresse dois-je prendre ? » |
| **DNS** | « Quelle est l'adresse de `srv-web.brumevent.local` ? » |
| **NTP** | « Quelle heure est-il ? » |

Souvenez-vous : la salle de réunion est branchée sur `port3`, avec le poste `PC-SALLE`. Ce poste n'a encore aucune adresse :

{{step:ch11-avant-dhcp}}

La ligne `inet` manque : l'interface est en marche, sans adresse. Réglons cela.

### DHCP : distribuer les adresses

**DHCP** (*Dynamic Host Configuration Protocol*) est le protocole par lequel un poste qui arrive sur le réseau demande une adresse. Le dialogue tient en quatre messages, que l'on retient par le sigle **DORA** :

1. **D**iscover : le poste crie sur le réseau « y a-t-il un serveur DHCP ? » (en diffusion, car il n'a encore aucune adresse) ;
2. **O**ffer : le serveur répond « je te propose `192.168.30.100` » ;
3. **R**equest : le poste répond « d'accord, je prends celle-là » ;
4. **A**cknowledge : le serveur confirme et précise la **durée du bail** (*lease*).

Un serveur DHCP FortiOS se configure dans `config system dhcp server`. On lui dit sur quelle interface écouter, quelle plage distribuer, et quels paramètres donner en plus de l'adresse (passerelle, masque, serveurs DNS) :

{{step:ch11-dhcp}}

Les paramètres importants :

- `interface "port3"` : le serveur écoute sur cette interface seulement ;
- `config ip-range` : la plage de 192.168.30.100 à 192.168.30.199 ;
- `default-gateway` : la passerelle qui sera annoncée aux clients : le FortiGate lui-même ;
- `lease-time 86400` : le bail dure 86 400 secondes, soit un jour ;
- `dns-service default` : les clients recevront les serveurs DNS **que le FortiGate utilise lui-même** (ceux de `config system dns`). Avec `dns-service local`, ils recevraient l'adresse du FortiGate, qui répondrait alors à leurs questions.

Voyons le résultat côté client. `dhclient` est le client DHCP de Linux ; l'option `-v` affiche les échanges :

{{step:ch11-dhclient}}

Reconnaissez-vous le dialogue DORA ? `DHCPDISCOVER`, `DHCPOFFER`, `DHCPREQUEST`, `DHCPACK`. Le poste a reçu l'adresse `192.168.30.100`, une route par défaut via `192.168.30.1`, et la durée de renouvellement (la moitié du bail).

::: remember
Un serveur DHCP est un **point de confiance**. Quiconque branche un petit routeur sauvage sur votre réseau et répond plus vite que lui peut détourner vos postes vers sa propre passerelle. Sur les ports ouverts au public, on active des protections (DHCP snooping sur les commutateurs) : votre auditeur vérifiera qu'elles existent.
:::

### Réserver une adresse

Certaines machines doivent toujours recevoir la même adresse (une imprimante, un point d'accès) sans qu'on les configure à la main : on fait une **réservation** : « la machine qui a *cette* adresse MAC reçoit *toujours* cette adresse IP ». Il nous faut d'abord l'adresse MAC du poste :

{{step:ch11-mac}}

Créons la réservation, et vidons les baux en cours pour que le poste redemande une adresse :

{{step:ch11-reservation}}

{{step:ch11-dhclient-reserve}}

Regardez bien la séquence : le poste tente d'abord de renouveler son ancienne adresse (`.100`), le serveur répond `DHCPNAK` (« non, tu n'as plus droit à celle-ci »), et le poste recommence tout le dialogue DORA pour recevoir `192.168.30.50`, l'adresse réservée.

### DNS : les noms plutôt que les numéros

Personne ne retient `192.168.20.10`. On préfère `srv-web.brumevent.local`. Le **DNS** (*Domain Name System*) est l'annuaire qui traduit un nom en adresse. Un FortiGate joue ici deux rôles :

- **client DNS** : il a lui-même besoin de résoudre des noms (par exemple pour joindre un service Fortinet) : on lui indique ses serveurs avec `config system dns` ;
- **serveur DNS** : il répond aux questions des postes, soit en répondant depuis une **zone locale** (`dns-database`) qu'on lui a décrite, soit en les relayant vers un serveur amont.

Nous allons faire les trois : indiquer les serveurs amont, activer le service sur `port3`, et créer une petite zone locale `brumevent.local` :

{{step:ch11-dns}}

Le `mode` du serveur décide de ce qu'il fait d'une question :

| Mode | Il consulte la zone locale ? | Il relaie le reste ? |
|------|------------------------------|----------------------|
| `recursive` | oui (les zones `shadow`, à usage interne) | oui, aux serveurs de `config system dns` |
| `forward-only` | **non**, il relaie tout | oui |
| `non-recursive` | oui (les zones `public` seulement) | non, il refuse |

::: warning
Le piège classique : on décrit une belle zone locale, on laisse l'interface en `forward-only`, et le nom reste introuvable. La zone n'est pas en cause, elle n'est simplement **jamais consultée**.
:::

Et pour tester, depuis le poste de la salle, nous interrogeons le FortiGate avec `dig` (l'outil standard d'interrogation DNS) :

{{step:ch11-dig}}

Lisez la réponse : dans `ANSWER SECTION`, `srv-web.brumevent.local` a pour adresse `192.168.20.10`. Le FortiGate l'a trouvée dans sa zone locale, sans rien demander à personne. Dans les `flags`, `ra` (*recursion available*) dit qu'il sait aussi chercher ailleurs pour nous.

::: info
Pourquoi `set authoritative disable` ? Une zone **autoritaire** prétend tout savoir de son domaine : un nom qu'elle ne contient pas est déclaré inexistant. Ici, un nom absent de la zone est relayé aux serveurs amont. C'est le bon choix quand la zone locale ne fait que **compléter** un domaine qui existe aussi ailleurs.
:::

### NTP : l'heure juste

L'heure est une donnée de sécurité. Sans heure fiable, impossible de corréler les journaux de plusieurs équipements, de valider un certificat (qui n'est valable que pendant une période), ou de prouver à un auditeur *quand* quelque chose s'est produit. Le protocole **NTP** synchronise l'horloge sur un serveur de référence :

{{step:ch11-ntp}}

`synchronized: no` : normal, car notre serveur « Internet » ne fournit pas de service de temps (`unreachable`, `no data`). Sur un vrai réseau, on pointerait vers des serveurs de temps publics ou internes.

::: warning
Un pare-feu dont l'horloge dérive produit des journaux inutilisables en justice ou en audit. Vérifier la synchronisation NTP des équipements de sécurité fait partie de toute revue sérieuse.
:::

### Exercices

1. Une imprimante de la salle de réunion, d'adresse MAC `02:00:00:aa:bb:cc`, doit toujours recevoir `192.168.30.60`. Écrivez la réservation. L'adresse est hors de la plage distribuée : est-ce gênant ?
2. Un poste obtient bien une adresse, mais n'affiche aucun site ; `ping 198.51.100.10` répond. Quel service soupçonnez-vous, et comment le confirmez-vous ?
3. Deux équipements ont quatre minutes d'écart. Racontez en deux phrases pourquoi l'enquête sur un incident devient impossible.

::: summary
- Le FortiGate peut être **serveur DHCP** (`config system dhcp server`), avec plage, passerelle, durée de bail et réservations par adresse MAC.
- Le dialogue DHCP s'appelle **DORA** : Discover, Offer, Request, Acknowledge.
- Il est **client DNS** (`config system dns`) et **serveur DNS** (`config system dns-server`), avec une zone locale (`config system dns-database`). En mode `forward-only`, cette zone est ignorée.
- **NTP** (`config system ntp`) maintient une heure fiable, indispensable à la corrélation des journaux.
:::
