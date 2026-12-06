import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);

  try {
    const confirmation = (await req.json()).confirmation;
    if (confirmation !== 'SUPPRIMER') return json({ error: 'Confirmation invalide.' }, 400);

    const authHeader = req.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'Session absente. Reconnectez-vous.' }, 401);

    const url = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    if (!url || !anonKey || !serviceKey) return json({ error: 'Configuration serveur incomplète.' }, 500);

    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: userError } = await userClient.auth.getUser(token);
    if (userError || !user) return json({ error: 'Session invalide ou expirée.' }, 401);

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Les reçus sont rangés dans un dossier dont le nom est l'UUID du propriétaire.
    // Le service_role peut supprimer ces objets sans exposer cette clé au navigateur.
    let offset = 0;
    while (true) {
      const { data: files, error: listError } = await admin.storage
        .from('payment-proofs').list(user.id, { limit: 1000, offset });
      if (listError) throw listError;
      if (!files?.length) break;
      const paths = files.filter(f => f.name && f.id).map(f => `${user.id}/${f.name}`);
      if (paths.length) {
        const { error: removeError } = await admin.storage.from('payment-proofs').remove(paths);
        if (removeError) throw removeError;
      }
      if (files.length < 1000) break;
      offset += files.length;
    }

    // Les lignes relationnelles qui référencent auth.users(id) avec ON DELETE CASCADE
    // sont supprimées par PostgreSQL au moment de cette opération.
    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
    if (deleteError) throw deleteError;

    return json({ success: true });
  } catch (error) {
    console.error('delete-account:', error);
    return json({ error: error instanceof Error ? error.message : 'Erreur interne.' }, 500);
  }
});
