
import {config} from './config.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
}[c]));

const APP_URL = 'https://fredriktengmark.github.io/Familje_hub/';

const modules = {
    shopping: ['🛒', 'Handla'],
    calendar: ['📅', 'Kalender'],
    chat: ['💬', 'Chatt'],
    meals: ['🍲', 'Mat'],
    tasks: ['✓', 'Sysslor'],
    notes: ['📌', 'Anslag']
};

let db = null;
let user = null;
let family = null;
let members = [];
let rows = [];
let page = 'home';
let error = '';
let channel = null;

const demo = !config.url || !config.key;
const today = () => new Date().toLocaleDateString('sv-SE');

let local = JSON.parse(localStorage.getItem('fh-demo') || '[]');

const theme = localStorage.getItem('fh-theme') || 'Nordic';
document.body.dataset.theme = theme;

function fail(e) {
    error = e?.message || String(e);
    render();
}

async function load() {
    if (demo) {
        rows = local;
        return;
    }

    const f = await db.from('members')
        .select('family_id')
        .eq('user_id', user.id)
        .maybeSingle();

    if (f.error) throw f.error;

    family = f.data?.family_id || null;

    if (!family) {
        rows = [];
        members = [];
        return;
    }

    const [a, b] = await Promise.all([
        db.from('entries')
            .select('*')
            .eq('family_id', family)
            .order('created_at'),

        db.from('members')
            .select('user_id,name,color,role')
            .eq('family_id', family)
    ]);

    if (a.error || b.error) throw a.error || b.error;

    rows = a.data;
    members = b.data;
}

async function add(kind, data) {
    const r = {kind, ...data};

    if (demo) {
        local.push({
            ...r,
            id: crypto.randomUUID(),
            author: 'demo',
            created_at: new Date().toISOString()
        });

        localStorage.setItem('fh-demo', JSON.stringify(local));
    } else {
        const {error} = await db.from('entries').insert({
            ...r,
            family_id: family,
            author: user.id
        });

        if (error) throw error;
    }

    await load();
    render();
}

async function change(id, patch) {
    if (demo) {
        if (patch === null) {
            local = local.filter(x => x.id !== id);
        } else {
            Object.assign(local.find(x => x.id === id), patch);
        }

        localStorage.setItem('fh-demo', JSON.stringify(local));
    } else {
        const q = db.from('entries');

        const {error} = await (
            patch === null
                ? q.delete().eq('id', id)
                : q.update(patch).eq('id', id)
        );

        if (error) throw error;
    }

    await load();
    render();
}

const name = id =>
    members.find(m => m.user_id === id)?.name ||
    (demo ? 'Demo' : 'Familjemedlem');

function items(kind) {
    return rows.filter(r => r.kind === kind).sort((a, b) =>
        ['calendar', 'meals'].includes(kind)
            ? (a.day || '').localeCompare(b.day || '')
            : 0
    );
}

function list(kind) {
    return items(kind).map(r => `
        <div class="item">

            ${['shopping', 'tasks'].includes(kind) ? `
                <input
                    aria-label="Klar"
                    type="checkbox"
                    data-check="${esc(r.id)}"
                    ${r.done ? 'checked' : ''}
                >
            ` : ''}

            <div class="${r.done ? 'done' : ''}">
                <strong>${esc(r.title)}</strong><br>
                <small>
                    ${esc([
                        r.day,
                        r.detail,
                        kind === 'chat' ? name(r.author) : null,
                        r.recipient ? 'Till ' + name(r.recipient) : null
                    ].filter(Boolean).join(' · '))}
                </small>
            </div>

            ${demo || kind !== 'chat' || r.author === user?.id ? `
                <button
                    data-delete="${esc(r.id)}"
                    aria-label="Ta bort"
                >×</button>
            ` : ''}

        </div>
    `).join('') || '<p class="muted">Inget här ännu.</p>';
}

let selected = today();
let view = 'week';
let editing = null;
let start = '08:00';

const dateObj = d => new Date(d + 'T12:00:00');

const shift = (d, n) => {
    let x = dateObj(d);
    x.setDate(x.getDate() + n);
    return x.toLocaleDateString('sv-SE');
};

const monday = d =>
    shift(d, -((dateObj(d).getDay() + 6) % 7));

function meta(r) {
    try {
        let x = JSON.parse(r.detail);

        if (x && typeof x === 'object') return x;
    } catch {}

    return {
        note: r.detail || '',
        start: '',
        end: '',
        color: '#527966'
    };
}

const prefs = JSON.parse(
    localStorage.getItem('fh-cal-prefs') ||
    '{"people":[],"anchor":""}'
);

let filter = '';
let search = '';
let wall = false;

const savePrefs = () =>
    localStorage.setItem('fh-cal-prefs', JSON.stringify(prefs));

const people = () => demo
    ? prefs.people
    : members.map(m => ({
        id: m.user_id,
        name: m.name,
        color: m.color
    }));

function weekNo(d) {
    let x = dateObj(d);

    x.setDate(x.getDate() + 3 - (x.getDay() + 6) % 7);

    let first = new Date(x.getFullYear(), 0, 1);

    return Math.ceil(((x - first) / 86400000 + 1) / 7);
}

function holidays(d) {
    let y = dateObj(d).getFullYear();
    let md = d.slice(5);

    let fixed = {
        '01-01': 'Nyårsdagen',
        '01-06': 'Trettondagen',
        '05-01': 'Första maj',
        '06-06': 'Nationaldagen',
        '12-25': 'Juldagen',
        '12-26': 'Annandag jul'
    };

    let a = y % 19;
    let b = Math.floor(y / 100);
    let c = y % 100;

    let h = (
        19 * a + b - Math.floor(b / 4) -
        Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15
    ) % 30;

    let l = (
        32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4
    ) % 7;

    let m = Math.floor((a + 11 * h + 22 * l) / 451);
    let n = h + l - 7 * m + 114;

    let easter = new Date(
        y,
        Math.floor(n / 31) - 1,
        n % 31 + 1,
        12
    ).toLocaleDateString('sv-SE');

    let movable = {};

    for (let [offset, title] of [
        [-2, 'Långfredagen'],
        [0, 'Påskdagen'],
        [1, 'Annandag påsk'],
        [39, 'Kristi himmelsfärdsdag'],
        [49, 'Pingstdagen']
    ]) {
        movable[shift(easter, offset)] = title;
    }

    let wd = dateObj(d).getDay();

    return fixed[md] || movable[d] || (
        wd === 6 && md >= '06-20' && md <= '06-26'
            ? 'Midsommardagen'
            : wd === 6 && md >= '10-31' && md <= '11-06'
                ? 'Alla helgons dag'
                : ''
    );
}

