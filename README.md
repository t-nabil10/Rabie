## v17.12.6 — Navigation supérieure
- Menu latéral ordinateur remplacé par une barre moderne en haut de l’écran.
- Pages regroupées par thème avec menus déroulants.
- Navigation mobile conservée. Aide mise à jour.

## Version 17.12.1 — Achats liés au stock

- Ajout d'une liaison entre facture d'achat et article existant du catalogue Stock.
- Entrée automatique de la quantité achetée et recalcul du coût moyen pondéré.
- Mise à jour du prix d'achat par défaut de l'article.
- Mouvement inverse conservant l'historique lors de la suppression autorisée d'un achat.
- Les dépenses sans stock restent disponibles.
- Aucune migration SQL.

Voir `RAPPORT-CONTROLE-V17-12-1.md` et la rubrique Aide > Comptabilité — Journaux et écritures.

## v17.12.2 — Charges de l’entreprise
Ajout de la saisie indépendante des charges (loyer, téléphone et autres dépenses) sans obligation de créer une fiche fournisseur. Les charges réutilisent le registre, le suivi des règlements et les brouillons comptables existants, sans mouvement de stock. Le compte 61455 — Frais de téléphone est proposé. Voir `RAPPORT-CONTROLE-V17-12-2.md` et la rubrique Comptabilité de l’Aide intégrée.


## v17.12.3 — Plan comptable configurable
- Ajout de comptes personnalisés depuis le Journal des écritures.
- Comptes personnalisés disponibles dans les formulaires d’achats et de charges après actualisation.
- Protection contre la suppression d’un compte déjà utilisé dans des écritures ou des pièces.
- Compte 61455 conservé pour les frais de téléphone.
- Aucun script SQL requis : stockage dans le magasin settings existant.


## v17.12.4 — Liaison fournisseurs et charges
- Le formulaire Nouvelle charge permet maintenant de sélectionner un fournisseur déjà enregistré et de lier la charge à sa fiche via supplierId.
- Le bénéficiaire libre reste disponible pour les dépenses sans fournisseur enregistré.
- La section Aide explique la liaison et la conservation des fiches fournisseurs utilisées.


## Travaux de fin d’exercice (v17.16.0)

Le Journal des écritures permet de préparer des écritures OD brouillon pour l’inventaire/variation des stocks, amortissements, provisions, CCA, PCA, FNP, FAE et autres régularisations. Les montants et comptes doivent être établis à partir des justificatifs et validés par le comptable. Cette version ne ferme pas définitivement l’exercice et ne reporte pas automatiquement les soldes. Voir la section Aide dans l’application.
