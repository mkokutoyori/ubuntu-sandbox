## Surveiller les opérations

La Banque Tamarin exécute 316 000 opérations par jour. Admettons qu'un analyste en lise une toutes les dix secondes, sans manger ni dormir. Il lui faudrait plus de trente-six jours pour une seule journée d'activité.

La machine doit donc lire à sa place, et ne lui montrer que ce qui sort de l'ordinaire. Mais « sortir de l'ordinaire », comment l'expliquer à une machine ?

### Écrire une règle

Partons de ce que Nora a vu : des dépôts en espèces répétés, juste sous 10 000 euros. Traduisons en langage de machine : *au moins trois dépôts entre 8 000 et 10 000 euros, sur sept jours, pour le même compte.* C'est une **règle**, ou un **scénario** (*scenario*). Elle a trois ingrédients : un **comportement**, des **seuils**, une **période**.

```python
from datetime import date, timedelta

deposits = [
    ("Lagon Bleu", date(2026, 3, 2), 9400), ("Lagon Bleu", date(2026, 3, 4), 9700), ("Lagon Bleu", date(2026, 3, 6), 9600),
    ("Atelier Maya", date(2026, 3, 3), 640), ("Atelier Maya", date(2026, 3, 6), 910),
    ("Bijouterie Opale", date(2026, 3, 1), 9200), ("Bijouterie Opale", date(2026, 3, 20), 9300),
]

def structuring_alerts(rows, low=8000, high=10000, count=3, days=7):
    alerts = {}
    for account, day, _ in rows:
        window = [amount for other, when, amount in rows
                  if other == account and low <= amount < high and day <= when < day + timedelta(days=days)]
        if len(window) >= count:
            alerts.setdefault(account, (day, len(window), sum(window)))
    return alerts

for account, (day, number, total) in structuring_alerts(deposits).items():
    print(f"{account} : {number} dépôts à partir du {day:%d/%m/%Y}, total {total} euros")
```

{{output}}

*Lagon Bleu* sort. L'atelier de Maya dépose trop peu, la bijouterie trop rarement. La règle fait son travail.

::: question
Et si le gérant dépose désormais 7 900 euros ?
:::

Il passe sous le radar. C'est la grande faiblesse des règles : elles sont **claires, faciles à expliquer, et devinables**. Voilà pourquoi on ne publie jamais ses seuils, et pourquoi on combine plusieurs approches :

| Approche | La question | Force | Limite |
|---|---|---|---|
| **règles** (*rules-based*) | « a-t-il fait ceci ? » | transparente | rigide, contournable |
| **comportement passé** (*behavioral*) | « est-ce inhabituel **pour lui** ? » | s'adapte à chacun | un criminel depuis le premier jour est « normal » |
| **groupe de pairs** (*peer group*) | « est-ce inhabituel **pour un commerce comme lui** ? » | repère celui qui a toujours triché | il faut de bons groupes |
| **réseau** | « **avec qui** ? » | voit les groupes | chapitre 40 |

### Découper avant de surveiller

Un seuil de 10 000 euros est ridicule pour une compagnie aérienne, énorme pour un étudiant. On **segmente** (*segmentation*) : particuliers, petits commerces, grandes entreprises, associations, chacun avec ses seuils. Une bonne segmentation améliore plus un système que cent nouvelles règles.

### Régler les seuils

La première semaine, la règle produit 900 alertes ; 880 sont sans intérêt. Relever le seuil ? Peut-être. Mais comment savoir ce qu'on va perdre ?

On **teste** de part et d'autre de la ligne :

- **au-dessus du seuil** (*above-the-line*) : les alertes produites sont-elles utiles ? Sinon, on peut relever ;
- **en dessous du seuil** (*below-the-line*) : on tire un échantillon d'opérations **juste sous** la ligne, et on les examine comme si elles avaient déclenché. Si l'on y trouve du suspect, la ligne est trop haute.

{{let sampled = 200}}
{{let found = 9}}
Exemple : sur {{= sampled ; 0}} cas pris juste sous le seuil, {{= found ; 0}} auraient mérité une déclaration, soit {{= 100 * found / sampled ; 1}} %. Il faut abaisser le seuil. Zéro sur {{= sampled ; 0}} aurait plutôt rassuré.

::: warning
On ne relève **jamais** un seuil parce que l'équipe est débordée. On le relève parce que des **tests documentés** montrent que rien d'utile ne se trouve en dessous. Plusieurs banques ont été sanctionnées pour avoir calé le nombre d'alertes sur le nombre d'analystes.
:::

### Mesurer

{{let alerts = 900}}
{{let useful = 45}}
Le **taux de faux positifs** : sur {{= alerts ; 0}} alertes, {{= useful ; 0}} utiles ; il y a donc {{= 100 * (alerts - useful) / alerts ; 0}} % de bruit. Des taux supérieurs à 90 % sont fréquents dans le métier. On surveille aussi la **couverture** : chaque risque identifié au chapitre 24 a-t-il au moins un scénario ? Chaque produit est-il branché ?

### Et l'humain ?

L'alerte va à un analyste de premier niveau, puis, si le doute persiste, à un enquêteur : c'est le chapitre 32. Ajoutez la source qu'aucune machine ne remplace : **Nora**. Beaucoup d'affaires célèbres ont commencé par une remarque au guichet.

### Et en temps réel ?

La surveillance classique tourne la nuit, sur la journée écoulée. Pour la **fraude**, c'est trop tard : le virement instantané est parti en dix secondes. On ajoute donc un contrôle **avant exécution**, capable de suspendre quelques opérations. Les équipes fraude et antiblanchiment, longtemps séparées, partagent de plus en plus leurs outils : c'est le rapprochement appelé **FRAML**.

### À l'examen

{{drill-en:ch39}}

::: summary
- Règle = **comportement + seuil + période**. Claire, mais contournable.
- Compléter par le comportement passé, les **pairs**, le réseau.
- **Segmenter** les clients avant de fixer les seuils.
- *Above-the-line* : les alertes sont-elles utiles ? *Below-the-line* : que rate-t-on ?
- Un seuil se règle sur des **tests documentés**, jamais sur l'effectif.
:::
