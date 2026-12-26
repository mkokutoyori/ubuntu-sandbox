## Prendre le pouls : SNMP

Les journaux racontent ce qui **est arrivé**. Mais personne n'écrit au journal « je vais bien ». Pour savoir qu'une liaison se remplit doucement, ou qu'une prise accumule les erreurs, il faut *aller demander*, régulièrement.

« Comme Firmin et sa ronde », dit Adèle. Exactement comme Firmin.

### Des questions numérotées

**SNMP** (*Simple Network Management Protocol*) permet à un superviseur d'interroger les équipements. Chaque information a un numéro, un **OID**, rangé dans un immense arbre commun à tous les constructeurs. `1.3.6.1.2.1.1.5.0`, c'est « comment t'appelles-tu ? », sur un routeur Cisco comme sur une imprimante.

Les vieilles versions, 1 et 2c, se contentent d'un mot de passe en clair appelé **communauté**. Par habitude, c'est souvent `public`. Essayons :

{{step:ch23-silence}}

Pas de réponse, et c'est très bien : rien n'est configuré, donc rien ne parle. Gardez cette commande pour vos audits, elle réserve des surprises.

::: remember
SNMPv2c est le Telnet de la supervision : tout en clair, mot de passe compris. Nous n'emploierons que la **version 3**, qui identifie et chiffre.
:::

### Un veilleur, avec le strict nécessaire

{{step:ch23-agent}}

De bas en haut :

- `snmp-server user veilleur …` : un utilisateur, avec **deux** secrets, l'un pour prouver qui il est (SHA), l'autre pour chiffrer (AES) ;
- `snmp-server group SURVEILLANTS v3 priv` : un groupe qui **exige** le chiffrement (`priv`), et qui n'a qu'une vue de lecture ;
- `access 10` : et seulement depuis le serveur.

Aucune vue d'écriture. Car SNMP sait aussi **modifier** un équipement, et presque personne n'en a besoin.

{{step:ch23-agent-lu}}

::: info
La ligne `snmp-server user` n'apparaît pas dans `show running-config` : ses secrets sont transformés avec l'identifiant propre à la machine, puis rangés à part. D'où `show snmp user`, et d'où la nécessité de recréer l'utilisateur quand on remplace un équipement.
:::

### La ronde

{{step:ch23-get}}

{{step:ch23-interfaces}}

`snmpwalk` parcourt toute une branche : les noms des interfaces, puis leur état (`1` pour allumée, `2` pour éteinte). Un superviseur comme Zabbix, LibreNMS ou Centreon fait cela toutes les cinq minutes, trace des courbes, et vous écrit quand l'une d'elles dérape.

### Et les curieux ?

Un mauvais secret :

{{step:ch23-faux}}

Le bon secret, mais sans chiffrer :

{{step:ch23-sans-chiffrer}}

Les bons secrets, en chiffrant, mais depuis une autre machine, *la vôtre* :

{{step:ch23-ailleurs}}

Trois portes, trois refus. Le dernier est le plus discret : l'équipement ne répond même pas.

### Quand l'équipement appelle

Faire sa ronde toutes les cinq minutes laisse quatre minutes cinquante d'ignorance. Un équipement peut aussi **appeler de lui-même** : c'est une *trap*.

{{step:ch23-commutateur}}

Le serveur doit savoir déchiffrer ces appels. En SNMPv3, la clé dépend de l'identifiant de la machine qui parle :

{{step:ch23-moteur}}

{{step:ch23-recepteur}}

{{step:ch23-debranche}}

{{step:ch23-alerte}}

C'est cette alerte qui, demain, fera sonner votre téléphone.

{{step:ch23-rebranche}}

### Exercice

Installez le veilleur sur `SW-COEUR`, `SW-ATELIER` et `R-SECOURS`, puis demandez leur nom aux cinq équipements en une seule commande.

::: info
**Correction.**

{{step:ch23-ex-coeur}}

{{step:ch23-ex-atelier}}

{{step:ch23-ex-secours}}

{{step:ch23-ex-tournee}}

Cinq équipements, cinq noms. Un superviseur ne fait pas autre chose, mais il n'oublie jamais et ne dort pas.
:::

### En résumé

- Les journaux disent ce qui arrive ; SNMP mesure ce qui **est**.
- Version 3 uniquement, avec `priv` : identité et chiffrement.
- Lecture seule, et depuis le serveur de supervision seulement.
- Les *traps* préviennent tout de suite ; la ronde rattrape ce qu'elles manquent.
- Essayez `public` chez vous. Aujourd'hui.
