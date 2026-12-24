# Partie 2 : Le cœur du pare-feu {.part}

::: part-intro
Notre FortiGate a des adresses et une route, mais il refuse encore tout. Dans cette deuxième partie, nous allons lui apprendre le vocabulaire de l'entreprise (les **objets**), écrire les **politiques de sécurité** qui décident qui peut parler à qui, **traduire les adresses** pour sortir sur Internet et publier un serveur, et enfin apprendre à **observer** ce que fait le pare-feu pour comprendre ses décisions.
:::

## Les objets : donner un nom aux choses

Imaginez une règle de sécurité écrite ainsi : « autoriser `192.168.10.10`, `192.168.10.11` et `192.168.10.34` à joindre `198.51.100.10` sur le port `443` ». Dans trois mois, qui saura dire ce que sont ces adresses ? Et si le serveur change d'adresse, combien de règles faudra-t-il rechercher et corriger ?

FortiOS propose une meilleure façon : on **nomme** chaque chose une fois, puis on utilise le nom partout. Ces noms s'appellent des **objets**. Une règle devient lisible comme une phrase : « autoriser `POSTES-SENSIBLES` à joindre `SRV-WEB-prive` en `HTTPS` ». Et quand le serveur déménage, on change **un seul objet** ; toutes les règles qui l'utilisent suivent.

::: remember
Un bon administrateur ne met jamais d'adresse « en dur » dans une règle. Il crée un objet qui porte un nom parlant, et utilise ce nom.
:::

### Les objets adresse

Un **objet adresse** désigne une machine, un réseau, une plage ou un nom de domaine. Créons les nôtres :

{{step:ch6-adresses}}

Chaque objet est une entrée de la table `firewall address`. Le type le plus courant est le `subnet` : une adresse et un masque. Un hôte unique se note avec le masque `255.255.255.255` (c'est-à-dire un `/32`). On peut aussi ajouter un commentaire : n'hésitez pas, c'est pour votre futur vous.

Le FortiGate est livré avec quelques objets prédéfinis, dont le plus célèbre : `all`, qui désigne n'importe quelle adresse. Relisons notre objet :

{{step:ch6-show-adresse}}

Les autres types d'objets adresse que vous croiserez :

| Type | Désigne | Exemple |
|------|---------|---------|
| `subnet` | un réseau ou une machine | `192.168.10.0 255.255.255.0` |
| `iprange` | une plage d'adresses | de `192.168.10.100` à `192.168.10.200` |
| `fqdn` | un nom de domaine, résolu par DNS | `www.example.com` |
| `geography` | un pays | `FR` |

### Les groupes d'adresses

Quand plusieurs adresses jouent le même rôle, on les rassemble dans un **groupe** :

{{step:ch6-groupe}}

Désormais, une seule règle écrite avec `POSTES-SENSIBLES` couvre la comptabilité et l'administrateur ; ajouter un troisième poste revient à ajouter un membre au groupe.

### Les services

Un **service** est la description d'une conversation : un protocole et des ports. FortiOS en connaît des dizaines : `HTTP` (TCP 80), `HTTPS` (TCP 443), `DNS` (TCP et UDP 53), `SSH` (TCP 22), `PING`, etc. Voyons à quoi ressemble celui du web chiffré, avec toutes ses valeurs :

{{step:ch6-service-predefini}}

On y lit `tcp-portrange 443` : c'est tout ce qui compte. Et si votre application utilise un port exotique, on crée un service **personnalisé** :

{{step:ch6-service}}

::: info
Une règle écrite avec le service `ALL` autorise *tous* les protocoles et tous les ports. C'est pratique en laboratoire et dangereux en production : à l'audit, un `service ALL` appelle toujours la question « pourquoi ? ».
:::

### Les plannings

Une règle peut n'être valable que pendant certaines heures. On le décrit avec un **planning** (*schedule*) : récurrent (jours et heures de la semaine) ou ponctuel (une date de début et de fin). Le planning prédéfini `always` signifie « toujours ».

{{step:ch6-planning}}

### Nommer correctement

Une dernière recommandation, d'expérience : adoptez une **convention de nommage** et tenez-vous-y. Par exemple, dans ce cours :

- adresses d'un hôte : le nom de la machine (`PC-ADMIN`) ;
- réseaux : le rôle (`LAN-Postes`) ;
- groupes : un nom en majuscules qui dit l'usage (`POSTES-SENSIBLES`) ;
- politiques : `ORIGINE-vers-DESTINATION` (`LAN-vers-Internet`).

Un nom comme `Objet-test-2-copie` est le premier signe d'un pare-feu mal tenu.

### Exercices

1. Le prestataire de la climatisation se connecte depuis les adresses `198.51.100.20` à `198.51.100.29`, en TCP 8443 et en UDP 5000 à 5010, le samedi matin seulement. Créez les trois objets.
2. Vous trouvez dans une configuration l'objet `"test2"`, qui vaut `192.168.20.10/32` et qui est utilisé par quatre politiques. Que faites-vous ?
3. Pourquoi un objet de type nom de domaine (`fqdn`) est-il plus fragile qu'une adresse dans une politique de sécurité ?

::: summary
- Un **objet** donne un nom à une adresse, un service ou un planning ; les politiques s'écrivent avec des noms, pas des adresses.
- Les **adresses** (`firewall address`) peuvent être des sous-réseaux, des plages ou des noms de domaine ; elles se rassemblent en **groupes**.
- Les **services** décrivent protocole et ports ; on en crée de personnalisés pour les applications spécifiques ; `ALL` est à manier avec précaution.
- Un **planning** limite une règle dans le temps ; `always` ne limite rien.
- Une bonne **convention de nommage** rend une configuration lisible, et donc auditable.
:::
