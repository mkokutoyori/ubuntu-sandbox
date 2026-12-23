## Superviser : être prévenu avant les autres

Il y a deux façons d'apprendre qu'un pare-feu est en panne. La première : votre téléphone sonne, c'est le directeur. La seconde : votre téléphone sonne, c'est le pare-feu.

Ce chapitre vous fait passer de la première à la seconde. Nous allons installer trois choses sur `SRV-SUP`, le serveur de supervision du siège : de quoi **interroger** le pare-feu, de quoi **conserver** ses journaux, et de quoi **être averti**.

### Interroger : SNMP

SNMP (*Simple Network Management Protocol*) est la langue commune des outils de supervision. Le principe est celui d'un tableau de bord : l'équipement expose des centaines de compteurs, et l'outil vient les relever régulièrement pour en faire des courbes et des alarmes.

Chaque compteur porte un numéro à rallonge, un **OID**. `1.3.6.1.2.1.1.5.0`, par exemple, est le nom de l'équipement, chez tous les constructeurs du monde. Ceux qui commencent par `1.3.6.1.4.1.12356` sont propres à Fortinet.

Il existe trois versions de SNMP, et le choix n'est pas un détail :

| Version | Protection | Verdict |
|---------|------------|---------|
| v1, v2c | une « communauté » envoyée **en clair** sur le réseau | à bannir |
| v3 | un utilisateur, un secret qui authentifie, un secret qui chiffre | la seule acceptable |

Configurons donc un utilisateur v3, dans la partie globale :

{{step:ch30-snmp}}

- `security-level auth-priv` : authentifier **et** chiffrer ;
- `auth-proto sha256` et `priv-proto aes256` : les algorithmes solides d'aujourd'hui. MD5 et DES existent encore dans les menus ; laissez-les-y ;
- `notify-hosts` : l'adresse à laquelle envoyer les alertes SNMP (les *traps*).

::: info
Il manque une condition, que nous avons remplie dès le chapitre 27 : l'interface `port1` a `snmp` dans son `allowaccess`. Sans ce mot, le pare-feu ne répond à personne, et l'on cherche longtemps.
:::

Interrogeons-le depuis `SRV-SUP` :

{{step:ch30-interroger}}

Son nom, puis l'occupation du processeur et de la mémoire, en pourcentage. Pour parcourir tout un tableau, on utilise `snmpwalk` ; voici celui des noms d'interfaces :

{{step:ch30-interfaces}}

Et si l'on se trompe de secret, ou si l'on tente l'ancienne version ?

{{step:ch30-mauvais-secret}}

Deux refus, et deux messages différents. En v3, on vous dit que l'authentification a échoué. En v2c, silence complet : sans communauté configurée, le pare-feu n'a rien à dire à cette version.

::: audit
Demandez `show system snmp community`. Si une communauté existe, et *a fortiori* si elle s'appelle `public`, le constat est écrit d'avance. Vérifiez ensuite que chaque utilisateur v3 est bien en `auth-priv`.
:::

### Conserver : le collecteur

Au chapitre 32, nous verrons les journaux en détail. Ici, on veut l'essentiel : que chaque événement parte **immédiatement** vers une autre machine. Sur `SRV-SUP`, on dit au service `rsyslog` d'écouter, et de ranger ce qui vient du pare-feu dans son propre fichier :

{{step:ch30-collecteur}}

Et sur le pare-feu, on indique le destinataire :

{{step:ch30-syslog}}

### Être averti : les automatismes

Une courbe, il faut la regarder. Un journal, il faut le lire. Un vendredi soir, personne ne fait ni l'un ni l'autre. Il faut que l'événement important vienne **à vous**.

FortiOS appelle cela un **automation stitch**, une « couture » : elle relie un **déclencheur** (quand…) à une ou plusieurs **actions** (alors…).

Nous voulons recevoir un courriel à chaque échec de connexion à l'administration du pare-feu. Il nous faut une boîte aux lettres : `SRV-SUP` dispose de Postfix, le serveur de messagerie le plus répandu sous Linux. On crée un utilisateur `securite`, et on dit à Postfix pour quel domaine il reçoit du courrier :

{{step:ch30-messagerie}}

