## Annexe A : les formules, et deux jeux de normes

Le jour de l'examen, vous n'aurez aucun formulaire. Il faut donc connaître les formules du programme, et cette annexe les réunit dans l'ordre des chapitres.

Ne l'apprenez pas par cœur avant d'avoir lu les chapitres : une formule que l'on ne comprend pas s'oublie en quelques jours. Quand une partie est terminée, cachez la colonne de droite, écrivez chaque formule de mémoire, puis comparez. Si l'une d'elles ne vous dit plus rien, retournez au chapitre qui l'explique. L'annexe D vous aidera à le retrouver.

Les mêmes lettres reviennent partout. Voici leur sens.

| Lettre | Ce qu'elle désigne |
|:---:|---|
| r, y | un taux de rendement ou d'intérêt ; r~f~ est le taux sans risque, r~m~ ou R~m~ le rendement du marché |
| t, T, n | un temps ou un nombre de périodes ; dans (1 − t), t est le taux d'impôt |
| Σ | la somme de tous les termes |
| σ, s | l'écart type d'une population, ou d'un échantillon |
| μ, μ~0~ | une moyenne, ou la valeur supposée par l'hypothèse nulle |
| ρ | une corrélation |
| w | un poids, c'est-à-dire la part d'un placement dans l'ensemble |
| Δ | une variation |
| P, V | un prix, une valeur ; l'indice 0 désigne aujourd'hui, 1 la période suivante |
| D | un dividende, une dette ou une duration, selon le sujet |
| g | un taux de croissance |
| S, X, F | le prix du sous-jacent, le prix d'exercice, le prix à terme |
| c, p | le prix d'un *call*, le prix d'un *put* |

### Méthodes quantitatives

| Quoi | Formule |
|------|---------|
| Rendement sur la période (HPR) | (P~1~ − P~0~ + revenu) ÷ P~0~ |
| Moyenne géométrique | [(1 + R~1~)(1 + R~2~)…(1 + R~n~)]^1/n^ − 1 |
| Moyenne harmonique | n ÷ Σ(1/X~i~) |
| Rendement continu | ln(P~1~ ÷ P~0~) |
| Taux effectif annuel | (1 + r/m)^m^ − 1 |
| Rendement avec levier | R~p~ + (dette ÷ fonds propres)(R~p~ − r~dette~) |
| Rendement réel | (1 + nominal) ÷ (1 + inflation) − 1 |
| Valeur actuelle | FV ÷ (1 + r)^n^ |
| Rente perpétuelle | versement ÷ r |
| Annuité, valeur actuelle | versement × [1 − (1 + r)^−n^] ÷ r |
| Taux implicite | (1 + z~2~)² ÷ (1 + z~1~) − 1 |
| Variance d'échantillon | Σ(X − moyenne)² ÷ (n − 1) |
| Semi-déviation cible | √[Σ(X − cible)² pour X ≤ cible, ÷ (n − 1)] |
| Coefficient de variation | s ÷ moyenne |
| Bayes | P(A sachant B) = P(B sachant A) P(A) ÷ P(B) |
| Corrélation | Cov ÷ (σ~1~σ~2~) |
| Risque à deux actifs | √[w~1~²σ~1~² + w~2~²σ~2~² + 2w~1~w~2~ρσ~1~σ~2~] |
| Ratio de Roy | (E(R) − seuil) ÷ σ |
| Erreur standard | s ÷ √n |
| Statistique t d'une moyenne | (moyenne − μ~0~) ÷ (s ÷ √n) |
| Test d'une corrélation | r√(n − 2) ÷ √(1 − r²) |
| Pente d'une régression | Cov(X, Y) ÷ Var(X) |
| R² | variation expliquée ÷ variation totale |

### Économie

| Quoi | Formule |
|------|---------|
| Profit maximal | revenu marginal = coût marginal |
| Arrêt à court terme | prix < coût variable moyen |
| Herfindahl-Hirschman | Σ parts de marché² |
| Multiplicateur budgétaire | 1 ÷ [1 − PMC(1 − t)] |
| Taux neutre | croissance tendancielle + inflation cible |
| Change réel | S × (indice des prix étranger ÷ indice national) |
| Cours croisé | A/C = A/B × B/C |
| Change à terme (A/B) | S × (1 + r~A~) ÷ (1 + r~B~) |

### États financiers

| Quoi | Formule |
|------|---------|
| EPS de base | (résultat − dividendes privilégiés) ÷ actions moyennes |
| EPS dilué : convertibles | (résultat + intérêts(1 − t)) ÷ (actions + actions créées) |
| EPS dilué : options | actions créées = n × (1 − X ÷ prix moyen) |
| CFO, méthode indirecte | résultat + amortissement − pertes et gains − hausse du BFR |
| FCFF | CFO + intérêts(1 − t) − capex |
| FCFE | CFO − capex + emprunts nets |
| FIFO à partir du LIFO | stock LIFO + réserve LIFO |
| Dégressif double | 2 ÷ durée × valeur comptable |
| Jours de stock, de clients, de fournisseurs | 365 ÷ rotation |
| Cycle de conversion | jours de stock + clients − fournisseurs |
| Liquidité générale ; réduite | actifs courants ÷ dettes courantes ; sans les stocks |
| ROE (DuPont) | marge nette × rotation des actifs × levier |
| ROE, cinq facteurs | charge d'impôt × charge d'intérêts × marge EBIT × rotation × levier |
| Couverture des intérêts | EBIT ÷ intérêts |

### Finance d'entreprise