function occurs(r, d) {
    if (!r.day || d < r.day) return false;
    if (d === r.day) return true;

    let m = meta(r);

    let diff = Math.round(
        (dateObj(d) - dateObj(r.day)) / 86400000
    );

    return (
        m.repeat === 'daily' ||
        m.repeat === 'weekly' && diff % 7 === 0 ||
        m.repeat === 'biweekly' && diff % 14 === 0 ||
        m.repeat === 'monthly' && d.slice(8) === r.day.slice(8) ||
        m.repeat === 'yearly' && d.slice(5) === r.day.slice(5)
    );
}

function extras(d) {
    return [
        holidays(d)
            ? '<small class="holiday">' + esc(holidays(d)) + '</small>'
            : '',

        ...items('meals')
            .filter(r => r.day === d)
            .map(r => '<small>🍲 ' + esc(r.title) + '</small>'),

        ...items('tasks')
            .filter(r => r.day === d && !r.done)
            .map(r => '<small>✓ ' + esc(r.title) + '</small>')
    ].join('');
}

function controls() {
    return `
        <div class="cal-toolbar">

            <select id="personFilter">
                <option value="">Hela familjen</option>

                ${people().map(p => `
                    <option
                        value="${esc(p.id)}"
                        ${filter === p.id ? 'selected' : ''}
                    >${esc(p.name)}</option>
                `).join('')}
            </select>

            <input
                id="calSearch"
                placeholder="Sök aktivitet"
                value="${esc(search)}"
            >

            <button data-wall="1">
                ${wall ? 'Avsluta väggvy' : 'Väggvy'}
            </button>

        </div>

        <div class="quick">

            ${[
                ['shopping', '＋ Inköp'],
                ['chat', '＋ Meddelande'],
                ['meals', '＋ Middag'],
                ['tasks', '＋ Syssla']
            ].map(([k, t]) => `
                <button data-page="${k}">${t}</button>
            `).join('')}

        </div>

        ${prefs.anchor ? `
            <p>
                Vecka ${weekNo(selected)} ·
                ${
                    Math.floor(
                        Math.round(
                            (
                                dateObj(monday(selected)) -
                                dateObj(monday(prefs.anchor))
                            ) / 86400000
                        ) / 7
                    ) % 2 === 0
                        ? 'Familjevecka'
                        : 'Annan vecka'
                }
            </p>
        ` : ''}
    `;
}

function eventCard(r) {
    let m = meta(r);

    return `
        <button
            class="cal-event"
            style="border-left-color:${
                /^#[0-9a-f]{6}$/i.test(m.color || '')
                    ? m.color
                    : '#527966'
            }"
            data-edit="${esc(r.id)}"
        >
            <strong>${esc(r.title)}</strong>

            <small>
                ${esc([
                    m.start && m.end
                        ? m.start + '–' + m.end
                        : 'Heldag',

                    people().find(p => p.id === m.person)?.name,

                    m.repeat ? 'Återkommande' : '',

                    m.note
                ].filter(Boolean).join(' · '))}
            </small>
        </button>
    `;
}

function calendar() {
    let days = Array.from(
        {length: 7},
        (_, i) => shift(monday(selected), i)
    );

    let events = d => items('calendar')
        .filter(r =>
            occurs(r, d) &&
            (!filter || meta(r).person === filter) &&
            (
                !search ||
                [r.title, meta(r).note]
                    .join(' ')
                    .toLowerCase()
                    .includes(search.toLowerCase())
            )
        )
        .sort((a, b) =>
            (meta(a).start || '').localeCompare(meta(b).start || '')
        );

    let r = items('calendar').find(r => r.id === editing);
    let m = r ? meta(r) : {};

    let content = '';

    if (view === 'day') {
        let es = events(selected);

        content =
            extras(selected) +
            es.filter(r => !meta(r).start).map(eventCard).join('') +
            Array.from({length: 24}, (_, h) => {
                let t = String(h).padStart(2, '0') + ':00';

                return `
                    <div class="cal-hour">
                        <button data-slot="${t}">${t} ＋</button>
                        <div>
                            ${es.filter(r =>
                                meta(r).start?.slice(0, 2) ===
                                t.slice(0, 2)
                            ).map(eventCard).join('')}
                        </div>
                    </div>
                `;
            }).join('');

    } else if (view === 'week') {

        content = days.map(d => `
            <div class="cal-day">

                <button data-date="${d}">
                    ${esc(dateObj(d).toLocaleDateString('sv-SE', {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'short'
                    }))}
                </button>

                ${extras(d)}

                ${
                    events(d).map(eventCard).join('') ||
                    '<small>Inga aktiviteter</small>'
                }

            </div>
        `).join('');

    } else {

        let first = selected.slice(0, 7) + '-01';

        let count = new Date(
            dateObj(first).getFullYear(),
            dateObj(first).getMonth() + 1,
            0
        ).getDate();

        content =
            '<div class="cal-month">' +

            ['Mån', 'Tis', 'Ons', 'Tor', 'Fre', 'Lör', 'Sön']
                .map(x => `<small>${x}</small>`).join('') +

            Array((dateObj(first).getDay() + 6) % 7)
                .fill('<span></span>').join('') +

            Array.from({length: count}, (_, i) => {
                let d = shift(first, i);

                return `
                    <button
                        data-date="${d}"
                        class="${d === selected ? 'active' : ''}"
                    >
                        ${i + 1}

                        <small>
                            ${
                                events(d).length
                                    ? events(d).length + ' akt.'
                                    : ''
                            }
                        </small>
                    </button>
                `;
            }).join('') +

            '</div>';
    }

    return `
        <h1>Familjekalender <small>v1.3.1</small></h1>

        <section>

            ${controls()}

            <div class="cal-toolbar">

                <button data-move="-1">‹</button>

                <strong>
                    ${esc(dateObj(selected).toLocaleDateString('sv-SE', {
                        month: 'long',
                        year: 'numeric'
                    }))}
                </strong>

                <button data-move="1">›</button>

                <button data-date="${today()}">Idag</button>

            </div>

            <div class="cal-toolbar">

                ${[
                    ['day', 'Dag'],
                    ['week', 'Vecka'],
                    ['month', 'Månad']
                ].map(([k, t]) => `
                    <button
                        data-view="${k}"
                        class="${view === k ? 'active' : ''}"
                    >${t}</button>
                `).join('')}

            </div>

            <div class="cal-week">

                ${days.map(d => `
                    <button
                        data-date="${d}"
                        class="${d === selected ? 'active' : ''}"
                    >
                        <small>
                            ${esc(dateObj(d).toLocaleDateString('sv-SE', {
                                weekday: 'short'
                            }))}
                        </small>

                        ${dateObj(d).getDate()}
                    </button>
                `).join('')}

            </div>

            <h2>
                ${esc(dateObj(selected).toLocaleDateString('sv-SE', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long'
                }))}
            </h2>

            <button class="primary" data-slot="08:00">
                ＋ Lägg till aktivitet
            </button>

            <form id="calform" ${editing === null ? 'hidden' : ''}>

                <input
                    name="title"
                    required
                    maxlength="500"
                    placeholder="Aktivitet"
                    value="${esc(r?.title || '')}"
                >

                <label>
                    Datum

                    <input
                        name="day"
                        type="date"
                        required
                        value="${esc(r?.day || selected)}"
                    >
                </label>

                <div class="grid">

                    <label>
                        Start

                        <input
                            name="start"
                            type="time"
                            value="${esc(r ? m.start : start)}"
                        >
                    </label>

                    <label>
                        Slut

                        <input
                            name="end"
                            type="time"
                            value="${esc(r ? m.end : '')}"
                        >
                    </label>

                </div>

                <small>Lämna båda tider tomma för heldag.</small>

                <label>
                    Familjemedlem

                    <select name="person">

                        <option value="">Alla</option>

                        ${people().map(p => `
                            <option
                                value="${esc(p.id)}"
                                ${m.person === p.id ? 'selected' : ''}
                            >${esc(p.name)}</option>
                        `).join('')}

                    </select>
                </label>

                <label>
                    Upprepning

                    <select name="repeat">

                        ${[
                            ['', 'Ingen'],
                            ['daily', 'Dagligen'],
                            ['weekly', 'Varje vecka'],
                            ['biweekly', 'Varannan vecka'],
                            ['monthly', 'Varje månad'],
                            ['yearly', 'Varje år / födelsedag']
                        ].map(([v, t]) => `
                            <option
                                value="${v}"
                                ${m.repeat === v ? 'selected' : ''}
                            >${t}</option>
                        `).join('')}

                    </select>
                </label>

                <label>
                    Färg

                    <select name="color">

                        ${[
                            ['#527966', 'Grön'],
                            ['#4386c9', 'Blå'],
                            ['#9865bd', 'Lila'],
                            ['#b58a44', 'Gul'],
                            ['#c65d65', 'Röd']
                        ].map(([c, t]) => `
                            <option
                                value="${c}"
                                ${m.color === c ? 'selected' : ''}
                            >${t}</option>
                        `).join('')}

                    </select>
                </label>

                <input
                    name="note"
                    maxlength="250"
                    placeholder="Detaljer"
                    value="${esc(m.note || '')}"
                >

                <button class="primary">Spara aktivitet</button>

                <button type="button" data-cancel="1">
                    Avbryt
                </button>

                ${r ? `
                    <button
                        type="button"
                        data-delete="${esc(r.id)}"
                    >Ta bort aktivitet</button>
                ` : ''}

            </form>

            <div class="cal-content">
                ${content}
            </div>

        </section>
    `;
}

