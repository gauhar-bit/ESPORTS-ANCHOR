// ==========================================
// 1. FIREBASE INITIALIZATION
// ==========================================
const firebaseConfig = {
    apiKey: "AIzaSyAZ2-N8LftZ9D7FmmQMUq0drOt3YOEQtZg",
    authDomain: "esports-anchor.firebaseapp.com",
    databaseURL: "https://esports-anchor-default-rtdb.firebaseio.com",
    projectId: "esports-anchor",
    storageBucket: "esports-anchor.firebasestorage.app",
    messagingSenderId: "369229923615",
    appId: "1:369229923615:web:359e43a502004bd7379c2a",
    measurementId: "G-931B6VB200"
};

if (!firebase.apps.length) { firebase.initializeApp(firebaseConfig); }
const database = firebase.database();
const auth = firebase.auth();

// ==========================================
// 2. GLOBAL STATE & SAFE HELPERS
// ==========================================
let currentUser = null;
let userFavTeam = "";
let activeTab = 'matches';
let activeGameFilter = 'ALL';
let globalHistoryData = {};
let globalLiveMatchData = {};

function escHtml(val) {
    return String(val == null ? '' : val)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
window.escHtml = escHtml;

function decodeBasic(val) {
    return String(val == null ? '' : val)
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");
}

function safeText(val) {
    return escHtml(decodeBasic(val));
}

function cleanHttpUrl(url) {
    const s = String(url == null ? '' : url).trim();
    return /^https?:\/\//i.test(s) ? s : '';
}

function matchesGameFilter(gameName, filter) {
    if (!filter || filter === 'ALL') return true;
    const g = String(gameName || '').toUpperCase();
    const f = String(filter).toUpperCase();
    if (f.includes('BGMI') || f.includes('PUBG')) {
        return g.includes('BGMI') || g.includes('PUBG');
    }
    return g.includes(f);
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
    const totalDiff = getTeamTotal(b) - getTeamTotal(a);
    if (totalDiff !== 0) return totalDiff;

    const aWin = typeof a.wins === 'number' ? a.wins : (a.status === 'Booyah_WWCD' ? 1 : 0);
    const bWin = typeof b.wins === 'number' ? b.wins : (b.status === 'Booyah_WWCD' ? 1 : 0);
    if (bWin !== aWin) return bWin - aWin;

    const placeDiff = (parseInt(b.placementPoints, 10) || 0) - (parseInt(a.placementPoints, 10) || 0);
    if (placeDiff !== 0) return placeDiff;

    const killDiff = (parseInt(b.kills, 10) || 0) - (parseInt(a.kills, 10) || 0);
    if (killDiff !== 0) return killDiff;

    return decodeBasic(a.name || '').localeCompare(decodeBasic(b.name || ''));
}

function getUserShortLabel(user) {
    if (!user) return 'Guest';
    if (user.displayName && user.displayName.trim()) return user.displayName.trim();
    if (user.email) return user.email.split('@')[0];
    return user.uid ? user.uid.slice(0, 8) : 'Player';
}

// ==========================================
// 3. THEME LOGIC (DAY/NIGHT)
// ==========================================
if (localStorage.getItem('savedTheme') === 'light') {
    document.documentElement.setAttribute('data-theme', 'light');
    const icon = document.getElementById('themeIcon');
    if (icon) icon.className = "fa-solid fa-sun";
}

function toggleAppTheme() {
    const current = document.documentElement.getAttribute('data-theme');
    const newTheme = current === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', newTheme);
    const icon = document.getElementById('themeIcon');
    if (icon) icon.className = newTheme === 'light' ? "fa-solid fa-sun" : "fa-solid fa-moon";
    localStorage.setItem('savedTheme', newTheme);
}

// ==========================================
// 4. UI NAVIGATION & TOGGLES
// ==========================================
function switchPortalView(targetId, btnElement) {
    const target = document.getElementById(targetId);
    if (!target) return;
    document.querySelectorAll('.page-view').forEach(v => v.classList.remove('active'));
    target.classList.add('active');

    if (btnElement) {
        document.querySelectorAll('.nav-tab').forEach(btn => btn.classList.remove('active'));
        btnElement.classList.add('active');
    }

    if (targetId === 'inbox-view' && currentUser) markMailsAsRead();
}

function toggleMatchDetails(detailsId, iconId, headerEl) {
    const detailsDiv = document.getElementById(detailsId);
    const icon = document.getElementById(iconId);
    if (!detailsDiv || !icon) return;

    if (detailsDiv.style.display === 'none' || !detailsDiv.style.display) {
        detailsDiv.style.display = 'block';
        icon.classList.add('open');
        if (headerEl) headerEl.classList.add('expanded');
    } else {
        detailsDiv.style.display = 'none';
        icon.classList.remove('open');
        if (headerEl) headerEl.classList.remove('expanded');
    }
}

function setGameFilter(game, btnEl) {
    activeGameFilter = game;
    document.querySelectorAll('.game-btn').forEach(b => b.classList.remove('active'));
    if (btnEl) btnEl.classList.add('active');
    renderDataViews();
}

function toggleLeaderboardTab(targetMode) {
    activeTab = targetMode;
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    const btnActive = document.getElementById('btnActiveTab');
    const btnOverall = document.getElementById('btnOverallTab');
    const matchView = document.getElementById('matchesContainerView');
    const overallView = document.getElementById('overallContainerView');

    if (targetMode === 'matches') {
        if (btnActive) btnActive.classList.add('active');
        if (matchView) matchView.style.display = 'block';
        if (overallView) overallView.style.display = 'none';
    } else {
        if (btnOverall) btnOverall.classList.add('active');
        if (matchView) matchView.style.display = 'none';
        if (overallView) overallView.style.display = 'block';
    }
    renderDataViews();
}

// ==========================================
// 5. AUTHENTICATION & USER PROFILE
// ==========================================
auth.onAuthStateChanged(user => {
    const profileArea = document.getElementById('userProfileArea');
    const formBlock = document.getElementById('authFormBlock');
    const welcomeBlock = document.getElementById('authWelcomeBlock');
    const menuLink = document.getElementById('authMenuLink');
    const squadOut = document.getElementById('squadLoggedOutMsg');
    const squadIn = document.getElementById('squadLoggedInBlock');
    const uidEl = document.getElementById('displayPlayerUid');
    const mailBox = document.getElementById('mailboxContainer');
    const mailDot = document.getElementById('navMailCount');

    if (user) {
        currentUser = user;
        let shortName = getUserShortLabel(user);
        if (shortName.length > 10) shortName = shortName.substring(0, 10) + "...";
        if (profileArea) profileArea.innerText = "👤 " + shortName.toUpperCase();

        if (formBlock) formBlock.style.display = 'none';
        if (welcomeBlock) welcomeBlock.style.display = 'flex';
        if (menuLink) menuLink.innerHTML = '<i class="fa-solid fa-user-gear"></i> Profile';
        if (squadOut) squadOut.style.display = 'none';
        if (squadIn) squadIn.style.display = 'block';
        if (uidEl) uidEl.innerText = user.uid;

        database.ref(`users/${user.uid}/favTeam`).once('value', s => {
            if (s.exists()) {
                userFavTeam = String(s.val() || '');
                const favInput = document.getElementById('userFavTeamInput');
                if (favInput) favInput.value = userFavTeam;
                renderDataViews();
            }
        });
        syncSquadLeaderOperationsPanel();

        database.ref(`mailboxes/${user.uid}`).on('value', snap => {
            if (!mailBox) return;
            let unreadCount = 0;
            let html = '';
            if (snap.exists()) {
                snap.forEach(child => {
                    const m = child.val() || {};
                    if (!m.read) unreadCount++;
                    const codeHTML = m.redeemCode
                        ? `<div class="mail-code">🎟️ ${safeText(m.redeemCode)}</div>`
                        : '';
                    html += `
                        <div class="mail-item">
                            <div style="font-size:12px; font-weight:600; color:var(--text-sub); margin-bottom:10px;">
                                <i class="fa-solid fa-user-shield"></i> ${safeText(m.sender || 'Admin')}
                            </div>
                            <div style="font-size:14px; line-height:1.6;">${safeText(m.message || '')}</div>
                            ${codeHTML}
                        </div>
                    `;
                });
            } else {
                html = '<div class="custom-card center-text">No messages in inbox.</div>';
            }
            mailBox.innerHTML = html;

            if (mailDot) {
                if (unreadCount > 0) {
                    mailDot.innerText = unreadCount;
                    mailDot.style.display = 'inline-block';
                } else {
                    mailDot.style.display = 'none';
                }
            }
        });
    } else {
        currentUser = null;
        userFavTeam = "";
        if (profileArea) profileArea.innerText = "";
        if (formBlock) formBlock.style.display = 'flex';
        if (welcomeBlock) welcomeBlock.style.display = 'none';
        if (menuLink) menuLink.innerHTML = '<i class="fa-solid fa-user-lock"></i> Login';
        if (squadOut) squadOut.style.display = 'block';
        if (squadIn) squadIn.style.display = 'none';
        if (uidEl) uidEl.innerText = "Login required";
        if (mailBox) mailBox.innerHTML = '<div class="custom-card center-text">Sign in to view your private rewards inbox.</div>';
        if (mailDot) mailDot.style.display = 'none';
    }
});

function processAuthAction(mode) {
    const email = (document.getElementById('authEmail')?.value || '').trim();
    const pass = (document.getElementById('authPass')?.value || '').trim();
    if (!email || !pass) return alert('Please enter both email and password.');
    if (mode === 'login') {
        auth.signInWithEmailAndPassword(email, pass).catch(e => alert(e.message));
    } else {
        auth.createUserWithEmailAndPassword(email, pass).catch(e => alert(e.message));
    }
}

function terminateUserSession() {
    auth.signOut().then(() => window.location.reload());
}

function commitFavPreference() {
    if (!currentUser) return alert('Please sign in first.');
    const teamVal = (document.getElementById('userFavTeamInput')?.value || '').trim();
    database.ref(`users/${currentUser.uid}/favTeam`).set(teamVal).then(() => {
        userFavTeam = teamVal;
        alert('Favorite team saved.');
        renderDataViews();
    });
}

function markMailsAsRead() {
    if (!currentUser) return;
    database.ref(`mailboxes/${currentUser.uid}`).once('value', snap => {
        if (snap.exists()) {
            snap.forEach(child => child.ref.update({ read: true }));
        }
    });
}

// ==========================================
// 6. REALTIME DATA FETCHERS
// ==========================================
function attachDataListeners() {
    database.ref('tournament_1/history').on('value', snap => {
        globalHistoryData = snap.exists() ? snap.val() : {};
        renderDataViews();
    });
    database.ref('tournament_1/liveMatchData').on('value', snap => {
        globalLiveMatchData = snap.exists() ? snap.val() : {};
        renderDataViews();
    });

    database.ref('app_settings').on('value', s => {
        if (!s.exists()) return;
        const vals = s.val() || {};
        const waLink = document.getElementById('navWhatsApp');
        const tgLink = document.getElementById('navTelegram');
        if (waLink) waLink.href = cleanHttpUrl(vals.whatsappUrl) || "#";
        if (tgLink) tgLink.href = cleanHttpUrl(vals.telegramUrl) || "#";
    });

    database.ref('announcements/tournament_1').on('value', s => {
        const el = document.getElementById('broadcastTicker');
        if (!el) return;
        if (s.exists() && s.val() && s.val().text) {
            el.innerText = "📣 BULLETIN: " + s.val().text;
            el.style.display = 'block';
        } else {
            el.style.display = 'none';
        }
    });
}

// ==========================================
// 7. RENDER ENGINE (MATCHES & OVERALL)
// ==========================================
function renderDataViews() {
    renderSwipeableMatches();
    renderInstantOverall();
}

function renderSwipeableMatches() {
    const container = document.getElementById('tournamentsList');
    if (!container) return;

    const allMatchesToRender = [];

    Object.keys(globalHistoryData || {}).forEach(key => {
        const match = globalHistoryData[key];
        if (match && matchesGameFilter(match.gameName, activeGameFilter)) {
            allMatchesToRender.push({ ...match, isLive: false, sortKey: Number(match.timestamp) || 0 });
        }
    });

    Object.keys(globalLiveMatchData || {}).forEach(key => {
        const match = globalLiveMatchData[key];
        if (match && matchesGameFilter(match.gameName, activeGameFilter)) {
            allMatchesToRender.push({ ...match, isLive: true, sortKey: Number(match.timestamp) || Date.now() });
        }
    });

    allMatchesToRender.sort((a, b) => {
        if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
        return b.sortKey - a.sortKey;
    });

    if (allMatchesToRender.length === 0) {
        container.innerHTML = '<div class="custom-card center-text" style="width:100%;">No matches found for this filter.</div>';
        return;
    }

    const favLower = userFavTeam.trim().toLowerCase();
    let cardsHTML = '';

    allMatchesToRender.forEach((match, idx) => {
        const rawTeams = Object.values(match.teams || {}).filter(t => t && t.name);
        const sorted = rawTeams.sort(compareTeams);
        let matchBlocksHTML = '';

        const gameStr = String(match.gameName || '').toUpperCase();
        const isPUBG = gameStr.includes("BGMI") || gameStr.includes("PUBG");
        const labelWWCD = isPUBG ? "WWCD" : "Place";

        sorted.forEach((t, tIdx) => {
            const tNameDecoded = decodeBasic(t.name).trim();
            const isFav = !!(favLower && tNameDecoded.toLowerCase() === favLower);
            const rankMedal = tIdx === 0 ? '🥇' : tIdx === 1 ? '🥈' : tIdx === 2 ? '🥉' : tIdx + 1;
            let matchRowHighlight = isFav ? 'background:rgba(0,212,255,0.09);' : '';
            const favBadgeHTML = isFav ? '<span class="fav-badge">FAV</span>' : '';

            let customStatusBadge = '';
            if (t.status === 'Booyah_WWCD') {
                const winLabel = isPUBG ? '🍗 WWCD' : '🏆 BOOYAH';
                customStatusBadge = `<span style="background:linear-gradient(135deg, #ffaa00, #ff5500); color:#000; padding:3px 7px; border-radius:6px; font-size:9.5px; font-weight:900; margin-left:6px; white-space:nowrap;">${winLabel}</span>`;
                matchRowHighlight = 'background:rgba(255, 170, 0, 0.1); border-left: 3px solid #ffaa00;';
            } else if (t.status === 'Qualified') {
                customStatusBadge = `<span style="background:rgba(16, 185, 129, 0.15); color:#10b981; border:1px solid rgba(16,185,129,0.3); padding:3px 7px; border-radius:6px; font-size:9.5px; font-weight:700; margin-left:6px; white-space:nowrap;">✓ Qualified</span>`;
            } else if (t.status === 'Disqualified') {
                customStatusBadge = `<span style="background:rgba(239, 68, 68, 0.15); color:#ef4444; border:1px solid rgba(239,68,68,0.3); padding:3px 7px; border-radius:6px; font-size:9.5px; font-weight:700; margin-left:6px; white-space:nowrap;">✗ DQ</span>`;
                matchRowHighlight = 'opacity:0.6; background:rgba(239, 68, 68, 0.05);';
            }

            let rosterUnitsHTML = '';
            if (t.players) {
                Object.values(t.players).forEach(p => {
                    if (!p || !p.name) return;
                    const pStatus = String(p.status || 'Alive');
                    const cleanStatusClass = pStatus.toLowerCase() === 'alive' ? 'alive' : 'elim';
                    rosterUnitsHTML += `<div class="p-unit ${cleanStatusClass}">${safeText(p.name)} [${safeText(pStatus.toUpperCase())}]</div>`;
                });
            }

            const rowBorder = rosterUnitsHTML ? '' : 'border-bottom:1px solid rgba(255,255,255,0.06);';
            matchBlocksHTML += `
                <tr style="${matchRowHighlight} ${rowBorder}">
                    <td style="text-align:center; font-weight:800; font-size:14px;">${rankMedal}</td>
                    <td style="font-weight:700; font-size:12.5px;">${safeText(t.name)} ${favBadgeHTML} ${customStatusBadge}</td>
                    <td style="text-align:center; font-weight:600;">${parseInt(t.kills, 10) || 0}</td>
                    <td style="text-align:center;">${parseInt(t.placementPoints, 10) || 0}</td>
                    <td style="text-align:center; color:var(--primary); font-weight:800; font-size:14px;">${getTeamTotal(t)}</td>
                </tr>
            `;

            if (rosterUnitsHTML) {
                matchBlocksHTML += `
                    <tr style="${matchRowHighlight}">
                        <td colspan="5" style="padding:4px 10px 8px; border-bottom:1px solid rgba(255,255,255,0.06);">
                            <div class="roster-dropdown-details">
                                <div class="roster-grid-row">${rosterUnitsHTML}</div>
                            </div>
                        </td>
                    </tr>
                `;
            }
        });

        const isUpcoming = !match.isLive && String(match.status || '').toUpperCase() === 'UPCOMING';
        const statusBadge = match.isLive
            ? `<i class="fa-solid fa-circle live-dot"></i> LIVE`
            : isUpcoming
                ? `<i class="fa-solid fa-clock" style="color:var(--accent);"></i> <span style="color:var(--accent);">UPCOMING</span>`
                : `<i class="fa-solid fa-clock-rotate-left"></i> ENDED`;

        const borderStyle = match.isLive
            ? 'border-color: rgba(239,68,68,0.55); box-shadow: 0 8px 24px rgba(239,68,68,0.14);'
            : isUpcoming
                ? 'border-color: rgba(255,170,0,0.35);'
                : '';

        const winnerPreview = (!match.isLive && !isUpcoming && sorted.length > 0)
            ? `<div style="font-size:12px; color:var(--accent); margin-top:8px; font-weight:700;">🏆 ${safeText(sorted[0].name)} WON</div>`
            : '';

        const predictUI = isUpcoming
            ? `<button class="primary-btn mt-15" style="width:100%; background:linear-gradient(135deg, #10b981, #059669); color:#fff;" data-match="${safeText(match.matchLabel || 'Match')}" onclick="submitPrediction(this.dataset.match)"><i class="fa-solid fa-wand-magic-sparkles"></i> Predict Winner</button>`
            : '';

        cardsHTML += `
            <div class="match-card" style="${borderStyle}">
                <div class="card-header clickable" onclick="toggleMatchDetails('details-${idx}', 'icon-${idx}', this)">
                    <div>
                        <div class="tour-name">
                            ${safeText(match.tournamentName || 'Tournament')}
                            <span style="font-size:12px; color:var(--text-sub); font-weight:500;">[${safeText(match.matchLabel || 'Match')}]</span>
                        </div>
                        <div style="font-size:11.5px; color:var(--text-sub); margin-top:8px; font-weight:600; display:flex; flex-wrap:wrap; gap:10px; align-items:center;">
                            <span>${statusBadge}</span>
                            <span>Map: <span style="color:var(--text-main);">${safeText(match.mapName || 'TBD')}</span></span>
                        </div>
                        ${winnerPreview}
                    </div>
                    <div style="display:flex; flex-direction:column; align-items:flex-end; gap:10px;">
                        <div class="game-badge">${safeText(match.gameName || 'ESPORTS')}</div>
                        <div class="expand-icon" id="icon-${idx}"><i class="fa-solid fa-chevron-down"></i></div>
                    </div>
                </div>

                <div id="details-${idx}" style="display:none; margin-top:14px;">
                    <div class="table-responsive">
                        <table class="score-table">
                            <thead>
                                <tr>
                                    <th style="width:10%; text-align:center;">#</th>
                                    <th>Team</th>
                                    <th style="text-align:center;">Kills</th>
                                    <th style="text-align:center;">${labelWWCD}</th>
                                    <th style="text-align:center;">Pts</th>
                                </tr>
                            </thead>
                            <tbody>${matchBlocksHTML || '<tr><td colspan="5" style="text-align:center; padding:14px; color:var(--text-sub);">No teams added yet.</td></tr>'}</tbody>
                        </table>
                    </div>
                    ${predictUI}
                </div>
            </div>
        `;
    });

    container.innerHTML = cardsHTML;
}

function submitPrediction(matchLabel) {
    if (!currentUser) return alert('Please sign in first to submit a prediction.');
    const raw = prompt("Which team do you predict will win this match?");
    const teamName = (raw || '').trim();
    if (!teamName) return;
    const safeKey = String(matchLabel || 'Match').replace(/[.#$/\[\]]/g, '_');
    database.ref(`predictions/${safeKey}/${currentUser.uid}`).set({
        teamPredicted: teamName,
        userEmail: currentUser.email || getUserShortLabel(currentUser),
        timestamp: Date.now()
    }).then(() => alert("Prediction saved! Check your inbox after the match for updates."));
}

function renderInstantOverall() {
    const container = document.getElementById('overallStandingsBlock');
    if (!container) return;

    const aggregatedTeams = {};
    const tourneyNames = new Set();

    function processMatch(match) {
        if (!match || !matchesGameFilter(match.gameName, activeGameFilter)) return;
        const teamList = Object.values(match.teams || {}).filter(t => t && t.name);
        if (teamList.length === 0) return;

        const isUpcoming = String(match.status || '').toUpperCase() === 'UPCOMING';
        const hasPoints = teamList.some(t => getTeamTotal(t) > 0);
        if (isUpcoming && !hasPoints) return;

        if (match.tournamentName) {
            tourneyNames.add(decodeBasic(match.tournamentName).trim());
        }

        const seenInMatch = new Set();
        teamList.forEach(t => {
            const decodedName = decodeBasic(t.name).trim();
            const key = decodedName.toUpperCase();
            if (!aggregatedTeams[key]) {
                aggregatedTeams[key] = {
                    name: decodedName,
                    mp: 0,
                    wins: 0,
                    kills: 0,
                    placementPoints: 0,
                    totalPoints: 0
                };
            }
            if (!seenInMatch.has(key)) {
                aggregatedTeams[key].mp += 1;
                seenInMatch.add(key);
            }
            if (t.status === 'Booyah_WWCD') aggregatedTeams[key].wins += 1;
            aggregatedTeams[key].kills += (parseInt(t.kills, 10) || 0);
            aggregatedTeams[key].placementPoints += (parseInt(t.placementPoints, 10) || 0);
            aggregatedTeams[key].totalPoints += getTeamTotal(t);
        });
    }

    Object.values(globalHistoryData || {}).forEach(processMatch);
    Object.values(globalLiveMatchData || {}).forEach(processMatch);

    const sorted = Object.values(aggregatedTeams).sort(compareTeams);
    if (sorted.length === 0) {
        container.innerHTML = '<div class="custom-card center-text">No overall standings available yet.</div>';
        return;
    }

    const tourneyName = tourneyNames.size === 1
        ? Array.from(tourneyNames)[0]
        : tourneyNames.size > 1
            ? `Combined Standings (${tourneyNames.size} Tournaments)`
            : "Anchor Series";

    const winLabel = activeGameFilter === 'ALL'
        ? 'Wins'
        : (matchesGameFilter('BGMI', activeGameFilter) ? 'WWCD' : 'Booyah');

    const favLower = userFavTeam.trim().toLowerCase();
    let rowHTML = '';
    sorted.forEach((t, i) => {
        const isFav = !!(favLower && t.name.toLowerCase() === favLower);
        const rank = i === 0 ? '🏆' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1;
        const highlightStyle = isFav ? 'background:rgba(0,212,255,0.09);' : '';
        const favBadgeHTML = isFav ? '<span class="fav-badge">FAV</span>' : '';
        rowHTML += `
            <tr style="${highlightStyle} border-bottom:1px solid rgba(255,255,255,0.05);">
                <td style="text-align:center; font-weight:800; font-size:14px;">${rank}</td>
                <td style="font-weight:700; font-size:13px;">${escHtml(t.name)} ${favBadgeHTML}</td>
                <td style="text-align:center; color:var(--text-sub); font-weight:600;">${t.mp}</td>
                <td style="text-align:center; color:var(--accent); font-weight:700;">${t.wins}</td>
                <td style="text-align:center; font-weight:600;">${t.kills}</td>
                <td style="text-align:center;">${t.placementPoints}</td>
                <td style="text-align:center; color:var(--accent); font-weight:800; font-size:15px;">${t.totalPoints}</td>
            </tr>
        `;
    });

    container.innerHTML = `
        <div class="custom-card" style="border-color: rgba(255,170,0,0.45); box-shadow: 0 8px 26px rgba(255,170,0,0.12);">
            <div class="card-header" style="margin-bottom:12px;">
                <div class="tour-name">
                    ${escHtml(tourneyName)}
                    <br><span style="font-size:11px; color:var(--accent); margin-top:4px; display:inline-block; letter-spacing:0.4px;">OVERALL STANDINGS</span>
                </div>
                <div class="game-badge" style="background:rgba(255,170,0,0.16); color:var(--accent); border-color:rgba(255,170,0,0.4);">${escHtml(activeGameFilter)}</div>
            </div>
            <div class="table-responsive">
                <table class="score-table" style="min-width:390px;">
                    <thead>
                        <tr>
                            <th style="width:9%; text-align:center;">#</th>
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
            <div style="font-size:10.5px; color:var(--text-sub); margin-top:10px; line-height:1.4;">
                Tie-breaker: Total Pts → ${winLabel} → Place Pts → Kills
            </div>
        </div>
    `;
}

// ==========================================
// 8. SQUAD & CLAN OPERATIONS
// ==========================================
function publishNewSquadLineup() {
    if (!currentUser) return alert("Please sign in first to create a squad.");
    const name = (document.getElementById('sqName')?.value || '').trim();
    const p2 = (document.getElementById('sqP2')?.value || '').trim() || 'N/A';
    const p3 = (document.getElementById('sqP3')?.value || '').trim() || 'N/A';
    const p4 = (document.getElementById('sqP4')?.value || '').trim() || 'N/A';

    if (!name) return alert('Please enter a squad name.');
    const generatedUid = "SQ-" + Math.floor(1000 + Math.random() * 9000);

    const payload = {
        uid: generatedUid,
        name: name,
        leaderUid: currentUser.uid,
        leaderEmail: currentUser.email || getUserShortLabel(currentUser),
        p2, p3, p4
    };

    database.ref(`squads/${currentUser.uid}`).set(payload).then(() => {
        database.ref(`users/${currentUser.uid}/ownedSquadId`).set(generatedUid);
        alert(`Squad created! Your Squad UID is ${generatedUid}.`);
    });
}

function syncSquadLeaderOperationsPanel() {
    if (!currentUser) return;
    database.ref(`squads/${currentUser.uid}`).on('value', s => {
        const createConsole = document.getElementById('createSquadConsole');
        const leaderConsole = document.getElementById('leaderSquadConsole');
        if (s.exists()) {
            if (createConsole) createConsole.style.display = 'none';
            if (leaderConsole) leaderConsole.style.display = 'block';
            const squad = s.val() || {};
            const iglName = squad.leaderEmail ? String(squad.leaderEmail).split('@')[0] : 'IGL';

            const titleEl = document.getElementById('myClanTitle');
            const uidEl = document.getElementById('myClanUid');
            const lineupEl = document.getElementById('myClanLineupText');
            if (titleEl) titleEl.innerText = squad.name || 'Squad';
            if (uidEl) uidEl.innerText = squad.uid || '';
            if (lineupEl) {
                lineupEl.innerHTML = `<strong>Active Roster:</strong> ${escHtml(iglName)} (IGL), ${escHtml(squad.p2 || 'N/A')}, ${escHtml(squad.p3 || 'N/A')}, ${escHtml(squad.p4 || 'N/A')}`;
            }

            const listBlock = document.getElementById('incomingReqList');
            if (!listBlock) return;

            if (squad.joinRequests) {
                let reqHTML = '';
                Object.keys(squad.joinRequests).forEach(key => {
                    const r = squad.joinRequests[key] || {};
                    reqHTML += `
                        <div class="req-item" style="display:flex; justify-content:space-between; align-items:center; background:rgba(0,0,0,0.2); padding:10px; margin-top:10px; border-radius:8px; gap:10px;">
                            <span><strong>${escHtml(r.playerName || 'Player')}</strong><br><span style="font-size:11px; color:var(--text-sub);">${escHtml(r.playerEmail || '')}</span></span>
                            <div style="display:flex; gap:8px; flex-shrink:0;">
                                <button class="primary-btn" style="padding:6px 12px; background:linear-gradient(135deg, #10b981, #059669); color:white; border-radius:8px; box-shadow:none;" data-req-key="${escHtml(key)}" data-player-uid="${escHtml(r.playerUid || '')}" onclick="respondToJoinRequest(this.dataset.reqKey, 'accept', this.dataset.playerUid)"><i class="fa-solid fa-check"></i></button>
                                <button class="danger-btn" style="padding:6px 12px; border-radius:8px; box-shadow:none;" data-req-key="${escHtml(key)}" data-player-uid="${escHtml(r.playerUid || '')}" onclick="respondToJoinRequest(this.dataset.reqKey, 'reject', this.dataset.playerUid)"><i class="fa-solid fa-xmark"></i></button>
                            </div>
                        </div>
                    `;
                });
                listBlock.innerHTML = reqHTML;
            } else {
                listBlock.innerHTML = '<p style="font-size:12px; color:var(--text-sub); margin-top:10px;">No join requests right now.</p>';
            }
        } else {
            if (createConsole) createConsole.style.display = 'block';
            if (leaderConsole) leaderConsole.style.display = 'none';
        }
    });
}

function dispatchClanJoinRequest() {
    if (!currentUser) return alert('Please sign in first.');
    const targetToken = (document.getElementById('searchSquadUid')?.value || '').trim().toUpperCase();
    if (!targetToken) return alert('Please enter a valid Squad UID (e.g. SQ-1234).');

    database.ref(`users/${currentUser.uid}/pendingRequest`).once('value', s => {
        if (s.exists() && s.val() !== "") {
            alert("You already have a pending join request.");
            return;
        }

        database.ref('squads').once('value', snap => {
            let foundMatch = false;
            let targetLeaderKey = null;
            let totalCurrentRequests = 0;

            snap.forEach(c => {
                const val = c.val() || {};
                if (val.uid === targetToken) {
                    foundMatch = true;
                    targetLeaderKey = c.key;
                    totalCurrentRequests = Object.keys(val.joinRequests || {}).length;
                }
            });

            if (!foundMatch) return alert('No squad found with that UID.');
            if (targetLeaderKey === currentUser.uid) return alert('You cannot request to join your own squad.');
            if (totalCurrentRequests >= 5) return alert('This squad already has the maximum number of pending requests.');

            const requestBody = {
                playerUid: currentUser.uid,
                playerName: getUserShortLabel(currentUser).toUpperCase(),
                playerEmail: currentUser.email || ''
            };
            const newRef = database.ref(`squads/${targetLeaderKey}/joinRequests`).push();
            newRef.set(requestBody).then(() => {
                database.ref(`users/${currentUser.uid}/pendingRequest`).set({ leaderUid: targetLeaderKey, reqKey: newRef.key });
                alert('Join request sent to the squad leader.');
            });
        });
    });
}

function respondToJoinRequest(key, systemAction, playerUid) {
    if (!currentUser || !key) return;
    if (systemAction === 'accept') {
        alert('Join request accepted.');
    } else {
        alert('Join request declined.');
    }
    database.ref(`squads/${currentUser.uid}/joinRequests/${key}`).remove();
    if (playerUid) database.ref(`users/${playerUid}/pendingRequest`).remove();
}

database.ref('squads').on('value', s => {
    const container = document.getElementById('publicSquadsContainer');
    if (!container) return;
    if (!s.exists()) {
        container.innerHTML = '<p class="center-text">No squads registered yet.</p>';
        return;
    }
    let html = '';
    s.forEach(child => {
        const v = child.val() || {};
        const iglName = v.leaderEmail ? String(v.leaderEmail).split('@')[0] : 'IGL';
        html += `
            <div class="custom-card" style="padding:16px 20px; margin-bottom:15px; border-left:4px solid var(--primary);">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; gap:10px;">
                    <strong style="font-size:15px; display:flex; align-items:center; gap:8px;">
                        <i class="fa-solid fa-shield-cat" style="color:var(--primary);"></i> ${escHtml(v.name || 'Squad')}
                    </strong>
                    <span class="badge badge-cyan">${escHtml(v.uid || '')}</span>
                </div>
                <span style="font-size:12px; color:var(--text-sub); line-height:1.6;">
                    <strong>IGL:</strong> ${escHtml(iglName)}<br>
                    <strong>Roster:</strong> ${escHtml(v.p2 || 'N/A')}, ${escHtml(v.p3 || 'N/A')}, ${escHtml(v.p4 || 'N/A')}
                </span>
            </div>
        `;
    });
    container.innerHTML = html;
});

// ==========================================
// 9. LOBBY CHAT (PREMIUM & STICKERS)
// ==========================================
function addEmoji(emoji) {
    const input = document.getElementById('chatMsgInput');
    if (!input) return;
    input.value += emoji + " ";
    input.focus();
}

function toggleStickerTray() {
    const tray = document.getElementById('myStickersTray');
    if (!tray) return;
    tray.style.display = tray.style.display === 'block' ? 'none' : 'block';
    if (tray.style.display === 'block') loadMyStickers();
}

function loadMyStickers() {
    const list = document.getElementById('ownedStickersList');
    if (!list) return;
    if (!currentUser) {
        list.innerHTML = '<span style="font-size:12px; color:var(--danger);">Sign in to access your stickers.</span>';
        return;
    }

    database.ref(`users/${currentUser.uid}/inventory`).once('value', invSnap => {
        if (!invSnap.exists()) {
            list.innerHTML = '<span style="font-size:12px; color:#8b9bb4;">No stickers owned yet. Visit Armory to equip one.</span>';
            return;
        }

        list.innerHTML = '';
        invSnap.forEach(item => {
            database.ref(`shop_items/${item.key}`).once('value', shopSnap => {
                if (!shopSnap.exists()) return;
                const shopItem = shopSnap.val() || {};
                const url = cleanHttpUrl(shopItem.imageUrl);
                if (shopItem.type === 'emoji' && url) {
                    const img = document.createElement('img');
                    img.src = url;
                    img.alt = 'Sticker';
                    img.style.cssText = 'width:60px; height:60px; object-fit:contain; cursor:pointer; background:rgba(255,255,255,0.05); border-radius:8px; padding:5px; transition:0.2s;';
                    img.addEventListener('mouseover', () => { img.style.background = 'rgba(0,212,255,0.2)'; });
                    img.addEventListener('mouseout', () => { img.style.background = 'rgba(255,255,255,0.05)'; });
                    img.addEventListener('click', () => { sendStickerToChat(url); });
                    list.appendChild(img);
                }
            });
        });
    });
}

function sendLobbyChatMessage() {
    const input = document.getElementById('chatMsgInput');
    if (!input || !input.value.trim()) return;
    const username = getUserShortLabel(currentUser);
    database.ref('lobby_chat').push().set({
        user: username,
        type: 'text',
        content: input.value.trim(),
        time: Date.now()
    });
    input.value = '';
}

function sendStickerToChat(imgUrl) {
    const validUrl = cleanHttpUrl(imgUrl);
    if (!validUrl) return;
    const username = getUserShortLabel(currentUser);
    database.ref('lobby_chat').push().set({
        user: username,
        type: 'sticker',
        content: validUrl,
        time: Date.now()
    });
    toggleStickerTray();
}

database.ref('lobby_chat').limitToLast(40).on('value', s => {
    const box = document.getElementById('chatBox');
    if (!box) return;
    const myLabel = currentUser ? getUserShortLabel(currentUser) : null;
    const myEmailPrefix = (currentUser && currentUser.email) ? currentUser.email.split('@')[0] : null;
    let html = '';

    s.forEach(c => {
        const m = c.val() || {};
        const isMe = !!(currentUser && (m.user === myLabel || (myEmailPrefix && m.user === myEmailPrefix)));
        const align = isMe ? 'flex-end' : 'flex-start';
        let bg = isMe ? 'linear-gradient(135deg, #00d4ff, #007bb5)' : 'var(--card-bg)';
        const border = isMe ? 'none' : '1px solid var(--border-color)';
        const color = isMe ? '#061018' : 'var(--text-main)';
        const radius = isMe ? '15px 15px 0px 15px' : '15px 15px 15px 0px';

        let contentHTML = '';
        if (m.type === 'sticker') {
            const stickerUrl = cleanHttpUrl(m.content);
            if (!stickerUrl) return;
            contentHTML = `<img src="${escHtml(stickerUrl)}" class="chat-sticker-img" alt="Sticker">`;
            bg = 'transparent';
        } else {
            contentHTML = escHtml(m.content || '');
        }

        html += `
            <div class="chat-msg-row" style="display:flex; flex-direction:column; align-items:${align}; width:100%;">
                <span style="font-size:10px; color:var(--text-sub); margin-bottom:4px; font-weight:700;">
                    <i class="fa-solid fa-bolt" style="color:var(--accent);"></i> ${escHtml(m.user || 'Guest')}
                </span>
                <div style="background:${bg}; border:${m.type === 'sticker' ? 'none' : border}; color:${color}; padding:${m.type === 'sticker' ? '0' : '11px 15px'}; border-radius:${radius}; font-size:13px; max-width:85%; word-break:break-word;">
                    ${contentHTML}
                </div>
            </div>
        `;
    });

    box.innerHTML = html;
    setTimeout(() => { box.scrollTop = box.scrollHeight; }, 50);
});

// ==========================================
// 10. ARMORY STORE
// ==========================================
database.ref('shop_items').on('value', snap => {
    const container = document.getElementById('storeItemsContainer');
    if (!container) return;
    if (!snap.exists()) {
        container.innerHTML = '';
        return;
    }

    let html = '';
    snap.forEach(child => {
        const item = child.val() || {};
        const rarity = String(item.rarity || '').toLowerCase();
        const isPremium = rarity === 'premium' || rarity === 'mythic';
        const rarityBadge = isPremium
            ? `<div style="position:absolute; top:10px; right:10px; font-size:10px; font-weight:700; background:var(--accent); color:#000; padding:2px 6px; border-radius:4px;">${escHtml(rarity.toUpperCase())}</div>`
            : '';
        const price = Number(item.price) || 0;
        const priceHTML = price > 0
            ? `<div style="color:var(--accent); font-weight:700; font-size:13px; margin-top:5px;">₹ ${price}</div>`
            : `<div style="color:#10b981; font-weight:700; font-size:13px; margin-top:5px;">FREE</div>`;
        const itemName = String(item.name || 'Item');
        const imgSrc = cleanHttpUrl(item.imageUrl);
        const imgHTML = imgSrc
            ? `<img src="${escHtml(imgSrc)}" alt="${safeText(itemName)}" style="width:80px; height:80px; object-fit:contain; margin-bottom:10px; border-radius:8px;">`
            : '';

        html += `
            <div class="custom-card center-text" style="position:relative;">
                ${rarityBadge}
                ${imgHTML}
                <div style="font-size:13px; font-weight:700; color:var(--text-main);">${safeText(itemName)}</div>
                ${priceHTML}
                <button class="primary-btn mt-10" style="width:100%; font-size:11px; padding:10px;" data-item-id="${escHtml(child.key)}" data-item-price="${price}" data-item-name="${safeText(itemName)}" onclick="buyItem(this.dataset.itemId, Number(this.dataset.itemPrice), this.dataset.itemName)">Equip</button>
            </div>
        `;
    });
    container.innerHTML = html;
});

function buyItem(itemId, price, itemName) {
    if (!currentUser) return alert("Please sign in first to access the Armory.");
    if (price > 0) {
        alert(`${itemName} is coming soon. Paid items are not enabled yet.`);
    } else {
        database.ref(`users/${currentUser.uid}/inventory/${itemId}`).set(true)
            .then(() => alert("Free item equipped to your profile."));
    }
}

// ==========================================
// 11. INITIALIZATION & GOOGLE AUTH
// ==========================================
window.onload = () => {
    attachDataListeners();
};

function loginWithGoogle() {
    const provider = new firebase.auth.GoogleAuthProvider();
    auth.signInWithPopup(provider)
        .then((result) => {
            alert("Signed in as " + getUserShortLabel(result.user) + ".");
        })
        .catch((error) => {
            alert(error && error.message ? error.message : "Google sign-in failed.");
        });
}

/* =========================================================
   STEP 3A: SAFE TOAST UI & FRIENDLY AUTH ERRORS
   ========================================================= */
;(function () {
    if (window.__anchorStep3a) return;
    window.__anchorStep3a = true;

    var toastTimer = null;

    function ensureToastUI() {
        if (!document.getElementById('ea-toast-styles')) {
            var style = document.createElement('style');
            style.id = 'ea-toast-styles';
            style.textContent = [
                '#eaToastWrap{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:99999;display:flex;justify-content:center;width:calc(100% - 32px);max-width:420px;pointer-events:none;}',
                '#eaToastPill{pointer-events:auto;display:flex;align-items:center;gap:10px;padding:11px 16px;border-radius:12px;font-family:var(--font-main,system-ui,sans-serif);font-size:13px;font-weight:600;line-height:1.4;color:#f8fafc;background:rgba(15,23,42,0.96);border:1px solid rgba(255,255,255,0.12);border-left:3px solid #0ea5e9;box-shadow:0 12px 28px rgba(0,0,0,0.42);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);opacity:0;transform:translateY(10px);transition:opacity 0.2s ease,transform 0.2s ease;cursor:pointer;word-break:break-word;}',
                '#eaToastPill.show{opacity:1;transform:translateY(0);}',
                '#eaToastPill.ok{border-left-color:#10b981;}',
                '#eaToastPill.err{border-left-color:#ef4444;}',
                '#eaToastPill.info{border-left-color:#0ea5e9;}',
                '[data-theme="light"] #eaToastPill{color:#0f172a;background:rgba(255,255,255,0.97);border-color:rgba(15,23,42,0.12);box-shadow:0 12px 28px rgba(15,23,42,0.14);}'
            ].join('');
            (document.head || document.documentElement).appendChild(style);
        }

        var wrap = document.getElementById('eaToastWrap');
        if (!wrap && document.body) {
            wrap = document.createElement('div');
            wrap.id = 'eaToastWrap';
            wrap.setAttribute('aria-live', 'polite');
            wrap.innerHTML = '<div id="eaToastPill" role="status"></div>';
            document.body.appendChild(wrap);
            wrap.firstChild.addEventListener('click', function () {
                this.classList.remove('show');
            });
        }
        return document.getElementById('eaToastPill');
    }

    window.showToast = function (message, kind) {
        var text = String(message == null ? '' : message).trim();
        if (!text) return;
        var pill = ensureToastUI();
        if (!pill) return;
        pill.textContent = text;
        pill.className = 'show ' + (kind || 'info');
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(function () {
            pill.classList.remove('show');
        }, 3600);
    };

    function cleanMessage(raw) {
        var text = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
        if (!text) return { text: '', kind: 'info' };
        var lower = text.toLowerCase();

        if (lower.indexOf('auth/invalid-credential') !== -1 || lower.indexOf('auth/wrong-password') !== -1 || lower.indexOf('auth/user-not-found') !== -1 || lower.indexOf('invalid-login-credentials') !== -1) {
            return { text: 'Incorrect email or password.', kind: 'err' };
        }
        if (lower.indexOf('auth/invalid-email') !== -1 || lower.indexOf('badly formatted') !== -1) {
            return { text: 'Please enter a valid email address.', kind: 'err' };
        }
        if (lower.indexOf('auth/email-already-in-use') !== -1) {
            return { text: 'This email is already registered. Try signing in.', kind: 'err' };
        }
        if (lower.indexOf('auth/weak-password') !== -1) {
            return { text: 'Password must be at least 6 characters.', kind: 'err' };
        }
        if (lower.indexOf('auth/too-many-requests') !== -1) {
            return { text: 'Too many attempts. Wait a minute and try again.', kind: 'err' };
        }
        if (lower.indexOf('auth/popup-closed-by-user') !== -1 || lower.indexOf('auth/cancelled-popup-request') !== -1) {
            return { text: 'Google sign-in was cancelled.', kind: 'info' };
        }
        if (lower.indexOf('auth/network-request-failed') !== -1) {
            return { text: 'Network error. Check your connection and try again.', kind: 'err' };
        }

        text = text.replace(/^Firebase:\s*/i, '');

        var isErr = /\b(error|failed|invalid|wrong|denied|not found|required|missing|cannot|couldn't|unable|already in use|too many|sign in first|log in first|login first|please login|please log in|please sign in|please enter|declined)\b/i.test(text);
        var isOk = /\b(success|saved|verified|sent|updated|joined|copied|created|posted|redeemed|equipped|accepted|signed in as)\b/i.test(text);

        return { text: text, kind: isErr ? 'err' : (isOk ? 'ok' : 'info') };
    }

    function isShown(el) {
        return !!(el && window.getComputedStyle(el).display !== 'none');
    }

    var nativeAlert = typeof window.alert === 'function' ? window.alert.bind(window) : null;

    window.alert = function (raw) {
        try {
            var info = cleanMessage(raw);
            if (!info.text) return;

            var authView = document.getElementById('auth-view');
            var authForm = document.getElementById('authFormBlock');
            var authMsg = document.getElementById('authFormMsg');

            if (info.kind === 'err' && authMsg && isShown(authView) && isShown(authForm)) {
                authMsg.textContent = info.text;
                authMsg.className = 'auth-msg err';
                return;
            }
            window.showToast(info.text, info.kind);
        } catch (e) {
            if (nativeAlert) nativeAlert(raw);
        }
    };
})();
