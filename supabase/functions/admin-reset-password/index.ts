// Optional Supabase Edge Function untuk Admin Reset Password warga ke password default sementara.
// Deploy via: supabase functions deploy admin-reset-password
// Secrets yang otomatis tersedia di Supabase Edge Functions: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization') || '';
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    // Verifikasi caller menggunakan JWT biasa
    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user: caller } } = await callerClient.auth.getUser();
    if (!caller?.email) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const adminClient = createClient(supabaseUrl, serviceKey);
    const { data: hasWarga } = await callerClient.rpc('has_permission', { p_perm: 'warga.manage' });
    const { data: hasSettings } = await callerClient.rpc('has_permission', { p_perm: 'settings.manage' });
    if (!hasWarga && !hasSettings) {
      return new Response(JSON.stringify({ error: 'Hanya Ketua RT / Admin yang dapat mereset password warga.' }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const { email, defaultPassword } = await req.json();
    const targetEmail = String(email || '').trim().toLowerCase();
    const tempPw = String(defaultPassword || 'SatuRT2026!').trim();
    if (!targetEmail || tempPw.length < 6) {
      return new Response(JSON.stringify({ error: 'Email & password default (min. 6 karakter) wajib valid.' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const { data: profile } = await adminClient.from('profiles').select('user_id, full_name').eq('email', targetEmail).single();
    if (!profile) {
      return new Response(JSON.stringify({ error: 'Akun login warga belum terdaftar di Supabase Auth.' }), { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const { error: updErr } = await adminClient.auth.admin.updateUserById(profile.user_id, { password: tempPw });
    if (updErr) throw updErr;

    await adminClient.from('profiles').update({ must_change_password: true, updated_at: new Date().toISOString() }).eq('user_id', profile.user_id);
    await adminClient.from('audit_log').insert({
      actor_email: caller.email,
      action: 'ADMIN_RESET_PASSWORD',
      module: 'auth',
      target_id: profile.user_id,
      detail: `Password direset ke default untuk ${targetEmail}`,
    });

    return new Response(JSON.stringify({ ok: true, email: targetEmail, name: profile.full_name, defaultPassword: tempPw }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err?.message || err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
