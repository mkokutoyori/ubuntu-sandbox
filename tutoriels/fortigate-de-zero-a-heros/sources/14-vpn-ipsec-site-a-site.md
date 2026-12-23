# Partie 4 : Relier les sites et les personnes {.part}

::: part-intro
La Caisse de Brumevent ouvre une petite agence à Valmont. Il faut que les deux sites se parlent comme s'ils étaient dans le même bâtiment, sans que rien de ce qu'ils s'échangent ne soit lisible sur Internet. Dans cette partie, nous allons construire un **tunnel chiffré** entre deux FortiGate, apprendre à le dépanner, puis ouvrir l'accès à deux télétravailleurs, l'une sous Linux, l'autre sous Windows.
:::

## Le VPN IPsec entre deux sites

Imaginez que vous deviez envoyer chaque jour des documents confidentiels à l'agence de Valmont. Vous pourriez les confier à La Poste dans une enveloppe ordinaire : n'importe quel facteur pourrait les lire. Ou bien vous pourriez les enfermer dans une **mallette à cadenas** dont seuls les deux sites possèdent la clé, et confier la mallette au facteur. Il la transporte sans pouvoir l'ouvrir.

Un **VPN** (*Virtual Private Network*) est cette mallette : un **tunnel chiffré** qui traverse un réseau public (Internet) en le rendant invisible. Et **IPsec** est la famille de protocoles qui fabrique le tunnel entre deux équipements.

### Notre nouvelle agence

Vous l'aviez aperçue au chapitre 2 : le laboratoire contient aussi l'agence de Valmont, un second FortiGate, `FGT-02`, relié à l'opérateur, et un poste `PC-VALMONT` (`10.50.0.10`) dans le réseau `10.50.0.0/24`. Ce FortiGate est neuf : il faut d'abord lui donner le minimum, comme nous l'avons fait pour `FGT-01` :

{{step:ch14-valmont-base}}

Avant de construire un tunnel, on vérifie que les deux extrémités **se voient** à travers Internet : un tunnel ne peut pas être monté entre deux machines qui ne se joignent pas.

{{step:ch14-ping-valmont}}

Et les deux réseaux privés, eux, ne se voient pas. Essayons depuis le poste d'administration :

{{step:ch14-avant-tunnel}}

`Destination Net Unreachable` vient du routeur de l'opérateur (`203.0.113.1`) : le paquet a pris la route par défaut, sorti vers Internet, et l'opérateur ne connaît pas `10.50.0.0/24`. Normal : c'est un réseau **privé**.

### Comment se monte un tunnel IPsec

Le dialogue entre les deux FortiGate se fait en **deux phases** (avec IKE, *Internet Key Exchange*) :

| Phase | Rôle | Analogie |
|-------|------|----------|
| **Phase 1** | les deux équipements **s'identifient** mutuellement et créent un canal sécurisé pour discuter | deux diplomates vérifient leurs accréditations |
| **Phase 2** | ils négocient **ce qui sera protégé** (quels réseaux) et créent le tunnel pour les données | ils décident quels documents voyageront dans la mallette |

La phase 1 s'appuie sur un **secret partagé** (la *pre-shared key*, ou PSK) : une phrase connue des deux côtés seulement, qui prouve l'identité. La phase 2 décrit des **sélecteurs** : « le trafic de `192.168.10.0/24` vers `10.50.0.0/24` passe par ce tunnel ».

::: remember
Les deux côtés doivent être **miroirs** : même secret, mêmes algorithmes, et des sélecteurs inversés (ce qui est « source » chez l'un est « destination » chez l'autre). La quasi-totalité des pannes de VPN vient d'une asymétrie entre les deux configurations.
:::

### La phase 1

Elle se configure sur chaque FortiGate. Sur `FGT-01`, la passerelle distante est `FGT-02` (`203.0.113.6`) :

{{step:ch14-p1-brumevent}}

Lisons les paramètres :

- `interface "wan1"` : le tunnel se monte à travers cette interface ;
- `ike-version 2` : la version moderne du protocole d'échange de clés ;
- `remote-gw` : l'adresse de l'autre bout ;
- `psksecret` : le secret partagé. Remarquez que FortiOS l'affiche **chiffré** (`ENC ...`) : le secret n'apparaît jamais en clair dans une configuration ;
- `proposal aes256-sha256` : les algorithmes acceptés (chiffrement AES 256 bits, intégrité SHA-256) ;
- `dhgrp 14` : le groupe Diffie-Hellman, pour générer les clés sans jamais les transmettre ;
- `dpd on-idle` : la détection d'un pair disparu (*dead peer detection*).