function render() {

    $('#status').textContent = demo
        ? 'Lokalt demoläge'
        : user
            ? 'Ansluten'
            : 'Ej inloggad';

    let html = error
        ? `<p class="error">${esc(error)}</p>`
        : '';

    if (!demo && !user) {

        $('#nav').innerHTML = '';

        $('#app').innerHTML = html + `
            <h1>Välkommen hem</h1>

            <section>
                <form id="auth">

                    <input
                        name="email"
                        type="email"
                        placeholder="E-post"
                        required
                    >

                    <input
                        name="password"
                        type="password"
                        minlength="12"
                        placeholder="Lösenord (minst 12 tecken)"
                        required
                    >

                    <button
                        class="primary"
                        name="action"
                        value="login"
                    >Logga in</button>

                    <button
                        name="action"
                        value="signup"
                    >Skapa konto</button>

                </form>
            </section>
        `;

        return;
    }

    if (!demo && !family) {

        $('#nav').innerHTML = '';

        $('#app').innerHTML = html + `
            <h1>Din familj</h1>

            <section>

                <form id="family">

                    <input
                        name="name"
                        placeholder="Ditt visningsnamn"
                        required
                        maxlength="60"
                    >

                    <input
                        name="code"
                        placeholder="Inbjudningskod (lämna tom för ny familj)"
                    >

                    <button class="primary">Fortsätt</button>

                </form>

            </section>

            <button id="logout">Logga ut</button>
        `;

        return;
    }

    $('#nav').innerHTML = [
        ...Object.entries(modules).map(([k, v]) => [k, ...v]),
        ['settings', '⚙', 'Mer']
    ].map(([k, i, t]) => `
        <button
            data-page="${k}"
            class="${
                page === k ||
                (page === 'home' && k === 'calendar')
                    ? 'active'
                    : ''
            }"
        >
            <b>${i}</b>${t}
        </button>
    `).join('');

    if (page === 'home' || page === 'calendar') {

        html += calendar();

    } else if (false) {

        html += `
            <h1>Välkommen hem!</h1>
            <p>${esc(today())}</p>

            <div class="grid">

                ${['shopping', 'calendar', 'chat', 'tasks'].map(k => `
                    <section>

                        <div>${modules[k].join(' ')}</div>

                        <div class="number">
                            ${items(k).filter(r =>
                                k === 'calendar'
                                    ? r.day === today()
                                    : !r.done
                            ).length}
                        </div>

                        <button data-page="${k}">Öppna</button>

                    </section>
                `).join('')}

            </div>

            <section>
                <h2>Dagens middag</h2>

                ${
                    items('meals')
                        .filter(r => r.day === today())
                        .map(r => `<p>${esc(r.title)}</p>`)
                        .join('') ||
                    'Ingen middag planerad'
                }

            </section>

            <section>
                <h2>Anslagstavla</h2>
                ${list('notes')}
            </section>
        `;

    } else if (page === 'settings') {

        html += `
            <h1>Inställningar</h1>

            <section>

                <h2>Kalenderinställningar</h2>

                <label>
                    Första familjeveckan (valfritt)

                    <input
                        id="anchor"
                        type="date"
                        value="${esc(prefs.anchor)}"
                    >
                </label>

                ${demo ? `
                    <form id="personForm">

                        <input
                            name="name"
                            required
                            placeholder="Profilnamn (exempel)"
                        >

                        <input
                            name="color"
                            type="color"
                            value="#4386c9"
                        >

                        <button>Lägg till lokal profil</button>

                    </form>

                    ${people().map(p => `
                        <p>${esc(p.name)} · ${esc(p.color)}</p>
                    `).join('')}

                ` : ''}

            </section>

            <section>

                <h2>Färgtema</h2>

                <select id="theme">

                    ${[
                        'Nordic',
                        'Midnight',
                        'Pastel',
                        'Forest',
                        'Retro',
                        'Ocean'
                    ].map(t => `
                        <option ${
                            document.body.dataset.theme === t
                                ? 'selected'
                                : ''
                        }>${t}</option>
                    `).join('')}

                </select>

            </section>

            ${demo ? `
                <section>
                    Demodata sparas bara på denna enhet.
                    Använd inga privata uppgifter i demoläget.
                </section>
            ` : `
                <section>

                    <h2>Familjemedlemmar</h2>

                    ${members.map(m => `
                        <p>${esc(m.name)}</p>
                    `).join('')}

                    ${
                        members.find(m => m.user_id === user.id)?.role === 'admin'
                            ? '<button id="invite">Skapa engångsinbjudan</button>'
                            : ''
                    }

                    <form id="profile">

                        <label>
                            Visningsnamn

                            <input
                                name="name"
                                required
                                maxlength="60"
                                value="${esc(
                                    members.find(m => m.user_id === user.id)?.name
                                )}"
                            >
                        </label>

                        <label>
                            Kalenderfärg

                            <input
                                name="color"
                                type="color"
                                value="${esc(
                                    members.find(m => m.user_id === user.id)?.color ||
                                    '#527966'
                                )}"
                            >
                        </label>

                        <button>Spara profil</button>

                    </form>

                    <p id="code"></p>

                </section>

                <button id="logout">Logga ut</button>
            `}
        `;

    } else {

        html += `
            <h1>${modules[page].join(' ')}</h1>

            <section>

                <form id="entry">

                    <input
                        name="title"
                        maxlength="500"
                        required
                        placeholder="${
                            page === 'chat'
                                ? 'Skriv ett meddelande'
                                : 'Lägg till'
                        }"
                    >

                    ${['calendar', 'meals', 'tasks'].includes(page) ? `
                        <input
                            name="day"
                            type="date"
                            value="${today()}"
                            required
                        >
                    ` : ''}

                    ${page === 'chat' && !demo ? `
                        <select name="recipient">

                            <option value="">Hela familjen</option>

                            ${members
                                .filter(m => m.user_id !== user.id)
                                .map(m => `
                                    <option value="${esc(m.user_id)}">
                                        ${esc(m.name)}
                                    </option>
                                `).join('')}

                        </select>
                    ` : ''}

                    ${page !== 'chat' ? `
                        <input
                            name="detail"
                            maxlength="500"
                            placeholder="Detaljer (valfritt)"
                        >
                    ` : ''}

                    <button class="primary">
                        ${page === 'chat' ? 'Skicka' : 'Lägg till'}
                    </button>

                </form>

            </section>

            <section>
                ${list(page)}
            </section>
        `;
    }

    $('#app').innerHTML = html;
}