| Quoi | Formule |
|------|---------|
| Coût d'un escompte refusé | (1 + d ÷ (1 − d))^365/jours^ − 1 |
| VAN | Σ flux ÷ (1 + r)^t^ |
| TRI | le taux qui annule la VAN |
| ROIC | EBIT(1 − t) ÷ capital investi moyen |
| WACC | w~d~ r~d~(1 − t) + w~e~ r~e~ |
| MM avec impôt | V~L~ = V~U~ + t × D |
| MM, coût des fonds propres | r~e~ = r~0~ + (r~0~ − r~d~)(D/E), × (1 − t) avec impôt |

### Actions

| Quoi | Formule |
|------|---------|
| Appel de marge | P~0~ × (1 − marge initiale) ÷ (1 − marge de maintien) |
| Gordon | V~0~ = D~1~ ÷ (r − g) |
| Croissance soutenable | ROE × (1 − taux de distribution) |
| Action de préférence | dividende ÷ r |
| PER justifié (futur) | taux de distribution ÷ (r − g) |
| Valeur d'entreprise | capitalisation + dette + minoritaires − trésorerie |
| CAPM | r~f~ + β(r~m~ − r~f~) |
| Fama-French | r~f~ + β~1~(prime) + β~2~ SMB + β~3~ HML |

### Obligations

| Quoi | Formule |
|------|---------|
| Prix plein | valeur actuelle au dernier coupon × (1 + r)^t/T^ |
| Intérêts courus | coupon × t ÷ T |
| Rendement courant | coupon annuel ÷ prix |
| Changer de périodicité | (1 + y~m~/m)^m^ = (1 + y~n~/n)^n^ |
| Prix avec taux d'escompte | FV × (1 − jours ÷ 360 × DR) |
| Taux au pair | 100 × (1 − DF~n~) ÷ ΣDF |
| Duration modifiée | Macaulay ÷ (1 + r) |
| Duration approchée | (PV~−~ − PV~+~) ÷ (2 × ΔY × PV~0~) |
| Convexité approchée | (PV~−~ + PV~+~ − 2PV~0~) ÷ (ΔY² × PV~0~) |
| Variation de prix | −D × ΔY + ½ × C × ΔY² |
| PVBP | (PV~−~ − PV~+~) ÷ 2 pour 1 pb |
| Écart de duration | Macaulay − horizon |
| Perte attendue | PD × (1 − récupération) |
| OAS | Z-spread − valeur de l'option |
| LTV ; DSCR | prêt ÷ valeur ; NOI ÷ service de la dette |

### Dérivés

| Quoi | Formule |
|------|---------|
| Prix à terme | S~0~(1 + r)^T^, plus les coûts, moins les revenus (en valeur future) |
| Valeur d'un forward acheté | S~t~ − F~0~ ÷ (1 + r)^T−t^ |
| Acheteur d'un call ; d'un put | max(0, S − X) − prime ; max(0, X − S) − prime |
| Parité call-put | c + X ÷ (1 + r)^T^ = p + S |
| Parité à terme | c + X ÷ (1 + r)^T^ = p + F ÷ (1 + r)^T^ |
| Probabilité neutre au risque | (1 + r − d) ÷ (u − d) |
| Ratio de couverture | (c~u~ − c~d~) ÷ (S~u~ − S~d~) |

### Alternatifs et portefeuille

| Quoi | Formule |
|------|---------|
| MOIC | (valeur reçue + valeur restante) ÷ capital versé |
| Commission, seuil dur | p × max(0, r − seuil) |
| Valeur par le taux de capitalisation | NOI ÷ taux |
| Utilité | E(r) − ½Aσ² |
| Part risquée optimale | (E(r) − r~f~) ÷ (Aσ²) |
| CAL ; CML | r~f~ + [(E(r) − r~f~) ÷ σ] × σ~p~ |
| Bêta | Cov(i, m) ÷ σ~m~² = ρσ~i~ ÷ σ~m~ |
| Sharpe ; Treynor | (R~p~ − R~f~) ÷ σ~p~ ; ÷ β~p~ |
| M² | Sharpe × σ~m~ + R~f~ |
| Alpha de Jensen | R~p~ − [R~f~ + β(R~m~ − R~f~)] |

### IFRS contre US GAAP

Ces deux systèmes comptables ont été présentés au chapitre 26. L'examen demande souvent ce qui change quand on passe de l'un à l'autre. Le tableau réunit les différences expliquées dans la partie sur les états financiers.

| Sujet | IFRS | US GAAP |
|-------|------|---------|
| Méthode LIFO | interdite | permise |
| Stocks dépréciés : reprise | oui, jusqu'au coût | non |
| Frais de développement | à l'actif sous conditions | en charge, sauf certains logiciels |
| Immobilisations | coût, ou réévaluation | coût seulement |
| Test de dépréciation | une étape : valeur recouvrable | deux étapes : flux non actualisés, puis juste valeur |
| Reprise de dépréciation d'un actif gardé | oui, sauf *goodwill* | non |
| Locataire | un seul modèle | financement ou location simple |
| Intérêts payés, flux de trésorerie | choix, puis financement avec IFRS 18 | exploitation |
| Dividendes reçus | choix, puis investissement avec IFRS 18 | exploitation |
| Impôt différé actif | inscrit s'il est probable qu'il serve | inscrit, avec provision si besoin |

::: warning
IFRS 18 s'applique aux exercices ouverts à partir du 1^er^ janvier 2027. À l'examen, l'énoncé précise la norme suivie. Lisez-le deux fois.
:::
