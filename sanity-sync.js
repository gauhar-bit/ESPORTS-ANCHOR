(() => {
  'use strict';

  const PROJECT_ID = '8z58zr08';
  const DATASET = 'production';
  const API_VERSION = 'v2024-01-01';
  const API_BASE_LIVE = `https://${PROJECT_ID}.api.sanity.io/${API_VERSION}/data/query/${DATASET}`;
  const API_BASE_CDN = `https://${PROJECT_ID}.apicdn.sanity.io/${API_VERSION}/data/query/${DATASET}`;
  const SEEN_NOTIFS_KEY = 'sanitySeenNotifs_v1';

  const LABELS = {
    'free-fire-max': 'Free Fire MAX',
    'free-fire': 'Free Fire',
    'FREE FIRE': 'Free Fire',
    'BGMI': 'PUBG / BGMI',
    'bgmi': 'BGMI',
    'valorant': 'Valorant',
    'other': 'Other',
    'OTHER': 'Other',
    'tournament': 'Tournament',
    'transfer': 'Transfer',
    'update': 'Game Update',
    'community': 'Community',
    'joined': 'Joined',
    'left': 'Left',
    'benched': 'Benched',
    'new-roster': 'New Roster',
    'announcement': 'Announcement',
    'match-alert': 'Match Alert',
    'offer': 'Reward / Offer'
  };

  let sanityData = {
    settings: null,
    bulletin: null,
    notifications: [],
    matchCards: [],
    news: [],
    upcomingMatches: [],
    rosterChanges: [],
    armoryItems: []
  };

  let countdownTimer = null;
  let pollTimer = null;
  let isFetching = false;
  let lastFetchTs = 0;
  let lastFetchMode = 'cdn';
  let selectedMatchTourney = 'ALL';
  let selectedOverallTourney = '';
  const expandedMatchIds = new Set();

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function decodeBasic(val) {
    return String(val ?? '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }

  function safeText(val) {
    return esc(decodeBasic(val));
  }

  function safeUrl(url) {
    if (!url || typeof url !== 'string') return '';
    try {
      const parsed = new URL(url.trim());
      return (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.href : '';
    } catch {
      return '';
    }
  }

  function safeImg(url, width = 800) {
    const clean = safeUrl(url);
    if (!clean) return '';
    return clean.includes('?') ? clean : `${clean}?w=${width}&auto=format&q=80`;
  }

  function safeHex(val) {
    if (!val || typeof val !== 'string') return '';
    const v = val.trim();
    return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v) ? v : '';
  }

  function safeIcon(val, fallback) {
    if (!val || typeof val !== 'string') return fallback;
    const v = val.trim();
    return /^fa-(solid|brands|regular)\s+fa-[a-z0-9-]+$/i.test(v) ? v : fallback;
  }

  function prettyLabel(val) {
    return val ? (LABELS[val] || String(val)) : '';
  }

  function formatDateIST(iso) {
    if (!iso) return 'Date TBA';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return 'Date TBA';
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata'
    }) + ' IST';
  }

  function formatTimeShortIST(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata'
    });
  }

  function notifyUser(msg, kind) {
    if (typeof window.showToast === 'function') {
      window.showToast(msg, kind || 'info');
    } else {
      alert(msg);
    }
  }

  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).then(
        () => true,
        () => fallbackCopy(text)
      );
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function fallbackCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }

  function matchesGameFilter(gameName, filter) {
    const f = String(filter || 'ALL').trim().toUpperCase();
    if (!f || f === 'ALL') return true;
    const g = String(gameName || '').trim().toUpperCase().replace(/[-_]+/g, ' ');
    const nf = f.replace(/[-_]+/g, ' ');
    if (nf.includes('BGMI') || nf.includes('PUBG')) {
      return g.includes('BGMI') || g.includes('PUBG');
    }
    return g.includes(nf);
  }

  function isPubgGame(gameName) {
    const g = String(gameName || '').toUpperCase();
    return g.includes('BGMI') || g.includes('PUBG');
  }

  function getTeamTotal(t) {
    if (!t) return 0;
    if (t.totalPoints !== undefined && t.totalPoints !== null && t.totalPoints !== '') {
      const parsed = parseInt(t.totalPoints, 10);
      if (!isNaN(parsed)) return parsed;
    }
    return (parseInt(t.kills, 10) || 0) + (parseInt(t.placementPoints, 10) || 0);
  }

  function compareTeams(a, b) {
    const td = getTeamTotal(b) - getTeamTotal(a);
    if (td !== 0) return td;
    const aw = typeof a.wins === 'number' ? a.wins : (a.status === 'Booyah_WWCD' ? 1 : 0);
    const bw = typeof b.wins === 'number' ? b.wins : (b.status === 'Booyah_WWCD' ? 1 : 0);
    if (bw !== aw) return bw - aw;
    const pd = (parseInt(b.placementPoints, 10) || 0) - (parseInt(a.placementPoints, 10) || 0);
    if (pd !== 0) return pd;
    const kd = (parseInt(b.kills, 10) || 0) - (parseInt(a.kills, 10) || 0);
    if (kd !== 0) return kd;
    return decodeBasic(a.name || '').localeCompare(decodeBasic(b.name || ''));
  }

  function getSeenNotifs() {
    try {
      const raw = localStorage.getItem(SEEN_NOTIFS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function markSanityNotifsSeen() {
    const ids = sanityData.notifications.map((n) => n._id).filter(Boolean);
    try {
      localStorage.setItem(SEEN_NOTIFS_KEY, JSON.stringify(ids));
    } catch {}
    const dot = document.getElementById('sanityMailDot');
    if (dot) dot.style.display = 'none';
  }

  function hasLiveSanityMatch() {
    return sanityData.matchCards.some((m) => String(m.status || '').toLowerCase() === 'live');
  }

  function getActiveGameFilter() {
    return typeof activeGameFilter !== 'undefined' ? String(activeGameFilter || 'ALL') : 'ALL';
  }

  function getFavTeamLower() {
    return typeof userFavTeam !== 'undefined' ? String(userFavTeam || '').trim().toLowerCase() : '';
  }

  function injectStyles() {
    if (document.getElementById('sanity-sync-styles')) return;
    const style = document.createElement('style');
    style.id = 'sanity-sync-styles';
    style.textContent = `
      .sanity-hide { display: none !important; }
      #sanityBulletinBar {
        max-width: 800px;
        margin: 8px auto 0;
        padding: 10px 14px;
        background: var(--card-bg);
        backdrop-filter: var(--glass-blur);
        -webkit-backdrop-filter: var(--glass-blur);
        border: 1px solid var(--border-color);
        border-left: 3px solid var(--accent);
        border-radius: 12px;
        color: var(--text-main);
        font-size: 12.5px;
        font-weight: 700;
        display: flex;
        align-items: center;
        gap: 8px;
        text-decoration: none;
      }
      #sanityBulletinBar span.s-bullet-txt {
        flex: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .ea-sync-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 12px;
        margin-bottom: 12px;
        background: var(--card-bg);
        border: 1px solid var(--border-color);
        border-radius: 12px;
        font-size: 11.5px;
        color: var(--text-sub);
      }
      .ea-sync-status {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-weight: 700;
      }
      .ea-sync-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #10b981;
        display: inline-block;
      }
      .ea-sync-dot.live { background: #ef4444; box-shadow: 0 0 8px rgba(239,68,68,0.8); }
      .ea-sync-dot.busy { background: var(--accent); }
      .ea-filter-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 12px;
      }
      .ea-filter-select {
        flex: 1;
        min-width: 190px;
        background: var(--card-bg);
        color: var(--text-main);
        border: 1px solid var(--border-color);
        border-radius: 10px;
        padding: 8px 12px;
        font-size: 12.5px;
        font-weight: 700;
        outline: none;
      }
      .ea-team-cell {
        display: flex;
        align-items: center;
        gap: 7px;
        flex-wrap: wrap;
      }
      .ea-team-logo {
        width: 22px;
        height: 22px;
        border-radius: 6px;
        object-fit: cover;
        background: rgba(255,255,255,0.06);
        border: 1px solid var(--border-color);
        flex-shrink: 0;
      }
      .ea-tag-pill {
        font-size: 9.5px;
        font-weight: 800;
        color: var(--text-sub);
        padding: 1px 5px;
        border-radius: 4px;
        border: 1px solid var(--border-color);
      }
      .ea-cp-badge {
        display: inline-block;
        padding: 2px 6px;
        border-radius: 5px;
        font-size: 9px;
        font-weight: 900;
        background: rgba(255,170,0,0.2);
        color: var(--accent);
        border: 1px solid rgba(255,170,0,0.5);
        letter-spacing: 0.3px;
        white-space: nowrap;
      }
      .ea-elim-badge {
        display: inline-block;
        padding: 2px 5px;
        border-radius: 4px;
        font-size: 9px;
        font-weight: 800;
        background: rgba(148,163,184,0.16);
        color: var(--text-sub);
        border: 1px solid var(--border-color);
      }
      .ea-champ-banner {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 10px 14px;
        margin-bottom: 12px;
        border-radius: 12px;
        background: linear-gradient(135deg, rgba(255,170,0,0.24), rgba(255,85,0,0.18));
        border: 1px solid rgba(255,170,0,0.55);
        color: var(--accent);
        font-size: 13px;
        font-weight: 900;
        text-align: center;
      }
      .ea-cutline-row td {
        border-bottom: 2px dashed #10b981 !important;
      }
      .ea-points-details {
        margin-top: 10px;
        background: rgba(255,255,255,0.03);
        border: 1px solid var(--border-color);
        border-radius: 10px;
        padding: 8px 11px;
        font-size: 11.5px;
        color: var(--text-sub);
      }
      .ea-points-details summary {
        cursor: pointer;
        font-weight: 700;
        color: var(--text-main);
      }
      .ea-points-details p {
        margin: 6px 0 0;
        line-height: 1.5;
        white-space: pre-wrap;
      }
      .ea-card-foot {
        margin-top: 12px;
        padding-top: 8px;
        border-top: 1px solid var(--border-color);
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        font-size: 11px;
        color: var(--text-sub);
      }
      .sanity-updates-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
        gap: 14px;
        margin-top: 12px;
      }
      .sanity-u-card {
        background: var(--card-bg);
        backdrop-filter: var(--glass-blur);
        -webkit-backdrop-filter: var(--glass-blur);
        border: 1px solid var(--border-color);
        border-radius: 16px;
        overflow: hidden;
        display: flex;
        flex-direction: column;
        box-shadow: 0 8px 20px rgba(0, 0, 0, 0.2);
      }
      .sanity-u-img {
        width: 100%;
        aspect-ratio: 16 / 9;
        object-fit: cover;
        background: rgba(0, 0, 0, 0.35);
        display: block;
      }
      .sanity-u-body {
        padding: 14px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        flex: 1;
      }
      .sanity-u-badges {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      .sanity-u-badge {
        font-size: 10px;
        font-weight: 800;
        text-transform: uppercase;
        padding: 3px 8px;
        border-radius: 6px;
        background: rgba(0, 255, 255, 0.12);
        color: var(--primary);
        border: 1px solid rgba(0, 255, 255, 0.25);
      }
      .sanity-u-badge.amber { background: rgba(255, 170, 0, 0.16); color: var(--accent); border-color: rgba(255, 170, 0, 0.35); }
      .sanity-u-badge.green { background: rgba(16, 185, 129, 0.18); color: #10b981; border-color: rgba(16, 185, 129, 0.35); }
      .sanity-u-badge.red { background: rgba(239, 68, 68, 0.18); color: #f87171; border-color: rgba(239, 68, 68, 0.35); }
      .sanity-u-title { font-size: 14px; font-weight: 800; color: var(--text-main); line-height: 1.35; }
      .sanity-u-text { font-size: 12.5px; color: var(--text-sub); line-height: 1.5; }
      .sanity-u-foot {
        margin-top: auto;
        padding-top: 8px;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        font-size: 11px;
        color: var(--text-sub);
      }
      .sanity-mini-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 6px 11px;
        border-radius: 8px;
        background: var(--primary);
        color: #061018;
        font-size: 11px;
        font-weight: 800;
        text-decoration: none;
        border: none;
        cursor: pointer;
      }
      .sanity-mini-btn.ghost {
        background: rgba(255,255,255,0.06);
        color: var(--text-main);
        border: 1px solid var(--border-color);
      }
      .sanity-head-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 10px;
        margin-top: 24px;
      }
      .sanity-notif-item {
        background: var(--card-bg);
        border: 1px solid var(--border-color);
        border-left: 3px solid var(--primary);
        border-radius: 14px;
        padding: 14px;
        margin-bottom: 12px;
      }
      .sanity-redeem {
        margin-top: 8px;
        display: inline-block;
        background: rgba(255, 170, 0, 0.15);
        color: var(--accent);
        border: 1px dashed var(--accent);
        padding: 5px 10px;
        border-radius: 8px;
        font-family: monospace;
        font-size: 12px;
        font-weight: 800;
      }
      #sanityFooter {
        margin-top: 28px;
        padding: 16px;
        background: var(--card-bg);
        border: 1px solid var(--border-color);
        border-radius: 16px;
        text-align: center;
      }
      .sanity-social-row {
        display: flex;
        justify-content: center;
        flex-wrap: wrap;
        gap: 10px;
        margin-bottom: 8px;
      }
      .sanity-social-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 14px;
        border-radius: 999px;
        border: 1px solid var(--border-color);
        background: rgba(255, 255, 255, 0.05);
        color: var(--primary);
        text-decoration: none;
        font-size: 12px;
        font-weight: 700;
      }
      .sanity-empty {
        text-align: center;
        padding: 18px;
        border-radius: 12px;
        border: 1px dashed var(--border-color);
        color: var(--text-sub);
        font-size: 12.5px;
      }
      .sanity-sub-panel { display: none; }
      .sanity-sub-panel.active { display: block; }
      .sanity-nav-link { text-decoration: none; }
      #sanityMailDot { background: var(--accent); color: #000; margin-left: 4px; }
    `;
    document.head.appendChild(style);
  }

  function ensureShellElements() {
    const oldTicker = document.getElementById('broadcastTicker');
    if (oldTicker && !document.getElementById('sanityBulletinBar')) {
      const bar = document.createElement('div');
      bar.id = 'sanityBulletinBar';
      bar.style.display = 'none';
      oldTicker.parentNode.insertBefore(bar, oldTicker);
    }

    const navScroll = document.querySelector('.nav-scroll-container');
    if (navScroll && !document.getElementById('sanityUpdatesNavBtn')) {
      const btn = document.createElement('button');
      btn.id = 'sanityUpdatesNavBtn';
      btn.className = 'nav-tab';
      btn.type = 'button';
      btn.innerHTML = '<i class="fa-solid fa-newspaper"></i> Updates';
      btn.addEventListener('click', function () {
        if (typeof window.switchPortalView === 'function') {
          window.switchPortalView('updates-view', this);
        }
      });
      navScroll.appendChild(btn);
    }

    const inboxTab = getNavBtnByView('inbox-view');
    if (inboxTab && !document.getElementById('sanityMailDot')) {
      const dot = document.createElement('span');
      dot.id = 'sanityMailDot';
      dot.className = 'notification-dot';
      dot.style.display = 'none';
      dot.textContent = '0';
      inboxTab.appendChild(dot);
      inboxTab.addEventListener('click', () => markSanityNotifsSeen());
    }

    const matchesView = document.getElementById('matchesContainerView');
    const tourList = document.getElementById('tournamentsList');
    if (matchesView && tourList && !document.getElementById('eaSyncBar')) {
      const syncBar = document.createElement('div');
      syncBar.id = 'eaSyncBar';
      syncBar.className = 'ea-sync-bar';
      syncBar.innerHTML = `
        <span class="ea-sync-status">
          <span id="eaSyncDot" class="ea-sync-dot"></span>
          <span id="eaSyncText">Loading scores...</span>
        </span>
        <button id="eaSyncRefreshBtn" type="button" class="sanity-mini-btn ghost">↻ Refresh</button>
      `;
      matchesView.insertBefore(syncBar, tourList);
      const rBtn = document.getElementById('eaSyncRefreshBtn');
      if (rBtn) {
        rBtn.addEventListener('click', () => fetchAndApply(true, true));
      }
    }

    const liveView = document.getElementById('live-view');
    if (liveView && !document.getElementById('sanityUpdatesHome')) {
      const homeSec = document.createElement('section');
      homeSec.id = 'sanityUpdatesHome';
      homeSec.style.display = 'none';
      liveView.appendChild(homeSec);
    }

    const main = document.querySelector('main.content');
    if (main && !document.getElementById('updates-view')) {
      const uv = document.createElement('div');
      uv.id = 'updates-view';
      uv.className = 'page-view';
      uv.innerHTML = `
        <div class="section-heading"><i class="fa-solid fa-newspaper"></i> Esports Updates</div>
        <p class="section-desc">Live news, upcoming matches &amp; roster changes from Sanity Studio.</p>
        <div class="tab-btn-container">
          <button class="tab-btn sanity-sub-tab active" data-sub="news" type="button">News</button>
          <button class="tab-btn sanity-sub-tab" data-sub="upcoming" type="button">Upcoming</button>
          <button class="tab-btn sanity-sub-tab" data-sub="roster" type="button">Rosters</button>
        </div>
        <div id="sanity-sub-news" class="sanity-sub-panel active"></div>
        <div id="sanity-sub-upcoming" class="sanity-sub-panel"></div>
        <div id="sanity-sub-roster" class="sanity-sub-panel"></div>
      `;
      main.appendChild(uv);

      uv.querySelectorAll('.sanity-sub-tab').forEach((t) => {
        t.addEventListener('click', () => {
          uv.querySelectorAll('.sanity-sub-tab').forEach((b) => b.classList.remove('active'));
          uv.querySelectorAll('.sanity-sub-panel').forEach((p) => p.classList.remove('active'));
          t.classList.add('active');
          const panel = document.getElementById(`sanity-sub-${t.dataset.sub}`);
          if (panel) panel.classList.add('active');
        });
      });
    }

    const mailBox = document.getElementById('mailboxContainer');
    if (mailBox && !document.getElementById('sanityNotificationsSection')) {
      const nSec = document.createElement('div');
      nSec.id = 'sanityNotificationsSection';
      mailBox.parentNode.insertBefore(nSec, mailBox);
    }

    const storeBox = document.getElementById('storeItemsContainer');
    if (storeBox && !document.getElementById('sanityStoreGrid')) {
      const sGrid = document.createElement('div');
      sGrid.id = 'sanityStoreGrid';
      sGrid.className = 'store-grid';
      sGrid.style.marginBottom = '15px';
      sGrid.style.display = 'none';
      storeBox.parentNode.insertBefore(sGrid, storeBox);
    }

    if (main && !document.getElementById('sanityFooter')) {
      const foot = document.createElement('footer');
      foot.id = 'sanityFooter';
      foot.style.display = 'none';
      main.appendChild(foot);
    }
  }

  function updateSyncBar(state) {
    const dot = document.getElementById('eaSyncDot');
    const txt = document.getElementById('eaSyncText');
    const btn = document.getElementById('eaSyncRefreshBtn');
    if (!dot || !txt) return;

    if (state === 'loading') {
      dot.className = 'ea-sync-dot busy';
      txt.textContent = 'Syncing scores...';
      if (btn) btn.disabled = true;
      return;
    }

    if (btn) btn.disabled = false;
    const isLive = hasLiveSanityMatch();
    const timeStr = lastFetchTs ? formatTimeShortIST(lastFetchTs) : '';
    if (state === 'error') {
      dot.className = 'ea-sync-dot busy';
      txt.textContent = timeStr ? `Offline • Last: ${timeStr}` : 'Sync error — tap Refresh';
      return;
    }

    dot.className = isLive ? 'ea-sync-dot live' : 'ea-sync-dot';
    const modeTag = lastFetchMode === 'live' ? 'Live' : 'Synced';
    txt.textContent = isLive
      ? `LIVE auto-sync (20s)${timeStr ? ' • ' + timeStr : ''}`
      : `${modeTag}${timeStr ? ' • ' + timeStr : ''}`;
  }

  function getNavBtnByView(viewId) {
    if (viewId === 'updates-view') return document.getElementById('sanityUpdatesNavBtn');
    const btns = document.querySelectorAll('.nav-scroll-container .nav-tab');
    for (const b of btns) {
      const oc = b.getAttribute('onclick') || '';
      if (oc.includes(`'${viewId}'`)) return b;
    }
    return null;
  }

  function setNavLabelPreserveSpans(btn, iconClass, label) {
    const spans = Array.from(btn.querySelectorAll('span.notification-dot'));
    btn.innerHTML = `<i class="${iconClass}"></i> ${esc(label)} `;
    spans.forEach((sp) => btn.appendChild(sp));
  }

  function ensureActiveTabVisible() {
    const activeBtn = document.querySelector('.nav-scroll-container .nav-tab.active');
    if (activeBtn && !activeBtn.classList.contains('sanity-hide')) return;
    const btns = Array.from(document.querySelectorAll('.nav-scroll-container button.nav-tab'));
    const firstVisible = btns.find((b) => !b.classList.contains('sanity-hide'));
    if (firstVisible) firstVisible.click();
  }

  function getNormalizedMatches() {
    const results = [];
    const seenIds = new Set();

    // 1. Sanity Match Cards (Primary Source)
    sanityData.matchCards.forEach((m) => {
      if (!m || !m._id) return;
      const uid = 'sanity_' + m._id;
      if (seenIds.has(uid)) return;
      seenIds.add(uid);

      const rawStatus = String(m.status || 'ended').toUpperCase();
      const status = rawStatus === 'LIVE' ? 'LIVE' : (rawStatus === 'UPCOMING' ? 'UPCOMING' : 'ENDED');
      const rawDate = m.matchDate || m.updatedAt || '';
      const parsedTs = rawDate ? new Date(rawDate).getTime() : 0;

      const teams = Array.isArray(m.teams)
        ? m.teams
            .filter((t) => t && ((t.name && String(t.name).trim()) || t.refName))
            .map((t) => {
              const name = decodeBasic((t.name && String(t.name).trim()) || t.refName || 'Team').trim();
              const kills = parseInt(t.kills, 10) || 0;
              const pp = parseInt(t.placementPoints, 10) || 0;
              const tp = getTeamTotal(t);
              const players = Array.isArray(t.players)
                ? t.players
                    .filter((p) => p && String(p.name || '').trim())
                    .map((p) => ({
                      name: decodeBasic(p.name).trim(),
                      status: p.status === 'Elim' ? 'Elim' : 'Alive',
                      role: decodeBasic(p.role || '').trim(),
                      kills: parseInt(p.kills, 10) || 0,
                      note: decodeBasic(p.note || '').trim()
                    }))
                : [];
              return {
                name,
                refTag: decodeBasic(t.refTag || '').trim(),
                logoUrl: safeImg(t.logoUrl, 80),
                kills,
                placementPoints: pp,
                totalPoints: tp,
                status: t.status === 'none' ? '' : (t.status || ''),
                isEliminated: Boolean(t.isEliminated),
                players
              };
            })
        : [];

      results.push({
        uid,
        source: 'sanity',
        title: decodeBasic(m.title || 'Tournament').trim() || 'Tournament',
        matchLabel: decodeBasic(m.matchLabel || 'Match').trim() || 'Match',
        gameName: String(m.game || 'FREE FIRE').toUpperCase(),
        status,
        isLive: status === 'LIVE',
        isUpcoming: status === 'UPCOMING',
        mapName: decodeBasic(m.mapName || 'TBD').trim() || 'TBD',
        nextMatchMap: decodeBasic(m.nextMatchMap || '').trim(),
        winnerOverride: decodeBasic(m.winner || '').trim(),
        matchDate: m.matchDate || '',
        timestamp: isNaN(parsedTs) ? 0 : parsedTs,
        streamUrl: safeUrl(m.streamUrl),
        bannerUrl: safeImg(m.imageUrl, 700),
        format: m.format || 'normal',
        championRushTarget: Number(m.championRushTarget) || 0,
        championTeam: decodeBasic(m.championTeam || '').trim(),
        qualifyTopN: Number(m.qualifyTopN) || 0,
        pointsSystemNote: decodeBasic(m.pointsSystemNote || '').trim(),
        teams
      });
    });

    // 2. Optional Legacy Firebase Matches (controlled via Site Controls -> hideFirebaseMatches)
    const hideFb = Boolean(sanityData.settings && sanityData.settings.hideFirebaseMatches);
    if (!hideFb) {
      const fbHist = typeof globalHistoryData !== 'undefined' && globalHistoryData ? globalHistoryData : {};
      const fbLive = typeof globalLiveMatchData !== 'undefined' && globalLiveMatchData ? globalLiveMatchData : {};

      const addFb = (obj, isLiveSlot) => {
        Object.keys(obj).forEach((key) => {
          if (key.startsWith('sanity_')) return;
          const m = obj[key];
          if (!m) return;
          const uid = (isLiveSlot ? 'fblive_' : 'fbhist_') + key;
          if (seenIds.has(uid)) return;
          seenIds.add(uid);

          const rawTeams = Object.values(m.teams || {})
            .filter((t) => t && t.name)
            .map((t) => {
              const pListRaw = Array.isArray(t.players) ? t.players : Object.values(t.players || {});
              const players = pListRaw
                .filter((p) => p && p.name)
                .map((p) => ({
                  name: decodeBasic(p.name).trim(),
                  status: String(p.status || 'Alive').toLowerCase() === 'alive' ? 'Alive' : 'Elim',
                  role: decodeBasic(p.role || '').trim(),
                  kills: parseInt(p.kills, 10) || 0,
                  note: decodeBasic(p.note || '').trim()
                }));
              return {
                name: decodeBasic(t.name).trim(),
                refTag: '',
                logoUrl: '',
                kills: parseInt(t.kills, 10) || 0,
                placementPoints: parseInt(t.placementPoints, 10) || 0,
                totalPoints: getTeamTotal(t),
                status: t.status || '',
                isEliminated: Boolean(t.isEliminated),
                players
              };
            });

          const rawStatus = String(m.status || (isLiveSlot ? 'LIVE' : 'ENDED')).toUpperCase();
          const isLive = isLiveSlot || rawStatus === 'LIVE';
          const isUpcoming = !isLive && rawStatus === 'UPCOMING';

          results.push({
            uid,
            source: 'firebase',
            title: decodeBasic(m.tournamentName || 'Tournament').trim() || 'Tournament',
            matchLabel: decodeBasic(m.matchLabel || 'Match').trim() || 'Match',
            gameName: String(m.gameName || 'FREE FIRE').toUpperCase(),
            status: isLive ? 'LIVE' : (isUpcoming ? 'UPCOMING' : 'ENDED'),
            isLive,
            isUpcoming,
            mapName: decodeBasic(m.mapName || 'TBD').trim() || 'TBD',
            nextMatchMap: '',
            winnerOverride: '',
            matchDate: '',
            timestamp: Number(m.timestamp) || (isLive ? Date.now() : 0),
            streamUrl: '',
            bannerUrl: '',
            format: 'normal',
            championRushTarget: 0,
            championTeam: '',
            qualifyTopN: 0,
            pointsSystemNote: '',
            teams: rawTeams
          });
        });
      };

      addFb(fbHist, false);
      addFb(fbLive, true);
    }

    return results;
  }

  function buildTournamentList(matches) {
    const map = new Map();
    matches.forEach((m) => {
      const key = m.title.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          key,
          title: m.title,
          count: 0,
          hasLive: false,
          latestTs: 0,
          matches: []
        });
      }
      const entry = map.get(key);
      entry.count += 1;
      if (m.isLive) entry.hasLive = true;
      if (m.timestamp > entry.latestTs) entry.latestTs = m.timestamp;
      entry.matches.push(m);
    });

    return Array.from(map.values()).sort((a, b) => {
      if (a.hasLive !== b.hasLive) return a.hasLive ? -1 : 1;
      return b.latestTs - a.latestTs;
    });
  }

  function renderEnhancedMatches() {
    const container = document.getElementById('tournamentsList');
    if (!container) return;

    const filter = getActiveGameFilter();
    const gameMatches = getNormalizedMatches().filter((m) => matchesGameFilter(m.gameName, filter));
    const tourneys = buildTournamentList(gameMatches);

    // Ensure tournament filter dropdown above #tournamentsList
    const matchesView = document.getElementById('matchesContainerView');
    if (matchesView) {
      let fBar = document.getElementById('eaMatchFilterBar');
      if (!fBar) {
        fBar = document.createElement('div');
        fBar.id = 'eaMatchFilterBar';
        fBar.className = 'ea-filter-bar';
        matchesView.insertBefore(fBar, container);
      }
      if (tourneys.length <= 1) {
        selectedMatchTourney = 'ALL';
        fBar.style.display = 'none';
      } else {
        if (selectedMatchTourney !== 'ALL' && !tourneys.some((t) => t.key === selectedMatchTourney)) {
          selectedMatchTourney = 'ALL';
        }
        fBar.style.display = 'flex';
        fBar.innerHTML = `
          <select id="eaMatchTourneySelect" class="ea-filter-select" aria-label="Filter Tournament">
            <option value="ALL"${selectedMatchTourney === 'ALL' ? ' selected' : ''}>All Tournaments (${gameMatches.length} matches)</option>
            ${tourneys.map((t) => `<option value="${esc(t.key)}"${selectedMatchTourney === t.key ? ' selected' : ''}>${t.hasLive ? '● LIVE — ' : ''}${esc(t.title)} (${t.count})</option>`).join('')}
          </select>
        `;
        const sel = document.getElementById('eaMatchTourneySelect');
        if (sel) {
          sel.addEventListener('change', (e) => {
            selectedMatchTourney = e.target.value;
            renderEnhancedMatches();
          });
        }
      }
    }

    const toRender = selectedMatchTourney === 'ALL'
      ? gameMatches
      : gameMatches.filter((m) => m.title.trim().toLowerCase() === selectedMatchTourney);

    toRender.sort((a, b) => {
      if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
      return b.timestamp - a.timestamp;
    });

    if (toRender.length === 0) {
      container.innerHTML = '<div class="custom-card center-text" style="width:100%;">No matches found for this filter.</div>';
      return;
    }

    const favLower = getFavTeamLower();

    container.innerHTML = toRender.map((match, idx) => {
      const sorted = [...match.teams].sort(compareTeams);
      const isPUBG = isPubgGame(match.gameName);
      const placeCol = isPUBG ? 'WWCD' : 'Place';
      const winTeam = sorted.find((t) => t.status === 'Booyah_WWCD');
      const isOpen = expandedMatchIds.has(match.uid);

      let winnerPreview = '';
      if (!match.isUpcoming) {
        if (match.winnerOverride) {
          winnerPreview = `<div style="font-size:12px; color:var(--accent); margin-top:7px; font-weight:800;">🏆 ${esc(match.winnerOverride)}</div>`;
        } else if (winTeam) {
          winnerPreview = `<div style="font-size:12px; color:var(--accent); margin-top:7px; font-weight:800;">🏆 ${esc(winTeam.name)} ${isPUBG ? 'WWCD' : 'BOOYAH'}</div>`;
        } else if (!match.isLive && sorted.length > 0) {
          winnerPreview = `<div style="font-size:11.5px; color:var(--text-sub); margin-top:7px; font-weight:700;">TOP: ${esc(sorted[0].name)} (${getTeamTotal(sorted[0])} pts)</div>`;
        }
      }

      const statusBadge = match.isLive
        ? '<i class="fa-solid fa-circle live-dot"></i> LIVE'
        : match.isUpcoming
          ? `<span class="sanity-u-badge amber" data-sanity-countdown="${esc(match.matchDate || '')}">UPCOMING</span>`
          : '<i class="fa-solid fa-clock-rotate-left"></i> ENDED';

      const borderStyle = match.isLive
        ? 'border-color: rgba(239,68,68,0.6); box-shadow: 0 8px 24px rgba(239,68,68,0.14);'
        : match.isUpcoming
          ? 'border-color: rgba(255,170,0,0.38);'
          : '';

      const matchBlocksHTML = sorted.map((t, tIdx) => {
        const isFav = !!(favLower && t.name.toLowerCase() === favLower);
        const rankMedal = tIdx === 0 ? '🥇' : tIdx === 1 ? '🥈' : tIdx === 2 ? '🥉' : tIdx + 1;
        let rowStyle = isFav ? 'background:rgba(0,212,255,0.09);' : '';
        if (t.isEliminated && t.status !== 'Booyah_WWCD') rowStyle += 'opacity:0.62;';

        const favBadgeHTML = isFav ? '<span class="fav-badge">FAV</span>' : '';
        const logoHTML = t.logoUrl ? `<img src="${esc(t.logoUrl)}" alt="" class="ea-team-logo" loading="lazy">` : '';
        const showTag = t.refTag && !t.name.toUpperCase().includes(t.refTag.toUpperCase());
        const tagHTML = showTag ? `<span class="ea-tag-pill">${esc(t.refTag)}</span>` : '';

        let statusBadgeHTML = '';
        if (t.status === 'Booyah_WWCD') {
          statusBadgeHTML = `<span style="background:linear-gradient(135deg,#ffaa00,#ff5500);color:#000;padding:3px 7px;border-radius:6px;font-size:9.5px;font-weight:900;white-space:nowrap;">${isPUBG ? '🍗 WWCD' : '🏆 BOOYAH'}</span>`;
          rowStyle = 'background:rgba(255,170,0,0.11);border-left:3px solid #ffaa00;';
        } else if (t.status === 'Qualified') {
          statusBadgeHTML = '<span style="background:rgba(16,185,129,0.15);color:#10b981;border:1px solid rgba(16,185,129,0.3);padding:2px 6px;border-radius:6px;font-size:9.5px;font-weight:700;white-space:nowrap;">✓ Q</span>';
        } else if (t.status === 'Disqualified') {
          statusBadgeHTML = '<span style="background:rgba(239,68,68,0.15);color:#ef4444;border:1px solid rgba(239,68,68,0.3);padding:2px 6px;border-radius:6px;font-size:9.5px;font-weight:700;white-space:nowrap;">✗ DQ</span>';
          rowStyle = 'opacity:0.58;background:rgba(239,68,68,0.05);';
        }
        const elimHTML = (t.isEliminated && t.status !== 'Booyah_WWCD') ? '<span class="ea-elim-badge">ELIM</span>' : '';

        let rosterUnitsHTML = '';
        if (t.players.length > 0) {
          rosterUnitsHTML = t.players.map((p) => {
            const cls = p.status === 'Alive' ? 'alive' : 'elim';
            const meta = [p.role, p.kills > 0 ? `${p.kills}K` : '', p.status.toUpperCase()].filter(Boolean).join(' • ');
            return `<div class="p-unit ${cls}" title="${esc(p.note || '')}">${esc(p.name)} [${esc(meta)}]</div>`;
          }).join('');
        }

        const bottomRule = rosterUnitsHTML ? '' : 'border-bottom:1px solid rgba(255,255,255,0.06);';
        let html = `
          <tr style="${rowStyle}${bottomRule}">
            <td style="text-align:center;font-weight:800;font-size:14px;">${rankMedal}</td>
            <td style="font-weight:700;font-size:12.5px;">
              <div class="ea-team-cell">${logoHTML}<span>${esc(t.name)}</span>${tagHTML}${favBadgeHTML}${statusBadgeHTML}${elimHTML}</div>
            </td>
            <td style="text-align:center;font-weight:600;">${t.kills}</td>
            <td style="text-align:center;">${t.placementPoints}</td>
            <td style="text-align:center;color:var(--primary);font-weight:800;font-size:14px;">${t.totalPoints}</td>
          </tr>
        `;
        if (rosterUnitsHTML) {
          html += `
            <tr style="${rowStyle}">
              <td colspan="5" style="padding:4px 10px 8px;border-bottom:1px solid rgba(255,255,255,0.06);">
                <div class="roster-dropdown-details"><div class="roster-grid-row">${rosterUnitsHTML}</div></div>
              </td>
            </tr>
          `;
        }
        return html;
      }).join('');

      const rushPill = (match.format === 'champion_rush' && match.championRushTarget > 0)
        ? `<span class="ea-cp-badge">RUSH ${match.championRushTarget} PTS</span>`
        : '';

      const pointsLegend = match.pointsSystemNote
        ? `<details class="ea-points-details"><summary>Points System</summary><p>${esc(match.pointsSystemNote)}</p></details>`
        : '';

      const predictUI = match.isUpcoming
        ? `<button class="primary-btn mt-15 ea-predict-btn" type="button" style="width:100%;background:linear-gradient(135deg,#10b981,#059669);color:#fff;" data-match="${esc(match.matchLabel)}"><i class="fa-solid fa-wand-magic-sparkles"></i> Predict Winner</button>`
        : '';

      const hasExpandable = sorted.length > 0 || Boolean(predictUI) || Boolean(pointsLegend);

      return `
        <div class="match-card" style="${borderStyle}">
          ${match.bannerUrl ? `<img class="sanity-u-img" style="border-radius:10px;margin-bottom:10px;" src="${esc(match.bannerUrl)}" alt="${esc(match.title)}" loading="lazy">` : ''}
          <div class="card-header${hasExpandable ? ' clickable ea-match-toggle' : ''}${isOpen && hasExpandable ? ' expanded' : ''}" data-details="details-${idx}" data-icon="icon-${idx}" data-uid="${esc(match.uid)}">
            <div>
              <div class="tour-name">
                ${esc(match.title)}
                <span style="font-size:12px;color:var(--text-sub);font-weight:500;">[${esc(match.matchLabel)}]</span>
              </div>
              <div style="font-size:11.5px;color:var(--text-sub);margin-top:8px;font-weight:600;display:flex;flex-wrap:wrap;gap:9px;align-items:center;">
                <span>${statusBadge}</span>
                <span>Map: <strong style="color:var(--text-main);">${esc(match.mapName)}</strong></span>
                ${match.nextMatchMap ? `<span>Next: <strong style="color:var(--primary);">${esc(match.nextMatchMap)}</strong></span>` : ''}
                ${rushPill}
              </div>
              ${winnerPreview}
            </div>
            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:10px;">
              <div class="game-badge">${esc(prettyLabel(match.gameName))}</div>
              ${hasExpandable ? `<div class="expand-icon${isOpen ? ' open' : ''}" id="icon-${idx}"><i class="fa-solid fa-chevron-down"></i></div>` : ''}
            </div>
          </div>

          ${hasExpandable ? `
            <div id="details-${idx}" style="display:${isOpen ? 'block' : 'none'};margin-top:14px;">
              ${sorted.length > 0 ? `
                <div class="table-responsive">
                  <table class="score-table">
                    <thead>
                      <tr>
                        <th style="width:9%;text-align:center;">#</th>
                        <th>Team</th>
                        <th style="text-align:center;">Kills</th>
                        <th style="text-align:center;">${placeCol}</th>
                        <th style="text-align:center;">Pts</th>
                      </tr>
                    </thead>
                    <tbody>${matchBlocksHTML}</tbody>
                  </table>
                </div>
              ` : '<div class="sanity-empty">Teams will appear here once scoring begins.</div>'}
              ${pointsLegend}
              ${predictUI}
            </div>
          ` : ''}

          ${(match.matchDate || match.streamUrl) ? `
            <div class="ea-card-foot">
              <span>${match.matchDate ? esc(formatDateIST(match.matchDate)) : ''}</span>
              ${match.streamUrl ? `<a class="sanity-mini-btn" href="${esc(match.streamUrl)}" target="_blank" rel="noopener noreferrer">Watch Live</a>` : ''}
            </div>
          ` : ''}
        </div>
      `;
    }).join('');

    container.querySelectorAll('.ea-match-toggle').forEach((hdr) => {
      hdr.addEventListener('click', () => {
        const dId = hdr.dataset.details;
        const iId = hdr.dataset.icon;
        const uid = hdr.dataset.uid;
        if (typeof window.toggleMatchDetails === 'function') {
          window.toggleMatchDetails(dId, iId, hdr);
        } else {
          const dEl = document.getElementById(dId);
          const icEl = document.getElementById(iId);
          if (!dEl) return;
          const opening = dEl.style.display === 'none' || !dEl.style.display;
          dEl.style.display = opening ? 'block' : 'none';
          if (icEl) icEl.classList.toggle('open', opening);
          hdr.classList.toggle('expanded', opening);
        }
        const dNow = document.getElementById(dId);
        if (dNow && dNow.style.display !== 'none') expandedMatchIds.add(uid);
        else expandedMatchIds.delete(uid);
      });
    });

    container.querySelectorAll('.ea-predict-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (typeof window.submitPrediction === 'function') {
          window.submitPrediction(btn.dataset.match || 'Match');
        }
      });
    });

    updateCountdowns();
  }

  function renderEnhancedOverall() {
    const container = document.getElementById('overallStandingsBlock');
    if (!container) return;

    const filter = getActiveGameFilter();
    const gameMatches = getNormalizedMatches().filter((m) => matchesGameFilter(m.gameName, filter));
    const tourneys = buildTournamentList(gameMatches);

    if (tourneys.length === 0) {
      container.innerHTML = '<div class="custom-card center-text">No overall standings available yet.</div>';
      return;
    }

    // Default to active LIVE tournament, else newest — never mix tournaments by default
    const validSelection =
      selectedOverallTourney === '__ALL__' ||
      tourneys.some((t) => t.key === selectedOverallTourney);
    if (!validSelection) {
      const withScores = tourneys.filter((t) =>
        t.matches.some((m) => m.teams.some((tm) => getTeamTotal(tm) > 0) || !m.isUpcoming)
      );
      selectedOverallTourney = (withScores[0] || tourneys[0]).key;
    }

    const chosenMatches = selectedOverallTourney === '__ALL__'
      ? gameMatches
      : (tourneys.find((t) => t.key === selectedOverallTourney)?.matches || []);

    const aggregated = {};
    const seenMatches = new Set();
    let format = 'normal';
    let rushTarget = 0;
    let championTeam = '';
    let qualifyTopN = 0;
    let pointsSystemNote = '';
    let countedMatches = 0;
    let hasLiveIncluded = false;

    chosenMatches.forEach((m) => {
      if (seenMatches.has(m.uid)) return;
      seenMatches.add(m.uid);

      if (selectedOverallTourney !== '__ALL__') {
        if (m.format === 'champion_rush') format = 'champion_rush';
        if (m.championRushTarget > 0) rushTarget = m.championRushTarget;
        if (m.championTeam) championTeam = m.championTeam;
        if (m.qualifyTopN > 0) qualifyTopN = m.qualifyTopN;
        if (m.pointsSystemNote && !pointsSystemNote) pointsSystemNote = m.pointsSystemNote;
      }

      if (!m.teams.length) return;
      const hasPts = m.teams.some((t) => getTeamTotal(t) > 0);
      if (m.isUpcoming && !hasPts) return;

      countedMatches += 1;
      if (m.isLive) hasLiveIncluded = true;

      const seenTeams = new Set();
      m.teams.forEach((t) => {
        const key = t.name.toUpperCase();
        if (!aggregated[key]) {
          aggregated[key] = {
            name: t.name,
            refTag: t.refTag || '',
            logoUrl: t.logoUrl || '',
            mp: 0,
            wins: 0,
            kills: 0,
            placementPoints: 0,
            totalPoints: 0
          };
        } else {
          if (!aggregated[key].logoUrl && t.logoUrl) aggregated[key].logoUrl = t.logoUrl;
          if (!aggregated[key].refTag && t.refTag) aggregated[key].refTag = t.refTag;
        }
        if (!seenTeams.has(key)) {
          aggregated[key].mp += 1;
          seenTeams.add(key);
        }
        if (t.status === 'Booyah_WWCD') aggregated[key].wins += 1;
        aggregated[key].kills += t.kills;
        aggregated[key].placementPoints += t.placementPoints;
        aggregated[key].totalPoints += t.totalPoints;
      });
    });

    const sorted = Object.values(aggregated).sort(compareTeams);
    const activeTourneyTitle = selectedOverallTourney === '__ALL__'
      ? `All Tournaments (${tourneys.length})`
      : (tourneys.find((t) => t.key === selectedOverallTourney)?.title || 'Tournament');

    const winLabel = filter === 'ALL' ? 'Wins' : (isPubgGame(filter) ? 'WWCD' : 'Booyah');
    const favLower = getFavTeamLower();

    const selectorHTML = `
      <div class="ea-filter-bar">
        <select id="eaOverallTourneySelect" class="ea-filter-select" aria-label="Select Tournament">
          ${tourneys.map((t) => `<option value="${esc(t.key)}"${selectedOverallTourney === t.key ? ' selected' : ''}>${t.hasLive ? '● LIVE — ' : ''}${esc(t.title)} (${t.count}m)</option>`).join('')}
          ${tourneys.length > 1 ? `<option value="__ALL__"${selectedOverallTourney === '__ALL__' ? ' selected' : ''}>All Tournaments (Combined)</option>` : ''}
        </select>
        ${sorted.length > 0 ? '<button id="eaCopyOverallBtn" type="button" class="sanity-mini-btn ghost">Copy Update</button>' : ''}
      </div>
    `;

    if (sorted.length === 0) {
      container.innerHTML = `${selectorHTML}<div class="custom-card center-text">Is tournament ke liye abhi overall points nahi hain.</div>`;
      bindOverallControls(activeTourneyTitle, sorted, winLabel, format, rushTarget, championTeam);
      return;
    }

    const rowHTML = sorted.map((t, i) => {
      const isFav = !!(favLower && t.name.toLowerCase() === favLower);
      const rank = i === 0 ? '🏆' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1;
      const isCP = format === 'champion_rush' && rushTarget > 0 && t.totalPoints >= rushTarget;
      const isCut = qualifyTopN > 0 && i + 1 === qualifyTopN;
      const rowCls = isCut ? ' class="ea-cutline-row"' : '';
      const hl = isFav ? 'background:rgba(0,212,255,0.09);' : '';
      const logoHTML = t.logoUrl ? `<img src="${esc(t.logoUrl)}" alt="" class="ea-team-logo" loading="lazy">` : '';
      const cpHTML = isCP ? '<span class="ea-cp-badge">CP</span>' : '';
      const favHTML = isFav ? '<span class="fav-badge">FAV</span>' : '';

      return `
        <tr${rowCls} style="${hl}border-bottom:1px solid rgba(255,255,255,0.05);">
          <td style="text-align:center;font-weight:800;font-size:14px;">${rank}</td>
          <td style="font-weight:700;font-size:12.5px;">
            <div class="ea-team-cell">${logoHTML}<span>${esc(t.name)}</span>${favHTML}${cpHTML}</div>
          </td>
          <td style="text-align:center;color:var(--text-sub);font-weight:600;">${t.mp}</td>
          <td style="text-align:center;color:var(--accent);font-weight:700;">${t.wins}</td>
          <td style="text-align:center;font-weight:600;">${t.kills}</td>
          <td style="text-align:center;">${t.placementPoints}</td>
          <td style="text-align:center;color:var(--accent);font-weight:800;font-size:15px;">${t.totalPoints}</td>
        </tr>
      `;
    }).join('');

    const rushNote = (format === 'champion_rush' && rushTarget > 0)
      ? `<span class="ea-cp-badge" style="margin-left:6px;">CHAMPION RUSH • ${rushTarget} PTS</span>`
      : '';

    const champHTML = championTeam
      ? `<div class="ea-champ-banner">🏆 CHAMPION: ${esc(championTeam)}</div>`
      : '';

    const cutNote = qualifyTopN > 0
      ? `<span style="color:#10b981;font-weight:700;"> • Green dashed line = Top ${qualifyTopN} Qualify</span>`
      : '';

    const pointsHTML = pointsSystemNote
      ? `<details class="ea-points-details"><summary>Points System</summary><p>${esc(pointsSystemNote)}</p></details>`
      : '';

    container.innerHTML = `
      ${selectorHTML}
      <div class="custom-card" style="border-color:rgba(255,170,0,0.45);box-shadow:0 8px 26px rgba(255,170,0,0.12);">
        ${champHTML}
        <div class="card-header" style="margin-bottom:12px;">
          <div class="tour-name">
            ${esc(activeTourneyTitle)}
            <br>
            <span style="font-size:11px;color:var(--accent);margin-top:4px;display:inline-flex;align-items:center;flex-wrap:wrap;gap:6px;letter-spacing:0.3px;">
              ${hasLiveIncluded ? '<i class="fa-solid fa-circle live-dot"></i> LIVE' : ''} OVERALL STANDINGS (${countedMatches}M) ${rushNote}
            </span>
          </div>
          <div class="game-badge" style="background:rgba(255,170,0,0.16);color:var(--accent);border-color:rgba(255,170,0,0.4);">${esc(filter)}</div>
        </div>
        <div class="table-responsive">
          <table class="score-table" style="min-width:390px;">
            <thead>
              <tr>
                <th style="width:9%;text-align:center;">#</th>
                <th>Team</th>
                <th style="text-align:center;">MP</th>
                <th style="text-align:center;">${winLabel}</th>
                <th style="text-align:center;">Kills</th>
                <th style="text-align:center;">Place</th>
                <th style="text-align:center;">Pts</th>
              </tr>
            </thead>
            <tbody>${rowHTML}</tbody>
          </table>
        </div>
        <div style="font-size:10.5px;color:var(--text-sub);margin-top:10px;line-height:1.45;">
          Tie-breaker: Total Pts → ${winLabel} → Place Pts → Kills${cutNote}
        </div>
        ${pointsHTML}
      </div>
    `;

    bindOverallControls(activeTourneyTitle, sorted, winLabel, format, rushTarget, championTeam);
  }

  function bindOverallControls(title, rows, winLabel, format, rushTarget, championTeam) {
    const sel = document.getElementById('eaOverallTourneySelect');
    if (sel) {
      sel.addEventListener('change', (e) => {
        selectedOverallTourney = e.target.value;
        renderEnhancedOverall();
      });
    }
    const copyBtn = document.getElementById('eaCopyOverallBtn');
    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        const lines = [`*${title} — Overall Standings*`];
        if (championTeam) lines.push(`Champion: ${championTeam}`);
        if (format === 'champion_rush' && rushTarget > 0) {
          lines.push(`Format: Champion Rush (${rushTarget} pts target)`);
        }
        lines.push('');
        rows.forEach((r, i) => {
          const cp = format === 'champion_rush' && rushTarget > 0 && r.totalPoints >= rushTarget ? ' [CP]' : '';
          lines.push(`#${i + 1} ${r.name}${cp} — ${r.totalPoints} pts (${r.kills}K | ${r.wins} ${winLabel})`);
        });
        const ok = await copyText(lines.join('\n'));
        notifyUser(ok ? 'Standings copied for WhatsApp/Telegram.' : 'Copy failed.', ok ? 'ok' : 'err');
      });
    }
  }

  function wrapRenderFunctions() {
    if (window.__sanityWrapped) return;
    window.__sanityWrapped = true;

    window.renderSwipeableMatches = function () {
      renderEnhancedMatches();
    };
    window.renderInstantOverall = function () {
      renderEnhancedOverall();
    };
  }

  function applyThemeAndBrand(s) {
    if (!s) return;
    if (s.pageTitle) document.title = s.pageTitle;

    const brandEl = document.querySelector('.brand-title');
    if (brandEl && (s.brandPart1 || s.brandPart2 || s.logoUrl)) {
      const existingImg = brandEl.querySelector('img.site-logo');
      const imgSrc = safeUrl(s.logoUrl) || (existingImg ? existingImg.getAttribute('src') : '');
      const p1 = s.brandPart1 || 'ANCHOR';
      const p2 = s.brandPart2 || 'ARENA';
      brandEl.innerHTML = `${imgSrc ? `<img src="${esc(imgSrc)}" alt="Logo" class="site-logo">` : ''}${esc(p1)} <span>${esc(p2)}</span>`;
    }

    let customStyle = document.getElementById('sanity-custom-theme');
    if (!customStyle) {
      customStyle = document.createElement('style');
      customStyle.id = 'sanity-custom-theme';
      document.head.appendChild(customStyle);
    }
    const rules = [];
    const pCol = safeHex(s.primaryColor);
    const aCol = safeHex(s.accentColor);
    if (pCol) rules.push(`:root { --primary: ${pCol}; --primary-cyan: ${pCol}; }`);
    if (aCol) rules.push(`:root { --accent: ${aCol}; }`);
    const bgUrl = safeUrl(s.bgUrl);
    if (bgUrl) rules.push(`body { background-image: url("${bgUrl.replace(/"/g, '%22')}"); }`);
    customStyle.textContent = rules.join('\n');

    const themeBtn = document.querySelector('.theme-toggle');
    if (themeBtn) themeBtn.classList.toggle('sanity-hide', s.showThemeToggle === false);
  }

  function applyNavbar(s) {
    const navScroll = document.querySelector('.nav-scroll-container');
    if (!navScroll) return;

    const configs = [
      {view: 'live-view', show: s?.showNavLive, label: s?.labelNavLive, order: s?.orderNavLive ?? 1, icon: 'fa-solid fa-satellite-dish'},
      {view: 'updates-view', show: s?.showNavUpdates, label: s?.labelNavUpdates, order: s?.orderNavUpdates ?? 2, icon: 'fa-solid fa-newspaper'},
      {view: 'squad-view', show: s?.showNavSquads, label: s?.labelNavSquads, order: s?.orderNavSquads ?? 3, icon: 'fa-solid fa-users-viewfinder'},
      {view: 'chat-view', show: s?.showNavChat, label: s?.labelNavChat, order: s?.orderNavChat ?? 4, icon: 'fa-solid fa-comments'},
      {view: 'store-view', show: s?.showNavStore, label: s?.labelNavStore, order: s?.orderNavStore ?? 5, icon: 'fa-solid fa-store'},
      {view: 'inbox-view', show: s?.showNavInbox, label: s?.labelNavInbox, order: s?.orderNavInbox ?? 6, icon: 'fa-solid fa-envelope'},
      {view: 'auth-view', show: s?.showNavAuth, label: s?.labelNavAuth, order: s?.orderNavAuth ?? 7, icon: 'fa-solid fa-user-lock', skipLoggedIn: true}
    ];

    configs.forEach((cfg) => {
      const btn = getNavBtnByView(cfg.view);
      if (!btn) return;
      btn.style.order = String(cfg.order);
      btn.classList.toggle('sanity-hide', cfg.show === false);
      if (cfg.label) {
        if (cfg.skipLoggedIn && typeof currentUser !== 'undefined' && currentUser) return;
        setNavLabelPreserveSpans(btn, cfg.icon, cfg.label);
      }
    });

    navScroll.querySelectorAll('.sanity-custom-nav').forEach((el) => el.remove());
    if (s && Array.isArray(s.customNavLinks)) {
      s.customNavLinks
        .filter((item) => item && item.isActive !== false && item.label && safeUrl(item.url))
        .forEach((item) => {
          const a = document.createElement('a');
          a.className = 'nav-tab sanity-custom-nav sanity-nav-link';
          a.href = safeUrl(item.url);
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.style.order = String(item.order ?? 10);
          a.innerHTML = `<i class="${safeIcon(item.icon, 'fa-solid fa-link')}"></i> ${esc(item.label)}`;
          navScroll.appendChild(a);
        });
    }

    ensureActiveTabVisible();
  }

  function applyFiltersAndSections(s) {
    if (!s) return;

    const gBar = document.querySelector('.game-filter');
    if (gBar) {
      gBar.classList.toggle('sanity-hide', s.showGameFilter === false);
      const map = [
        {key: 'ALL', show: s.showAllGames, label: s.labelAllGames},
        {key: 'BGMI', show: s.showBgmi, label: s.labelBgmi},
        {key: 'FREE FIRE', show: s.showFreeFire, label: s.labelFreeFire}
      ];
      gBar.querySelectorAll('.game-btn:not(.sanity-custom-game)').forEach((btn) => {
        const oc = btn.getAttribute('onclick') || '';
        const found = map.find((m) => oc.includes(`'${m.key}'`));
        if (!found) return;
        btn.classList.toggle('sanity-hide', found.show === false);
        if (found.label) btn.textContent = found.label;
      });
      gBar.querySelectorAll('.sanity-custom-game').forEach((el) => el.remove());
      if (Array.isArray(s.customGameFilters)) {
        s.customGameFilters
          .filter((f) => f && f.isActive !== false && f.label && f.filterKey)
          .forEach((f) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'game-btn sanity-custom-game';
            b.textContent = f.label;
            b.addEventListener('click', function () {
              if (typeof window.setGameFilter === 'function') {
                window.setGameFilter(String(f.filterKey).toUpperCase(), this);
              }
            });
            gBar.appendChild(b);
          });
      }
    }

    const matchBtn = document.getElementById('btnActiveTab');
    const overallBtn = document.getElementById('btnOverallTab');
    const tabBox = matchBtn ? matchBtn.parentElement : null;
    if (matchBtn) {
      matchBtn.classList.toggle('sanity-hide', s.showMatchCardsTab === false);
      if (s.labelMatchCardsTab) matchBtn.textContent = s.labelMatchCardsTab;
    }
    if (overallBtn) {
      overallBtn.classList.toggle('sanity-hide', s.showOverallTab === false);
      if (s.labelOverallTab) overallBtn.textContent = s.labelOverallTab;
    }
    if (tabBox) {
      const bothHidden = s.showMatchCardsTab === false && s.showOverallTab === false;
      tabBox.classList.toggle('sanity-hide', bothHidden);
      if (!bothHidden && typeof window.toggleLeaderboardTab === 'function') {
        if (s.showMatchCardsTab === false && matchBtn?.classList.contains('active')) {
          window.toggleLeaderboardTab('overall');
        } else if (s.showOverallTab === false && overallBtn?.classList.contains('active')) {
          window.toggleLeaderboardTab('matches');
        }
      }
    }

    const joinBox = document.querySelector('#squad-view .inline-form');
    if (joinBox) joinBox.classList.toggle('sanity-hide', s.showSquadJoinByUid === false);
    const createBox = document.getElementById('createSquadConsole');
    if (createBox) createBox.classList.toggle('sanity-hide', s.showSquadCreate === false);
    const verifiedBox = document.getElementById('publicSquadsContainer')?.parentElement;
    if (verifiedBox) verifiedBox.classList.toggle('sanity-hide', s.showSquadVerified === false);
    const stickerBtn = document.querySelector('.sticker-btn');
    if (stickerBtn) stickerBtn.classList.toggle('sanity-hide', s.showStickersBtn === false);
    const gamerCard = document.querySelector('.gamer-id-card');
    if (gamerCard) gamerCard.classList.toggle('sanity-hide', s.showGamerIdCard === false);

    const fbStore = document.getElementById('storeItemsContainer');
    if (fbStore) fbStore.classList.toggle('sanity-hide', s.hideFirebaseStore === true);

    const foot = document.getElementById('sanityFooter');
    if (foot) {
      const socials = [
        {label: 'WhatsApp', url: safeUrl(s.whatsappUrl), icon: 'fa-brands fa-whatsapp'},
        {label: 'Telegram', url: safeUrl(s.telegramUrl), icon: 'fa-brands fa-telegram'},
        {label: 'YouTube', url: safeUrl(s.youtubeUrl), icon: 'fa-brands fa-youtube'},
        {label: 'Instagram', url: safeUrl(s.instagramUrl), icon: 'fa-brands fa-instagram'}
      ].filter((x) => x.url);
      if (!socials.length && !s.footerText) {
        foot.style.display = 'none';
      } else {
        foot.style.display = 'block';
        foot.innerHTML = `
          ${socials.length ? `<div class="sanity-social-row">${socials.map((x) => `<a class="sanity-social-pill" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer"><i class="${x.icon}"></i> ${esc(x.label)}</a>`).join('')}</div>` : ''}
          ${s.footerText ? `<div style="font-size:11.5px; color:var(--text-sub);">${esc(s.footerText)}</div>` : ''}
        `;
      }
    }
  }

  function applyBulletin() {
    const oldTicker = document.getElementById('broadcastTicker');
    const bar = document.getElementById('sanityBulletinBar');
    if (!bar) return;

    const b = sanityData.bulletin;
    const hideFb = Boolean(sanityData.settings && sanityData.settings.hideFirebaseBulletin);

    if (b && b.text) {
      if (oldTicker) oldTicker.classList.add('sanity-hide');
      if (b.isActive === false) {
        bar.style.display = 'none';
        return;
      }
      const link = safeUrl(b.link);
      bar.style.display = 'flex';
      bar.innerHTML = `
        <span>📣</span>
        <span class="s-bullet-txt">BULLETIN: ${esc(b.text)}</span>
        ${link ? `<a class="sanity-mini-btn" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Open</a>` : ''}
      `;
    } else {
      bar.style.display = 'none';
      if (oldTicker) oldTicker.classList.toggle('sanity-hide', hideFb);
    }
  }

  function applyNotifications() {
    const box = document.getElementById('sanityNotificationsSection');
    const dot = document.getElementById('sanityMailDot');
    if (!box) return;

    const items = sanityData.notifications || [];
    if (!items.length) {
      box.innerHTML = '';
      if (dot) dot.style.display = 'none';
      return;
    }

    const seen = getSeenNotifs();
    const unread = items.filter((n) => n._id && !seen.includes(n._id)).length;
    if (dot) {
      if (unread > 0) {
        dot.textContent = String(unread);
        dot.style.display = 'inline-block';
      } else {
        dot.style.display = 'none';
      }
    }

    box.innerHTML = items.map((n) => {
      const link = safeUrl(n.actionUrl);
      const badgeCls = n.type === 'match-alert' ? 'red' : (n.type === 'offer' ? 'amber' : '');
      return `
        <div class="sanity-notif-item">
          <div class="sanity-u-badges" style="margin-bottom:6px;">
            <span class="sanity-u-badge ${badgeCls}">${esc(prettyLabel(n.type || 'announcement'))}</span>
            <span style="font-size:11px; color:var(--text-sub);">${esc(formatDateIST(n.date))}</span>
          </div>
          <div class="sanity-u-title">${esc(n.title)}</div>
          <div class="sanity-u-text" style="margin-top:4px;">${esc(n.message)}</div>
          ${n.redeemCode ? `<div class="sanity-redeem">🎟️ ${esc(n.redeemCode)}</div>` : ''}
          ${link ? `<div style="margin-top:10px;"><a class="sanity-mini-btn" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Open Link</a></div>` : ''}
        </div>
      `;
    }).join('');
  }

  function applyArmory() {
    const grid = document.getElementById('sanityStoreGrid');
    if (!grid) return;
    const items = (sanityData.armoryItems || []).filter((x) => x && x.isActive !== false);
    if (!items.length) {
      grid.style.display = 'none';
      grid.innerHTML = '';
      return;
    }
    grid.style.display = 'grid';
    grid.innerHTML = items.map((item) => {
      const img = safeImg(item.imageUrl, 400);
      const price = Number(item.price) || 0;
      const isPrem = item.rarity === 'premium' || item.rarity === 'mythic';
      const link = safeUrl(item.actionUrl);
      return `
        <div class="custom-card center-text" style="position:relative;">
          ${isPrem ? `<div style="position:absolute; top:10px; right:10px; font-size:10px; font-weight:bold; background:var(--accent); color:#000; padding:2px 6px; border-radius:4px;">${esc(String(item.rarity).toUpperCase())}</div>` : ''}
          ${img ? `<img src="${esc(img)}" alt="${safeText(item.name)}" style="width:80px; height:80px; object-fit:contain; margin-bottom:10px; border-radius:8px;" loading="lazy">` : ''}
          <div style="font-size:13px; font-weight:700; color:var(--text-main);">${safeText(item.name)}</div>
          ${item.description ? `<div style="font-size:11px; color:var(--text-sub); margin-top:4px;">${safeText(item.description)}</div>` : ''}
          ${price > 0
            ? `<div style="color:var(--accent); font-weight:bold; font-size:13px; margin-top:5px;">₹ ${esc(price)}</div>`
            : `<div style="color:#10b981; font-weight:bold; font-size:13px; margin-top:5px;">FREE</div>`}
          ${link
            ? `<a class="primary-btn mt-10" style="display:block; width:100%; font-size:11px; padding:10px; text-decoration:none;" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Get Item</a>`
            : `<button class="primary-btn mt-10 ea-armory-view" style="width:100%; font-size:11px; padding:10px;" type="button" data-item-name="${safeText(item.name || 'Item')}">View</button>`}
        </div>
      `;
    }).join('');

    grid.querySelectorAll('.ea-armory-view').forEach((btn) => {
      btn.addEventListener('click', () => {
        notifyUser(`${btn.dataset.itemName || 'Item'} — Claim details will appear in your Inbox.`, 'info');
      });
    });
  }

  function newsCardHTML(n) {
    const img = safeImg(n.imageUrl, 700);
    return `
      <article class="sanity-u-card">
        ${img ? `<img class="sanity-u-img" src="${esc(img)}" alt="${esc(n.title)}" loading="lazy">` : ''}
        <div class="sanity-u-body">
          <div class="sanity-u-badges">
            ${n.category ? `<span class="sanity-u-badge">${esc(prettyLabel(n.category))}</span>` : ''}
          </div>
          <div class="sanity-u-title">${esc(n.title)}</div>
          ${n.summary ? `<div class="sanity-u-text">${esc(n.summary)}</div>` : ''}
          <div class="sanity-u-foot"><span>${esc(formatDateIST(n.date))}</span></div>
        </div>
      </article>
    `;
  }

  function upcomingCardHTML(m) {
    const img = safeImg(m.imageUrl, 700);
    const link = safeUrl(m.streamUrl);
    let badge = '';
    if (m.status === 'live') badge = '<span class="sanity-u-badge red">● LIVE</span>';
    else if (m.status === 'completed') badge = '<span class="sanity-u-badge">Completed</span>';
    else if (m.matchDate) badge = `<span class="sanity-u-badge amber" data-sanity-countdown="${esc(m.matchDate)}">Soon</span>`;
    return `
      <article class="sanity-u-card">
        ${img ? `<img class="sanity-u-img" src="${esc(img)}" alt="${esc(m.title)}" loading="lazy">` : ''}
        <div class="sanity-u-body">
          <div class="sanity-u-badges">
            ${m.game ? `<span class="sanity-u-badge">${esc(prettyLabel(m.game))}</span>` : ''}
            ${badge}
          </div>
          <div class="sanity-u-title">${esc(m.title)}</div>
          ${m.teams ? `<div class="sanity-u-text"><strong>Teams / Stage:</strong> ${esc(m.teams)}</div>` : ''}
          ${m.mapName ? `<div class="sanity-u-text"><strong>Map:</strong> ${esc(m.mapName)}</div>` : ''}
          ${m.venue ? `<div class="sanity-u-text">Venue: ${esc(m.venue)}</div>` : ''}
          <div class="sanity-u-foot">
            <span>${esc(formatDateIST(m.matchDate))}</span>
            ${link ? `<a class="sanity-mini-btn" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Watch Live</a>` : ''}
          </div>
        </div>
      </article>
    `;
  }

  function rosterCardHTML(r) {
    const img = safeImg(r.imageUrl, 700);
    const cls = r.changeType === 'joined' ? 'green' : ((r.changeType === 'left' || r.changeType === 'benched') ? 'red' : '');
    return `
      <article class="sanity-u-card">
        ${img ? `<img class="sanity-u-img" src="${esc(img)}" alt="${esc(r.playerName)}" loading="lazy">` : ''}
        <div class="sanity-u-body">
          <div class="sanity-u-badges">
            ${r.changeType ? `<span class="sanity-u-badge ${cls}">${esc(prettyLabel(r.changeType))}</span>` : ''}
            ${r.game ? `<span class="sanity-u-badge">${esc(prettyLabel(r.game))}</span>` : ''}
          </div>
          <div class="sanity-u-title">${esc(r.playerName)}</div>
          <div class="sanity-u-text"><strong>Team:</strong> ${esc(r.teamName)}</div>
          ${r.details ? `<div class="sanity-u-text">${esc(r.details)}</div>` : ''}
          <div class="sanity-u-foot"><span>${esc(formatDateIST(r.date))}</span></div>
        </div>
      </article>
    `;
  }

  function renderUpdates() {
    const newsEl = document.getElementById('sanity-sub-news');
    const upEl = document.getElementById('sanity-sub-upcoming');
    const rosEl = document.getElementById('sanity-sub-roster');

    if (newsEl) {
      newsEl.innerHTML = sanityData.news.length
        ? `<div class="sanity-updates-grid">${sanityData.news.map(newsCardHTML).join('')}</div>`
        : '<div class="sanity-empty">No esports news published yet.</div>';
    }
    if (upEl) {
      upEl.innerHTML = sanityData.upcomingMatches.length
        ? `<div class="sanity-updates-grid">${sanityData.upcomingMatches.map(upcomingCardHTML).join('')}</div>`
        : '<div class="sanity-empty">No upcoming matches published yet.</div>';
    }
    if (rosEl) {
      rosEl.innerHTML = sanityData.rosterChanges.length
        ? `<div class="sanity-updates-grid">${sanityData.rosterChanges.map(rosterCardHTML).join('')}</div>`
        : '<div class="sanity-empty">No roster changes published yet.</div>';
    }

    const homeSec = document.getElementById('sanityUpdatesHome');
    if (homeSec) {
      const showOnHome = !(sanityData.settings && sanityData.settings.showUpdatesOnHome === false);
      const previewCards = [
        ...sanityData.news.slice(0, 2).map(newsCardHTML),
        ...sanityData.upcomingMatches.slice(0, 2).map(upcomingCardHTML),
        ...sanityData.rosterChanges.slice(0, 2).map(rosterCardHTML)
      ];
      if (!showOnHome || !previewCards.length) {
        homeSec.style.display = 'none';
      } else {
        const heading = (sanityData.settings && sanityData.settings.updatesHomeTitle) || 'Latest Esports Updates';
        homeSec.style.display = 'block';
        homeSec.innerHTML = `
          <div class="sanity-head-row">
            <div class="section-heading" style="margin-bottom:0;"><i class="fa-solid fa-fire"></i> ${esc(heading)}</div>
            <button type="button" class="sanity-mini-btn" id="sanitySeeAllUpdates">View All →</button>
          </div>
          <div class="sanity-updates-grid">${previewCards.join('')}</div>
        `;
        const allBtn = document.getElementById('sanitySeeAllUpdates');
        if (allBtn) {
          allBtn.addEventListener('click', () => {
            const tab = document.getElementById('sanityUpdatesNavBtn');
            if (typeof window.switchPortalView === 'function') {
              window.switchPortalView('updates-view', tab || null);
            }
          });
        }
      }
    }

    updateCountdowns();
  }

  function updateCountdowns() {
    const now = Date.now();
    document.querySelectorAll('[data-sanity-countdown]').forEach((el) => {
      const iso = el.getAttribute('data-sanity-countdown');
      if (!iso) { el.textContent = 'TBA'; return; }
      const target = new Date(iso).getTime();
      if (isNaN(target)) { el.textContent = 'TBA'; return; }
      const diff = target - now;
      if (diff <= 0) { el.textContent = 'Started'; return; }
      const d = Math.floor(diff / 86400000);
      const h = Math.floor((diff % 86400000) / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const sec = Math.floor((diff % 60000) / 1000);
      el.textContent = d > 0 ? `In ${d}d ${h}h ${m}m` : `In ${h}h ${m}m ${sec}s`;
    });
  }

  function buildGroqQuery() {
    return `{
      "settings": *[_type == "siteSettings"] | order(_updatedAt desc)[0]{
        pageTitle, brandPart1, brandPart2, primaryColor, accentColor,
        "logoUrl": logoImage.asset->url, "bgUrl": bgImage.asset->url,
        showThemeToggle,
        showNavLive, labelNavLive, orderNavLive,
        showNavUpdates, labelNavUpdates, orderNavUpdates,
        showNavSquads, labelNavSquads, orderNavSquads,
        showNavChat, labelNavChat, orderNavChat,
        showNavStore, labelNavStore, orderNavStore,
        showNavInbox, labelNavInbox, orderNavInbox,
        showNavAuth, labelNavAuth, orderNavAuth,
        customNavLinks[]{ label, url, icon, isActive, order },
        showGameFilter, showAllGames, labelAllGames, showBgmi, labelBgmi, showFreeFire, labelFreeFire,
        customGameFilters[]{ label, filterKey, isActive },
        showMatchCardsTab, labelMatchCardsTab, showOverallTab, labelOverallTab,
        hideFirebaseMatches, hideFirebaseStore, hideFirebaseBulletin,
        showUpdatesOnHome, updatesHomeTitle,
        showSquadJoinByUid, showSquadCreate, showSquadVerified,
        showStickersBtn, showGamerIdCard,
        whatsappUrl, telegramUrl, youtubeUrl, instagramUrl, footerText
      },
      "bulletin": *[_type == "bulletin"] | order(updatedAt desc, _updatedAt desc)[0]{
        _id, text, isActive, link
      },
      "notifications": *[_type == "notification"] | order(sentAt desc, _createdAt desc)[0...20]{
        _id, title, message, type, redeemCode, actionUrl,
        "date": coalesce(sentAt, _createdAt)
      },
      "matchCards": *[_type == "matchCard" && !(_id in path("drafts.**"))] | order(matchDate desc, _updatedAt desc)[0...150]{
        _id, title, matchLabel, game, status, mapName, nextMatchMap, winner, matchDate, streamUrl,
        isLocked, format, championRushTarget, championTeam, qualifyTopN, pointsSystemNote,
        "updatedAt": _updatedAt,
        "imageUrl": banner.asset->url,
        teams[]{
          name,
          "refName": teamRef->name,
          "refTag": teamRef->tag,
          "logoUrl": teamRef->logo.asset->url,
          kills, placementPoints, totalPoints, status, isEliminated,
          players[]{ name, status, role, kills, note }
        }
      },
      "news": *[_type == "news"] | order(publishedAt desc, _createdAt desc)[0...20]{
        _id, title, category, summary,
        "date": coalesce(publishedAt, _createdAt),
        "imageUrl": coverImage.asset->url
      },
      "upcomingMatches": *[_type == "upcomingMatch"] | order(matchDate asc, _createdAt desc)[0...20]{
        _id, title, game, teams, venue, mapName, matchDate, streamUrl, status,
        "imageUrl": banner.asset->url
      },
      "rosterChanges": *[_type == "rosterChange"] | order(changeDate desc, _createdAt desc)[0...20]{
        _id, playerName, teamName, game, changeType, details,
        "date": coalesce(changeDate, _createdAt),
        "imageUrl": image.asset->url
      },
      "armoryItems": *[_type == "armoryItem"] | order(_createdAt desc)[0...30]{
        _id, name, price, rarity, description, actionUrl, isActive,
        "imageUrl": image.asset->url
      }
    }`.replace(/\s+/g, ' ').trim();
  }

  async function fetchQuery(useFreshApi) {
    const q = encodeURIComponent(buildGroqQuery());
    const bust = useFreshApi ? `&_t=${Date.now()}` : '';
    const primaryUrl = `${useFreshApi ? API_BASE_LIVE : API_BASE_CDN}?query=${q}${bust}`;

    try {
      const res = await fetch(primaryUrl, { cache: 'no-store' });
      if (!res.ok) throw new Error(`Sanity HTTP ${res.status}`);
      lastFetchMode = useFreshApi ? 'live' : 'cdn';
      return await res.json();
    } catch (err) {
      if (useFreshApi) {
        const resFallback = await fetch(`${API_BASE_CDN}?query=${q}`, { cache: 'no-store' });
        if (!resFallback.ok) throw err;
        lastFetchMode = 'cdn';
        return await resFallback.json();
      }
      throw err;
    }
  }

  function scheduleNextPoll() {
    if (pollTimer) clearTimeout(pollTimer);
    const delay = hasLiveSanityMatch() ? 20000 : 90000;
    pollTimer = setTimeout(() => {
      if (document.hidden) {
        scheduleNextPoll();
        return;
      }
      fetchAndApply(hasLiveSanityMatch(), false);
    }, delay);
  }

  async function fetchAndApply(useFreshApi, showFeedback) {
    if (isFetching) return;
    isFetching = true;
    updateSyncBar('loading');

    try {
      const json = await fetchQuery(Boolean(useFreshApi));
      const data = json && json.result ? json.result : {};
      sanityData = {
        settings: data.settings || null,
        bulletin: data.bulletin || null,
        notifications: Array.isArray(data.notifications) ? data.notifications : [],
        matchCards: Array.isArray(data.matchCards) ? data.matchCards : [],
        news: Array.isArray(data.news) ? data.news : [],
        upcomingMatches: Array.isArray(data.upcomingMatches) ? data.upcomingMatches : [],
        rosterChanges: Array.isArray(data.rosterChanges) ? data.rosterChanges : [],
        armoryItems: Array.isArray(data.armoryItems) ? data.armoryItems : []
      };
      lastFetchTs = Date.now();

      applyThemeAndBrand(sanityData.settings);
      applyNavbar(sanityData.settings);
      applyFiltersAndSections(sanityData.settings);
      applyBulletin();
      applyNotifications();
      applyArmory();
      renderUpdates();
      renderEnhancedMatches();
      renderEnhancedOverall();
      updateSyncBar('ok');
      if (showFeedback) notifyUser('Scores refreshed.', 'ok');
    } catch (err) {
      console.warn('Sanity sync skipped:', err);
      updateSyncBar('error');
      if (showFeedback) notifyUser('Refresh failed. Check connection.', 'err');
    } finally {
      isFetching = false;
      scheduleNextPoll();
    }
  }

  function init() {
    injectStyles();
    ensureShellElements();
    wrapRenderFunctions();
    fetchAndApply(true, false);

    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = setInterval(updateCountdowns, 1000);

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && Date.now() - lastFetchTs > 15000) {
        fetchAndApply(hasLiveSanityMatch(), false);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