document.addEventListener('click', async e => {

    const b = e.target.closest('button');

    if (!b) return;

    try {

        error = '';

        if (b.dataset.wall) {
            wall = !wall;

            document.body.classList.toggle('wall', wall);

            if (wall) view = 'week';

            render();
            return;
        }

        if (b.dataset.view) {
            view = b.dataset.view;
            editing = null;
            render();
        }

        if (b.dataset.date) {
            selected = b.dataset.date;
            view = 'day';
            editing = null;
            render();
        }

        if (b.dataset.move) {

            let n = Number(b.dataset.move);

            if (view === 'month') {

                let d = dateObj(selected);

                d.setDate(1);
                d.setMonth(d.getMonth() + n);

                selected = d.toLocaleDateString('sv-SE');

            } else {

                selected = shift(
                    selected,
                    n * (view === 'week' ? 7 : 1)
                );
            }

            editing = null;
            render();
        }

        if (b.dataset.slot || b.dataset.edit) {

            editing = b.dataset.edit || 'new';
            start = b.dataset.slot || '08:00';

            render();

            $('#calform').scrollIntoView({
                block: 'center'
            });

            $('#calform input').focus();
        }

        if (b.dataset.cancel) {
            editing = null;
            render();
        }

        if (b.dataset.page) {
            page = b.dataset.page;
            render();
        }

        if (b.dataset.delete && confirm('Ta bort posten?')) {
            editing = null;
            await change(b.dataset.delete, null);
        }

        if (b.id === 'logout') {

            const r = await db.auth.signOut();

            if (r.error) throw r.error;

            location.reload();
        }

        if (b.id === 'invite') {

            const r = await db.rpc('create_invite');

            if (r.error) throw r.error;

            $('#code').textContent = r.data;
        }

    } catch (e) {
        fail(e);
    }
});

document.addEventListener('change', e => {

    if (e.target.id === 'personFilter') {
        filter = e.target.value;
        render();
    }

    if (e.target.id === 'calSearch') {
        search = e.target.value;
        render();
    }

    if (e.target.id === 'anchor') {
        prefs.anchor = e.target.value;
        savePrefs();
    }

    if (e.target.id === 'theme') {

        document.body.dataset.theme = e.target.value;

        localStorage.setItem(
            'fh-theme',
            e.target.value
        );
    }

    if (e.target.dataset.check) {

        change(e.target.dataset.check, {
            done: e.target.checked
        }).catch(fail);
    }
});

