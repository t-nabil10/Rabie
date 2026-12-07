# Rapport de contrôle — v17.12.1 Achats liés au stock

## Correction
- Le formulaire d'achat permet de sélectionner un article existant du catalogue Stock.
- La quantité et le coût unitaire HT sont enregistrés dans la facture d'achat.
- À l'enregistrement, un mouvement `entree` est créé dans `stockMoves`, référencé par `sourcePurchaseId` et l'ID du mouvement est conservé dans l'achat.
- Le coût moyen pondéré est recalculé par le moteur Stock existant ; le prix d'achat par défaut de l'article est mis à jour.
- Les factures de charges sans article restent possibles en choisissant « Aucun — dépense sans stock ».
- Les données restent dans les stores déjà synchronisés (`settings`, `articles`, `stockMoves`) : aucune migration SQL.
- Pour éviter une double entrée et protéger l'historique, la liaison stock d'une facture enregistrée est verrouillée en modification.
- À la suppression autorisée d'un achat lié au stock, un mouvement inverse négatif est ajouté ; le mouvement initial est conservé et marqué comme inversé.
- Aide, tableau des achats et export CSV mis à jour.

## Vérifications effectuées
- `node --check` sur tous les fichiers JavaScript.
- Contrôle d'intégrité ZIP.

## Limites à tester manuellement
- Tester achat d'un article existant, vérifier quantité et CMP dans Stock.
- Tester suppression d'une facture d'achat sans règlement et vérifier le mouvement inverse.
- Les corrections d'une facture déjà liée au stock ne sont pas éditables directement : utiliser une procédure de correction dédiée.
- Cette version lie un article stocké par facture d'achat. Les achats de plusieurs articles doivent être saisis en pièces séparées ; la gestion de plusieurs lignes dans une même facture reste à développer.
