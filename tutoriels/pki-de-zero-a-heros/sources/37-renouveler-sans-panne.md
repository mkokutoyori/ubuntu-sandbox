## Renouveler sans panne

Nous avons un guichet qui signe tout seul. Reste l'autre moitié du travail, celle qui réveille les gens la nuit : **installer** le nouveau certificat sans casser l'ancien.

Un bon robot de renouvellement ressemble à un bon couvreur. Il ne retire pas les vieilles tuiles avant d'avoir les neuves en main.

### Quand ?

Au **tiers restant** de la vie. Un certificat de trente jours se renouvelle vers le vingtième. Un certificat de quatre-vingt-dix jours, vers le soixantième.

::: question
Pourquoi si tôt ? On gaspille dix jours !
:::

On ne gaspille rien : ces dix jours sont votre droit à l'erreur. Si le guichet est en panne le vingtième jour, le robot réessaiera le lendemain, puis le surlendemain. Aucune cliente ne verra rien. Un renouvellement fait la veille n'a droit qu'à un seul essai.

### Le script

{{step:ch37-script}}

Lisez-le comme une suite de promesses :

1. **Une clé neuve à chaque fois.** Si l'ancienne avait fui sans qu'on le sache, la fuite s'arrête aujourd'hui.
2. **Tout se passe à l'écart**, dans un dossier temporaire. Pendant ce temps, Nginx sert l'ancien certificat.
3. **On vérifie avant d'installer** : la chaîne remonte-t-elle bien à une racine connue ? La clé et le certificat vont-ils ensemble ? C'est la sixième panne du chapitre 22, attrapée avant d'exister.
4. **On garde l'ancien** sous le nom `.avant`.
5. **`nginx -t` a le dernier mot.** S'il refuse, on remet l'ancien et on sort en erreur.
6. **`reload`, pas `restart`.** Les clientes en train de payer ne sont pas coupées.

La ligne `set -e -o pipefail` arrête tout à la première commande qui échoue. Sans elle, un script court joyeusement vers la catastrophe.

### Avant

Depuis le poste de la cliente :

{{step:ch37-avant}}

### Le renouvellement

{{step:ch37-renouveler}}

### Après

{{step:ch37-apres}}

Un autre numéro de série, une autre date, et la boutique n'a pas cligné des yeux. La cliente n'a rien vu. **C'est le plus beau compliment qu'une PKI puisse recevoir.**

### Le jour où cela rate

Un robot qui marche quand tout va bien ne prouve rien. Fermons le guichet :

{{step:ch37-panne}}

{{step:ch37-garde}}

Le script s'arrête, dit pourquoi, rend un code d'erreur, et n'a **touché à rien** : le certificat en place est toujours le bon. Rouvrons :

{{step:ch37-retour}}

### Le rendez-vous

{{step:ch37-minuterie}}

Le robot se lève **toutes les nuits**, mais ne travaille que s'il reste moins de dix jours (864 000 secondes) : c'est notre tiers de vie, vérifié par le `-checkend` du chapitre 35. Le guichet est en panne cette nuit-là ? Il recommence la nuit suivante, et il a dix essais devant lui. Trois heures dix-sept, plutôt que trois heures pile : si tous les robots du monde sonnaient à l'heure ronde, les guichets s'effondreraient. Tout part au journal, et le veilleur du chapitre 35 regarde le résultat **de l'extérieur**. Le robot et son contrôleur ne sont pas la même personne.

### N'oublions pas le répondeur

Le certificat OCSP, lui, vit sur `SRV-AC`, et mourait le premier. On le renouvelle avec la même clé, et on redémarre le service :

{{step:ch37-ocsp}}

Le veilleur, réglé à vingt-cinq jours, n'a plus rien à dire.

Reste le rendez-vous de sept heures, toujours réglé à quarante-cinq jours. Avec des certificats qui en vivent trente, il sonnerait **tous les matins**, et au bout d'une semaine personne ne le lirait plus. Appliquons la règle du sixième, soit cinq jours :

{{step:ch37-seuil}}

Silence, donc, tant que le robot fait son travail. Si le veilleur parle, c'est que cinq nuits de suite ont échoué, et qu'un humain doit s'en mêler aujourd'hui. (Un seuil unique reste grossier : le répondeur, qui vit quatre-vingt-dix jours, mériterait quinze jours d'avance. Un vrai outil de supervision donne à chacun le sien.)

::: question
« La même clé » ? Vous venez d'écrire qu'il en fallait une neuve à chaque fois !
:::

Bien vu. Pour un serveur exposé à tout Internet, une clé neuve est la bonne habitude. Ici, la clé n'a jamais quitté `SRV-AC`, et nous avons fait au plus court. Ce n'est pas interdit : c'est un **choix**, et un choix s'écrit (chapitre 41). Si vous hésitez, prenez la clé neuve.

### Et les autorités elles-mêmes ?

Elles se renouvellent aussi, mais une règle change tout : **une autorité ne peut pas promettre au-delà de sa propre mort**. Un certificat de serveur valable jusqu'en juin, signé par une émettrice qui meurt en avril, meurt en avril.

On remplace donc une émettrice bien avant sa fin :

| Vie de l'émettrice | Que fait-elle ? |
|---|---|
| la plus grande partie | elle signe |
| la dernière durée d'un certificat | elle ne signe plus rien de neuf, mais publie encore ses listes |
| le reste | ses derniers certificats s'éteignent, la suivante a pris le relais |

Pendant quelque temps, **deux émettrices vivent ensemble**. Ce n'est pas un désordre, c'est le plan. Et comme les serveurs envoient leur chaîne complète, les clients n'ont rien à faire. Vous en ferez l'expérience au chapitre 43, en catastrophe.

::: audit
- Quand le dernier renouvellement automatique a-t-il **échoué**, et qu'est-il arrivé ?
- La clé change-t-elle à chaque renouvellement ? Si non, est-ce écrit ?
- Que contient le script si `nginx -t` refuse ?
- La fin de vie de chaque autorité est-elle au calendrier, avec la date de passage de relais ?
:::

::: summary
- On renouvelle au **tiers restant** de la vie, pour pouvoir échouer plusieurs fois.
- Préparer à l'écart, vérifier, garder l'ancien, tester, recharger.
- Un robot se juge le jour où il rate : il ne doit **rien abîmer**.
- Le contrôle est fait par un autre, depuis l'extérieur.
- Une autorité cesse de signer bien avant de mourir, et la suivante est déjà là.
:::