document.addEventListener('submit', async e => {

    e.preventDefault();

    const f = Object.fromEntries(new FormData(e.target));

    try {

        error = '';

        if (e.target.id === 'profile') {

            const r = await db.from('members')
                .update({
                    name: f.name.trim(),
                    color: f.color
                })
                .eq('user_id', user.id);

            if (r.error) throw r.error;

            await load();
            render();

            return;
        }

        if (e.target.id === 'personForm') {

            prefs.people.push({
                id: crypto.randomUUID(),
                name: f.name.trim(),
                color: f.color
            });

            savePrefs();
            render();

            return;
        }

        if (e.target.id === 'calform') {

            if (
                Boolean(f.start) !== Boolean(f.end) ||
                (f.start && f.end <= f.start)
            ) {
                throw new Error(
                    'Ange både start och slut, med sluttid efter starttid, eller lämna båda tomma.'
                );
            }

            const data = {
                title: f.title.trim(),
                day: f.day,

                detail: JSON.stringify({
                    start: f.start,
                    end: f.end,

                    color:
                        people().find(p => p.id === f.person)?.color ||
                        f.color,

                    note: f.note,
                    person: f.person,
                    repeat: f.repeat
                })
            };

            if (!data.title) {
                throw new Error('Ange aktivitetens namn.');
            }

            let id = editing;

            editing = null;
            selected = f.day;

            if (id === 'new') {
                await add('calendar', data);
            } else {
                await change(id, data);
            }

            return;
        }

        if (e.target.id === 'entry') {

            await add(page, {
                title: f.title.trim(),
                detail: f.detail || null,
                day: f.day || null,
                recipient: f.recipient || null
            });

            return;
        }

        // V1.3.1 – Explicit omdirigering vid registrering

        if (e.target.id === 'auth') {

            const signup = e.submitter?.value === 'signup';

            let r;

            if (signup) {

                r = await db.auth.signUp({
                    email: f.email,
                    password: f.password,

                    options: {
                        emailRedirectTo: APP_URL
                    }
                });

            } else {

                r = await db.auth.signInWithPassword({
                    email: f.email,
                    password: f.password
                });
            }

            if (r.error) throw r.error;

            if (!r.data.session) {

                error = 'Kontrollera din e-post för att bekräfta kontot.';

                render();
                return;
            }

            location.reload();
        }

        if (e.target.id === 'family') {

            const r = await (
                f.code.trim()

                    ? db.rpc('join_family', {
                        p_name: f.name.trim(),
                        p_code: f.code.trim()
                    })

                    : db.rpc('create_family', {
                        p_name: f.name.trim()
                    })
            );

            if (r.error) throw r.error;

            await load();
            render();
        }

    } catch (e) {
        fail(e);
    }
});

async function init() {

    if (!demo) {

        const {createClient} = await import(
            'https://esm.sh/@supabase/supabase-js@2'
        );

        db = createClient(config.url, config.key);

        user = (await db.auth.getUser()).data.user;
    }

    if (demo || user) {
        await load();
    }

    render();
}

init().catch(fail);

// Automatisk synkronisering var tionde sekund

setInterval(() => {

    if (
        !demo &&
        user &&
        family &&
        editing === null &&
        !document.querySelector(
            'input:focus,textarea:focus,select:focus'
        ) &&
        !document.querySelector(
            '#entry input:not([type=date])'
        )?.value &&
        !document.querySelector('#code')?.textContent &&
        page !== 'settings'
    ) {

        const before = JSON.stringify([rows, members]);

        load().then(() => {

            if (before !== JSON.stringify([rows, members])) {
                render();
            }

        }).catch(fail);
    }

}, 10000);

// Service Worker

if ('serviceWorker' in navigator) {

    navigator.serviceWorker
        .register('./sw.js')
        .catch(console.warn);
}

// ======================================================
// FAMILJEHUB V1.4.0
// Konversationer och synkroniserad lässtatus
// ======================================================

let fhConversation = null;
let fhReadIds = new Set();
let fhReadBusy = false;
let fhSending = false;
let fhDrafts = new Map();

const fhOriginalLoad = load;
const fhOriginalRender = render;

const fhMyId = () => demo ? 'demo' : user?.id;

function fhMessages() {
    return rows
        .filter(r => r.kind === 'chat')
        .sort((a, b) =>
            a.created_at.localeCompare(b.created_at)
        );
}

function fhConversationMessages(id) {
    return fhMessages().filter(r => {
        if (id === 'group') {
            return !r.recipient;
        }

        return (
            r.author === fhMyId() &&
            r.recipient === id
        ) || (
            r.author === id &&
            r.recipient === fhMyId()
        );
    });
}

function fhIsUnread(r) {
    return (
        r.kind === 'chat' &&
        r.author !== fhMyId() &&
        !fhReadIds.has(r.id)
    );
}

function fhUnreadTotal() {
    return fhMessages().filter(fhIsUnread).length;
}

function fhUnreadConversation(id) {
    return fhConversationMessages(id)
        .filter(fhIsUnread).length;
}

function fhBadge(n) {
    return n > 0
        ? `<span class="unread-badge">${
            n > 99 ? '99+' : n
        }</span>`
        : '';
}

function fhTime(value) {
    if (!value) return '';

    return new Date(value).toLocaleTimeString(
        'sv-SE',
        {
            hour: '2-digit',
            minute: '2-digit'
        }
    );
}

function fhDate(value) {
    return new Date(value)
        .toLocaleDateString('sv-SE');
}

function fhPreviewTime(value) {
    if (!value) return '';

    return fhDate(value) === today()
        ? fhTime(value)
        : fhDate(value);
}

function fhConversationName(id) {
    return id === 'group'
        ? 'Hela familjen'
        : name(id);
}

function fhAvatar(id) {
    if (id === 'group') return '👨‍👩‍👧‍👦';

    return fhConversationName(id)
        .trim()
        .slice(0, 1)
        .toUpperCase();
}

// ======================================================
// HÄMTA LÄSSTATUS FRÅN SUPABASE
// ======================================================

async function fhLoadReads() {
    if (demo || !user || !family) {
        fhReadIds = new Set();
        return;
    }

    const result = new Set();
    const pageSize = 500;

    for (let offset = 0; ; offset += pageSize) {

        const response = await db
            .from('chat_reads')
            .select('entry_id')
            .eq('user_id', user.id)
            .order('entry_id')
            .range(offset, offset + pageSize - 1);

        if (response.error) {
            throw response.error;
        }

        const data = response.data || [];

        data.forEach(r => result.add(r.entry_id));

        if (data.length < pageSize) break;
    }

    fhReadIds = result;
}

// Komplettera befintlig laddningsfunktion.

load = async function () {

    await fhOriginalLoad();

    await fhLoadReads();

    fhUpdateNavBadge();

    if (page === 'chat') {
        await fhMarkRead();
    }
};

// ======================================================
// MARKERA MEDDELANDEN SOM LÄSTA
// ======================================================

async function fhMarkRead() {

    if (
        demo ||
        !user ||
        !family ||
        page !== 'chat' ||
        !fhConversation ||
        fhReadBusy ||
        document.visibilityState !== 'visible'
    ) {
        return;
    }

    const unread = fhConversationMessages(
        fhConversation
    ).filter(fhIsUnread);

    if (!unread.length) return;

    fhReadBusy = true;

    try {

        for (let i = 0; i < unread.length; i += 100) {

            const batch = unread.slice(i, i + 100);

            const payload = batch.map(r => ({
                user_id: user.id,
                entry_id: r.id
            }));

            const response = await db
                .from('chat_reads')
                .upsert(payload, {
                    onConflict: 'user_id,entry_id',
                    ignoreDuplicates: true
                });

            if (response.error) {
                throw response.error;
            }

            batch.forEach(r => fhReadIds.add(r.id));
        }

        fhUpdateNavBadge();

    } finally {

        fhReadBusy = false;
    }
}

