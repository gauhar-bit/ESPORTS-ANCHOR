(() => {
  'use strict';

  const PROJECT_ID = '8z58zr08';
  const DATASET = 'production';
  const API_VERSION = 'v2024-01-01';
  const BASE_URL = `https://${PROJECT_ID}.apicdn.sanity.io/${API_VERSION}/data/query/${DATASET}`;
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

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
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
        display: inline-block;
        padding: 6px 12px;
        border-radius: 8px;
        background: var(--primary);
        color: #000;
        font-size: 11px;
        font-weight: 800;
        text-decoration: none;
        border: none;
        cursor: pointer;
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
    // Bulletin bar above #broadcastTicker
    const oldTicker = document.getElementById('broadcastTicker');
    if (oldTicker && !document.getElementById('sanityBulletinBar')) {
      const bar = document.createElement('div');
      bar.id = 'sanityBulletinBar';
      bar.style.display = 'none';
      oldTicker.parentNode.insertBefore(bar, oldTicker);
    }

    // News & Updates nav button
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

    // Sanity unread dot inside Inbox tab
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

    // Home Updates feed at bottom of #live-view
    const liveView = document.getElementById('live-view');
    if (liveView && !document.getElementById('sanityUpdatesHome')) {
      const homeSec = document.createElement('section');
      homeSec.id = 'sanityUpdatesHome';
      homeSec.style.display = 'none';
      liveView.appendChild(homeSec);
    }

    // Dedicated #updates-view inside <main class="content">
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

    // Notifications block above #mailboxContainer
    const mailBox = document.getElementById('mailboxContainer');
    if (mailBox && !document.getElementById('sanityNotificationsSection')) {
      const nSec = document.createElement('div');
      nSec.id = 'sanityNotificationsSection';
      mailBox.parentNode.insertBefore(nSec, mailBox);
    }

    // Armory block above #storeItemsContainer
    const storeBox = document.getElementById('storeItemsContainer');
    if (storeBox && !document.getElementById('sanityStoreGrid')) {
      const sGrid = document.createElement('div');
      sGrid.id = 'sanityStoreGrid';
      sGrid.className = 'store-grid';
      sGrid.style.marginBottom = '15px';
      sGrid.style.display = 'none';
      storeBox.parentNode.insertBefore(sGrid, storeBox);
    }

    // Footer block inside <main class="content">
    if (main && !document.getElementById('sanityFooter')) {
      const foot = document.createElement('footer');
      foot.id = 'sanityFooter';
      foot.style.display = 'none';
      main.appendChild(foot);
    }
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

  function buildSanityTeamMatches() {
    const histAdd = {};
    const liveAdd = {};
    sanityData.matchCards.forEach((m) => {
      if (!Array.isArray(m.teams) || m.teams.length === 0) return;
      const teamsObj = {};
      m.teams.forEach((t, i) => {
        if (!t || !t.name) return;
        const kills = parseInt(t.kills, 10) || 0;
        const pp = parseInt(t.placementPoints, 10) || 0;
        const tp = (t.totalPoints !== null && t.totalPoints !== undefined && t.totalPoints !== '')
          ? (parseInt(t.totalPoints, 10) || 0)
          : (kills + pp);
        teamsObj['t' + i] = {
          name: String(t.name),
          kills,
          placementPoints: pp,
          totalPoints: tp,
          status: t.status === 'none' ? '' : (t.status || '')
        };
      });
      if (!Object.keys(teamsObj).length) return;
      const obj = {
        tournamentName: m.title || 'Tournament',
        matchLabel: m.matchLabel || 'Match',
        gameName: String(m.game || 'FREE FIRE').toUpperCase(),
        mapName: m.mapName || 'ALL',
        status: String(m.status || 'ended').toUpperCase(),
        timestamp: m.matchDate ? new Date(m.matchDate).getTime() : Date.now(),
        teams: teamsObj
      };
      if (m.status === 'live') liveAdd['sanity_' + m._id] = obj;
      else histAdd['sanity_' + m._id] = obj;
    });
    return { histAdd, liveAdd };
  }

  function prependSimpleSanityMatchCards() {
    const container = document.getElementById('tournamentsList');
    if (!container) return;
    const filter = (typeof activeGameFilter !== 'undefined' ? activeGameFilter : 'ALL').toUpperCase();
    const simple = sanityData.matchCards.filter((m) => {
      if (Array.isArray(m.teams) && m.teams.length > 0) return false;
      const g = String(m.game || 'FREE FIRE').toUpperCase();
      return filter === 'ALL' || g.includes(filter);
    });
    if (!simple.length) return;

    if (container.textContent.includes('No match data found')) container.innerHTML = '';

    const html = simple.map((m) => {
      const img = safeImg(m.imageUrl, 700);
      const link = safeUrl(m.streamUrl);
      const isLive = m.status === 'live';
      const border = isLive ? 'border-color:#ef4444; box-shadow:0 10px 30px rgba(239,68,68,0.18);' : '';
      const badge = isLive
        ? '<span class="sanity-u-badge red">● LIVE</span>'
        : (m.status === 'upcoming'
            ? `<span class="sanity-u-badge amber" data-sanity-countdown="${esc(m.matchDate || '')}">UPCOMING</span>`
            : '<span class="sanity-u-badge">ENDED</span>');
      return `
        <div class="match-card" style="${border}">
          ${img ? `<img class="sanity-u-img" style="border-radius:10px; margin-bottom:10px;" src="${esc(img)}" alt="${esc(m.title)}" loading="lazy">` : ''}
          <div style="display:flex; justify-content:space-between; gap:8px; align-items:flex-start;">
            <div>
              <div class="tour-name" style="font-size:15px; font-weight:800;">
                ${esc(m.title)} ${m.matchLabel ? `<span style="font-size:12px; color:var(--text-sub); font-weight:500;">[${esc(m.matchLabel)}]</span>` : ''}
              </div>
              <div style="font-size:12px; color:var(--text-sub); margin-top:6px; display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
                ${badge}
                <span>Map: <strong style="color:var(--text-main);">${esc(m.mapName || 'ALL')}</strong></span>
              </div>
              ${m.winner ? `<div style="font-size:12px; color:var(--accent); margin-top:6px; font-weight:800;">🏆 ${esc(m.winner)}</div>` : ''}
            </div>
            <div class="badge badge-cyan">${esc(prettyLabel(m.game || 'FREE FIRE'))}</div>
          </div>
          <div class="sanity-u-foot" style="margin-top:10px;">
            <span>${esc(formatDateIST(m.matchDate))}</span>
            ${link ? `<a class="sanity-mini-btn" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Watch Live</a>` : ''}
          </div>
        </div>
      `;
    }).join('');

    container.insertAdjacentHTML('afterbegin', html);
  }

  function wrapRenderFunctions() {
    if (window.__sanityWrapped) return;
    window.__sanityWrapped = true;

    const origMatches = typeof window.renderSwipeableMatches === 'function' ? window.renderSwipeableMatches : null;
    const origOverall = typeof window.renderInstantOverall === 'function' ? window.renderInstantOverall : null;

    if (origMatches) {
      window.renderSwipeableMatches = function () {
        const { histAdd, liveAdd } = buildSanityTeamMatches();
        const hideFb = Boolean(sanityData.settings && sanityData.settings.hideFirebaseMatches);
        const hasGlobals = typeof globalHistoryData !== 'undefined' && typeof globalLiveMatchData !== 'undefined';
        if (hasGlobals) {
          const savedHist = globalHistoryData;
          const savedLive = globalLiveMatchData;
          try {
            globalHistoryData = hideFb ? { ...histAdd } : { ...(savedHist || {}), ...histAdd };
            globalLiveMatchData = hideFb ? { ...liveAdd } : { ...(savedLive || {}), ...liveAdd };
            origMatches();
          } finally {
            globalHistoryData = savedHist;
            globalLiveMatchData = savedLive;
          }
        } else {
          origMatches();
        }
        prependSimpleSanityMatchCards();
        updateCountdowns();
      };
    }

    if (origOverall) {
      window.renderInstantOverall = function () {
        const { histAdd, liveAdd } = buildSanityTeamMatches();
        const hideFb = Boolean(sanityData.settings && sanityData.settings.hideFirebaseMatches);
        const hasGlobals = typeof globalHistoryData !== 'undefined' && typeof globalLiveMatchData !== 'undefined';
        if (hasGlobals) {
          const savedHist = globalHistoryData;
          const savedLive = globalLiveMatchData;
          try {
            globalHistoryData = hideFb ? { ...histAdd } : { ...(savedHist || {}), ...histAdd };
            globalLiveMatchData = hideFb ? { ...liveAdd } : { ...(savedLive || {}), ...liveAdd };
            origOverall();
          } finally {
            globalHistoryData = savedHist;
            globalLiveMatchData = savedLive;
          }
        } else {
          origOverall();
        }
      };
    }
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
      {view: 'live-view', show: s?.showNavLive, label: s?.labelNavLive, order: s?.orderNavLive ?? 1, icon: 'fa-solid fa-satellite-dish', def: 'Live Hub'},
      {view: 'updates-view', show: s?.showNavUpdates, label: s?.labelNavUpdates, order: s?.orderNavUpdates ?? 2, icon: 'fa-solid fa-newspaper', def: 'Updates'},
      {view: 'squad-view', show: s?.showNavSquads, label: s?.labelNavSquads, order: s?.orderNavSquads ?? 3, icon: 'fa-solid fa-users-viewfinder', def: 'Squads'},
      {view: 'chat-view', show: s?.showNavChat, label: s?.labelNavChat, order: s?.orderNavChat ?? 4, icon: 'fa-solid fa-comments', def: 'Drop Chat'},
      {view: 'store-view', show: s?.showNavStore, label: s?.labelNavStore, order: s?.orderNavStore ?? 5, icon: 'fa-solid fa-store', def: 'Armory'},
      {view: 'inbox-view', show: s?.showNavInbox, label: s?.labelNavInbox, order: s?.orderNavInbox ?? 6, icon: 'fa-solid fa-envelope', def: 'Inbox'},
      {view: 'auth-view', show: s?.showNavAuth, label: s?.labelNavAuth, order: s?.orderNavAuth ?? 7, icon: 'fa-solid fa-user-lock', def: 'Login', skipLoggedIn: true}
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

    // View switcher tabs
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

    // Squads, Chat, Profile sub-blocks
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

    // Hide old Firebase store if requested
    const fbStore = document.getElementById('storeItemsContainer');
    if (fbStore) fbStore.classList.toggle('sanity-hide', s.hideFirebaseStore === true);

    // Footer & social pills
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
          ${img ? `<img src="${esc(img)}" alt="${esc(item.name)}" style="width:80px; height:80px; object-fit:contain; margin-bottom:10px; border-radius:8px;" loading="lazy">` : ''}
          <div style="font-size:13px; font-weight:700; color:var(--text-main);">${esc(item.name)}</div>
          ${item.description ? `<div style="font-size:11px; color:var(--text-sub); margin-top:4px;">${esc(item.description)}</div>` : ''}
          ${price > 0
            ? `<div style="color:var(--accent); font-weight:bold; font-size:13px; margin-top:5px;">🪙 ${esc(price)} Rs</div>`
            : `<div style="color:#10b981; font-weight:bold; font-size:13px; margin-top:5px;">FREE</div>`}
          ${link
            ? `<a class="primary-btn mt-10" style="display:block; width:100%; font-size:11px; padding:10px; text-decoration:none;" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Get Item</a>`
            : `<button class="primary-btn mt-10" style="width:100%; font-size:11px; padding:10px;" type="button" onclick="alert(${JSON.stringify(String(item.name || 'Item') + ' — Admin se Inbox me claim karein.')})">View</button>`}
        </div>
      `;
    }).join('');
  }

  function newsCardHTML(n) {
    const img = safeImg(n.imageUrl, 800);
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
    const img = safeImg(m.imageUrl, 800);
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
    const img = safeImg(r.imageUrl, 800);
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
      "matchCards": *[_type == "matchCard"] | order(matchDate desc, _createdAt desc)[0...30]{
        _id, title, matchLabel, game, status, mapName, winner, matchDate, streamUrl,
        "imageUrl": banner.asset->url,
        teams[]{ name, kills, placementPoints, totalPoints, status }
      },
      "news": *[_type == "news"] | order(publishedAt desc, _createdAt desc)[0...20]{
        _id, title, category, summary,
        "date": coalesce(publishedAt, _createdAt),
        "imageUrl": coverImage.asset->url
      },
      "upcomingMatches": *[_type == "upcomingMatch"] | order(matchDate asc, _createdAt desc)[0...20]{
        _id, title, game, teams, venue, matchDate, streamUrl, status,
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

  async function fetchAndApply() {
    try {
      const q = encodeURIComponent(buildGroqQuery());
      const res = await fetch(`${BASE_URL}?query=${q}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`Sanity HTTP ${res.status}`);
      const json = await res.json();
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

      applyThemeAndBrand(sanityData.settings);
      applyNavbar(sanityData.settings);
      applyFiltersAndSections(sanityData.settings);
      applyBulletin();
      applyNotifications();
      applyArmory();
      renderUpdates();
      if (typeof window.renderDataViews === 'function') window.renderDataViews();
    } catch (err) {
      console.warn('Sanity sync skipped:', err);
    }
  }

  function init() {
    injectStyles();
    ensureShellElements();
    wrapRenderFunctions();
    fetchAndApply();
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = setInterval(updateCountdowns, 1000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