Côté `FGT-02`, c'est le même réglage, avec l'adresse de `FGT-01` (`203.0.113.2`) comme passerelle distante :

{{step:ch14-p1-valmont}}

::: warning
Un mot de passe « partagé » reste un secret : choisissez une phrase longue et aléatoire, jamais le nom de l'entreprise. Pour un auditeur, une clé pré-partagée faible ou jamais renouvelée est une constatation classique. Les certificats sont une alternative plus robuste.
:::

### La phase 2

Elle décrit **ce qui passe dans le tunnel**. Sur `FGT-01`, le trafic du réseau de Brumevent (`192.168.10.0/24`) vers celui de Valmont (`10.50.0.0/24`) :

{{step:ch14-p2-brumevent}}

Sur `FGT-02`, les sélecteurs sont inversés :

{{step:ch14-p2-valmont}}

### Le tunnel est une interface

C'est le point qui surprend le plus : une fois la phase 1 déclarée, FortiOS crée une **interface virtuelle** portant le nom du tunnel (`VPN-Valmont`). On l'utilise ensuite **comme n'importe quelle interface** : dans une route et dans une politique.

Trois choses à écrire de chaque côté :

1. un **objet adresse** pour le réseau distant ;
2. une **route** vers ce réseau, qui sort par l'interface du tunnel : c'est elle qui envoie les paquets dans la mallette ;
3. **deux politiques**, une dans chaque sens : le tunnel est une interface comme une autre, le refus implicite s'y applique.

{{step:ch14-objets-routes-brumevent}}

{{step:ch14-objets-routes-valmont}}

### Le moment de vérité

Depuis le poste d'administration de Brumevent, un ping vers le poste de Valmont :

{{step:ch14-ping-tunnel}}

Ça passe ! Remarquez le `ttl=62` : le paquet a traversé deux FortiGate. Le tunnel s'est monté tout seul : avec `auto-negotiate`, le FortiGate négocie la phase 2 de lui-même. Sans cette option, il attend le premier paquet à envoyer dans le tunnel. Vérifions l'état :

{{step:ch14-resume-tunnel}}

`selectors(total,up): 1/1` : un sélecteur déclaré, un sélecteur actif. Si vous lisez `1/0`, la phase 1 est peut-être montée mais pas la phase 2. Les compteurs `rx` et `tx` montrent les paquets qui ont réellement traversé.

Pour le détail négocié :

{{step:ch14-detail-tunnel}}

On y retrouve les sélecteurs (`src` et `dst`), l'algorithme réellement négocié (`enc=aes256-sha256`), la durée de vie des clés (`life=43200`, soit 12 heures : les clés sont renouvelées régulièrement), et `pfs=enabled` (*perfect forward secrecy* : la compromission d'une clé ne permet pas de déchiffrer le passé).

Enfin, la preuve que les données sont bien chiffrées : un sniffer sur l'interface **publique** ne montre que du trafic ESP (le protocole de chiffrement d'IPsec), jamais l'ICMP en clair :

{{step:ch14-sniffer-esp}}

`ip-proto-50` est ESP. L'opérateur voit passer des paquets entre `203.0.113.2` et `203.0.113.6`, sans rien pouvoir lire de leur contenu.

### Exercices

1. Les deux agences ont pour réseau local `192.168.10.0/24`. Le tunnel peut-il fonctionner ? Que proposez-vous ?
2. `get vpn ipsec tunnel summary` affiche `selectors(total,up): 1/0`. La phase 1 est montée. Où cherchez-vous l'erreur ?
3. Le tunnel est monté, `selectors(total,up): 1/1`, mais aucun ping ne passe. Citez les deux oublis classiques.

::: summary
- Un **VPN IPsec** construit un tunnel chiffré entre deux équipements à travers Internet.
- La **phase 1** (IKE) authentifie les pairs par un secret partagé ou des certificats ; la **phase 2** décrit les réseaux protégés (**sélecteurs**) et crée le tunnel.
- Les deux côtés doivent être **miroirs** : mêmes algorithmes, même secret, sélecteurs inversés.
- Le tunnel est une **interface virtuelle** ; on écrit une **route** et **deux politiques** (une par sens) qui l'utilisent.
- `get vpn ipsec tunnel summary` donne l'état (`selectors(total,up)`), `diagnose vpn tunnel list` le détail négocié.
- Sur l'interface publique, on ne voit que de l'ESP : le trafic est chiffré.
:::
