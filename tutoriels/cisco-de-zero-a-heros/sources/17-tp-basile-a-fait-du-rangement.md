## TP : Basile a fait du rangement

Mercredi, neuf heures cinq. Le musée ouvre dans moins d'une heure, et trois personnes vous attendent devant le local technique.

« Je suis chez les visiteurs ! » dit Nour. « Mon poste a une adresse en 40.

— Moi, je n'ai plus rien du tout, dit Adèle.

— Et moi, ajoutez-vous après avoir essayé votre propre poste, j'ai la caisse, mais pas Internet. »

La quatrième personne se tient un peu en retrait, et regarde ses chaussures. « J'ai voulu aider, dit Basile. Hier soir. Tu avais tapé le mot de passe devant moi, alors… j'ai fait du rangement. »

### Jouer le rôle de Basile

Pour que l'exercice ait un sens, il faut que le réseau soit vraiment en panne. Collez ces commandes **sans les lire de trop près** : si vous avez suivi la partie 2, vous comprendriez tout de suite, et ce serait dommage.

{{step:ch17-basile-accueil}}

{{step:ch17-basile-coeur}}

{{step:ch17-basile-orvalle}}

### Les symptômes

Chez Nour, on rend l'adresse et on en redemande une :

{{step:ch17-nour}}

Chez Adèle, la passerelle elle-même ne répond plus :

{{step:ch17-adele}}

Et chez vous :

{{step:ch17-vous}}

### Votre mission

Trois plaintes. Peut-être trois pannes, peut-être davantage, peut-être moins. Trouvez les causes, réparez, prouvez, **enregistrez**.

Une règle : interdiction de regarder les commandes de Basile. Et une méthode, que nous développerons au chapitre 25 : **ne changez rien avant d'avoir trouvé**. Demandez-vous à chaque fois :

1. Ce poste est-il dans la bonne pièce ?
2. Sa pièce va-t-elle jusqu'au carrefour ?
3. Le carrefour a-t-il une porte dans cette pièce ?
4. Et au-delà, qui décide de laisser sortir ?

À vous. La correction commence juste en dessous.

### Correction

#### Nour, chez les visiteurs

Son poste a *bien* reçu une adresse : DHCP fonctionne. Mais c'est une adresse de la pièce 40, et au chapitre 13 nous avons appris que **c'est la prise qui décide**. Allons voir la prise.

{{step:ch17-piste-nour}}

`Fa0/1` est rangée chez les visiteurs, et `BILLETTERIE` est vide.

{{step:ch17-remede-nour}}

{{step:ch17-nour-verif}}

Une de moins. Remarquez au passage que cette « panne » a mis la billetterie dans le réseau des visiteurs pendant une nuit. Ce n'est plus seulement une panne : c'est un incident de sécurité.

#### Adèle, enfermée

Sa prise est dans le bon VLAN, le 20. Le problème est donc plus loin. On suit le chemin, et on interroge le carrefour sur deux points à la fois :

{{step:ch17-piste-adele}}

**Deux** causes pour un seul symptôme :

- `Vlan20 … administratively down` : quelqu'un a fermé la porte de la pièce ;
- `Fa0/23  10,40,50,99` : le `20` manque dans la liste des VLAN admis sur le trunk de l'atelier.

::: warning
Voilà pourquoi on ne s'arrête pas à la première anomalie. Celui qui rallume `Vlan20` et s'en va, content de lui, revient dix minutes plus tard. **Une panne n'est réparée que lorsque l'utilisateur travaille.**
:::

{{step:ch17-remede-adele}}

Le mot important est `add`. Sans lui, `switchport trunk allowed vlan 20` **remplacerait** la liste par le seul 20, et couperait d'un coup tous les autres. Ce mot oublié a mis plus d'une entreprise à l'arrêt.

{{step:ch17-adele-verif}}

#### Vous, sans Internet

La caisse répond, donc le carrefour va bien. Nour, elle, a Internet : l'opérateur, le routeur et la route par défaut vont bien aussi. Qu'est-ce qui vous distingue de Nour, **au moment de sortir** ? L'adresse. Et qui regarde l'adresse, à la sortie ? Le NAT.

{{step:ch17-piste-vous}}

`10.1.0.0`, avec un masque générique `0.0.15.255` : la liste désigne les adresses de `10.1.0.0` à `10.1.15.255`. La pièce 10 y est. La 20, la 40, la 50 et la vôtre, la 99, n'y sont pas. Ces postes sortaient donc sans être traduits, et leurs réponses se perdaient, comme au chapitre 6.

{{step:ch17-remede-vous}}

{{step:ch17-vous-verif}}

::: question
On retape toute la liste ?
:::

Sur une liste numérotée classique, `no access-list 1` l'efface **entièrement**. Avec une seule ligne, c'est sans conséquence. Avec quarante, c'est une très mauvaise idée, et le chapitre 31 vous montrera les listes nommées, qui s'éditent ligne par ligne.

#### Rien d'autre ?

On vérifie aussi ce dont personne ne s'est plaint, par exemple les Réserves :

{{step:ch17-reserves}}

Et on enregistre, sur les six équipements :

{{step:ch17-sauver-sw-coeur}}

{{step:ch17-sauver-sw-accueil}}

{{step:ch17-sauver-sw-atelier}}

{{step:ch17-sauver-r-orvalle}}

{{step:ch17-sauver-r-secours}}

{{step:ch17-sauver-r-reserves}}

### La morale

Neuf heures quarante. Nour vend ses premiers billets, Adèle lit ses courriels, et Basile vous a apporté un café.

« Comment as-tu su que c'était moi ? demande-t-il.

— Tu me l'as dit.

— Et si je ne l'avais pas dit ? »

Bonne question. *Vous ne l'auriez jamais su.* Le journal des équipements dit « configuré depuis la console, par la console ». Pas de nom, pas d'heure fiable, et rien n'est conservé quelque part. Quatre personnes connaissent désormais le mot de passe `Automate-1874`, et il donne à chacune **tous** les pouvoirs.

Le réseau est construit. Il n'est pas encore administré.

### Point de contrôle

Votre laboratoire est maintenant dans l'état de `labs/02-fin-partie-2.json`.

### En résumé

- On suit le chemin du paquet : la prise, le trunk, la porte, la sortie.
- Un symptôme peut avoir plusieurs causes ; on vérifie avec l'utilisateur, pas avec la commande.
- `switchport trunk allowed vlan add` ajoute ; sans `add`, on remplace.
- Un mot de passe partagé, c'est la certitude de ne jamais savoir qui a fait quoi.
