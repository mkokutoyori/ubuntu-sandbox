## TP : dépanner avec méthode

Trois appels du directeur, trois pannes. Vous ne devinez pas : vous appliquez une méthode.

### La méthode en cinq questions

Face à un « ça ne marche plus », posez toujours, dans l'ordre :

1. **Qu'est-ce qui ne marche pas, précisément ?** De quelle machine vers quelle machine, sur quel service ? Un « Internet est en panne » n'est jamais un diagnostic.
2. **Qu'est-ce qui a changé ?** Le journal d'événements du chapitre précédent répond. Une panne a presque toujours une cause récente.
3. **Le trafic arrive-t-il au pare-feu ?** (le sniffer)
4. **Que décide le pare-feu ?** (`debug flow` : route, politique, traduction)
5. **Le trafic repart-il, et est-il compris de l'autre côté ?** (le sniffer en sortie, les sessions)

Chaque panne ci-dessous se règle avec les outils du chapitre 9. Notez que, pour chaque panne, nous suivons le même rituel : **symptôme, diagnostic, réparation, vérification**. Cette dernière étape est essentielle : on ne déclare jamais une panne résolue sans l'avoir **testée**.

### Panne n° 1 : le site web n'est plus joignable depuis Internet

Quelqu'un a « mis de côté » une politique. Le directeur : « Les clients n'arrivent plus sur le site de rendez-vous. »

{{step:tp5-p1-casse}}

D'abord, le symptôme, depuis « Internet » (le code 28 signifie que la connexion a expiré) :

{{step:tp5-p1-symptome}}

Question 3 : le trafic arrive-t-il ? Armons la trace (nous avions déjà vu la méthode) puis rejouons la requête :

{{step:tp5-p1-armer}}

{{step:tp5-p1-rejouer}}

Que décide le pare-feu ?

{{step:tp5-p1-trace}}

Le trafic **arrive** (`from wan1`), est **correctement dirigé** (`via port2`, donc la VIP traduit bien) mais est **refusé par la politique 0**, le refus implicite : aucune politique ne le laisse passer. La politique qui devait le faire, la numéro 3, a un problème :

{{step:tp5-p1-lecture}}

`set status disable` : elle est désactivée. On la réactive, et on vérifie :

{{step:tp5-p1-reparation}}

{{step:tp5-p1-verif}}

### Panne n° 2 : les postes n'accèdent plus à Internet

Plus aucun poste du LAN ne sort. Le directeur est catégorique : « Rien n'a changé ! »

{{step:tp5-p2-casse}}

(Rien n'a changé… sauf que quelqu'un vient de modifier la politique 1.) Armons la trace, reproduisons le symptôme :

{{step:tp5-p2-armer}}

{{step:tp5-p2-symptome}}

{{step:tp5-p2-trace}}

Remarquez la différence avec la panne précédente : le routage dit `via wan1` (le chemin de sortie réel), mais la politique 1 est configurée pour sortir par `port3`. La politique et le routage sont **en désaccord** : le paquet sort par `wan1`, mais aucune politique ne couvre `port1 → wan1`. Résultat : politique 0. La leçon : l'interface de sortie d'une politique **doit correspondre** à l'interface choisie par le routage. Réparation :

{{step:tp5-p2-reparation}}

{{step:tp5-p2-verif}}

### Panne n° 3 : le site répond… dans le vide

Troisième appel : le site web est « tombé », alors que la politique est en place et active. Après un changement sur le serveur, quelqu'un a mis à jour l'objet VIP.

{{step:tp5-p3-casse}}

{{step:tp5-p3-symptome}}

Cette fois, le pare-feu laisse passer (la politique est bonne). Regardons la **table des sessions**, qui montre ce que le pare-feu a réellement fait de la connexion :

{{step:tp5-p3-session}}

La ligne `act=dnat 198.51.100.10:…->203.0.113.2:80(192.168.20.99:80)` est le coupable : le FortiGate traduit l'adresse vers `192.168.20.99`, une adresse où **aucun serveur ne répond**. Les paquets partent, personne ne répond (`reply=0/0/1`). La VIP pointe vers la mauvaise adresse. Réparation (en pensant à vider les sessions mortes) :

{{step:tp5-p3-reparation}}

{{step:tp5-p3-verif}}

::: remember
Trois pannes, trois outils : la **trace** (`debug flow`) quand le pare-feu **refuse**, la **table des sessions** quand il **accepte mais que rien ne revient**, et le **sniffer** pour confirmer ce qui entre et ce qui sort. Commencez toujours par préciser le symptôme.
:::

::: summary
- Une méthode en cinq questions : quel symptôme précis, qu'est-ce qui a changé, le trafic arrive-t-il, que décide le pare-feu, repart-il et est-il compris.
- Refus : `debug flow` (politique 0 = refus implicite). Acceptation sans retour : la table des sessions et la traduction appliquée.
- L'interface de sortie d'une politique doit correspondre à celle du routage.
- On ne déclare une panne résolue qu'après l'avoir **testée**.
:::
