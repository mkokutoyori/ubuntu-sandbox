## Remonter jusqu'à la personne

Au chapitre 12, nous avons défini le bénéficiaire effectif : la personne physique qui possède ou contrôle, en bout de chaîne. Facile à dire. Voici le schéma que l'avocat de *Nacre Import* a fini par envoyer :

<figure><img src="figures/chaine-nacre.svg" alt="La chaîne de détention de Nacre Import"/><figcaption>Qui possède vraiment Nacre Import ?</figcaption></figure>

*Nacre Import* appartient à 60 % à *Coral Holdings* et à 40 % à une société *Brisants*. *Coral* est détenue à 50 % par Karim Doss et à 50 % par Lena Voss. *Brisants* appartient à 70 % à Karim Doss et à 30 % à Paul Aster.

Regardez le premier étage : aucun être humain. Regardez le deuxième : Karim apparaît deux fois. Combien possède-t-il au total ?

### Le calcul, à la main

{{let karim = 0.6 * 0.5 + 0.4 * 0.7}}
{{let lena = 0.6 * 0.5}}
{{let paul = 0.4 * 0.3}}
Deux règles suffisent.

**Le long d'une chaîne, on multiplie.** Si *Coral* possède 60 % de *Nacre* et que Karim possède la moitié de *Coral*, il possède la moitié de 60 %, soit {{= 100 * 0.6 * 0.5 ; 0}} %.

**Entre deux chaînes, on additionne.** Karim passe aussi par *Brisants* : 70 % de 40 %, soit {{= 100 * 0.4 * 0.7 ; 0}} %.

| Personne | Par Coral | Par Brisants | Total |
|---|:-:|:-:|:-:|
| Karim Doss | 60 % × 50 % = 30 % | 40 % × 70 % = 28 % | **{{= 100 * karim ; 0}} %** |
| Lena Voss | 60 % × 50 % = 30 % | | **{{= 100 * lena ; 0}} %** |
| Paul Aster | | 40 % × 30 % = 12 % | **{{= 100 * paul ; 0}} %** |

Le total fait bien {{= 100 * (karim + lena + paul) ; 0}} %. Vérifiez-le toujours : s'il manque un morceau, quelqu'un manque aussi.

Avec un seuil à 25 %, Karim et Lena sont bénéficiaires effectifs. Paul ne l'est pas par la propriété.

### Le même calcul, par la machine

À la main, trois personnes suffisent à occuper un quart d'heure. Certains dossiers en ont quarante. Vous savez programmer, ou vous êtes curieux : voici un petit programme qui suit toutes les chaînes à notre place. `STAKES` dit qui possède quoi, et la fonction remonte étage par étage, en multipliant.

```python
STAKES = {
    "Nacre Import": {"Coral Holdings": 0.60, "Brisants": 0.40},
    "Coral Holdings": {"Karim Doss": 0.50, "Lena Voss": 0.50},
    "Brisants": {"Karim Doss": 0.70, "Paul Aster": 0.30},
}

def owners(entity, share=1.0, totals=None):
    totals = {} if totals is None else totals
    for holder, stake in STAKES[entity].items():
        if holder in STAKES:
            owners(holder, share * stake, totals)
        else:
            totals[holder] = totals.get(holder, 0) + share * stake
    return totals

for person, share in sorted(owners("Nacre Import").items(), key=lambda item: -item[1]):
    verdict = "bénéficiaire effectif" if share >= 0.25 else "sous le seuil"
    print(f"{person:<12} {share:6.1%}  {verdict}")
```

{{output}}

::: warning
Ce programme tournerait sans fin si *Coral* possédait une part de *Nacre* qui possède *Coral*. Ces **participations circulaires** existent. Techniquement, il faut garder la liste des sociétés déjà visitées. Humainement, il faut se demander pourquoi quelqu'un a construit une boucle.
:::

### Propriété n'est pas contrôle

Paul détient 12 %. Fin de l'histoire ? Pas encore. Le contrat de *Nacre* lui donne le droit de nommer le gérant et d'approuver chaque paiement. Il **contrôle** la société sans la posséder.

On cherche donc dans cet ordre, qui est celui du GAFI :

1. qui possède une **participation de contrôle** ? (le calcul ci-dessus)
2. s'il y a un doute, ou si personne n'atteint le seuil : qui **contrôle par d'autres moyens** ? Droits de vote, pacte, famille, prêt décisif, pouvoir de nommer ;
3. à défaut seulement : le **dirigeant principal** (*senior managing official*).

::: error
« Personne n'atteint 25 %, j'inscris le directeur et je ferme le dossier. » Le dirigeant est la **dernière** solution, pas la plus rapide. On doit pouvoir montrer qu'on a cherché. Quatre cousins à 24 % chacun ne sont pas une coïncidence.
:::

### Sanctions : ne pas mélanger les règles

Supposons que Karim soit placé sur la liste de l'OFAC. *Nacre* est-elle bloquée ? La règle des 50 % ne se calcule **pas** comme ci-dessus. L'OFAC ne multiplie pas ; il avance société par société. Karim possède 50 % de *Coral* : *Coral* est donc bloquée, **tout entière**. Il possède 70 % de *Brisants* : bloquée aussi. *Nacre* appartient à 60 % et 40 % à deux sociétés bloquées, soit 100 % : bloquée.

Imaginez maintenant une chaîne unique : une personne bloquée possède 50 % de A, qui possède 50 % de B. En multipliant, elle n'aurait que {{= 100 * 0.5 * 0.5 ; 0}} % de B. Pour l'OFAC, A est bloquée, donc B, détenue à 50 % par A, l'est aussi. Même schéma, deux questions, deux réponses.

### À l'examen

{{drill-en:ch28}}

::: summary
- Le long d'une chaîne, on **multiplie** ; entre les chaînes, on **additionne**. Le total doit faire 100 %.
- Trois étapes : **propriété**, puis **contrôle** par d'autres moyens, puis, à défaut, **dirigeant** principal.
- Boucles et quatre associés à 24 % : demandez pourquoi.
- Règle des 50 % de l'OFAC : on avance **société par société**, sans multiplier.
:::
