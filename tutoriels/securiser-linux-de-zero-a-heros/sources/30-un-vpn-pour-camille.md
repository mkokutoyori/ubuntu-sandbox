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

{{step:ch30-dehors}}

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

{{step:ch30-installer-serveur}}

{{step:ch30-installer-portable}}

### Deux clés chacun

WireGuard fonctionne comme les clés SSH du chapitre 11, en plus court : chaque machine a une clé **privée**, qui ne la quitte jamais, et une clé **publique**, que l'on donne à l'autre. Pas de mot de passe, pas de certificat, pas de compte.

Sur le serveur :

{{step:ch30-cles-serveur}}

Prenons les lignes dans l'ordre. `umask 077`, vu au chapitre 7, retire tous les droits au groupe et aux autres : les fichiers créés ensuite ne seront lisibles que par `root`. `wg genkey` tire une clé privée au hasard. `wg pubkey` lit une clé privée et en déduit la publique : c'est à sens unique, comme toujours en cryptographie asymétrique. Une clé tient en 44 caractères, assez peu pour être dictée au téléphone.

Même chose sur l'ordinateur de Camille :

{{step:ch30-cles-portable}}

::: info
Vos clés seront différentes des miennes, et de celles de tous les autres lecteurs : c'est tout l'intérêt. Dans les commandes qui suivent, remplacez les miennes par les vôtres.
:::

### Le côté serveur

La configuration d'un tunnel tient dans un fichier, `/etc/wireguard/wg0.conf`. Le nom du fichier donne le nom de l'interface : `wg0`. On y colle la clé **publique** du portable :

{{step:ch30-conf-serveur}}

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

{{step:ch30-demarrer-serveur}}

`umask 027` remet le réglage habituel de la clinique : sans cela, tous les fichiers que `root` créerait dans ce terminal resteraient invisibles aux autres. `wg`, tapé seul, affiche l'état des tunnels, en cachant la clé privée. La carte `wg0` existe, le serveur écoute sur le port `51820`, et il attend.

### Ouvrir juste ce qu'il faut

Il écoute, mais personne ne peut lui parler : le pare-feu et le routeur font leur travail. Il nous faut **deux** ouvertures sur le serveur :

{{step:ch30-ufw}}

La première laisse arriver le tunnel lui-même : le port UDP 51820, depuis partout, car l'adresse de Camille change au gré de sa connexion. La seconde concerne ce qui **sort** du tunnel : `in on wg0`, c'est-à-dire « par la prise du tunnel », et seulement vers SSH. Un VPN n'est pas une raison de tout ouvrir : Camille a besoin du port 22, elle aura le port 22. Et comme le chapitre 17 l'a recommandé, chaque règle porte son commentaire.

Au routeur, une ligne de plus dans la liste `DEPUIS-INTERNET` du chapitre 18, glissée au bon endroit grâce à son numéro :

{{step:ch30-routeur}}

`27`, donc avant le `deny ip any any log` qui termine la liste. Si nous l'avions ajoutée sans numéro, elle serait passée après, et n'aurait jamais servi.

### Le côté portable

Le fichier de Camille est le miroir de celui du serveur, avec une ligne de plus :

{{step:ch30-conf-portable}}

`Endpoint` donne l'adresse où trouver l'autre bout. Le serveur n'en a pas besoin : il apprendra celle de Camille quand elle appellera. Et `wg-quick up` montre, précédées de `[#]`, les commandes qu'il tape à votre place : créer la carte, y charger les clés, lui donner son adresse, l'allumer. Rien de magique.

Notez aussi ce que `AllowedIPs` veut dire de ce côté : seul le réseau `10.8.0.0/24` passe par le tunnel. Quand Camille regarde une vidéo, elle ne traverse pas la clinique. Avec `0.0.0.0/0`, **tout** son trafic y passerait : c'est ce que l'on fait dans un hôtel dont on se méfie.

L'instant de vérité :

{{step:ch30-ping}}

`latest handshake: 2 seconds ago` : les deux machines se sont serré la main. Cette ligne est le premier endroit où regarder quand un tunnel ne marche pas. Si elle est absente, le tunnel ne s'est **jamais** établi : mauvaise clé, mauvais port, ou pare-feu.

### Que voit un curieux ?

Faisons parler `tcpdump`, notre vieil ami du chapitre 15. Il écoute la **vraie** carte du serveur, pendant que Camille envoie dans le tunnel un `ping` qui répète le mot « Moka » (`4d6f6b61` en hexadécimal) :

{{step:ch30-ecoute-lancer}}

{{step:ch30-ecoute-parler}}

{{step:ch30-ecoute-lire}}

Un curieux placé sur le chemin sait que deux adresses se parlent, quand, et en quelle quantité. C'est tout. Il ne voit ni que ce sont des `ping`, ni les adresses `10.8.0.x`, et le mot « Moka » n'apparaît **zéro** fois.

Et le pirate, que voit-il s'il frappe à la porte ?

{{step:ch30-silence}}

`open|filtered` : « soit c'est ouvert, soit c'est filtré, je n'en sais rien ». WireGuard ne répond qu'à ceux dont il connaît la clé. Aux autres, il n'envoie ni refus, ni message d'erreur, ni bonjour : rien. Vu d'Internet, cette porte **n'existe pas**. Comparez avec la bannière d'un serveur SSH.

### Entrer dans la clinique

Le tuyau est posé. Il reste à passer dedans avec SSH, et chacun de nos verrous précédents a son mot à dire. D'abord une clé SSH pour ce nouvel ordinateur. **Une clé par machine** : le jour où l'une est volée, on n'en change qu'une.

{{step:ch30-cle-ssh}}

Camille l'autorise depuis son poste de la clinique, où elle a déjà accès :

{{step:ch30-autoriser}}

Voici où sert l'idée de tout à l'heure. Le mot `from="10.8.0.2"`, devant la clé, ajoute une condition : cette clé n'est acceptée que si l'on arrive de l'adresse `10.8.0.2`. Or cette adresse ne s'obtient qu'avec la clé WireGuard. Voler la clé SSH ne suffit plus : il faut aussi le tunnel.

La liste `AllowUsers` du chapitre 14, elle, ne connaît encore que le réseau de la clinique :

{{step:ch30-allowusers}}

Et maintenant :

{{step:ch30-entrer}}

Camille est entrée. La variable `SSH_CONNECTION` raconte le voyage : de `10.8.0.2` vers `10.8.0.1`, par le tunnel. Et par la grande porte ?

{{step:ch30-direct}}

Toujours rien. Nous avons donné un accès sans ouvrir SSH à qui que ce soit.

Dernier détail pratique : que le tunnel se rallume tout seul au démarrage de l'ordinateur.

{{step:ch30-demarrage}}

::: warning
Un VPN prolonge votre réseau jusque chez quelqu'un. L'ordinateur qui se trouve au bout doit donc être aussi soigné que ceux de la clinique : disque chiffré, mises à jour, écran verrouillé. Le jour où cet ordinateur est perdu, il faut savoir couper son accès en une minute. Nous le ferons, au chapitre 36.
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
