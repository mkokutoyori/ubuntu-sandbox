## BGP : parler avec deux opérateurs

Le siège a deux opérateurs, et la banque possède désormais son propre bloc d'adresses : `203.0.113.0/24`. Elle ne dépend plus des adresses qu'un opérateur lui prête ; si elle en change, ses adresses la suivent.

Mais un bloc d'adresses, ce n'est utile que si le reste du monde sait où il se trouve. Il faut **le dire aux opérateurs**. La langue qu'ils parlent entre eux s'appelle **BGP** (*Border Gateway Protocol*), et c'est elle qui fait tenir Internet debout.

### Le principe

Internet est un assemblage de réseaux indépendants, les **systèmes autonomes** (*Autonomous System*, AS). Chaque opérateur en est un, chaque grande entreprise peut en être un, et chacun porte un numéro. Dans notre laboratoire :

| AS | Qui |
|----|-----|
| 64500 | la banque |
| 64501 | l'opérateur Nord |
| 64502 | l'opérateur Sud |

Deux routeurs BGP ouvrent une session (TCP, port 179) et s'échangent des phrases de ce genre : « je sais joindre `198.51.100.0/24`, et voici la liste des AS à traverser ». Cette liste, le **chemin d'AS**, a deux vertus. Elle évite les boucles : si mon numéro y figure déjà, je refuse l'annonce. Et elle donne une idée de la distance : à choisir, on prend le chemin le plus court.

::: question
Au chapitre 17, OSPF faisait déjà cela. Pourquoi un autre protocole ?
:::

OSPF cherche le chemin **le plus rapide**, entre des routeurs qui se font confiance et qui dessinent ensemble la même carte. BGP cherche le chemin **que l'on a choisi**, entre des organisations qui ne se doivent rien. OSPF calcule ; BGP négocie. C'est pourquoi l'on parle de *politique* de routage.

### Ouvrir les sessions

Pour l'instant, en IPv4, le siège est isolé. Nous n'avons écrit aucune route :

{{step:ch28-ferme}}

Déclarons nos deux voisins :

{{step:ch28-bgp}}

- `as 64500` : notre numéro ;
- `remote-as` : celui du voisin. S'il ne correspond pas à la réalité, la session ne montera pas ;
- `keepalive-timer 10`, `holdtime-timer 30` : on se fait signe toutes les 10 secondes, et on déclare l'autre mort après 30 secondes de silence. Les valeurs d'origine (60 et 180) sont bien longues pour une banque.

{{step:ch28-voisins}}

La dernière colonne est la plus intéressante. Un **nombre** signifie que la session est établie, et combien de réseaux le voisin nous a appris. Un **mot** (`Active`, `Idle`, `Connect`) signifie qu'elle ne l'est pas.

::: error
`Active` est le faux ami de BGP : cela ne veut pas dire « active », mais « j'essaie activement de me connecter ». Si vous lisez `Active` pendant plus de deux minutes, vérifiez l'adresse du voisin, son `remote-as`, et que rien ne bloque le port TCP 179.
:::

### Choisir le meilleur chemin

{{step:ch28-chemins}}

Les deux opérateurs annoncent le même réseau. L'étoile marque les chemins valides, le `>` désigne **le meilleur**, le seul qui sera installé dans la table de routage :

{{step:ch28-routes}}

`B` pour BGP, distance 20. Comment le meilleur est-il élu ? BGP compare les critères dans un ordre immuable et s'arrête à la première différence. Retenez les principaux :

1. la **préférence locale** la plus **haute** (notre choix à nous) ;
2. le **chemin d'AS** le plus **court** ;
3. l'origine, puis le MED ;
4. à égalité, des critères de départage, jusqu'au plus petit identifiant de routeur.

Ici, tout est égal : c'est le départage qui a retenu l'opérateur Nord.

### Annoncer nos adresses

Autorisons la sortie du siège et l'accès au serveur public. Une nouveauté : nous sortons avec une adresse de **notre** bloc, pas avec celle d'un opérateur.

{{step:ch28-politiques}}

{{step:ch28-sans-retour}}

Pas de réponse. La route existe, la politique aussi… Que se passe-t-il ? Mettons-nous à la place de l'opérateur :

{{step:ch28-operateur-avant}}

`203.0.113.0/24` n'y est pas. Notre question part bien, mais personne ne sait à qui renvoyer la réponse. Nous avons appris le monde ; nous avons oublié de nous présenter !

{{step:ch28-reseau}}

`No prefix` : le FortiGate **refuse** d'annoncer ce réseau. Pourquoi ? Par honnêteté. BGP n'annonce un réseau que s'il figure *exactement* dans la table de routage. Or nous avons un `/25` (celui du serveur public), pas le `/24` entier.

La solution est classique, et un peu étrange au premier abord. On crée une route vers `203.0.113.0/24` qui mène… nulle part :

{{step:ch28-trou-noir}}

Cette route **trou noir** (*blackhole*) a deux rôles. Elle justifie l'annonce. Et elle jette proprement les paquets destinés aux adresses que nous n'utilisons pas, au lieu de les renvoyer vers l'opérateur, qui nous les renverrait à son tour. Sa distance de 254 garantit qu'elle ne gênera personne : la moindre route plus précise passe devant.

