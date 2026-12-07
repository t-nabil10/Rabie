import { createModule, iceError } from './crud.js';
import * as db from './database.js';
const n = s => String(s ?? '').trim().toLowerCase();
export const renderClients = createModule({
  store: 'clients', singular: 'un client', csv: true,
  sample: { nom: 'SOCIÉTÉ EXEMPLE SARL', ice: '002345678000012', identifiantFiscal: '12345678', registreCommerce: 'RC 12345', telephone: '0522000000', email: 'contact@exemple.ma', adresse: 'ZONE INDUSTRIELLE SIDI MAAROUF CASABLANCA' },
  sortOf: r => r.nom || '',
  searchKeys: ['nom', 'ice', 'email', 'telephone'],
  fields: [
    { key: 'nom', label: 'Nom ou raison sociale', required: true, list: true },
    { key: 'ice', label: 'ICE', list: true, validate: iceError, pad: 15 },
    { key: 'identifiantFiscal', label: 'Identifiant fiscal (IF) — client assujetti TVA', aliases: ['IF','identifiant fiscal','identifiantFiscal'] },
    { key: 'registreCommerce', label: 'Registre de commerce (RC) — facultatif', aliases: ['RC','registre commerce','registreCommerce'] },
    { key: 'telephone', label: 'Téléphone', list: true, type: 'tel', pad: 10 },
    { key: 'email', label: 'Email', type: 'email', list: true },
    { key: 'adresse', label: 'Adresse', full: true },
  ],
  beforeDelete: async rec => { const [invoices, bls, groups] = await Promise.all([db.getAll('invoices'), db.getAll('bl'), db.getAll('groups')]); return invoices.some(x => x.clientId === rec.id) || bls.some(x => x.clientId === rec.id) || groups.some(x => x.clientId === rec.id) ? 'Ce client est lié à des factures, bons de livraison ou groupes.' : ''; },
  dupCheck: (d, cur, all) => {
    const o = all.filter(r => r.id !== cur?.id);
    if (d.ice && o.some(r => r.ice === d.ice)) return 'Doublon : un client avec cet ICE existe déjà.';
    if (o.some(r => n(r.nom) === n(d.nom))) return 'Doublon : un client avec ce nom existe déjà.';
    return '';
  },
});