// ======================================================
// NOTIFIERING I NAVIGATIONEN
// ======================================================

function fhUpdateNavBadge() {

    const button = document.querySelector(
        '#nav button[data-page="chat"]'
    );

    if (!button) return;

    button.querySelectorAll('.unread-badge')
        .forEach(el => el.remove());

    const count = fhUnreadTotal();

    if (count > 0) {

        button.insertAdjacentHTML(
            'beforeend',
            fhBadge(count)
        );

        button.setAttribute(
            'aria-label',
            `Chatt, ${count} olästa meddelanden`
        );

    } else {

        button.setAttribute(
            'aria-label',
            'Chatt'
        );
    }
}

// ======================================================
// KONVERSATIONSLISTA
// ======================================================

function fhConversations() {

    const ids = [
        'group',
        ...members
            .filter(m => m.user_id !== fhMyId())
            .map(m => m.user_id)
    ];

    const conversations = ids.map(id => {

        const messages = fhConversationMessages(id);

        return {
            id,
            messages,
            last: messages[messages.length - 1],
            unread: fhUnreadConversation(id)
        };
    });

    return conversations.sort((a, b) => {

        if (a.id === 'group') return -1;
        if (b.id === 'group') return 1;

        return (
            b.last?.created_at || ''
        ).localeCompare(
            a.last?.created_at || ''
        );
    });
}

function fhChatList() {

    const total = fhUnreadTotal();

    return `
        <div class="chat-heading">
            <h1>💬 Chatt</h1>

            ${total > 0 ? `
                <span class="unread-total">
                    ${total} olästa
                </span>
            ` : ''}
        </div>

        <section>

            <h2>Konversationer</h2>

            <div class="chat-list">

                ${fhConversations().map(c => {

                    const title =
                        fhConversationName(c.id);

                    const preview = c.last
                        ? (
                            c.last.author === fhMyId()
                                ? 'Du: '
                                : c.id === 'group'
                                    ? name(c.last.author) + ': '
                                    : ''
                        ) + c.last.title
                        : 'Inga meddelanden ännu';

                    return `
                        <button
                            type="button"
                            class="conversation ${
                                c.unread ? 'unread' : ''
                            }"
                            data-fh-conversation="${esc(c.id)}"
                        >

                            <span class="chat-avatar">
                                ${esc(fhAvatar(c.id))}
                            </span>

                            <span class="conversation-info">

                                <strong>
                                    ${esc(title)}
                                </strong>

                                <span class="conversation-preview">
                                    ${esc(preview)}
                                </span>

                            </span>

                            <span class="conversation-meta">

                                <span class="conversation-time">
                                    ${esc(fhPreviewTime(
                                        c.last?.created_at
                                    ))}
                                </span>

                                ${fhBadge(c.unread)}

                            </span>

                        </button>
                    `;

                }).join('')}

            </div>

        </section>

        <p class="muted">
            Välj hela familjen eller en familjemedlem
            för att starta en konversation.
        </p>

        <small>FamiljeHub v1.4.0</small>
    `;
}

// ======================================================
// CHATTBUBBLOR
// ======================================================

function fhChatBubble(r) {

    const own = r.author === fhMyId();

    return `
        <div class="message-row ${
            own ? 'own' : 'incoming'
        }">

            ${own ? `
                <button
                    type="button"
                    class="message-delete"
                    data-delete="${esc(r.id)}"
                    aria-label="Ta bort meddelande"
                >×</button>
            ` : ''}

            <div class="message-bubble">

                ${!own ? `
                    <span class="message-author">
                        ${esc(name(r.author))}
                    </span>
                ` : ''}

                <div class="message-text">
                    ${esc(r.title)}
                </div>

                <span class="message-time">
                    ${esc(fhTime(r.created_at))}
                </span>

            </div>

        </div>
    `;
}

// ======================================================
// ÖPPEN KONVERSATION
// ======================================================

function fhChatView() {

    const id = fhConversation;
    const messages = fhConversationMessages(id);

    let lastDate = '';

    const content = messages.map(r => {

        const date = fhDate(r.created_at);

        let divider = '';

        if (date !== lastDate) {

            lastDate = date;

            divider = `
                <div class="chat-date">
                    ${date === today()
                        ? 'Idag'
                        : esc(date)}
                </div>
            `;
        }

        return divider + fhChatBubble(r);

    }).join('');

    return `
        <section>

            <div class="chat-header">

                <button
                    type="button"
                    class="chat-back"
                    data-fh-back="1"
                    aria-label="Tillbaka"
                >‹</button>

                <span class="chat-avatar">
                    ${esc(fhAvatar(id))}
                </span>

                <div>

                    <h2>
                        ${esc(fhConversationName(id))}
                    </h2>

                    <small>
                        ${id === 'group'
                            ? 'Familjechatt'
                            : 'Privat konversation'}
                    </small>

                </div>

            </div>

            <div
                class="chat-messages"
                id="fhMessages"
            >

                ${content || `
                    <div class="chat-empty">
                        Inga meddelanden ännu.
                        Skriv något för att starta chatten.
                    </div>
                `}

            </div>

            <form
                id="fhChatForm"
                class="chat-form"
            >

                <textarea
                    name="message"
                    maxlength="500"
                    rows="2"
                    required
                    placeholder="Skriv ett meddelande..."
                    aria-label="Meddelande"
                >${esc(fhDrafts.get(id) || '')}</textarea>

                <button
                    type="submit"
                    class="primary"
                    ${fhSending ? 'disabled' : ''}
                >
                    ${fhSending ? 'Skickar...' : 'Skicka ➤'}
                </button>

            </form>

        </section>

        <small>FamiljeHub v1.4.0</small>
    `;
}

// ======================================================
// INTEGRATION MED BEFINTLIG APP
// ======================================================

