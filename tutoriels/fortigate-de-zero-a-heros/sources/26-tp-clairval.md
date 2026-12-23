## TP : la mise en service de Clairval

L'agence ouvre demain. Au moment où vous rangez vos câbles, Rosalie Ménard vous tend une dernière liste, griffonnée sur un coin de guichet : les demandes de la direction. À vous de jouer !

### Les consignes

1. L'espace documentaire (`172.16.60.20`) contient des dossiers de clients. **Seuls les guichets** doivent pouvoir le consulter depuis l'agence : ni les conseillers, ni les visiteurs.
2. La borne des visiteurs doit être protégée des virus, et ne doit pas servir à faire du SSH.
3. Les visiteurs ne sont pas des employés : leur trafic ne doit **pas** être déchiffré, et aucun certificat ne sera installé sur la borne.
4. Prouvez chaque point par un test, **y compris les refus**.

Repartez du point de contrôle `15-clairval-inspection.json`. Quelques indices si vous êtes bloqué :

- la zone `AGENTS` contient les guichets **et** les conseillers : l'interface ne suffira pas à les distinguer ;
- vous avez déjà créé tous les profils nécessaires ;
- relisez la question 3 du chapitre 24.

Je vous laisse chercher. Vraiment !

### Correction

#### L'espace documentaire

Le poste ne fait pas la personne : c'est le **groupe** de l'annuaire qui distingue un guichetier d'un conseiller. Commençons par identifier nos deux cobayes, puisque réimporter un laboratoire vide le carnet des identités :

{{step:tp5-login-guichet}}

{{step:tp5-login-conseil}}

Puis une politique au plus juste : un groupe, une destination, un service.

{{step:tp5-documents}}

Rosalie, du guichet :

{{step:tp5-guichet}}

Hugo, conseiller :

{{step:tp5-conseil}}

Aucune page : le pare-feu lui propose seulement de s'identifier sous un autre nom. Quant à la borne :

{{step:tp5-visiteur}}

Le délai s'écoule, sans aucune réponse. Pourquoi cette différence avec Hugo ? Parce que, pour lui, une politique *pourrait* convenir s'il était quelqu'un d'autre : le portail se propose. Pour la borne, aucune politique n'existe, authentifié ou non : c'est le refus implicite, silencieux.

::: info
Avez-vous écrit `set dstaddr "all"` ? Cela fonctionne… et cela ouvre aussi le serveur de rendez-vous et tout ce qu'on ajoutera un jour dans la DMZ. Un objet par serveur, c'est trois lignes de plus et un constat d'audit de moins.
:::

#### La borne des visiteurs

{{step:tp5-visiteurs-filtre}}

Tout est là : l'antivirus, le contrôle des applications, et `certificate-inspection`, qui lit le nom des sites sans ouvrir les conversations.

{{step:tp5-visiteur-virus}}

Le virus est arrêté en HTTP. Vérifions que nous n'avons pas déchiffré ce visiteur à son insu :

{{step:tp5-visiteur-certificat}}

L'émetteur est l'autorité d'origine : le trafic HTTPS passe **intact**.

::: question
Mais alors, un virus en HTTPS atteindrait la borne ?
:::

Oui. C'est un **choix**, et un auditeur le relèvera : il faut savoir l'expliquer. Déchiffrer les communications de clients qui n'ont rien signé serait bien plus grave que le risque couvert. On compense autrement : la borne est isolée dans son VLAN, elle ne joint rien d'interne, et l'on y installe un antivirus local et une remise à zéro quotidienne. Une mesure qui compense une faiblesse assumée s'appelle un **contrôle compensatoire** ; gardez l'expression, elle vous servira en partie 8, au moment de l'audit.

#### Le bilan

{{step:tp5-bilan}}

Lisez cette liste comme le ferait un auditeur, politique par politique : d'où, vers où, qui, quoi, avec quelles protections, avec quels journaux ? Chacune a un nom qui dit ce qu'elle fait, et chacune peut être justifiée en une phrase. C'est le signe d'une configuration saine.

### Pour aller plus loin

- La politique 11 permet aux agents d'ouvrir le site public. Elle n'a pas de groupe : est-ce un oubli, ou est-ce volontaire ?
- Un conseiller promu responsable doit accéder à l'espace documentaire. Comment faire **sans toucher au pare-feu** ?
- La politique 20 n'a aucun profil de sécurité. Lequel ajouteriez-vous en premier, et pourquoi ?

Le point de contrôle `16-clairval-tp.json` contient la correction complète.

::: summary
- Le **groupe** distingue des personnes qui partagent un réseau.
- Un refus **avec portail** signifie qu'une politique existe pour quelqu'un d'autre ; un refus **silencieux** signifie qu'il n'en existe aucune.
- On ne déchiffre pas le trafic de personnes qui n'ont pas été informées : on **isole** et on compense.
- Une bonne politique se justifie en une phrase.
:::
