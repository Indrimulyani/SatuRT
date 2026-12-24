// =========================================================================
// SatuRT — web/supabase-adapter.js
// Drop-in adapter yang memetakan seluruh RPC SatuRT (apiLogin, apiGetBootstrap,
// surat, warga, keuangan, komunitas, aset, sistem) langsung ke Supabase JS v2.
// Saat config.js belum diisi, adapter otomatis tidak aktif (mode pratinjau lokal).
// =========================================================================
(function () {
  const cfg = window.SATURT_CONFIG || {};
  const isConfigured = Boolean(
    cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY &&
    cfg.SUPABASE_URL.startsWith('http') &&
    window.supabase && typeof window.supabase.createClient === 'function'
  );

  if (!isConfigured) {
    window.SatuSupabase = { enabled: false, client: null };
    return;
  }

  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  const BUCKET = cfg.STORAGE_BUCKET || 'saturt-attachments';
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  function fmtDateId(v) {
    if (!v) return '-';
    const d = new Date(v);
    if (isNaN(d.getTime())) return String(v);
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  }

  function makeId(prefix) {
    const rnd = Math.random().toString(36).slice(2, 6).toUpperCase();
    return `${prefix}-${Date.now().toString().slice(-4)}${rnd}`;
  }

  function buildUserPayload(profileRow, rolesCatalog, assignedRoleIds) {
    const roleMap = {};
    (rolesCatalog || []).forEach((r) => { roleMap[r.role_id] = r; });
    const permSet = new Set();
    const roleNames = [];
    (assignedRoleIds || ['warga']).forEach((rid) => {
      const def = roleMap[rid];
      if (!def) return;
      roleNames.push(def.role_name);
      (def.permissions_json || []).forEach((p) => permSet.add(p));
    });
    const fullName = profileRow.full_name || profileRow.email || 'Warga';
    const parts = fullName.trim().split(/\s+/);
    return {
      userId: profileRow.user_id,
      email: (profileRow.email || '').toLowerCase(),
      name: fullName,
      short: profileRow.short_name || parts[0],
      initials: parts.length >= 2 ? (parts[0][0] + parts[1][0]).toUpperCase() : fullName.slice(0, 2).toUpperCase(),
      unit: profileRow.unit || '-',
      hasPassword: true,
      mustChangePassword: Boolean(profileRow.must_change_password),
      roles: roleNames.length ? roleNames : ['Warga'],
      roleHint: roleNames.slice(0, 2).join(' · ') || 'Warga',
      permissions: Array.from(permSet),
      profile: {
        nik: profileRow.nik || '',
        kkNumber: profileRow.kk_number || '',
        birthPlace: profileRow.birth_place || '',
        birthDate: profileRow.birth_date || '',
        gender: profileRow.gender || '',
        religion: profileRow.religion || '',
        occupation: profileRow.occupation || '',
        maritalStatus: profileRow.marital_status || '',
        education: profileRow.education || '',
        phone: profileRow.phone || '',
        residencyStatus: profileRow.residency_status || 'Tetap',
        lastLoginAt: fmtDateId(profileRow.last_login_at)
      }
    };
  }

  async function getAuthUserFast() {
    const { data: sessionData } = await sb.auth.getSession();
    if (sessionData && sessionData.session && sessionData.session.user) return sessionData.session.user;
    const { data: userData, error } = await sb.auth.getUser();
    if (error || !userData || !userData.user) throw new Error('AUTH_REQUIRED: Silakan masuk terlebih dahulu.');
    return userData.user;
  }

  async function logAudit(email, action, mod, targetId, detail) {
    try {
      await sb.from('audit_log').insert({ actor_email: email || '', action, module: mod, target_id: String(targetId || ''), detail: String(detail || '') });
    } catch (_e) {}
  }

  async function pushNotification(recipientEmail, mod, targetId, message) {
    try {
      const raw = String(recipientEmail || '').trim();
      if (!raw) return;
      let target;
      if (raw.toUpperCase() === 'ALL') target = 'ALL';
      else if (raw.toUpperCase().startsWith('PERM:')) target = 'PERM:' + raw.slice(5).trim().toLowerCase();
      else target = raw.toLowerCase();
      const { error } = await sb.from('notifications').insert({
        id: makeId('NTF'),
        recipient_email: target,
        module: mod,
        target_id: String(targetId || ''),
        message: String(message || ''),
        is_read: false
      });
      if (error) console.warn('[SatuRT] Gagal menyimpan notifikasi:', error.message);
    } catch (err) {
      console.warn('[SatuRT] Gagal menyimpan notifikasi:', err && err.message ? err.message : err);
    }
  }

  async function loadBootstrap(knownAuthUser) {
    let authUser = knownAuthUser || null;
    if (!authUser) {
      const { data: sessionData } = await sb.auth.getSession();
      if (sessionData && sessionData.session && sessionData.session.user) {
        authUser = sessionData.session.user;
      } else {
        const { data: userData, error: authErr } = await sb.auth.getUser();
        if (authErr || !userData || !userData.user) throw new Error('AUTH_REQUIRED: Silakan masuk terlebih dahulu.');
        authUser = userData.user;
      }
    }

    const emailLower = (authUser.email || '').toLowerCase();
    const [
      profRes, rolesRes, myRolesRes, settingsRes,
      lettersRes, reportsRes, wargaRes, membersRes,
      paymentsRes, ledgerRes, annRes, eventsRes,
      facRes, bookRes, invRes, notifRes, auditRes, bkpRes,
      allProfRes, allUrRes, helpRes
    ] = await Promise.all([
      sb.from('profiles').select('*').eq('user_id', authUser.id).single(),
      sb.from('roles').select('*'),
      sb.from('user_roles').select('role_id').eq('email', emailLower),
      sb.from('settings').select('*'),
      sb.from('letters').select('*').order('created_at', { ascending: false }),
      sb.from('reports').select('*').order('created_at', { ascending: false }),
      sb.from('warga').select('*').order('updated_at', { ascending: false }),
      sb.from('warga_members').select('*').order('updated_at', { ascending: false }),
      sb.from('payments').select('*').order('created_at', { ascending: false }),
      sb.from('cash_ledger').select('*').order('date', { ascending: false }),
      sb.from('announcements').select('*').eq('active', true).order('created_at', { ascending: false }),
      sb.from('events').select('*').order('event_date', { ascending: false }),
      sb.from('facilities').select('*').order('id'),
      sb.from('facility_bookings').select('*').order('created_at', { ascending: false }),
      sb.from('inventory').select('*').order('updated_at', { ascending: false }),
      sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(50),
      sb.from('audit_log').select('*').order('timestamp', { ascending: false }).limit(150),
      sb.from('backups').select('*').order('created_at', { ascending: false }),
      sb.from('profiles').select('user_id,email,full_name,unit,active'),
      sb.from('user_roles').select('email,role_id'),
      sb.rpc('get_help_contacts')
    ]);

    if (profRes.error || !profRes.data) {
      const detail = profRes.error ? profRes.error.message : 'Baris profil tidak ditemukan.';
      throw new Error(`ACCESS_DENIED: Profil pengguna belum tersedia (${detail}). Pastikan schema.sql sudah dijalankan di Supabase SQL Editor.`);
    }
    const rolesCatalog = rolesRes.data || [];
    const user = buildUserPayload(profRes.data, rolesCatalog, (myRolesRes.data || []).map((x) => x.role_id));
    const canSet = user.permissions.includes('settings.manage');

    const settings = {};
    (settingsRes.data || []).forEach((s) => { settings[s.key] = s.value; });

    const ledger = (ledgerRes.data || []).map((r) => ({
      id: r.id, date: fmtDateId(r.date), type: r.type, account: r.account,
      category: r.category, description: r.description, amount: Number(r.amount || 0), recordedBy: r.recorded_by
    }));
    let cashOnHand = 0, bankBalance = 0;
    ledger.forEach((l) => {
      const delta = l.type === 'expense' ? -l.amount : l.amount;
      if (l.account === 'Tunai') cashOnHand += delta; else bankBalance += delta;
    });

    const payments = (paymentsRes.data || []).map((p) => ({
      id: p.id, kkNumber: p.kk_number, payerName: p.payer_name, unit: p.unit,
      period: p.period, amount: Number(p.amount || 0), method: p.method,
      status: p.status, proofNote: p.proof_note, date: fmtDateId(p.created_at)
    }));

    const warga = (wargaRes.data || []).map((w) => ({
      id: w.id, kkNumber: w.kk_number, headName: w.head_name, unit: w.unit,
      phone: w.phone, membersCount: Number(w.members_count || 1), residency: w.residency_status,
      active: w.active !== false, updatedAt: fmtDateId(w.updated_at)
    }));

    const activePeriod = settings.current_period || 'Des 2026';
    const paidKk = new Set(payments.filter((p) => p.status === 'done' && p.period === activePeriod).map((p) => p.kk_number || p.unit)).size;

    let usersList = [];
    if (canSet) {
      const roleMapByEmail = {};
      (allUrRes.data || []).forEach((ur) => {
        const em = String(ur.email || '').toLowerCase();
        if (!roleMapByEmail[em]) roleMapByEmail[em] = [];
        roleMapByEmail[em].push(ur.role_id);
      });
      usersList = (allProfRes.data || []).map((u) => ({
        id: u.user_id, email: u.email, name: u.full_name, unit: u.unit,
        active: u.active !== false, roleIds: roleMapByEmail[(u.email || '').toLowerCase()] || []
      }));
    }

    const letters = (lettersRes.data || []).map((l) => ({
      id: l.id, kind: 'surat', templateId: l.template_id, letterNumber: l.letter_number,
      verifyCode: l.verify_code, title: l.title, actor: l.applicant_name,
      applicantEmail: (l.applicant_email || '').toLowerCase(), loc: l.unit,
      status: l.status, date: fmtDateId(l.created_at), note: l.purpose,
      reviewerNote: l.reviewer_note, extraFields: l.extra_fields_json || {},
      attachments: l.attachments_json || [], signedBy: l.signed_by,
      signedRole: l.signed_role, signedAt: l.signed_at ? fmtDateId(l.signed_at) : '',
      signatureData: l.signature_data || ''
    }));
    const reports = (reportsRes.data || []).map((r) => ({
      id: r.id, kind: 'laporan', category: r.category, title: r.title,
      actor: r.reporter_name, loc: r.location, status: r.status,
      date: fmtDateId(r.created_at), note: r.note
    }));

    return {
      user,
      sessions: [{ deviceLabel: navigator.userAgent.includes('Mobile') ? 'Perangkat Mobile' : 'Browser Web', createdAt: 'Hari ini', expiresAt: 'Sesi Supabase aktif', current: true }],
      settings,
      summary: {
        kasBalance: cashOnHand + bankBalance,
        cashOnHand,
        bankBalance,
        paidKk,
        totalKk: warga.filter((w) => w.active).length,
        pendingPayments: payments.filter((p) => p.status === 'pending').length
      },
      activities: letters.concat(reports),
      warga,
      wargaMembers: (membersRes.data || []).map((m) => ({
        id: m.id, kkNumber: m.kk_number, familyRole: m.family_role, fullName: m.full_name,
        nik: m.nik, birthPlace: m.birth_place, birthDate: m.birth_date || '',
        gender: m.gender, religion: m.religion, occupation: m.occupation,
        maritalStatus: m.marital_status, education: m.education, phone: m.phone,
        unit: m.unit, residency: m.residency_status, email: m.email,
        active: m.active !== false, updatedAt: fmtDateId(m.updated_at)
      })),
      payments,
      ledger,
      announcements: (annRes.data || []).map((a) => ({ id: a.id, title: a.title, category: a.category, priority: a.priority, body: a.body, createdBy: a.created_by, date: fmtDateId(a.created_at) })),
      events: (eventsRes.data || []).map((e) => {
        const list = Array.isArray(e.rsvp_emails_json) ? e.rsvp_emails_json : [];
        return { id: e.id, title: e.title, eventDate: e.event_date, eventTime: e.event_time, location: e.location, pic: e.pic, description: e.description, rsvpCount: list.length, joined: list.includes(user.email), status: e.status };
      }),
      facilities: (facRes.data || []).map((f) => ({ id: f.id, name: f.name, location: f.location, capacity: Number(f.capacity || 0), status: f.status, rules: f.rules })),
      bookings: (bookRes.data || []).map((b) => ({ id: b.id, facilityId: b.facility_id, facilityName: b.facility_name, applicantName: b.applicant_name, unit: b.unit, bookDate: b.book_date, session: b.session, purpose: b.purpose, status: b.status })),
      inventory: (invRes.data || []).map((i) => ({ id: i.id, name: i.name, category: i.category, qty: Number(i.qty || 1), condition: i.condition, location: i.location, notes: i.notes, updatedAt: fmtDateId(i.updated_at) })),
      notifications: (notifRes.data || []).map((n) => ({ id: n.id, module: n.module, targetId: n.target_id || '', text: n.message, time: fmtDateId(n.created_at), unread: !n.is_read })),
      auditLogs: (auditRes.data || []).map((l) => ({ timestamp: fmtDateId(l.timestamp), actor: l.actor_email, action: l.action, module: l.module, targetId: l.target_id, detail: l.detail })),
      backups: (bkpRes.data || []).map((b) => ({ id: b.id, fileName: b.file_name, fileUrl: b.file_url, sizeLabel: b.size_label, createdBy: b.created_by, status: b.status, date: fmtDateId(b.created_at) })),
      usersList,
      helpContacts: (helpRes && !helpRes.error && Array.isArray(helpRes.data)) ? helpRes.data.map((h) => ({
        roleId: h.role_id, roleName: h.role_name, name: h.full_name, phone: h.phone || '', unit: h.unit || '-'
      })) : [],
      rolesCatalog: rolesCatalog.map((r) => ({ role_id: r.role_id, role_name: r.role_name, permissions: r.permissions_json || [] }))
    };
  }

  function dataUrlToBlob(dataUrl, fallbackMime) {
    const parts = String(dataUrl).split(',');
    const header = parts[0] || '';
    const b64 = parts[1] || '';
    const mimeMatch = header.match(/data:([^;]+)/i);
    const mime = (mimeMatch && mimeMatch[1]) || fallbackMime || 'application/octet-stream';
    const bin = atob(b64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  async function uploadAttachments(letterId, uploads) {
    const list = Array.isArray(uploads) ? uploads : [];
    if (!list.length) return [];
    const now = Date.now();
    // 1. Upload seluruh file paralel sekaligus
    const results = await Promise.all(list.map(async (u, idx) => {
      if (!u.dataUrl) return { ok: false, out: u };
      try {
        const blob = dataUrlToBlob(u.dataUrl, u.mime);
        const safeName = `${now}_${idx}_${String(u.name || 'file').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const path = `${letterId}/${safeName}`;
        const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: u.mime || blob.type, upsert: true });
        if (error) return { ok: false, out: u };
        return {
          ok: true,
          path,
          out: {
            label: u.label,
            name: u.name,
            mime: u.mime,
            sizeKb: u.sizeKb,
            path,
            url: '',
            dataUrl: String(u.mime || '').startsWith('image/') && u.sizeKb < 400 ? u.dataUrl : ''
          }
        };
      } catch (_e) {
        return { ok: false, out: u };
      }
    }));
    // 2. Buat seluruh signed URL sekaligus dalam 1 batch request
    const paths = results.filter((r) => r.ok && r.path).map((r) => r.path);
    if (paths.length) {
      try {
        const { data: signedList } = await sb.storage.from(BUCKET).createSignedUrls(paths, 60 * 60 * 24 * 30);
        const urlByPath = {};
        (signedList || []).forEach((s) => { if (s && s.path && s.signedUrl) urlByPath[s.path] = s.signedUrl; });
        results.forEach((r) => { if (r.ok && urlByPath[r.path]) r.out.url = urlByPath[r.path]; });
      } catch (_e) {}
    }
    return results.map((r) => r.out);
  }

  const handlers = {
    async apiGetBootstrap() { return loadBootstrap(); },

    async apiLogin(p) {
      const { data, error } = await sb.auth.signInWithPassword({ email: String(p.email).trim().toLowerCase(), password: String(p.password) });
      if (error) {
        const msg = String(error.message || '');
        if (/email not confirmed/i.test(msg)) {
          throw new Error('Email belum dikonfirmasi. Cek inbox email Anda, atau matikan "Confirm email" di Supabase → Authentication → Providers → Email lalu konfirmasi akun Anda.');
        }
        if (/invalid login credentials/i.test(msg)) {
          throw new Error('Email atau password tidak sesuai.');
        }
        throw new Error(msg || 'Gagal masuk ke SatuRT.');
      }
      // Update last_login_at di background agar tidak memblokir waktu masuk ke Dashboard
      sb.from('profiles').update({ last_login_at: new Date().toISOString() }).eq('user_id', data.user.id).then(() => {}, () => {});

      if (p.includeBootstrap) {
        const bootstrap = await loadBootstrap(data.user);
        const mustChange = Boolean(bootstrap.user && bootstrap.user.mustChangePassword);
        return {
          token: data.session.access_token,
          user: { email: data.user.email, name: bootstrap.user.name, mustChangePassword: mustChange },
          bootstrap: mustChange ? undefined : bootstrap
        };
      }
      const { data: profRow } = await sb.from('profiles').select('must_change_password,email,full_name').eq('user_id', data.user.id).single();
      return {
        token: data.session.access_token,
        user: { email: data.user.email, name: profRow ? profRow.full_name : data.user.email, mustChangePassword: Boolean(profRow && profRow.must_change_password) }
      };
    },

    async apiRegister(p) {
      const { data, error } = await sb.auth.signUp({
        email: String(p.email).trim().toLowerCase(),
        password: String(p.password),
        options: {
          data: {
            full_name: p.fullName || '',
            unit: p.unit || '-',
            phone: p.phone || '',
            nik: p.nik || '',
            kk_number: p.kkNumber || '',
            family_role: p.familyRole || 'Kepala Keluarga',
            birth_place: p.birthPlace || '',
            birth_date: p.birthDate || '',
            gender: p.gender || 'Laki-laki',
            religion: p.religion || 'Islam',
            occupation: p.occupation || '',
            marital_status: p.maritalStatus || 'Belum Menikah',
            education: p.education || 'SMA / SMK',
            residency_status: p.residencyStatus || 'Tetap'
          }
        }
      });
      if (error) throw new Error(error.message || 'Gagal mendaftar akun.');
      if (!data.session) throw new Error('Registrasi berhasil! Cek email Anda untuk konfirmasi sebelum masuk (atau matikan Confirm Email di Supabase Auth untuk login instan).');
      const { error: profErr } = await sb.from('profiles').update({
        full_name: p.fullName,
        short_name: String(p.fullName).split(/\s+/)[0],
        unit: p.unit,
        nik: p.nik || '',
        kk_number: p.kkNumber || '',
        birth_place: p.birthPlace || '',
        birth_date: p.birthDate || null,
        gender: p.gender || 'Laki-laki',
        religion: p.religion || 'Islam',
        occupation: p.occupation || '',
        marital_status: p.maritalStatus || 'Belum Menikah',
        education: p.education || 'SMA / SMK',
        phone: p.phone || '',
        residency_status: p.residencyStatus || 'Tetap',
        updated_at: new Date().toISOString()
      }).eq('user_id', data.user.id);
      if (profErr) console.warn('[SatuRT] Gagal memperbarui profil lengkap saat registrasi:', profErr.message);
      const res = { token: data.session.access_token, user: { email: data.user.email, name: p.fullName } };
      if (p.includeBootstrap) res.bootstrap = await loadBootstrap(data.user);
      return res;
    },

    async apiLogout() { await sb.auth.signOut(); return { ok: true }; },

    async apiUpdateProfile(p) {
      const { data: { user } } = await sb.auth.getUser();
      const { data, error } = await sb.from('profiles').update({
        full_name: p.fullName, short_name: p.shortName, unit: p.unit, nik: p.nik,
        kk_number: p.kkNumber, birth_place: p.birthPlace, birth_date: p.birthDate || null,
        gender: p.gender, religion: p.religion, occupation: p.occupation,
        marital_status: p.maritalStatus, education: p.education, phone: p.phone,
        residency_status: p.residencyStatus, updated_at: new Date().toISOString()
      }).eq('user_id', user.id).select('*').single();
      if (error) throw new Error(error.message);
      const b = await loadBootstrap();
      return b.user;
    },

    async apiChangePassword(p) {
      const { error } = await sb.auth.updateUser({ password: p.newPassword });
      if (error) throw new Error(error.message);
      const { data: { user } } = await sb.auth.getUser();
      await sb.from('profiles').update({ must_change_password: false, updated_at: new Date().toISOString() }).eq('user_id', user.id);
      const res = { ok: true, mustChangePassword: false };
      if (p.includeBootstrap) res.bootstrap = await loadBootstrap();
      return res;
    },

    async apiAdminResetPassword(p) {
      const { data, error } = await sb.functions.invoke('admin-reset-password', { body: { email: p.email, defaultPassword: p.defaultPassword } });
      if (error) throw new Error('Edge Function admin-reset-password belum di-deploy. Gunakan reset email atau deploy function tersebut.');
      if (data && data.error) throw new Error(data.error);
      return data;
    },

    async apiRevokeOtherSessions() { await sb.auth.signOut({ scope: 'others' }); return { ok: true }; },

    async apiLookupKk(kkNumber) {
      const { data } = await sb.from('warga').select('*').eq('kk_number', String(kkNumber).replace(/\D/g, '')).maybeSingle();
      return data ? { found: true, headName: data.head_name, unit: data.unit, residency: data.residency_status } : { found: false };
    },

    async apiSaveWargaMember(p) {
      const { data: { user } } = await sb.auth.getUser();
      const id = p.id || makeId('JIW');
      const row = {
        id, kk_number: p.kkNumber, family_role: p.familyRole, full_name: p.fullName,
        nik: p.nik || '', birth_place: p.birthPlace || '', birth_date: p.birthDate || null,
        gender: p.gender || '', religion: p.religion || '', occupation: p.occupation || '',
        marital_status: p.maritalStatus || '', education: p.education || '', phone: p.phone || '',
        unit: p.unit, residency_status: p.residency || 'Tetap', email: p.email || '',
        active: p.residency !== 'Pindah', updated_at: new Date().toISOString()
      };
      const { error } = await sb.from('warga_members').upsert(row);
      if (error) throw new Error(error.message);
      const { data: fam } = await sb.from('warga_members').select('*').eq('kk_number', p.kkNumber).eq('active', true);
      const { data: existingKk } = await sb.from('warga').select('id').eq('kk_number', p.kkNumber).maybeSingle();
      const head = (fam || []).find((x) => x.family_role === 'Kepala Keluarga') || (fam || [])[0] || row;
      const kkRow = {
        id: existingKk ? existingKk.id : makeId('WRG'), kk_number: p.kkNumber,
        head_name: head.full_name, unit: head.unit, phone: head.phone || '',
        members_count: Math.max(1, (fam || []).length), residency_status: head.residency_status || 'Tetap',
        active: head.residency_status !== 'Pindah', updated_at: new Date().toISOString()
      };
      await sb.from('warga').upsert(kkRow);
      await logAudit(user.email, 'SAVE_WARGA', 'warga', id, p.fullName);
      return {
        isNewKk: !existingKk,
        member: Object.assign({}, p, { id, active: row.active, updatedAt: fmtDateId(row.updated_at) }),
        kk: { id: kkRow.id, kkNumber: kkRow.kk_number, headName: kkRow.head_name, unit: kkRow.unit, phone: kkRow.phone, membersCount: kkRow.members_count, residency: kkRow.residency_status, active: kkRow.active, updatedAt: fmtDateId(kkRow.updated_at) }
      };
    },

    async apiSubmitLetter(p) {
      const user = await getAuthUserFast();
      const id = makeId('SRT');
      const atts = await uploadAttachments(id, p.uploads);
      const titleMap = { domisili: 'Surat Domisili', usaha: 'Keterangan Usaha', skck: 'Pengantar SKCK', lainnya: 'Keterangan Lainnya' };
      const title = titleMap[p.template] || 'Surat Pengantar';
      const status = p.mode === 'active' ? 'pending' : 'progress';
      const { error } = await sb.from('letters').insert({
        id, template_id: p.template, title, applicant_name: p.applicant, applicant_email: (user.email || '').toLowerCase(),
        unit: p.unit, purpose: p.purpose, extra_fields_json: p.extraFields || {}, attachments_json: atts,
        mode: p.mode, status, notif_status: p.notifStatus !== false, copy_email: Boolean(p.copyEmail)
      });
      if (error) throw new Error(error.message);
      // Jalankan audit log & notifikasi pengurus (PERM:surat.approve) di background agar submit cepat & privat per warga
      logAudit(user.email, 'SUBMIT_LETTER', 'surat', id, title);
      pushNotification('PERM:surat.approve', 'administrasi', id, `Pengajuan baru: ${title} oleh ${p.applicant} (${p.unit}).`);
      return { id, kind: 'surat', templateId: p.template, title, actor: p.applicant, applicantEmail: (user.email || '').toLowerCase(), loc: p.unit, status, date: fmtDateId(new Date()), note: p.purpose, extraFields: p.extraFields || {}, attachments: atts };
    },

    async apiResubmitLetter(p) {
      const user = await getAuthUserFast();
      const rawList = Array.isArray(p.uploads) ? p.uploads : [];
      const kept = rawList.filter((u) => u && u.path && !u.isNew);
      const fresh = rawList.filter((u) => u && (!u.path || u.isNew));
      const uploadedFresh = fresh.length ? await uploadAttachments(p.id, fresh) : [];
      const atts = kept.concat(uploadedFresh);
      const titleMap = { domisili: 'Surat Domisili', usaha: 'Keterangan Usaha', skck: 'Pengantar SKCK', lainnya: 'Keterangan Lainnya' };
      const title = titleMap[p.template] || 'Surat Pengantar';
      const nowIso = new Date().toISOString();
      const { error } = await sb.from('letters').update({
        template_id: p.template,
        title,
        applicant_name: p.applicant,
        unit: p.unit,
        purpose: p.purpose,
        extra_fields_json: p.extraFields || {},
        attachments_json: atts,
        mode: 'active',
        status: 'pending',
        reviewer_note: '',
        updated_at: nowIso
      }).eq('id', p.id);
      if (error) throw new Error(error.message);
      logAudit(user.email, 'RESUBMIT_LETTER', 'surat', p.id, title);
      pushNotification('PERM:surat.approve', 'administrasi', p.id, `Revisi surat ${title} (${p.id}) dikirim ulang oleh ${p.applicant} (${p.unit}).`);
      return { id: p.id, kind: 'surat', templateId: p.template, title, actor: p.applicant, applicantEmail: (user.email || '').toLowerCase(), loc: p.unit, status: 'pending', reviewerNote: '', date: fmtDateId(new Date()), note: p.purpose, extraFields: p.extraFields || {}, attachments: atts };
    },

    async apiApproveLetter(p) {
      const user = await getAuthUserFast();
      const { data: prof } = await sb.from('profiles').select('full_name').eq('user_id', user.id).single();
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code = 'SRT-';
      for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
      const now = new Date();
      const letterNumber = `${String(p.id).slice(-3)}/RT05-RW03/${now.getMonth() + 1}/${now.getFullYear()}`;
      const signer = (prof && prof.full_name) || user.email;
      const { data: updated, error } = await sb.from('letters').update({
        letter_number: letterNumber, verify_code: code, status: 'done',
        signed_by: signer, signed_role: p.signerRole || 'Ketua RT 05 / RW 03',
        signed_at: now.toISOString(), signature_data: p.signatureData,
        reviewer_note: p.note || '', updated_at: now.toISOString()
      }).eq('id', p.id).select('title,applicant_email,applicant_name').single();
      if (error) throw new Error(error.message);
      const docTitle = (updated && updated.title) || 'Surat Pengantar';
      const tasks = [logAudit(user.email, 'APPROVE_LETTER', 'surat', p.id, letterNumber)];
      if (updated && updated.applicant_email) {
        tasks.push(pushNotification(updated.applicant_email, 'administrasi', p.id, `Surat ${docTitle} (${letterNumber}) Anda telah disetujui oleh ${signer} dan siap diunduh dengan QR ${code}.`));
      }
      await Promise.all(tasks);
      return { letterNumber, verifyCode: code, signedBy: signer, signedRole: p.signerRole || 'Ketua RT 05 / RW 03', signedAt: fmtDateId(now), signatureData: p.signatureData };
    },

    async apiVerifyDocument(code) {
      const { data } = await sb.rpc('verify_document_public', { p_code: code });
      return (data && data[0]) || null;
    },

    async apiUpdateActivityStatus(p) {
      const isSurat = p.kind === 'surat';
      const tbl = isSurat ? 'letters' : 'reports';
      const nowIso = new Date().toISOString();
      const patch = isSurat
        ? { status: p.status, reviewer_note: p.note || '', updated_at: nowIso }
        : { status: p.status, resolution_note: p.note || '', updated_at: nowIso };
      const selCols = isSurat ? 'title,applicant_email' : 'title,reporter_email';
      const { data: updated, error } = await sb.from(tbl).update(patch).eq('id', p.id).select(selCols).single();
      if (error) throw new Error(error.message);
      const targetEmail = updated ? (isSurat ? updated.applicant_email : updated.reporter_email) : '';
      if (targetEmail) {
        const labelMap = { pending: 'Menunggu', progress: 'Dalam Proses', revision: 'Perlu Revisi', done: 'Selesai', rejected: 'Ditolak' };
        const stLabel = labelMap[p.status] || p.status;
        const kindLabel = isSurat ? 'Surat' : 'Laporan';
        const noteSuffix = p.note ? ` — Catatan: ${p.note}` : '';
        await pushNotification(targetEmail, isSurat ? 'administrasi' : 'pelaporan', p.id, `${kindLabel} "${updated.title}" diperbarui menjadi ${stLabel}${noteSuffix}.`);
      }
      return { ok: true };
    },

    async apiSubmitPayment(p) {
      const user = await getAuthUserFast();
      const id = makeId('BYR');
      const { error } = await sb.from('payments').insert({ id, payer_name: p.payerName, payer_email: (user.email || '').toLowerCase(), unit: p.unit, period: p.period, amount: p.amount, method: p.method, proof_note: p.proofNote || '', status: 'pending' });
      if (error) throw new Error(error.message);
      pushNotification('PERM:keuangan.manage', 'keuangan', id, `Konfirmasi iuran ${p.period} dari ${p.payerName} (${p.unit}) menunggu verifikasi.`);
      return { id, payerName: p.payerName, unit: p.unit, period: p.period, amount: p.amount, method: p.method, proofNote: p.proofNote || '', status: 'pending', date: fmtDateId(new Date()) };
    },

    async apiVerifyPayment(p) {
      const user = await getAuthUserFast();
      const { data: pay } = await sb.from('payments').update({ status: 'done', verified_by: user.email, verified_at: new Date().toISOString() }).eq('id', p.id).select('*').single();
      if (pay) {
        const tasks = [
          sb.from('cash_ledger').insert({ id: makeId('KAS'), type: 'income', account: pay.method === 'Tunai' ? 'Tunai' : 'Bank RT', category: 'Iuran Warga', description: `Iuran ${pay.period} — ${pay.payer_name} (${pay.unit})`, amount: pay.amount, recorded_by: user.email })
        ];
        if (pay.payer_email) {
          tasks.push(pushNotification(pay.payer_email, 'keuangan', p.id, `Pembayaran iuran ${pay.period} (${p.id}) Anda telah diverifikasi dan lunas.`));
        }
        await Promise.all(tasks);
      }
      return { ok: true };
    },

    async apiRecordCashEntry(p) {
      const { data: { user } } = await sb.auth.getUser();
      const id = makeId('KAS');
      const { error } = await sb.from('cash_ledger').insert({ id, type: p.type, account: p.account, category: p.category, description: p.description, amount: p.amount, recorded_by: user.email });
      if (error) throw new Error(error.message);
      return { id, type: p.type, account: p.account, category: p.category, description: p.description, amount: p.amount, recordedBy: user.email, date: fmtDateId(new Date()) };
    },

    async apiSaveAnnouncement(p) {
      const { data: { user } } = await sb.auth.getUser();
      const id = makeId('PNG');
      const { error } = await sb.from('announcements').insert({ id, title: p.title, category: p.category, priority: p.priority, body: p.body, created_by: user.email });
      if (error) throw new Error(error.message);
      return { id, title: p.title, category: p.category, priority: p.priority, body: p.body, createdBy: user.email, date: fmtDateId(new Date()) };
    },

    async apiDeleteAnnouncement(id) {
      await sb.from('announcements').update({ active: false }).eq('id', id);
      return { ok: true };
    },

    async apiSubmitReport(p) {
      const user = await getAuthUserFast();
      const { data: prof } = await sb.from('profiles').select('full_name').eq('user_id', user.id).single();
      const id = makeId('LPR');
      const actor = (prof && prof.full_name) || user.email;
      const { error } = await sb.from('reports').insert({ id, category: p.category, title: p.title, location: p.location, reporter_name: actor, reporter_email: (user.email || '').toLowerCase(), note: p.note || '', status: 'pending' });
      if (error) throw new Error(error.message);
      pushNotification('PERM:pelaporan.manage', 'pelaporan', id, `Laporan baru: ${p.title} di ${p.location} oleh ${actor}.`);
      return { id, kind: 'laporan', category: p.category, title: p.title, actor, loc: p.location, status: 'pending', date: fmtDateId(new Date()), note: p.note || '' };
    },

    async apiSaveEvent(p) {
      const { data: { user } } = await sb.auth.getUser();
      const id = makeId('KGT');
      const { error } = await sb.from('events').insert({ id, title: p.title, event_date: p.eventDate, event_time: p.eventTime, location: p.location, pic: p.pic, description: p.description, rsvp_emails_json: [user.email] });
      if (error) throw new Error(error.message);
      return Object.assign({ id, rsvpCount: 1, joined: true, status: 'Terjadwal' }, p);
    },

    async apiToggleRsvp(eventId) {
      const { data: { user } } = await sb.auth.getUser();
      const { data: ev } = await sb.from('events').select('rsvp_emails_json').eq('id', eventId).single();
      const list = Array.isArray(ev && ev.rsvp_emails_json) ? ev.rsvp_emails_json.slice() : [];
      const idx = list.indexOf(user.email);
      if (idx >= 0) list.splice(idx, 1); else list.push(user.email);
      await sb.from('events').update({ rsvp_emails_json: list }).eq('id', eventId);
      return { rsvpCount: list.length, joined: idx < 0 };
    },

    async apiSubmitBooking(p) {
      const user = await getAuthUserFast();
      const { data: prof } = await sb.from('profiles').select('full_name,unit').eq('user_id', user.id).single();
      const { data: fac } = await sb.from('facilities').select('name').eq('id', p.facilityId).single();
      const id = makeId('PJM');
      const facName = fac ? fac.name : p.facilityId;
      const actorName = prof ? prof.full_name : user.email;
      const { error } = await sb.from('facility_bookings').insert({ id, facility_id: p.facilityId, facility_name: facName, applicant_name: actorName, applicant_email: (user.email || '').toLowerCase(), unit: prof ? prof.unit : '-', book_date: p.bookDate, session: p.session, purpose: p.purpose, status: 'pending' });
      if (error) throw new Error(error.message);
      pushNotification('PERM:fasilitas.manage', 'aset', id, `Permintaan peminjaman ${facName} oleh ${actorName} (${p.bookDate} · ${p.session}).`);
      return { id, facilityId: p.facilityId, facilityName: facName, applicantName: actorName, unit: prof ? prof.unit : '-', bookDate: p.bookDate, session: p.session, purpose: p.purpose, status: 'pending' };
    },

    async apiUpdateBookingStatus(p) {
      const { data: updated, error } = await sb.from('facility_bookings').update({ status: p.status }).eq('id', p.id).select('facility_name,applicant_email,book_date,session').single();
      if (error) throw new Error(error.message);
      if (updated && updated.applicant_email) {
        const stLabel = p.status === 'done' ? 'Disetujui' : (p.status === 'rejected' ? 'Ditolak' : p.status);
        await pushNotification(updated.applicant_email, 'aset', p.id, `Peminjaman ${updated.facility_name} (${updated.book_date} · ${updated.session}) Anda: ${stLabel}.`);
      }
      return { ok: true };
    },

    async apiSaveInventory(p) {
      const id = makeId('INV');
      const { error } = await sb.from('inventory').insert({ id, name: p.name, category: p.category, qty: p.qty, condition: p.condition, location: p.location, notes: p.notes || '' });
      if (error) throw new Error(error.message);
      return Object.assign({ id, updatedAt: fmtDateId(new Date()) }, p);
    },

    async apiMarkNotificationRead(id) {
      if (id === 'ALL') await sb.from('notifications').update({ is_read: true }).eq('is_read', false);
      else await sb.from('notifications').update({ is_read: true }).eq('id', id);
      return { ok: true };
    },

    async apiSaveSettings(p) {
      const rows = Object.entries(p).filter(([k]) => k !== 'sessionToken').map(([key, value]) => ({ key, value: String(value || ''), updated_at: new Date().toISOString() }));
      await sb.from('settings').upsert(rows);
      return { ok: true };
    },

    async apiSaveUserRoles(p) {
      const email = String(p.email || '').toLowerCase();
      await sb.from('user_roles').delete().eq('email', email);
      const rows = (p.roleIds || ['warga']).map((rid) => ({ email, role_id: rid }));
      await sb.from('user_roles').insert(rows);
      return { ok: true };
    },

    async apiCreateBackup() {
      const { data: { user } } = await sb.auth.getUser();
      const id = makeId('BKP');
      const fileName = `SatuRT-Snapshot-${new Date().toISOString().slice(0, 10)}.json`;
      await sb.from('backups').insert({ id, file_name: fileName, file_url: '#', size_label: 'JSON Export', created_by: user.email, status: 'done' });
      return { id, fileName, fileUrl: '#', sizeLabel: 'JSON Export', createdBy: user.email, status: 'done', date: fmtDateId(new Date()) };
    }
  };

  window.SatuSupabase = {
    enabled: true,
    client: sb,
    call(fnName, arg) {
      const fn = handlers[fnName];
      if (!fn) return Promise.reject(new Error(`RPC "${fnName}" belum tersedia pada Supabase adapter.`));
      return fn(arg);
    }
  };
})();