render = function () {

    const previousBox =
        document.getElementById('fhMessages');

    const previousScroll =
        previousBox?.scrollTop || 0;

    const nearBottom = !previousBox ||
        previousBox.scrollHeight -
        previousBox.scrollTop -
        previousBox.clientHeight < 80;

    const previousInput =
        document.querySelector(
            '#fhChatForm textarea'
        );

    const wasFocused =
        previousInput &&
        document.activeElement === previousInput;

    const selectionStart =
        previousInput?.selectionStart;

    const selectionEnd =
        previousInput?.selectionEnd;

    fhOriginalRender();

    if (page === 'chat' && (demo || (user && family))) {

        if (
            fhConversation &&
            fhConversation !== 'group' &&
            !members.some(
                m => m.user_id === fhConversation
            )
        ) {
            fhConversation = null;
        }

        $('#app').innerHTML = (
            error
                ? `<p class="error">${esc(error)}</p>`
                : ''
        ) + (
            fhConversation
                ? fhChatView()
                : fhChatList()
        );

        const box =
            document.getElementById('fhMessages');

        if (box) {

            box.scrollTop = nearBottom
                ? box.scrollHeight
                : previousScroll;
        }

        if (wasFocused) {

            const input = document.querySelector(
                '#fhChatForm textarea'
            );

            if (input) {

                input.focus({
                    preventScroll: true
                });

                input.setSelectionRange(
                    selectionStart,
                    selectionEnd
                );
            }
        }
    }

    // Uppdatera kalenderns synliga versionsnummer.

    const version =
        document.querySelector('#app h1 small');

    if (
        version &&
        version.textContent.trim() === 'v1.3.1'
    ) {
        version.textContent = 'v1.4.0';
    }

    fhUpdateNavBadge();
};

// ======================================================
// ÖPPNA OCH STÄNG KONVERSATIONER
// ======================================================

document.addEventListener('click', async e => {

    const button = e.target.closest('button');

    if (!button) return;

    if (button.dataset.page) {

        fhConversation = null;

        if (button.dataset.page !== 'calendar') {
            wall = false;
            document.body.classList.remove('wall');
        }

        return;
    }

    if (button.dataset.fhConversation) {

        e.preventDefault();
        e.stopImmediatePropagation();

        error = '';

        fhConversation =
            button.dataset.fhConversation;

        page = 'chat';

        render();

        try {

            await fhMarkRead();

        } catch (err) {

            fail(err);
        }

        return;
    }

    if (button.dataset.fhBack) {

        e.preventDefault();
        e.stopImmediatePropagation();

        fhConversation = null;

        render();
    }

}, true);

// ======================================================
// SPARA OSKICKADE MEDDELANDEN
// ======================================================

document.addEventListener('input', e => {

    if (
        e.target.matches('#fhChatForm textarea') &&
        fhConversation
    ) {

        fhDrafts.set(
            fhConversation,
            e.target.value
        );
    }
});

// ======================================================
// SKICKA MEDDELANDE
// ======================================================

document.addEventListener('submit', async e => {

    if (e.target.id !== 'fhChatForm') return;

    e.preventDefault();
    e.stopImmediatePropagation();

    if (fhSending || !fhConversation) return;

    const id = fhConversation;

    const text = String(
        new FormData(e.target).get('message') || ''
    ).trim();

    if (!text) return;

    if (text.length > 500) {

        fail(new Error(
            'Meddelandet får innehålla högst 500 tecken.'
        ));

        return;
    }

    fhSending = true;
    error = '';

    render();

    try {

        const data = {
            title: text,
            detail: null,
            day: null,
            recipient: id === 'group' ? null : id
        };

        if (demo) {

            local.push({
                ...data,
                kind: 'chat',
                id: crypto.randomUUID(),
                author: 'demo',
                created_at: new Date().toISOString()
            });

            localStorage.setItem(
                'fh-demo',
                JSON.stringify(local)
            );

        } else {

            const response = await db
                .from('entries')
                .insert({
                    ...data,
                    kind: 'chat',
                    family_id: family,
                    author: user.id
                });

            if (response.error) {
                throw response.error;
            }
        }

        fhDrafts.delete(id);

        await load();

    } catch (err) {

        error = err?.message || String(err);

    } finally {

        fhSending = false;

        render();

        const box =
            document.getElementById('fhMessages');

        if (box && fhConversation === id) {

            box.scrollTop = box.scrollHeight;
        }
    }

}, true);

// ======================================================
// SYNKRONISERING AV LÄSSTATUS
// ======================================================

let fhSyncBusy = false;

setInterval(async () => {

    if (
        demo ||
        !user ||
        !family ||
        fhSyncBusy ||
        fhSending ||
        document.visibilityState !== 'visible'
    ) {
        return;
    }

    fhSyncBusy = true;

    try {

        const before = [...fhReadIds].sort().join(',');

        await fhLoadReads();

        await fhMarkRead();

        const after = [...fhReadIds].sort().join(',');

        fhUpdateNavBadge();

        if (
            before !== after &&
            page === 'chat' &&
            !fhConversation
        ) {

            render();
        }

    } catch (err) {

        console.warn(
            'FamiljeHub: Lässtatus kunde inte synkroniseras.',
            err
        );

    } finally {

        fhSyncBusy = false;
    }

}, 10000);

// Markera lästa när användaren återvänder till appen.

document.addEventListener(
    'visibilitychange',
    async () => {

        if (
            document.visibilityState !== 'visible' ||
            demo ||
            !user ||
            !family
        ) {
            return;
        }

        try {

            await fhLoadReads();

            await fhMarkRead();

            fhUpdateNavBadge();

            if (
                page === 'chat' &&
                !fhConversation
            ) {
                render();
            }

        } catch (err) {

            console.warn(err);
        }
    }
);

if (demo) render();

console.info('FamiljeHub V1.4.0 – Chatt installerad');

// ======================================================
// SLUT FAMILJEHUB V1.4.0
// ======================================================

// ======================================================

// ======================================================
// FAMILJEHUB V1.5.0 - CLEAN MOBILE EDITION
// ======================================================

const fh15Render = render;
let fh15Ready = false;
let fh15Menu = '';

const fh15Calendar = () =>
    page === 'home' || page === 'calendar';

function fh15Go(target, wallMode = false) {
    page = target;
    wall = wallMode;
    editing = null;
    fhConversation = null;
    fh15Menu = '';
    error = '';

    if (target === 'calendar') view = 'week';

    render();
}

function fh15Button(action, label, cls = '') {
    return `
        <button type="button"
            class="${cls}"
            data-fh15="${action}">
            ${label}
        </button>
    `;
}