{{step:ch28-retour}}

Internet répond. Et le serveur visité a vu notre adresse, celle de la banque ; de l'extérieur, le site public est joignable aussi :

{{step:ch28-publie}}

### Le piège du transit

Tout fonctionne. Beaucoup s'arrêteraient là, et ce serait une grave erreur. Regardons ce que nous annonçons à l'opérateur **Sud** :

{{step:ch28-transit}}

Deux lignes ! La seconde est notre bloc. Mais la première dit : « pour joindre `198.51.100.0/24`, vous pouvez passer par la banque ». Nous répétons à l'un ce que l'autre nous a dit. L'opérateur Sud l'a bien reçu :

{{step:ch28-transit-vu}}

`64500 64501` : un chemin par **chez nous**. Que son lien direct tombe, et il l'empruntera : le trafic de deux opérateurs traversera le pare-feu d'une banque. Celle-ci serait devenue, sans le vouloir, un opérateur de **transit**.

::: warning
Ce n'est pas un scénario d'école. Des entreprises ont absorbé ainsi le trafic de régions entières, et l'incident a parfois rendu inaccessibles de grands sites mondiaux pendant des heures. On appelle cela une **fuite de routes** (*route leak*).
:::

La parade tient en une phrase : **n'annoncer que ce qui nous appartient**. On l'écrit avec une liste de préfixes, appliquée à la sortie vers chaque voisin :

{{step:ch28-filtre}}

`unset ge` et `unset le` exigent la longueur exacte : `/24`, ni plus, ni moins.

{{step:ch28-filtre-vu}}

Une seule ligne, la nôtre. Respirons.

::: info
Dans notre laboratoire, changer un filtre relance la session avec le voisin, d'où les deux minutes d'attente. Sur un pare-feu en production, on demande soi-même le rafraîchissement, au moment choisi, avec `execute router clear bgp ip <voisin>`.
:::

### Préférer un opérateur

Le contrat de l'opérateur Sud est moins cher. La direction veut que le trafic passe par lui, dans les **deux** sens, le Nord restant en secours.

Pour le trafic **sortant**, c'est simple, c'est notre décision : on donne une préférence locale plus haute aux routes apprises du Sud. Pour le trafic **entrant**, ce sont les autres qui décident ; nous ne pouvons que les influencer, en rendant le chemin par le Nord moins attrayant. L'astuce consiste à allonger artificiellement le chemin d'AS en y répétant notre numéro :

{{step:ch28-preference}}

{{step:ch28-preference-vue}}

`LocPrf 200` : le Sud est désormais le meilleur chemin, et la route passe par `wan2`. Côté opérateur Nord :

{{step:ch28-operateur-apres}}

Il a deux chemins vers nous : direct, mais avec un chemin gonflé (`64500 64500 64500 64500`), ou par son concurrent (`64502 64500`), plus court. Il choisit le second. Le retour passera donc aussi par le Sud.

### Et quand un opérateur tombe ?

C'est tout l'intérêt d'en avoir deux. Coupons le lien Sud :

{{step:ch28-panne}}

La route est repassée par le Nord, immédiatement, sans intervention. Pour l'utilisateur :

{{step:ch28-panne-trafic}}

Le site répond, et notre adresse publique n'a pas changé. Voilà ce qu'aucun NAT chez l'opérateur ne pouvait offrir. Le journal raconte toute l'histoire :

{{step:ch28-journal}}

`Up` et `Down` se succèdent, avec la raison : `CEASE` quand nous avons modifié les filtres, `Interface Flap` pour la coupure. Gardez en tête le numéro de cet événement, `0103020300` : nous nous en servirons au chapitre 31.

{{step:ch28-reparation}}

{{step:ch28-retablie}}

::: audit
Sur un pare-feu qui parle BGP, quatre questions : les annonces sont-elles **filtrées en sortie** (sinon, risque de transit) ? Les annonces reçues sont-elles filtrées **en entrée** ? La session est-elle protégée par un **mot de passe** (`set password` chez le voisin) ? Et la bascule d'un opérateur à l'autre a-t-elle été **testée**, avec une date ?
:::

À ce stade, le laboratoire est dans l'état du point de contrôle `22-siege-bgp.json`.

### Exercices

1. `get router info bgp summary` affiche `Active` pour un voisin depuis dix minutes. Citez trois causes possibles, de la plus simple à la moins probable.
2. Pourquoi la route trou noir ne détruit-elle pas le trafic du serveur public `203.0.113.10` ?
3. Le contrat change : il faut maintenant préférer le Nord. Que modifiez-vous, et de combien de lignes ?

::: summary
- **BGP** relie des **systèmes autonomes** ; une annonce porte un réseau et le **chemin d'AS** pour y aller.
- Dans `get router info bgp summary`, un **nombre** en dernière colonne signifie que tout va bien ; un mot signifie que la session n'est pas établie.
- On n'annonce un réseau que s'il est **exactement** dans la table de routage : d'où la route **trou noir** de distance 254.
- Sans **filtre de sortie**, on devient un réseau de transit : `prefix-list-out` sur **chaque** voisin.
- La **préférence locale** choisit le chemin de sortie ; l'**allongement du chemin d'AS** influence le chemin d'entrée.
:::
