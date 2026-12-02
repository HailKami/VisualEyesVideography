/**
 * VI Cypher 2027 — one vote per day per browser (Edge Functions, no login)
 */
(function () {
    const BUCKET = 'cypher-artists';
    const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
    const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
    const ADMIN_KEY = 'viCypherAdminSecret';
    const VOTER_KEY = 'viCypherVoterId';

    let supabase = null;
    let settings = { nominations_open: true, voting_open: true };
    let myVoteArtistId = null;
    let adminUnlocked = false;

    function config() {
        return window.VI_CYPHER_SUPABASE || {};
    }

    function configured() {
        const c = config();
        return Boolean(c.url && c.anonKey);
    }

    function initClient() {
        if (!configured() || typeof window.supabase === 'undefined') return false;
        const c = config();
        supabase = window.supabase.createClient(c.url, c.anonKey);
        return true;
    }

    function functionUrl(name) {
        const c = config();
        return `${c.url.replace(/\/$/, '')}/functions/v1/${name}`;
    }

    function getVoterToken() {
        let id = localStorage.getItem(VOTER_KEY);
        if (!id && typeof crypto !== 'undefined' && crypto.randomUUID) {
            id = crypto.randomUUID();
            localStorage.setItem(VOTER_KEY, id);
        }
        return id;
    }

    function apiHeaders(extra) {
        const c = config();
        return {
            Authorization: `Bearer ${c.anonKey}`,
            apikey: c.anonKey,
            'Content-Type': 'application/json',
            ...extra,
        };
    }

    async function invokeFunction(name, body, extraHeaders) {
        const res = await fetch(functionUrl(name), {
            method: 'POST',
            headers: apiHeaders(extraHeaders),
            body: body !== undefined ? JSON.stringify(body) : '{}',
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            const err = new Error(data.error || res.statusText);
            err.status = res.status;
            err.payload = data;
            throw err;
        }
        return data;
    }

    function publicImageUrl(path) {
        if (!supabase || !path) return '';
        const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
        return data.publicUrl;
    }

    function showSetupNotice() {
        const el = document.getElementById('viCypherSetupNotice');
        if (el && !configured()) el.hidden = false;
    }

    function setMessage(id, text, ok) {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = text || '';
        el.className = 'vi-cypher-msg' + (text ? (ok ? ' vi-cypher-msg--ok' : ' vi-cypher-msg--err') : '');
        el.hidden = !text;
    }

    function getAdminSecret() {
        return sessionStorage.getItem(ADMIN_KEY) || '';
    }

    function setAdminSecret(s) {
        if (s) sessionStorage.setItem(ADMIN_KEY, s);
        else sessionStorage.removeItem(ADMIN_KEY);
    }

    async function loadSettings() {
        if (!supabase) return;
        const { data, error } = await supabase.from('cypher_settings').select('key, value');
        if (error) {
            console.error(error);
            return;
        }
        settings = { nominations_open: true, voting_open: true };
        (data || []).forEach((row) => {
            let v = row.value;
            if (typeof v === 'string') v = v === 'true';
            else v = Boolean(v);
            if (row.key === 'nominations_open') settings.nominations_open = v;
            if (row.key === 'voting_open') settings.voting_open = v;
        });
        updatePhaseLabels();
        updateNominateForm();
    }

    function updatePhaseLabels() {
        const nom = document.getElementById('viCypherNomStatus');
        const vote = document.getElementById('viCypherVoteStatus');
        if (nom) nom.textContent = settings.nominations_open ? 'Open' : 'Closed';
        if (vote) vote.textContent = settings.voting_open ? 'Open' : 'Closed';
    }

    function updateNominateForm() {
        const nomForm = document.getElementById('viCypherNominateForm');
        const nomGate = document.getElementById('viCypherNominateGate');
        if (!nomForm || !nomGate) return;
        const canNom = settings.nominations_open && configured();
        nomForm.hidden = !canNom;
        nomGate.hidden = canNom;
        if (!canNom && !configured()) {
            nomGate.textContent = 'Connect Supabase to enable nominations.';
        } else if (!canNom) {
            nomGate.textContent = 'Nominations are closed for now.';
        }
    }

    async function loadMyVote() {
        myVoteArtistId = null;
        if (!configured()) return;
        try {
            const data = await invokeFunction('cypher-my-vote', { voter_token: getVoterToken() });
            myVoteArtistId = data.artist_id || null;
        } catch (e) {
            console.warn('cypher-my-vote', e.message);
        }
    }

    async function refreshLeaderboard() {
        const grid = document.getElementById('viCypherLeaderboard');
        if (!grid || !supabase) return;
        grid.innerHTML = '<p class="section-hint">Loading artists…</p>';
        const { data, error } = await supabase.rpc('get_cypher_leaderboard');
        if (error) {
            grid.innerHTML = '<p class="section-hint">Could not load leaderboard. Check Supabase setup.</p>';
            console.error(error);
            return;
        }
        if (!data?.length) {
            grid.innerHTML =
                '<p class="section-hint">No approved artists yet. Nominate someone or check back after admin approval.</p>';
            return;
        }
        const ranked = [...data].sort((a, b) => {
            const va = Number(a.vote_count) || 0;
            const vb = Number(b.vote_count) || 0;
            if (vb !== va) return vb - va;
            return String(a.name || '').localeCompare(String(b.name || ''));
        });
        grid.innerHTML = '';
        grid.className = 'vi-cypher-grid';
        const voted = myVoteArtistId;
        const votingOpen = settings.voting_open && configured() && getVoterToken();
        const votedToday = Boolean(voted);
        ranked.forEach((row, i) => {
            const card = document.createElement('article');
            card.className = 'vi-cypher-card';
            const imgUrl = publicImageUrl(row.image_path);
            const rank = i + 1;
            const isMyVote = voted === row.id;
            card.innerHTML = `
                <div class="vi-cypher-card__img">
                    <img src="${imgUrl}" alt="${escapeHtml(row.name)}" loading="lazy">
                </div>
                <div class="vi-cypher-card__body">
                    <h3>#${rank} ${escapeHtml(row.name)}</h3>
                    <p class="vi-cypher-card__meta">${escapeHtml(row.island || 'USVI')}</p>
                    <p class="vi-cypher-votes">${row.vote_count} vote${row.vote_count === 1 ? '' : 's'}</p>
                    <button type="button" class="btn-vote" data-artist-id="${row.id}" ${!votingOpen ? 'disabled' : ''}>
                        ${isMyVote ? 'Your vote today' : votedToday ? 'Change vote' : 'Vote'}
                    </button>
                </div>`;
            grid.appendChild(card);
        });
        grid.querySelectorAll('.btn-vote').forEach((btn) => {
            btn.addEventListener('click', () => castVote(btn.getAttribute('data-artist-id')));
        });
    }

    function escapeHtml(s) {
        const d = document.createElement('div');
        d.textContent = s || '';
        return d.innerHTML;
    }

    async function castVote(artistId) {
        if (!configured() || !getVoterToken()) return;
        try {
            await invokeFunction('cast-vote', { artist_id: artistId, voter_token: getVoterToken() });
            myVoteArtistId = artistId;
            await refreshLeaderboard();
        } catch (e) {
            alert(e.message || 'Could not record vote. Deploy Edge Functions (see VI-CYPHER-SETUP.md).');
        }
    }

    /** Square center crop, biased toward top so faces stay in frame (matches ballot CSS). */
    function prepareArtistPhoto(file) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
                URL.revokeObjectURL(url);
                const w = img.naturalWidth;
                const h = img.naturalHeight;
                const side = Math.min(w, h);
                const sx = Math.max(0, (w - side) / 2);
                const sy = Math.max(0, Math.min((h - side) * 0.15, h - side));
                const maxOut = 1200;
                const out = Math.min(side, maxOut);
                const canvas = document.createElement('canvas');
                canvas.width = out;
                canvas.height = out;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    reject(new Error('Could not process image'));
                    return;
                }
                ctx.drawImage(img, sx, sy, side, side, 0, 0, out, out);
                const mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
                const dataUrl = canvas.toDataURL(mime, 0.9);
                const base64 = dataUrl.split(',')[1];
                resolve({ image_base64: base64, image_mime: mime });
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                reject(new Error('Could not read image'));
            };
            img.src = url;
        });
    }

    function bindPhotoPreview() {
        const input = document.getElementById('nomPhoto');
        const wrap = document.getElementById('viCypherPhotoPreview');
        const img = document.getElementById('viCypherPhotoPreviewImg');
        if (!input || !wrap || !img) return;
        input.addEventListener('change', async () => {
            const file = input.files?.[0];
            if (!file || !ALLOWED_TYPES.includes(file.type)) {
                wrap.classList.remove('is-visible');
                wrap.setAttribute('aria-hidden', 'true');
                return;
            }
            try {
                const { image_base64, image_mime } = await prepareArtistPhoto(file);
                const mime = image_mime || 'image/jpeg';
                img.src = `data:${mime};base64,${image_base64}`;
                wrap.classList.add('is-visible');
                wrap.setAttribute('aria-hidden', 'false');
            } catch (e) {
                wrap.classList.remove('is-visible');
            }
        });
    }

    async function submitNomination(e) {
        e.preventDefault();
        setMessage('viCypherNomMsg', '', true);
        const name = document.getElementById('nomArtistName')?.value?.trim();
        const island = document.getElementById('nomIsland')?.value?.trim() || null;
        const social = document.getElementById('nomSocial')?.value?.trim() || null;
        const fileInput = document.getElementById('nomPhoto');
        const file = fileInput?.files?.[0];
        if (!name || name.length < 2) {
            setMessage('viCypherNomMsg', 'Enter the artist name.', false);
            return;
        }
        if (!file) {
            setMessage('viCypherNomMsg', 'Choose a photo.', false);
            return;
        }
        if (!ALLOWED_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES) {
            setMessage('viCypherNomMsg', 'Photo must be JPG, PNG, or WebP under 5 MB.', false);
            return;
        }
        try {
            const { image_base64, image_mime } = await prepareArtistPhoto(file);
            await invokeFunction('cypher-nominate', {
                voter_token: getVoterToken(),
                name,
                island,
                social_url: social,
                image_base64,
                image_mime,
            });
            e.target.reset();
            document.getElementById('viCypherPhotoPreview')?.classList.remove('is-visible');
            setMessage('viCypherNomMsg', 'Added to the ballot — fans can vote now!', true);
            await refreshLeaderboard();
        } catch (err) {
            setMessage('viCypherNomMsg', err.message || 'Submission failed.', false);
        }
    }

    async function adminInvoke(action, payload) {
        const secret = getAdminSecret();
        if (!secret) throw new Error('Enter admin password first.');
        return invokeFunction('cypher-admin', { action, payload }, {
            'x-cypher-admin-secret': secret,
        });
    }

    async function adminLoadPending() {
        const wrap = document.getElementById('viCypherAdminPending');
        if (!wrap || !adminUnlocked) return;
        try {
            const { data } = await adminInvoke('list_pending');
            if (!data?.length) {
                wrap.innerHTML = '<p class="section-hint">No pending nominations.</p>';
                return;
            }
            let html =
                '<table class="vi-cypher-admin-table"><thead><tr><th>Photo</th><th>Artist</th><th>Island</th><th>Actions</th></tr></thead><tbody>';
            data.forEach((row) => {
                html += `<tr>
              <td><img class="vi-cypher-thumb" src="${publicImageUrl(row.image_path)}" alt=""></td>
              <td>${escapeHtml(row.name)}</td>
              <td>${escapeHtml(row.island || '—')}</td>
              <td>
                <button type="button" data-action="approve" data-id="${row.id}">Approve</button>
                <button type="button" data-action="reject" data-id="${row.id}">Reject</button>
              </td>
            </tr>`;
            });
            html += '</tbody></table>';
            wrap.innerHTML = html;
            wrap.querySelectorAll('button[data-action]').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    const status = btn.getAttribute('data-action') === 'approve' ? 'approved' : 'rejected';
                    await adminInvoke('set_status', { id: btn.getAttribute('data-id'), status });
                    await adminLoadPending();
                    await adminLoadArtists();
                });
            });
        } catch (e) {
            wrap.innerHTML = `<p class="section-hint">${escapeHtml(e.message)}</p>`;
        }
    }

    function adminSocialCell(url) {
        if (!url) return '—';
        const safe = escapeHtml(url);
        return `<a href="${safe}" target="_blank" rel="noopener noreferrer">Link</a>`;
    }

    async function adminLoadArtists() {
        const wrap = document.getElementById('viCypherAdminArtists');
        if (!wrap || !adminUnlocked) return;
        wrap.innerHTML = '<p class="section-hint">Loading submissions…</p>';
        try {
            const { data } = await adminInvoke('list_artists');
            if (!data?.length) {
                wrap.innerHTML = '<p class="section-hint">No submissions yet.</p>';
                return;
            }
            const sorted = [...data].sort((a, b) => {
                const vc = (Number(b.vote_count) || 0) - (Number(a.vote_count) || 0);
                if (vc !== 0) return vc;
                return String(a.name || '').localeCompare(String(b.name || ''));
            });
            let html =
                '<div class="vi-cypher-admin-scroll"><table class="vi-cypher-admin-table"><thead><tr>' +
                '<th>Photo</th><th>Artist</th><th>Island</th><th>Social</th><th>Status</th><th>Votes</th><th>Actions</th>' +
                '</tr></thead><tbody>';
            sorted.forEach((row) => {
                html += `<tr data-artist-id="${row.id}">
              <td><img class="vi-cypher-thumb" src="${publicImageUrl(row.image_path)}" alt=""></td>
              <td>${escapeHtml(row.name)}</td>
              <td>${escapeHtml(row.island || '—')}</td>
              <td>${adminSocialCell(row.social_url)}</td>
              <td>${escapeHtml(row.status)}</td>
              <td class="vi-cypher-admin-votes" data-votes="${row.vote_count}">${row.vote_count}</td>
              <td class="vi-cypher-admin-row-actions">
                <label class="vi-cypher-admin-add-votes">
                  <span class="visually-hidden">Votes to add</span>
                  <input type="number" min="1" max="500" value="1" class="vi-cypher-admin-vote-input">
                </label>
                <button type="button" class="vi-cypher-admin-btn-add" data-id="${row.id}">Add votes</button>
                <button type="button" class="vi-cypher-admin-btn-del" data-id="${row.id}">Delete</button>
              </td>
            </tr>`;
            });
            html += '</tbody></table></div>';
            wrap.innerHTML = html;

            wrap.querySelectorAll('.vi-cypher-admin-btn-del').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    const id = btn.getAttribute('data-id');
                    const tr = btn.closest('tr');
                    const name = tr?.querySelector('td:nth-child(2)')?.textContent || 'this artist';
                    if (!confirm(`Delete "${name}" and all their votes? This cannot be undone.`)) return;
                    btn.disabled = true;
                    try {
                        await adminInvoke('delete_artist', { id });
                        await adminLoadArtists();
                        await adminLoadPending();
                    } catch (e) {
                        alert(e.message);
                        btn.disabled = false;
                    }
                });
            });

            wrap.querySelectorAll('.vi-cypher-admin-btn-add').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    const id = btn.getAttribute('data-id');
                    const tr = btn.closest('tr');
                    const input = tr?.querySelector('.vi-cypher-admin-vote-input');
                    const count = parseInt(input?.value, 10);
                    if (!count || count < 1 || count > 500) {
                        alert('Enter a number from 1 to 500.');
                        return;
                    }
                    btn.disabled = true;
                    try {
                        const res = await adminInvoke('add_votes', { id, count });
                        const votesCell = tr?.querySelector('.vi-cypher-admin-votes');
                        if (votesCell && res.added) {
                            const cur = parseInt(votesCell.getAttribute('data-votes'), 10) || 0;
                            const next = cur + res.added;
                            votesCell.setAttribute('data-votes', String(next));
                            votesCell.textContent = String(next);
                        }
                    } catch (e) {
                        alert(e.message);
                    } finally {
                        btn.disabled = false;
                    }
                });
            });
        } catch (e) {
            wrap.innerHTML = `<p class="section-hint">${escapeHtml(e.message)}</p>`;
        }
    }

    async function adminToggleSetting(key) {
        try {
            const res = await adminInvoke('toggle_setting', { key });
            settings[key] = res.value;
            updatePhaseLabels();
            updateNominateForm();
            bindAdminToggles();
        } catch (e) {
            alert(e.message);
        }
    }

    function bindAdminToggles() {
        document.querySelectorAll('[data-toggle-setting]').forEach((btn) => {
            const key = btn.getAttribute('data-toggle-setting');
            btn.classList.toggle('is-active', settings[key]);
            btn.textContent = `${key.replace(/_/g, ' ')}: ${settings[key] ? 'ON' : 'OFF'}`;
        });
    }

    async function tryAdminUnlock() {
        const input = document.getElementById('viCypherAdminSecret');
        const gate = document.getElementById('viCypherAdminGate');
        const panel = document.getElementById('viCypherAdminPanel');
        if (!input || !gate || !panel) return;
        const secret = input.value.trim();
        if (!secret) return;
        setAdminSecret(secret);
        try {
            await adminInvoke('list_pending');
            adminUnlocked = true;
            gate.hidden = true;
            panel.hidden = false;
            document.querySelectorAll('[data-toggle-setting]').forEach((btn) => {
                btn.onclick = () => adminToggleSetting(btn.getAttribute('data-toggle-setting'));
            });
            bindAdminToggles();
            await adminLoadPending();
            await adminLoadArtists();
        } catch (e) {
            setAdminSecret('');
            adminUnlocked = false;
            alert('Wrong admin password or Edge Functions not deployed.');
        }
    }

    async function boot() {
        showSetupNotice();
        if (!initClient()) {
            updateNominateForm();
            return;
        }
        await loadSettings();
        await loadMyVote();
        await refreshLeaderboard();

        document.getElementById('viCypherNominateForm')?.addEventListener('submit', submitNomination);
        bindPhotoPreview();
        document.getElementById('viCypherAdminUnlock')?.addEventListener('click', tryAdminUnlock);

        if (getAdminSecret() && document.getElementById('viCypherAdminPanel')) {
            try {
                adminUnlocked = true;
                const gate = document.getElementById('viCypherAdminGate');
                const panel = document.getElementById('viCypherAdminPanel');
                gate.hidden = true;
                panel.hidden = false;
                document.querySelectorAll('[data-toggle-setting]').forEach((btn) => {
                    btn.onclick = () => adminToggleSetting(btn.getAttribute('data-toggle-setting'));
                });
                bindAdminToggles();
                await adminLoadPending();
                await adminLoadArtists();
            } catch (e) {
                setAdminSecret('');
                adminUnlocked = false;
            }
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();