## Regarder dans les paquets : filtrage web et filtrage de fichiers

Jusqu'à présent, notre pare-feu décide d'après les enveloppes extérieures du courrier : qui parle, à qui, sur quel port. Mais souvenez-vous du chapitre 1 : le web passe par le port 443 (ou 80), et **tout** peut passer par le port 443. Pour aller plus loin, il faut ouvrir l'enveloppe et lire la lettre. C'est le travail des **profils de sécurité**.

### Le principe : un profil attaché à une politique

La logique est toujours la même, quel que soit le type d'inspection :

1. on crée un **profil** qui décrit *ce que l'on cherche* (une liste d'URL interdites, des types de fichiers, des signatures de virus…) ;
2. on **attache** ce profil à une politique de sécurité ;
3. les paquets autorisés par la politique sont alors **analysés** avant d'être transmis.

Autrement dit, la politique décide si la conversation a le droit d'exister ; le profil décide si ce qu'elle contient a le droit de passer. Une politique sans profil ne regarde pas le contenu.

### Deux modes d'inspection : flow et proxy

FortiOS sait analyser le contenu de deux manières :

| Mode | Principe | Atouts | Limites |
|------|----------|--------|---------|
| **flow** (par flux) | analyse les paquets **au fil de l'eau**, sans les stocker | rapide, peu de mémoire | moins de fonctions, décision en cours de transfert |
| **proxy** | le FortiGate **reçoit** toute la conversation, la reconstitue, l'analyse, puis la transmet | analyse complète, fonctions avancées | plus lent, plus gourmand |

Dans ce cours, nous utilisons le mode **flow** (`set inspection-mode flow`), qui suffit pour l'essentiel.

### Filtrer des sites web

Le **filtrage web** (*web filter*) bloque des sites selon leur adresse (URL) ou leur catégorie. Nous commençons par l'approche la plus simple et la plus sûre : une **liste d'URL** que nous maîtrisons nous-mêmes.

{{step:ch12-urlfilter}}

Deux types d'entrées : `simple` (le nom exact) et `wildcard` (avec un joker, ici n'importe quel sous-domaine de `example.org`). L'`action` est `block`, mais on pourrait aussi choisir `allow` (laisser passer, les autres contrôles du profil s'appliquant encore), `monitor` (laisser passer en journalisant) ou `exempt` (laisser passer sans plus rien inspecter : à réserver à des sites de toute confiance).

Ensuite, un **profil web** qui utilise cette liste. Notez qu'on la désigne par son **numéro** (`urlfilter-table 1`) et non par son nom :

{{step:ch12-profil-web}}

La réponse est bien plus longue que ce que nous avons tapé. C'est normal : FortiOS place d'office dans **tout nouveau profil web** 34 filtres par **catégorie** (`config ftgd-wf`). Nous y revenons dans un instant. Remarquez aussi ce qui *manque* : `feature-set flow`, que nous avons pourtant saisi. C'est la valeur par défaut, et `show` n'affiche que ce qui s'en écarte (`show full-configuration` montre tout).

Enfin, on attache le profil à la politique 1, celle qui laisse sortir le LAN :

{{step:ch12-politique-utm}}

Deux réglages comptent ici : `utm-status enable` (active l'inspection) et `webfilter-profile "WEB-Agence"` (le profil). Le mode `flow` étant celui par défaut, `show` ne le répète pas. La ligne `ssl-ssh-profile "certificate-inspection"` règle la façon dont le trafic chiffré est traité : ce sera le sujet du chapitre 24.

Testons. D'abord un site qui n'est pas sur la liste :

{{step:ch12-curl-passe}}

La page s'affiche. Maintenant le site interdit (on simule le nom de site avec l'en-tête `Host`, car notre « Internet » est un seul serveur) :

{{step:ch12-curl-bloque}}

Ce n'est pas la page du site : c'est celle **du FortiGate**. Il a reconnu `example.com` dans la requête, l'a arrêtée, et a répondu lui-même au poste. L'employé sait donc pourquoi il est bloqué, et n'appelle pas le support pour une « panne ». Les journaux ont tout vu :

{{step:ch12-journal-utm}}

Cette fois, la catégorie est **3** : les journaux **UTM** (*Unified Threat Management*, gestion unifiée des menaces), qui enregistrent ce que les profils détectent. On y lit `subtype="webfilter"`, `action="blocked"`, le nom d'hôte (`example.com`) et le profil qui a décidé : tout ce qu'il faut pour répondre à « qui a tenté d'aller où ? ».

::: info
Une subtilité importante : un profil inspecte une conversation depuis son début. Il ne peut pas rattraper une conversation déjà entamée au moment où vous l'activez. Si « rien ne se passe » après un changement, videz les sessions concernées avec `diagnose sys session clear`, après avoir posé un filtre : sans filtre, la commande coupe **toutes** les connexions. C'est un grand classique du dépannage.
:::

### Filtrer par catégorie

Tenir soi-même la liste de tous les sites de jeux d'argent de la planète est impossible. Fortinet classe donc les sites en **catégories** numérotées (`11` pour les jeux d'argent, `26` pour les sites malveillants, `61` pour l'hameçonnage…), et le pare-feu demande au service **FortiGuard** à quelle catégorie appartient le site visité. Chaque filtre associe une catégorie à une action :