render = function () {

    const ready = demo || Boolean(user && family);

    if (ready && !fh15Ready) {
        fh15Ready = true;
        page = 'calendar';
        view = 'week';
        wall = true;
    }

    document.body.classList.toggle(
        'wall',
        ready && wall && fh15Calendar()
    );

    fh15Render();

    if (!ready) return;

    const app = $('#app');
    const nav = $('#nav');

    // Fyra navigationsknappar

    nav.innerHTML = [
        ['calendar', '📅', 'Vecka'],
        ['shopping', '🛒', 'Handla'],
        ['chat', '💬', 'Chatt'],
        ['more', '☰', 'Mer']
    ].map(([k, i, t]) => `
        <button type="button"
            ${k === 'more'
                ? 'data-fh15="more"'
                : `data-page="${k}"`}
            class="${
                page === k ||
                (k === 'more' &&
                    ['settings', 'tasks', 'notes', 'meals']
                    .includes(page))
                ? 'active' : ''
            }">
            <b>${i}</b>${t}
        </button>
    `).join('');

    // Bakåtknapp

    app.insertAdjacentHTML('afterbegin', `
        <div class="fh15-top">
            ${fh15Button('back', '← Tillbaka')}
            <small>v1.5.1</small>
        </div>
    `);

    // Förenklad kalender

    if (fh15Calendar()) {

        const heading = app.querySelector('h1');

        if (heading) heading.remove();

        const section = app.querySelector('section');
        const form = $('#calform');
        const content = app.querySelector('.cal-content');

        if (section && form && content) {

            const first = monday(selected);
            const last = shift(first, 6);

            const fmt = d =>
                dateObj(d).toLocaleDateString('sv-SE', {
                    day: 'numeric',
                    month: 'short'
                });

            const title = view === 'week'
                ? `Vecka ${weekNo(selected)}`
                : dateObj(selected).toLocaleDateString(
                    'sv-SE',
                    view === 'month'
                        ? {
                            month: 'long',
                            year: 'numeric'
                        }
                        : {
                            weekday: 'long',
                            day: 'numeric',
                            month: 'long'
                        }
                );

            const tools = `
                <div class="fh15-weekbar">

                    <button data-move="-1"
                        aria-label="Föregående">‹</button>

                    <div>
                        <strong>${esc(title)}</strong>

                        ${view === 'week' ? `
                            <small>
                                ${esc(fmt(first))}
                                –
                                ${esc(fmt(last))}
                            </small>
                        ` : ''}
                    </div>

                    <button data-move="1"
                        aria-label="Nästa">›</button>

                </div>

                <div class="fh15-actions">
                    ${fh15Button(
                        'add',
                        '＋ Lägg till aktivitet',
                        'primary'
                    )}
                    ${fh15Button('today', 'Idag')}
                </div>
            `;

            section.replaceChildren();

            section.classList.add('fh15-calendar');

            section.insertAdjacentHTML(
                'beforeend',
                tools
            );

            section.append(form, content);

            if (view === 'week') {

                content.querySelectorAll('.cal-day')
                    .forEach((el, i) => {

                        const d = shift(first, i);

                        el.classList.toggle(
                            'fh15-today',
                            d === today()
                        );

                        const dayButton =
                            el.querySelector('button[data-date]');

                        if (dayButton) {

                            dayButton.innerHTML = `
                                <strong>
                                    ${esc(dateObj(d)
                                        .toLocaleDateString(
                                            'sv-SE',
                                            {weekday: 'long'}
                                        ))}
                                </strong>

                                <small>
                                    ${esc(fmt(d))}
                                    ${d === today()
                                        ? ' · Idag'
                                        : ''}
                                </small>
                            `;
                        }
                    });
            }
        }
    }

    // Undermenyer

    if (fh15Menu) {

        const choices = fh15Menu === 'add'
            ? [
                ['new', '📅 Kalenderaktivitet'],
                ['shopping', '🛒 Inköp'],
                ['meals', '🍲 Middag'],
                ['tasks', '✓ Syssla'],
                ['chat', '💬 Meddelande'],
                ['notes', '📌 Anslag']
            ]
            : [
                ['wall', '▦ Väggvy'],
                ['week', '📅 Veckovy'],
                ['day', 'Dagvy'],
                ['month', 'Månadsvy'],
                ['meals', '🍲 Mat'],
                ['tasks', '✓ Sysslor'],
                ['notes', '📌 Anslag'],
                ['settings', '⚙ Inställningar']
            ];

        app.insertAdjacentHTML('beforeend', `
            <div class="fh15-overlay">

                <section class="fh15-sheet">

                    <div class="fh15-top">
                        <h2>
                            ${fh15Menu === 'add'
                                ? 'Välj aktivitetstyp'
                                : 'Mer'}
                        </h2>

                        ${fh15Button('close', '✕')}
                    </div>

                    ${choices.map(([k, t]) =>
                        fh15Button(k, t)
                    ).join('')}

                    ${fh15Menu === 'more' ? `
                        <label>
                            Familjemedlem

                            <select id="personFilter">

                                <option value="">
                                    Hela familjen
                                </option>

                                ${people().map(p => `
                                    <option
                                        value="${esc(p.id)}"
                                        ${filter === p.id
                                            ? 'selected'
                                            : ''}>
                                        ${esc(p.name)}
                                    </option>
                                `).join('')}

                            </select>
                        </label>

                        <input id="calSearch"
                            placeholder="Sök aktivitet"
                            value="${esc(search)}">
                    ` : ''}

                </section>
            </div>
        `);
    }

    fhUpdateNavBadge();
};

// ======================================================
// NAVIGATION OCH KNAPPFUNKTIONER
// ======================================================

document.addEventListener('click', e => {

    const b = e.target.closest('button');

    if (!b) return;

    if (b.dataset.page) {

        fh15Menu = '';
        wall = false;
        editing = null;

        if (b.dataset.page === 'calendar') {
            view = 'week';
        }

        return;
    }

    const a = b.dataset.fh15;

    if (!a) return;

    e.preventDefault();
    e.stopImmediatePropagation();

    if (a === 'add' || a === 'more') {

        fh15Menu = a;
        render();
        return;
    }

    if (a === 'close') {

        fh15Menu = '';
        render();
        return;
    }

    if (a === 'back') {

        if (fh15Menu) {
            fh15Menu = '';
            render();
            return;
        }

        if (editing !== null) {
            editing = null;
            render();
            return;
        }

        if (page === 'chat' && fhConversation) {
            fhConversation = null;
            render();
            return;
        }

        fh15Go('calendar', !fh15Calendar());
        return;
    }

    if (a === 'today') {

        selected = today();
        view = 'week';
        editing = null;

        render();
        return;
    }

    if (a === 'new') {

        fh15Menu = '';
        editing = 'new';
        start = '';

        render();

        $('#calform input')?.focus();

        return;
    }

    if (['wall', 'week', 'day', 'month'].includes(a)) {

        page = 'calendar';
        wall = a === 'wall';
        view = wall ? 'week' : a;
        editing = null;
        fh15Menu = '';

        render();
        return;
    }

    const fromAdd = fh15Menu === 'add';

    fh15Go(a);

    if (fromAdd) {
        $('#entry input')?.focus();
    }

}, true);

render();

console.info('FamiljeHub V1.5.0 installerad');

// ======================================================
// SLUT FAMILJEHUB V1.5.0
// ======================================================
