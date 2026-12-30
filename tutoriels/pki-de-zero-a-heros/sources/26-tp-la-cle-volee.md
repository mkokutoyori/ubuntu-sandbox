## TP : la clé volée

Mardi, 9 h 40. Le téléphone sonne. C'est Anselme, sur un quai de gare.

« On m'a pris mon sac. Dans le train. Il y avait le portable. »

Un silence.

« Et sur le portable, il y avait ton fichier, là, le `.p12`. Je sais que tu avais dit de l'effacer. »

Un autre silence.

« Le mot de passe est sur une étiquette. Collée dessus. »

### L'énoncé

Vous êtes devant votre écran. Avant de lire la suite, prenez une feuille et écrivez :

1. Que peut faire le voleur, **maintenant**, avec ce qu'il a ?
2. Dans quel **ordre** agissez-vous ? Il y a au moins cinq gestes.
3. Comment **prouvez**-vous, à la fin, que la porte est fermée ?
4. Comment Anselme travaille-t-il cet après-midi ?

Puis essayez dans le laboratoire. Pour jouer honnêtement, il faut un voleur : on sort le `.p12` du poste, et on le confie au Faussaire.

{{step:ch26-vol}}

::: warning
C'est le seul moment de ce cours où nous copions un secret d'une machine à l'autre, exprès, chez l'ennemi. Il fallait bien un méchant.
:::

### Il est entré

{{step:ch26-voleur}}

`Bonjour Anselme`. Le portier a fait son travail : la carte est vraie, et le visiteur prouve qu'il en a la clé. Rien ne permet de voir que ce n'est pas lui. Voilà la réponse à la première question : **le voleur est Anselme**, partout où cette carte ouvre.

### Premier geste : révoquer

Pas « demander à Anselme s'il est sûr ». Pas « attendre qu'il ait fouillé la consigne ». On révoque. Si le sac réapparaît, on aura perdu dix minutes.

Mais quel certificat ? Celui du voleur, dont nous n'avons pas de copie sous la main ? Le registre a tout gardé :

{{step:ch26-trouver}}

Le numéro de série est dans `index.txt`, et le certificat lui-même dans `emis/`, sous ce numéro. C'est exactement pour ce mardi que `openssl ca` les conserve.

{{step:ch26-revoquer}}

Raison : `keyCompromise`. Et, dans la foulée, la publication. Le script du chapitre 23 nous fait gagner de précieuses minutes. Le répondeur OCSP, lui, est déjà au courant.

### Deuxième geste : vérifier

Fini ? Un bon réflexe : essayer à la place du voleur.

{{step:ch26-toujours-la}}

`Bonjour`.

::: question
Mais… nous avons révoqué ! Nous avons publié !
:::

Oui. Et le portier n'a **rien demandé à personne**. Relisez la configuration du chapitre 21 : les autorités acceptées, la profondeur, et c'est tout. Nginx ne télécharge pas les CRL et ne vous prévient pas qu'il ne vérifie pas. Notre serveur était dans cet état depuis le premier jour. Sans l'étiquette d'Anselme, nous ne l'aurions jamais su.

::: remember
Une révocation que personne ne vérifie n'existe pas. Testez-la **avant** d'en avoir besoin : émettez une carte pour rien, révoquez-la, et essayez d'entrer.
:::

### Troisième geste : que le portier lise la liste

Il faut un script qui va chercher les deux listes, les vérifie (en lisant `verify OK`, comme au chapitre 23), les met bout à bout, et recharge Nginx. Et une ligne dans la configuration :

{{step:ch26-prevenir}}

`ssl_crl` attend du PEM, et une liste **par maillon** : celle de l'émettrice et celle de la racine. S'il en manque une, ou si l'une est périmée, plus personne n'entre. C'est du *hard-fail*, et c'est ce que l'on veut ici.

Nginx ne lit ce fichier qu'à son chargement : d'où le `reload` dans le script, et le script toutes les dix minutes. Dix minutes, c'est donc le délai maximal de votre prochaine révocation. C'est un chiffre à connaître par cœur, on vous le demandera.

### Quatrième geste : prouver

{{step:ch26-dehors}}

Dehors. Et le journal garde la preuve :

{{step:ch26-journal}}

`23:certificate revoked`, avec l'adresse du visiteur. La seconde commande répond à la question la plus désagréable, celle que la présidente posera : **est-il entré avant ?** Les lignes `200` disent oui, et à quelle heure. À partir de là, il faut regarder ce qu'il a fait. Ce n'est plus de la PKI, mais c'est votre après-midi.

::: info
Par défaut, Nginx ne note ces refus qu'au niveau `info`, c'est-à-dire nulle part. C'est pourquoi nous avons ajouté une ligne `error_log … info` à ce site.
:::

### Cinquième geste : remettre Anselme au travail

Avec une **nouvelle clé**. Jamais l'ancienne : un nouveau certificat sur une clé volée ne sert qu'au voleur.

{{step:ch26-nouvelle-cle}}

{{step:ch26-nouvelle-carte}}

Deux Anselme au registre, un rayé et un valide. Le nom ne compte pas, seul le numéro compte.

{{step:ch26-retour}}

### Le bilan

| Heure | Geste |
| --- | --- |
| 9 h 40 | l'appel |
| 9 h 42 | révocation, publication, OCSP au courant |
| 9 h 44 | on essaie : le voleur entre toujours |
| 9 h 55 | le portier lit la liste, le voleur est dehors, preuve à l'appui |
| 10 h 10 | Anselme a une nouvelle carte |

Sans avoir rien préparé, nous avons mis un quart d'heure. La prochaine fois, ce sera dix minutes, tout seul.

Blanche demande ce qu'il faut changer. La liste est courte :

- la carte aurait dû naître dans un objet dont on ne peut pas l'extraire (chapitre 38) ;
- chaque serveur qui accepte des cartes doit vérifier les révocations, et **on le teste** ;
- Anselme doit savoir qui appeler, et ne pas avoir peur de le faire. Il a téléphoné en dix minutes. C'est lui qui a le mieux travaillé ce matin.

::: summary
- L'ordre : révoquer, publier, **essayer à la place du voleur**, prouver, remplacer.
- `index.txt` et `emis/` permettent de révoquer un certificat que l'on n'a plus.
- Nginx ne vérifie aucune révocation sans `ssl_crl`, et il lui faut une liste fraîche par maillon.
- On remplace toujours la **clé**, pas seulement le certificat.
- La révocation se répète comme un exercice d'incendie.
:::