::: info
`mydestination` est la liste des domaines dont Postfix se considère comme la **destination finale**. Pour tout autre domaine, il refuse de servir de relais à un inconnu. Vous reconnaissez l'idée : c'est exactement notre problème de transit du chapitre 28, version courrier !
:::

On présente ce serveur au pare-feu :

{{step:ch30-courriel}}

::: warning
`security none` signifie que le courriel circule en clair. C'est tolérable ici, sur le réseau d'administration, entre deux machines voisines. Vers un serveur extérieur, exigez `starttls` ou `smtps`.
:::

Et maintenant, la couture :

{{step:ch30-automatisme}}

Lisez-la à voix haute : « Quand survient l'événement 32002, envoie un courriel à la sécurité, avec le journal complet dans le message. » `32002` est le numéro de l'événement *Admin login failed* ; `%%log%%` sera remplacé par la ligne de journal.

::: question
Où trouve-t-on ces numéros ?
:::

Dans vos propres journaux ! Provoquez l'événement une fois, lisez son `logid` : `0100032002`. Les quatre premiers chiffres (`0100`) donnent la famille du journal, les six derniers (`032002`) le numéro de l'événement, que l'on écrit sans le zéro de tête.

### L'épreuve de vérité

Une alerte jamais testée n'est pas une alerte. Jouons l'intrus, depuis le poste du siège :

{{step:ch30-intrus}}

Et ouvrons la boîte de la sécurité :

{{step:ch30-alerte}}

Tout y est : quel compte (`user="admin"`), d'où (`srcip`), par quel moyen (`method="ssh"`), et pourquoi (`passwd_invalid`). La même ligne attend sur le collecteur :

{{step:ch30-trace}}

Enfin, le pare-feu tient le compte de ses automatismes :

{{step:ch30-bilan}}

Pour notre couture, `local hit: 1` et `done: 1` : déclenchée une fois, exécutée une fois. Un écart entre les deux nombres signifierait que des alertes se perdent.

### N'alerter que sur l'essentiel

La tentation est grande de tout relier : chaque politique refusée, chaque connexion, chaque modification. Ne le faites pas. Une boîte qui reçoit trois cents alertes par jour est une boîte que personne n'ouvre, et la trois cent unième était la bonne.

Une alerte mérite d'exister si elle remplit trois conditions :

1. elle est **rare** en temps normal ;
2. elle demande une **action** ;
3. quelqu'un de précis en est **responsable**.

Pour un pare-feu de banque, une bonne première liste : échecs de connexion à l'administration, modification de la configuration hors des heures ouvrées, perte d'un opérateur, bascule du cluster, disque presque plein, certificat bientôt expiré. Tout le reste va dans le collecteur, où l'on ira le chercher si besoin.

::: info
Le courriel n'est qu'une action parmi d'autres. Un stitch peut aussi appeler un service web (`webhook`), lancer une suite de commandes (`cli-script`), ou bannir une adresse (`ban-ip`). Méfiez-vous des actions qui modifient la configuration toutes seules : un attaquant qui comprend votre automatisme peut s'en servir contre vous, par exemple pour faire bannir l'adresse de votre propre passerelle.
:::

À ce stade, le laboratoire est dans l'état du point de contrôle `24-siege-supervision.json`.

### Exercices

1. Votre outil de supervision n'obtient plus de réponse du pare-feu, alors que le ping fonctionne. Citez trois vérifications.
2. Écrivez le déclencheur qui réagit à la bascule d'un opérateur (`logid` `0103020300`).
3. Pourquoi envoyer les journaux à un collecteur **et** des alertes par courriel ? L'un ne suffit-il pas ?

::: summary
- **SNMP** sert à relever des compteurs ; seule la **version 3** en `auth-priv` est acceptable, et l'interface doit autoriser `snmp`.
- Le **collecteur** conserve les journaux hors du pare-feu, au moment où ils sont produits.
- Un **automation stitch** relie un **déclencheur** (un `logid`, une heure, une condition) à des **actions** (courriel, webhook, script…).
- Une alerte se **teste**, et se choisit : rare, actionnable, avec un responsable.
- `diagnose test application autod 3` compte les déclenchements et les exécutions.
:::