| Action | Ce que vit l'utilisateur |
|--------|--------------------------|
| `block` | une page de blocage, sans échappatoire |
| `warning` | une page d'avertissement avec un bouton **Proceed** : il peut continuer, en connaissance de cause |
| `authenticate` | la même page, mais il doit s'identifier et appartenir à un groupe autorisé |
| `monitor` | rien : la visite est seulement journalisée |

Les filtres placés d'office bloquent les catégories dangereuses (26, 61, 86…), avertissent sur les contenus sensibles et sur les sites **non classés** (la catégorie `0`, que `show` n'écrit pas puisque c'est la valeur par défaut). Essayons un site de jeux d'argent, catégorie 11, que nous n'avons mis dans aucune liste :

{{step:ch12-categorie}}

L'adresse derrière **Proceed** appartient au FortiGate (port `8020`) : cliquer dessus ouvre la catégorie à ce poste pendant cinq minutes (`warn-duration`), puis l'avertissement revient.

::: info
Ce filtrage dépend du service FortiGuard, sous abonnement. Le simulateur, qui ne le joint pas, connaît seulement les catégories de quelques noms d'exemple ; les noms réservés aux laboratoires (`.test`, `.example`) et les adresses privées y sont classés « Information Technology », donc autorisés.
:::

### Filtrer des fichiers par leur vrai type

Un fichier se reconnaît à son **extension** (`.jpg`, `.exe`), mais l'extension se change en une seconde. Un malware habile s'appelle `facture.jpg`. Le **filtre de fichiers** (*file filter*) ne se laisse pas tromper : il regarde les **premiers octets** du fichier, la « signature magique » qui identifie vraiment son format. Un exécutable Windows commence toujours par les deux lettres `MZ`.

Plaçons deux fichiers sur notre serveur « Internet » : un faux (`photo.jpg`, qui est en réalité un exécutable) et un vrai (`vraie.jpg`, qui commence bien par la signature d'une image JPEG) :

{{step:ch12-fichiers-pieges}}

Créons le profil de filtrage et attachons-le à la politique :

{{step:ch12-profil-fichiers}}

La règle `Pas-d-executables` bloque les fichiers de type `exe` et `msi` transportés par le web (`http`) ou par le transfert de fichiers (`ftp`), à l'envoi comme au téléchargement (`direction any`). Essayons de télécharger la fausse photo :

{{step:ch12-test-piege}}

Pas un octet du fichier n'est livré, une page de blocage le remplace : le déguisement n'a pas trompé le pare-feu. Et la vraie image ?

{{step:ch12-test-vraie}}

Elle passe sans encombre. Ce test est le **témoin** qui prouve que le blocage précédent n'est pas dû à une panne : un pare-feu qui bloque tout ne prouve pas qu'il filtre bien.

### Et les antivirus, les applications, les intrusions ?

FortiOS propose bien d'autres profils : **antivirus** (signatures de virus), **contrôle des applications** (reconnaître et bloquer une application quel que soit son port), **IPS** (détection d'attaques), **filtrage DNS**… Ils s'attachent à une politique exactement comme les deux précédents. Seulement, ils reposent sur des **bases de signatures** que Fortinet met à jour en permanence, et qui sont, elles, sous licence.

{{step:ch12-versions}}

Dans le simulateur, les bases sont à leur version d'origine (`Version: 1.00000`, `Contract Expired`) : aucun service FortiGuard n'est joignable. C'est précisément pourquoi ce chapitre s'appuie sur ce qui ne dépend d'aucune signature (listes d'URL, types de fichiers) : un contrôle que **vous** maîtrisez fonctionne sans abonnement.

::: warning
Sur un vrai boîtier, c'est un point d'audit majeur : une protection basée sur des signatures non mises à jour ne protège plus de rien. On vérifie toujours la **date de mise à jour** des bases et l'**expiration** du contrat.
:::

### Exercices

1. Bloquez tous les sous-domaines de `jeux.example`. Pourquoi `set type simple` avec `jeux.example` ne suffit-il pas ?
2. Un employé renomme `outil.exe` en `outil.txt`, le place dans une archive chiffrée et l'envoie. Que verra le filtre de fichiers ?
3. Vous venez d'attacher un profil à une politique, et un téléchargement interdit aboutit encore. Citez deux explications avant d'accuser le profil.

::: summary
- Un **profil de sécurité** décrit ce que l'on cherche dans le contenu ; on l'**attache à une politique** (`utm-status enable` et `set <type>-profile`).
- Deux modes d'inspection : **flow** (rapide, au fil de l'eau) et **proxy** (complet, plus coûteux).
- Le **filtre web** bloque par URL (liste `urlfilter`, simple ou joker) ou par catégorie, avec quatre actions possibles (`block`, `warning`, `authenticate`, `monitor`) ; le **filtre de fichiers** reconnaît le vrai type d'un fichier à sa signature, pas à son nom.
- Les blocages se retrouvent dans les journaux **UTM** (`execute log filter category 3`).
- Les profils à signatures (antivirus, IPS, applications) dépendent des bases FortiGuard : leur fraîcheur est un point d'audit.
- Un profil n'inspecte pas une conversation entamée avant son activation : on vide les sessions concernées.
:::
