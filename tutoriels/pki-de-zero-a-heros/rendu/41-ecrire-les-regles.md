## Écrire les règles

Un client important demande à la Fruitière : « Vous signez vous-mêmes vos certificats. Pourquoi devrions-nous y croire ? »

Vous pourriez lui montrer la cave. Il ne viendra pas. Il veut un **document**.

### Deux documents, deux questions

- La **CP** (*Certificate Policy*, politique de certification) dit **ce que** l'on exige. « La clé de la racine est conservée hors ligne. »
- La **CPS** (*Certification Practice Statement*, déclaration des pratiques) dit **comment** on le fait. « Elle est sur la machine AC-RACINE, à la cave, dans un coffre à deux clés, et n'a aucun câble. »

La première change rarement et se donne au client. La seconde bouge avec l'organisation. Beaucoup de petites structures n'en écrivent qu'une, et c'est très bien.

::: warning
Un piège classique : télécharger la CPS d'une grande autorité, remplacer le nom, imprimer. Vous venez de **promettre par écrit** un HSM, une garde jour et nuit et un audit annuel. L'auditeur ne vous reprochera pas de ne pas les avoir. Il vous reprochera d'avoir menti.
:::

### Un plan tout fait

Personne n'invente le sommaire. La RFC 3647 en propose un, en neuf chapitres, et tout le monde le suit : on peut ainsi comparer deux autorités page à page.

| N° | Titre | Ce que nous y mettons | Vu au chapitre |
|---|---|---|---|
| 1 | Introduction | qui, pour qui, pour quels usages | 11 |
| 2 | Publication | l'adresse du kiosque, la fréquence des listes | 15, 23 |
| 3 | Identification | comment on vérifie qui demande | 14, 36 |
| 4 | Cycle de vie | demander, signer, renouveler, révoquer | 14, 23, 37 |
| 5 | Mesures physiques et humaines | la cave, les témoins, les rôles, les journaux | 12 |
| 6 | Mesures techniques | tailles de clés, coffres, durées | 4, 38 |
| 7 | Profils | les extensions de chaque certificat, listes, OCSP | 8, 13 |
| 8 | Audit | qui vient vérifier, et quand | celui-ci |
| 9 | Juridique | responsabilités, tarifs, données personnelles | l'avocat |

Vous avez déjà fait le travail. Il ne reste qu'à l'écrire.

### Trois phrases, bonnes et mauvaises

> *« Les demandes sont vérifiées avec soin. »*

Inutile. Personne ne peut dire si c'est vrai.

> *« Toute demande concernant une personne est confirmée par un appel au numéro inscrit dans le registre du personnel, jamais à celui donné dans la demande. La date, l'heure et le nom de l'appelant sont notés dans le registre des émissions. »*

On peut le contrôler : il suffit d'ouvrir le registre.

> *« La révocation est immédiate. »*

Faux, et vous le savez : `rafraichir-crl` passe toutes les dix minutes. Écrivez plutôt :

> *« Une demande de révocation urgente est traitée dans l'heure ouvrée. Les services de la Fruitière en tiennent compte au plus tard dix minutes après la publication. Les autres clients dépendent de leur propre rythme de lecture des listes, et au pire des sept jours de validité de la liste. »*

::: remember
Une bonne règle se vérifie avec un oui ou un non, par quelqu'un qui n'était pas là.
:::

### Écrire aussi les exceptions

Au chapitre 37, nous avons renouvelé le certificat OCSP avec la même clé, contre notre propre habitude. Ce n'est pas grave. Le cacher le serait.

On tient donc un petit registre des **écarts** : lequel, pourquoi, accepté par qui, jusqu'à quand. La dernière colonne est la plus importante. Une exception sans date de fin s'appelle une règle.

### Le numéro de la politique

Une politique peut porter un numéro officiel, un OID, et ce numéro s'inscrit dans les certificats, dans l'extension `certificatePolicies`. Un client exigeant peut alors refuser tout certificat qui ne porte pas le bon. C'est ainsi que l'on distingue par machine un certificat émis après une visite en personne d'un certificat émis par un robot. On demande sa branche de numéros à l'IANA. C'est gratuit.

### L'audit vu de l'autre côté

Un auditeur n'est pas venu vous piéger. Il compare trois choses :

1. ce que vous **écrivez** ;
2. ce que vous **faites** ;
3. ce que vous **pouvez prouver**.

La plupart des échecs viennent du troisième point. La cérémonie a eu lieu, tout était parfait, et le procès-verbal est introuvable.

Voici ce qu'il demandera chez nous. Essayez de répondre avant de lire la colonne de droite.

| Il demande | Vous montrez |
|---|---|
| la preuve de la cérémonie | le procès-verbal signé, avec l'empreinte de la racine |
| tous les certificats émis en décembre | les copies rangées dans `emis/`, qui portent la date de début ; `index.txt` seul ne connaît que la date de **fin** |
| la vérification faite pour **celui-ci**, qu'il choisit au hasard | le registre des appels |
| une révocation, de l'appel à l'effet | les heures du chapitre 26 |
| que la liste publiée est à jour, **maintenant** | `openssl crl -nextupdate` |
| la liste des personnes ayant accès à la phrase de E1 | euh |

La dernière ligne est notre point faible, et vous le connaissiez. Mieux vaut l'annoncer soi-même, avec un plan et une date, que d'attendre qu'il le trouve.

::: audit
- Chaque phrase de la CPS est-elle vérifiable ? Prenez-en cinq au hasard et essayez.
- La version publiée est-elle celle que l'on applique ? Quand l'a-t-on relue ?
- Les écarts ont-ils tous une date de fin et une signature ?
- Les rôles incompatibles (demander, valider, signer) sont-ils bien séparés, dans les faits ?
:::

::: summary
- **CP** : ce que l'on exige. **CPS** : comment on le fait.
- La RFC 3647 fournit le plan en neuf chapitres.
- On n'écrit que ce que l'on fait, sous une forme que l'on peut vérifier.
- Une exception s'écrit, se signe et se termine.
- L'auditeur compare l'écrit, le fait et la **preuve**.
:::
