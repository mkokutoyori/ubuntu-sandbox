## Annexe A : toutes les formules à connaître

L'examen ne fournit **aucun** formulaire. Recopiez cette annexe à la main une fois par semaine : au bout d'un mois, vous n'en aurez plus besoin.

### Fondations

| Quoi | Formule |
|------|---------|
| Perte attendue | EL = PD × LGD × EAD |
| Risque d'un portefeuille | σ² = w~A~²σ~A~² + w~B~²σ~B~² + 2 w~A~ w~B~ ρ σ~A~ σ~B~ |
| Bêta | β = Cov(R~i~, R~M~) ÷ σ~M~² = ρ σ~i~ ÷ σ~M~ |
| MEDAF | E(R) = R~f~ + β (R~M~ − R~f~) |
| Sharpe ; Treynor | (R~p~ − R~f~) ÷ σ~p~ ; (R~p~ − R~f~) ÷ β~p~ |
| RAROC | (revenu − coûts − EL + revenu du capital) × (1 − impôt) ÷ capital |
| Mélange de risque minimal | w~A~ = (σ~B~² − ρσ~A~σ~B~) ÷ (σ~A~² + σ~B~² − 2ρσ~A~σ~B~) |
| Taux effectif annuel | (1 + r/m)^m^ − 1 |
| Alpha de Jensen | R~p~ − [R~f~ + β~p~ (R~M~ − R~f~)] |
| Ratio d'information | moyenne (R~p~ − R~b~) ÷ écart type (R~p~ − R~b~) |
| Covariance par un facteur | β~i~ β~j~ σ~F~² |
| Levier maximal en *repo* | 1 ÷ décote |
| Fama-French | R~f~ + β~M~ (R~M~ − R~f~) + β~s~ SMB + β~v~ HML |

### Quantitatif

| Quoi | Formule |
|------|---------|
| Bayes | P(B sachant A) = P(A sachant B) P(B) ÷ P(A) |
| Combinaison linéaire | Var(aX + bY) = a²σ~X~² + b²σ~Y~² + 2ab Cov |
| Binomiale | moyenne np ; variance np(1 − p) |
| Poisson | λ^k^ e^−λ^ ÷ k! ; moyenne = variance = λ |
| Normale conditionnelle | σ~Y~² (1 − ρ²) |
| Moyenne d'une lognormale | e^μ+σ²/2^ |
| Test d'une moyenne | t = (x̄ − μ~0~) ÷ (s ÷ √n) |
| Test de deux moyennes | (x̄~1~ − x̄~2~) ÷ √(s~1~²/n~1~ + s~2~²/n~2~) |
| Test d'une variance | (n − 1) s² ÷ σ~0~² ; khi-deux |
| Régression | β = Cov(X, Y) ÷ Var(X) ; α = Ȳ − β X̄ |
| R² ajusté | 1 − (n − 1) ÷ (n − k − 1) × (1 − R²) |
| F de la régression | (ESS ÷ k) ÷ [RSS ÷ (n − k − 1)] |
| AIC ; BIC | T ln(σ̂²) + 2k ; T ln(σ̂²) + k ln(T) |
| VIF | 1 ÷ (1 − R~j~²) |
| AR(1) | moyenne δ ÷ (1 − φ) ; variance σ² ÷ (1 − φ²) |
| MA(1) | première autocorrélation θ ÷ (1 + θ²), puis zéro |
| Tirages corrélés | X~2~ = ρ Z~1~ + √(1 − ρ²) Z~2~ |
| Indice de Gini | 1 − somme des proportions au carré |
| Jarque-Bera | n ÷ 6 × [S² + (K − 3)² ÷ 4] |
| Précision ; rappel | TP ÷ (TP + FP) ; TP ÷ (TP + FN) |

### Marchés

| Quoi | Formule |
|------|---------|
| Prix à terme | S e^rT^ ; (S − I) e^rT^ ; S e^(r−q)T^ |
| Matière première | S e^(r+u−y)T^ |
| Avec frais de stockage | (S + U) e^rT^ |
| Fisher | 1 + r~nominal~ = (1 + r~réel~)(1 + π) |
| Change | S (1 + r~cotation~)^T^ ÷ (1 + r~base~)^T^ |
| Valeur d'un *forward* long | (F~0~ − K) e^−rT^ |
| Couverture optimale | h* = ρ σ~S~ ÷ σ~F~ ; N = h* Q~A~ ÷ Q~F~ |
| Couverture d'actions | N = (β* − β) V~A~ ÷ V~F~ |
| Couverture de taux | N = P D~P~ ÷ (V~F~ D~F~) |
| Parité *call-put* | c + K e^−rT^ = p + S |
| Taux à terme, en continu | (R~2~T~2~ − R~1~T~1~) ÷ (T~2~ − T~1~) |
| Taux à terme à un an dans un an, taux annuels | (1 + R~2~)² ÷ (1 + R~1~) − 1 |
| Exposition nette en devise | actifs − dettes + achats à terme − ventes à terme |
| Taux au pair, taux d'un swap | (1 − d~n~) ÷ (d~1~ + … + d~n~) |
| Mensualité | P i ÷ [1 − (1 + i)^−n^] |
| CPR et SMM | CPR = 1 − (1 − SMM)^12^ |
| Moins chère à livrer | minimum de prix − futures × CF |
| Swap (reçoit le fixe) | B~fixe~ − B~variable~ |

### Évaluation

| Quoi | Formule |
|------|---------|
| VaR normale | z σ − μ ; mise à l'échelle par √T |
| VaR de deux positions | √(V~A~² + V~B~² + 2ρ V~A~ V~B~) |
| EWMA | σ² = λ σ² + (1 − λ) r² |
| GARCH | σ² = ω + α r² + β σ² ; long terme ω ÷ (1 − α − β) |
| Demi-vie d'un choc | ln 0,5 ÷ ln(α + β) |
| Survie | e^−λt^ ; λ ≈ écart ÷ (1 − recouvrement) |
| Écart type d'un prêt | L √[PD (1 − PD)] |
| Portefeuille de *n* prêts | σ √[n + n(n − 1) ρ] |
| Contribution d'Euler | covariance avec le total ÷ écart type total |
| Distance au défaut | [ln(V/D) + (μ − σ²/2) T] ÷ (σ√T) |
| Ligne de crédit | EAD = tiré + facteur × non tiré |
| Capital de crédit | (WCDR − PD) × LGD × EAD |
| Duration modifiée | D~Mac~ ÷ (1 + y/m) |
| Duration effective | (P~−~ − P~+~) ÷ (2 P~0~ Δy) |
| Variation du prix | −D Δy + ½ C (Δy)² |
| DV01 | P × D × 0,0001 |
| Arbre | u = e^σ√Δt^ ; d = 1/u ; p = (e^rΔt^ − d) ÷ (u − d) |
| Black-Scholes-Merton | S N(d~1~) − K e^−rT^ N(d~2~) |
| d~1~ ; d~2~ | [ln(S/K) + (r + σ²/2) T] ÷ (σ√T) ; d~1~ − σ√T |
| Delta | *call* N(d~1~) ; *put* N(d~1~) − 1 |
| Gamma ; *vega* | n(d~1~) ÷ (Sσ√T) ; S√T n(d~1~) |
| À la monnaie, taux proche de zéro | 0,4 S σ √T |
| Delta-gamma | Δ ΔS + ½ Γ (ΔS)² |
| Warrant | *call* × N ÷ (N + M) |
