## Une prise, un visage : port-security

La prise de la galerie ne devrait accueillir qu'une machine à la fois : celle du visiteur. Pas dix mille visages par minute. Pas deux, même. Disons-le au commutateur.

### La consigne du gardien

{{step:ch28-accueil}}

Lisons :

- `switchport port-security` : la surveillance est active. Sans cette ligne, **les suivantes ne font rien**, et le commutateur ne vous préviendra pas ;
- `maximum 1` : un seul visage. À la billetterie, deux : le poste de Nour, et le petit terminal qu'on y branche le samedi ;
- `mac-address sticky` : *retiens le premier que tu vois*. Personne n'aura à recopier d'adresses ;
- `violation` : que faire du visage de trop.

| Le mot | Ce qui arrive à l'inconnu | Ce que vous savez | Où l'employer |
|---|---|---|---|
| `protect` | ses trames sont jetées | rien | presque jamais |
| `restrict` | ses trames sont jetées | un compteur et une ligne de journal | un poste de travail : Nour continue de vendre |
| `shutdown` | **la prise s'éteint** | un compteur, une ligne, et une prise noire | un lieu public |

{{step:ch28-etat}}

### Le gardien mémorise

{{step:ch28-apprises}}

{{step:ch28-legitime}}

{{step:ch28-collantes}}

`SecureSticky` : les deux premiers visages sont notés, avec leur pièce. Ces lignes entrent dans la configuration en cours ; il faudra donc **enregistrer** pour qu'elles survivent à un redémarrage.

### L'intrus change de visage

Reprenons la chaise pliante :

{{step:ch28-usurpation}}

Aucune réponse. Que s'est-il passé ?

{{step:ch28-violation}}

`Secure-shutdown`. Au tout premier mot prononcé avec un autre visage, la prise s'est éteinte. L'inondation MAC de tout à l'heure se serait arrêtée à la deuxième trame.

{{step:ch28-journal}}

Et le journal, parti vers le serveur au même instant (chapitre 22), donne le lieu, l'heure et le faux visage.

::: remember
Une prise **err-disabled** n'est pas en panne : elle est punie. On va d'abord voir *qui* était dessus, ensuite seulement on la rallume.
:::

### Lever la punition

{{step:ch28-rendu}}

{{step:ch28-relever}}

{{step:ch28-revenu}}

`shutdown` puis `no shutdown` : il faut éteindre une prise déjà éteinte pour pouvoir la rallumer. Et si personne ne vient, les deux lignes `errdisable recovery` posées plus haut la rallumeront seules, au bout de cinq minutes. Dans une galerie, c'est raisonnable : le visiteur maladroit se réconcilie tout seul, l'attaquant perd cinq minutes à chaque essai.

### Ce que port-security ne fait pas

::: question
Et si l'intrus copie **le visage de Nour** et se branche à sa place ?
:::

Alors il passe. Port-security compte des visages, il ne vérifie pas des identités : souvenez-vous, une adresse MAC s'écrit au crayon. Cette protection arrête l'inondation, les petits commutateurs clandestins sous les bureaux et les curieux. Pour demander **qui** l'on est avant d'ouvrir une prise, il existe **802.1X**, qui interroge le registre RADIUS du chapitre 20. Nous en reparlerons en conclusion.

### Exercice

Firmin remplace l'ordinateur du visiteur par un neuf, sur la **même** prise. Que va-t-il se passer, et quelles commandes taperez-vous ?

::: info
**Correction.** Nouvelle machine, nouveau visage : violation, prise éteinte. L'ancien visage est « collé », rallumer ne suffit donc pas. Il faut l'oublier d'abord :

`clear port-security sticky interface FastEthernet0/2`, puis `shutdown` et `no shutdown` sur la prise. Le premier visage vu sera celui de la nouvelle machine. Et `write memory`.
:::

### En résumé

- `switchport port-security` active la surveillance ; `maximum`, `sticky` et `violation` la règlent.
- `restrict` pour un collègue, `shutdown` pour un lieu public.
- Une prise err-disabled se relève après enquête, par `shutdown` puis `no shutdown`, ou toute seule avec `errdisable recovery`.
- Compter les visages n'est pas vérifier les identités.
