export async function renderAide(root) {
  root.innerHTML = `
    <div class="card"><h3>Centre d’aide</h3><p>Retrouvez ici les principales étapes pour utiliser Facturation.</p></div>
    <div class="card"><h3>1. Commencer</h3><ol>
      <li>Ajoutez vos entreprises dans <b>Entreprises</b> avec leurs informations et coordonnées.</li>
      <li>Ajoutez vos clients dans <b>Clients</b>.</li>
      <li>Pour la facturation groupée, créez vos groupes et associez les clients concernés.</li>
      <li>Utilisez <b>Facture commerciale</b> pour créer une facture avec articles, quantités et TVA.</li>
    </ol></div>
    <div class="card"><h3>2. Factures et documents</h3><ul>
      <li><b>Historique</b> : consultez, recherchez, filtrez, imprimez et partagez vos factures.</li>
      <li><b>Paiements</b> : enregistrez les règlements et suivez le reste à payer.</li>
      <li><b>Avoirs</b> : créez un avoir depuis le menu « Plus » d’une facture.</li>
      <li><b>Bons de livraison</b> : préparez un BL sans afficher les prix, puis facturez-le si nécessaire.</li>
    </ul></div>
    <div class="card"><h3>3. Stock et rapports</h3><ul>
      <li>Ajoutez vos articles dans <b>Stock</b>, puis enregistrez les entrées, sorties et inventaires.</li>
      <li>Les factures commerciales peuvent sortir automatiquement les quantités du stock.</li>
      <li>Consultez <b>Rapports</b> pour suivre le chiffre d’affaires, la TVA et les impayés.</li>
    </ul></div>
    <div class="card"><h3>4. Sauvegarde de vos données</h3><p>Configurez la sauvegarde et la synchronisation depuis <b>Sauvegarde et restauration</b>. Faites régulièrement une exportation JSON et conservez une copie de vos documents importants.</p></div>
    <div class="card"><h3>5. Essai et abonnement</h3><p>La période d’essai dure 24 heures et utilise les limites du forfait gratuit : 5 factures, 5 bons de livraison, 5 avoirs, 2 articles, 2 clients et 2 entreprises.</p><p>À la fin des 24 heures, l’accès aux fonctions de gestion est suspendu jusqu’à la validation d’un abonnement. Ouvrez <a href="#abonnements">Abonnement</a> pour choisir une formule et envoyer la preuve du virement.</p><a class="btn p" href="#abonnements">Voir les abonnements</a></div>
  `;
}
