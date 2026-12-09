#!/usr/bin/env python3
# Builds plan/project-plan.html — the project plan, which is also the view of the task list.
#
# Sources (never write into the HTML file by hand, it is overwritten on every build):
#   plan/tasks.json        the task list: modules, slices, reasons for waiting, deadlines, backlog — each exactly once
#   plan/header.html       maintained by hand: three boxes (Running · Waiting · Next) and the line
#                          <!-- As of YYYY-MM-DD HH:MM · version N -->  (version +1 on every publication)
#   plan/plan-style.css    the look
#   plan/plan-live.js      live plan in the desktop app (optional, does nothing otherwise)
#   plan/signoff/*.html    previews for sign-off (field "signoff" on the slice)
#   plan/reports/*.html    the lead's reports, one file each as YYYY-MM-DD-<kind>.html
#
# Call: python3 plan/build-plan.py      (from any folder; the project folder is the folder above plan/)
import re, html, subprocess, os, json, datetime, sys, glob

# --- ADJUST: configuration ----------------------------------------------------------------------
PROJECT = 'Example project'            # ADJUST: name at the top left, in the title and in the heading
MILESTONE = 'Delivery'                 # ADJUST: the goal between the build stages and "after"
# Columns of the board: key = field "stage" of a module. The last column stands behind the milestone.
STAGES = [('A', 'Stage A · Core build'),  # ADJUST: stages and their headings
          ('B', 'Stage B · Full scope'),
          ('D', 'After')]
# Reasons for waiting: field waiting.kind → text. "slice" shows only waiting.short. ADJUST: the kinds of your project.
REASON_TEXT = {'owner': 'waiting for you', 'expert': 'waiting for the domain expert',
               'external': 'waiting for third parties', 'advice': 'waiting for advice',
               'slice': 'waiting for', 'trigger': 'waiting for the first occasion', 'later': 'deferred'}
EXPERT = 'domain expert'               # ADJUST: what the most important outside person is called in the plan
STORE = 'plan'                         # prefix for localStorage (unique per project, if there are several plans)
# ------------------------------------------------------------------------------------------------

PLAN = os.path.dirname(os.path.abspath(__file__))
os.chdir(os.path.dirname(PLAN))       # project folder
TODAY = datetime.date.today()
MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

def md(t):
    t = html.escape((t or '').strip())
    t = re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', t)
    t = re.sub(r'`(.+?)`', r'<code>\1</code>', t)
    t = re.sub(r'(?<!\w)\*(?!\s)(.+?)(?<!\s)\*(?!\w)', r'<i>\1</i>', t)
    return t

def plain(t): return re.sub(r'[*`]', '', t or '').strip()
def short_date(iso): return f'{MONTHS[int(iso[5:7]) - 1]} {int(iso[8:10])}' if iso else ''
def long_date(iso): return iso[:10] if iso else ''
# Comment button: opens the claude.ai comment editor at this row. Visible only once the
# capability "comments" answers (locally it stays hidden).
def cmt_button(nr): return f'<button type="button" class="cmt" aria-label="Comment on {html.escape(nr)}"></button>'

# --- The task list ---
DATA = json.load(open('plan/tasks.json', encoding='utf-8'))
A = DATA['tasks']
MODS = DATA.get('modules', [])
for a in A:
    if a.get('done_on'): a['status'] = 'done'   # done_on sets done
    if a['status'] not in ('open', 'running', 'waiting', 'done'):
        raise SystemExit(f'{a["nr"]}: unknown status {a["status"]!r} (open · running · waiting · done)')
MOD_BY_ID = {b['id']: b for b in MODS}
foreign = sorted({a['module'] for a in A if a.get('module')} - set(MOD_BY_ID))
if foreign: raise SystemExit(f'tasks.json names modules that are missing under "modules": {foreign}')
stage_ids = [s for s, _ in STAGES]
wrong = [b['id'] for b in MODS if b.get('stage') not in stage_ids]
if wrong: raise SystemExit(f'Modules with unknown stage (allowed {stage_ids}): {wrong}')

# Follow-ups belong to their module (plan/README.md "Rules"): A2.05b needs module/block like A2.05
_base = lambda n: (re.match(r'^([A-Z]\d+[a-z]?\.\d+)', n) or [None, None])[1]
_with = {_base(a['nr']) for a in A if a.get('module')}
_without = [a['nr'] for a in A if not a.get('module') and not a['nr'].startswith('V-') and _base(a['nr']) in _with]
if _without:
    print('WARNING: follow-up without module (set module/block from the parent slice): ' + ', '.join(_without), file=sys.stderr)

def short_name(bid):
    b = MOD_BY_ID.get(bid, {})
    if b.get('short'): return b['short']
    name = b.get('name', bid)
    for sep in (':', ' — ', ' ('):
        if sep in name: return name.split(sep)[0]
    return name[:60]

# Slices per module, grouped by block, in the order of the file
def slices(bid):
    blocks = []
    for a in A:
        if a.get('module') != bid: continue
        blk = a.get('block') or ''
        target = next((b for b in blocks if b[0] == blk), None)
        if target is None: target = [blk, []]; blocks.append(target)
        crit = (a.get('done_when') or '') + (f' — **Depends on:** {a["depends_on"]}' if a.get('depends_on') else '')
        target[1].append((a['nr'], a['title'], a.get('assigned') or '', crit, a.get('note') or ''))
    return blocks

STATUS = {a['nr']: a['status'] for a in A}
WHO = {a['nr']: a.get('who', []) for a in A}
def with_you_nr(nr): return 'you' in WHO[nr]

WAITING = {a['nr']: (a['waiting']['kind'], a['waiting'].get('short', '')) for a in A
           if a.get('waiting') and a['status'] != 'done' and a['waiting'].get('kind') in REASON_TEXT}
_unknown = [a['nr'] for a in A if a.get('waiting') and a['waiting'].get('kind') not in REASON_TEXT]
if _unknown: print('WARNING: unknown waiting.kind (REASON_TEXT at the top): ' + ', '.join(_unknown), file=sys.stderr)
def reason_text(nr):
    kind, short = WAITING[nr]
    if kind == 'slice': return short or 'waiting for another slice'
    return REASON_TEXT[kind] + (f' · {short}' if short else '')

def status_norm(st):
    s = (st or '').lower()
    for n in ('done', 'running', 'waiting'):
        if s.startswith(n): return n
    return 'open'

GLYPH = {'done': '✓', 'running': '→', 'waiting': '⏸', 'open': '○'}
KL = {'done': 'done', 'running': 'running', 'waiting': 'waiting', 'open': 'open'}   # status → CSS class

# --- per sliced module: rows of the detail panel, count, list of slices ---
sliced = {}
for b in MODS:
    bid = b['id']
    bl = slices(bid)
    if not bl: continue
    rows, every = [], []
    for head, hs in bl:
        f = sum(1 for h in hs if STATUS[h[0]] == 'done')
        open_kinds = [WAITING.get(h[0], (None,))[0] for h in hs if STATUS[h[0]] != 'done']
        all_wait = bool(open_kinds) and all(open_kinds)
        all_expert = bool(open_kinds) and all(x == 'expert' for x in open_kinds)
        extra = f' · waiting for {EXPERT}' if all_expert else (' · waiting' if all_wait else '')
        rows.append(f'<li class="p-head{" waiting" if all_wait else ""}"><span>{html.escape(head or "Slices")}</span>'
                    f'<span class="counter">{f} / {len(hs)}{extra}</span></li>')
        for nr, name, assigned, crit, note in hs:
            st = STATUS[nr]
            w = st != 'done' and nr in WAITING
            you = with_you_nr(nr) or (w and WAITING[nr][0] == 'owner')
            every.append(dict(nr=nr, name=name, st=st, you=you, bid=bid, expert=(w and WAITING[nr][0] == 'expert')))
            meta = []
            if w: meta.append(reason_text(nr))
            dm = re.search(r'\d{4}-\d\d-\d\d', note)
            if st == 'done' and dm: meta.append('done ' + short_date(dm.group(0)))
            elif st != 'done' and note and note.lower() not in ('open', '—', '-'): meta.append(plain(note)[:80])
            if assigned: meta.append(plain(assigned))
            tags = []
            if w and WAITING[nr][0] == 'expert': tags.append(('waiting', EXPERT))
            if you: tags.append(('you', 'with you'))
            desc = f'<details class="more"><summary>Done when</summary><div class="desc">{md(crit)}</div></details>' if crit and crit not in ('—', '-') else ''
            tags_html = ''.join(f'<span class="pill {k}">{t}</span>' for k, t in tags)
            meta_html = f'<span class="meta">{html.escape(" · ".join(meta))}</span>' if meta else ''
            rows.append(f'<li class="p {KL[st]}{" you" if you else ""}" data-nr="{html.escape(nr)}" id="a-{html.escape(nr)}" data-comment-target><div class="row"><span class="z">{GLYPH[st]}</span>'
                        f'<span class="nr">{html.escape(nr)}</span> <span class="title"><b>{md(name)}</b>{meta_html}{desc}</span>'
                        f'<span class="tags">{tags_html}{cmt_button(nr)}</span></div></li>')
    done = sum(1 for h in every if h['st'] == 'done')
    sliced[bid] = dict(f=done, g=len(every), rows=rows, every=every,
                       you=any(h['you'] and h['st'] != 'done' for h in every),
                       running=any(h['st'] == 'running' for h in every))

def mod_status(b):
    stn = status_norm(b.get('state'))
    z = sliced.get(b['id'])
    if z and z['g'] and z['f'] == z['g']: return 'done'
    if z and (z['f'] or z['running']) and stn != 'done': return 'running'
    return stn

def card(b):
    bid, sz = b['id'], b.get('size', '')
    stn = mod_status(b); z = sliced.get(bid)
    if z: f, g = z['f'], z['g']; pc = f'{f} / {g}'; pct = round(100 * f / g) if g else 0
    else: pc = f'size {sz}'; pct = 100 if stn == 'done' else 0
    small = f'<small>{html.escape(b.get("name", bid)[:140])}</small>' if stn != 'done' else ''
    return (f'<button class="mod {KL[stn]}{" has-you" if z and z["you"] else ""}" role="tab" data-mod="{bid}" aria-controls="mod-{bid}">'
            f'<span class="mid">{bid}{" · " + sz if z else ""}</span><span class="pc">{pc}</span><b>{html.escape(short_name(bid))}</b>'
            f'{small}'
            f'<span class="bar"><i style="width:{pct}%"></i></span></button>')

def panel(b, stage):
    bid, sz, name = b['id'], b.get('size', ''), b.get('name', b['id'])
    z = sliced.get(bid)
    if z:
        counter = f'{z["f"]} / {z["g"]} slices done'
        body = f'<ul class="items">{"".join(z["rows"])}</ul>'
    else:
        counter = f'size {sz}'
        body = '<p class="empty">Not sliced yet — that happens when the module\'s turn comes.</p>'
    note = f'<p>{html.escape(b["note"])}</p>' if b.get('note') else ''
    file = f'<p class="quiet">Slice plan: <code>{html.escape(b["file"])}</code></p>' if b.get('file') else ''
    return (f'<div class="mod-panel" id="mod-{bid}" role="tabpanel" hidden><div class="dh"><h3><span class="mid">{html.escape(stage)} · {bid} · {sz}</span>{html.escape(short_name(bid))}</h3>'
            f'<span class="counter">{counter}</span><p>{html.escape(name)}</p>{note}{file}</div>{body}</div>')

rows_by_stage = {s: [b for b in MODS if b.get('stage') == s] for s in stage_ids}
build_stages = stage_ids[:-1] if len(stage_ids) > 1 else stage_ids
def done_count(r): return sum(1 for b in r if mod_status(b) == 'done')
rest = [b for s in build_stages for b in rows_by_stage[s] if mod_status(b) != 'done']
n_build = sum(len(rows_by_stage[s]) for s in build_stages)
h_f = sum(z['f'] for z in sliced.values()); h_g = sum(z['g'] for z in sliced.values())
with_you_open = sum(1 for z in sliced.values() for h in z['every'] if h['you'] and h['st'] != 'done')
waiting_open = sum(1 for z in sliced.values() for h in z['every'] if h['st'] == 'waiting')
expert_open = sum(1 for z in sliced.values() for h in z['every'] if h.get('expert'))
# Clickable tiles: the same slices as in the figures, as a filter in the Tasks tab
TILE_YOU = {h['nr'] for z in sliced.values() for h in z['every'] if h['you'] and h['st'] != 'done'}
TILE_WAITING = {h['nr'] for z in sliced.values() for h in z['every'] if h['st'] == 'waiting'}

def column(small, parts):
    f, g = done_count(parts), len(parts)
    pct = round(100 * f / g) if g else 0
    return (f'<div class="column"><div class="column-head"><span class="small-h">{html.escape(small)}</span><span class="counter">{f} / {g}</span>'
            f'<span class="bar"><i style="width:{pct}%"></i></span></div>' + ''.join(card(b) for b in parts) + '</div>')

columns = []
for i, (s, title) in enumerate(STAGES):
    if len(STAGES) > 1 and i == len(STAGES) - 1:
        columns.append(f'<div class="milestone"><span class="small-h">Milestone</span><div class="start"><b>{html.escape(MILESTONE)}</b><span>{len(rest)} modules left</span></div></div>')
    columns.append(column(title, rows_by_stage[s]))
board = (f'<div class="board" role="tablist" aria-label="Modules" style="--build:{max(1, len(STAGES) - 1)}">{"".join(columns)}</div>'
         f'<div class="detail" id="detail">{"".join(panel(b, t) for s, t in STAGES for b in rows_by_stage[s])}</div>')
mod_of = {h['nr']: h['bid'] for z in sliced.values() for h in z['every']}

# --- Deadlines: open tasks with a due date ---
deadlines = []
for t in sorted((t for t in A if t['status'] != 'done' and t.get('due')), key=lambda t: t['due']):
    d = datetime.date.fromisoformat(t['due'][:10]); days = (d - TODAY).days
    kl = 'overdue' if days < 0 else ('today' if days == 0 else '')
    when = 'overdue' if days < 0 else ('today' if days == 0 else (f'in {days} day' if days == 1 else f'in {days} days'))
    you = 'you' in t.get('who', [])
    note = f'<details class="more"><summary>Note</summary><div class="desc">{md(t.get("description"))}</div></details>' if t.get('description') else ''
    deadlines.append(f'<div class="deadline{" you" if you else ""}"><span class="d {kl}">{long_date(t["due"])}</span>'
                     f'<span class="tx">{md(t["title"])}{note}</span><small>{html.escape(" · ".join(x for x in (when, ", ".join(t.get("who", []))) if x))}</small></div>')
deadlines_html = ''.join(deadlines) or '<p class="empty">Nothing scheduled.</p>'

# --- Backlog: tasks without a module. Only a list — slicing happens when the module's turn comes ---
def ch_row(a):
    st = a['status']; kl = KL[st]
    meta = []
    if st == 'done': meta.append('done ' + long_date(a['done_on']) if a.get('done_on') else 'done')
    elif a.get('due'): meta.append('due ' + long_date(a['due'][:10]))
    if a['nr'] in WAITING: meta.append(reason_text(a['nr']))
    if a.get('who'): meta.append(', '.join(a['who']))
    bid = a.get('module')
    mod_k = (f'<button class="ch-mod" data-mod="{bid}" data-nr="{html.escape(a["nr"])}" title="Show in the plan">{bid} · {html.escape(short_name(bid))}</button>'
             if bid else '<span class="ch-mod plain">Backlog · no module</span>')
    text = a.get('description') or a.get('done_when')
    label = 'Description' if a.get('description') else 'Done when'
    desc = f'<details class="more"><summary>{label}</summary><div class="desc">{md(text)}</div></details>' if text else ''
    q = html.escape(' '.join([a['nr'], plain(a['title']), ', '.join(a.get('who', [])), a.get('block') or '']).lower())
    k = ' '.join(x for x, m in (('you', TILE_YOU), ('mw', TILE_WAITING)) if a['nr'] in m)
    return (f'<li class="ch {kl}" data-nr="{html.escape(a["nr"])}" data-st="{kl}" data-k="{k}" data-q="{q}" data-comment-target><span class="z">{GLYPH[st]}</span>'
            f'<span class="nr">{html.escape(a["nr"])}</span> <div class="ch-text"><b>{md(a["title"])}</b>'
            f'<span class="m">{html.escape(" · ".join(meta))}</span>{desc}</div><span class="ch-right">{mod_k}{cmt_button(a["nr"])}</span></li>')

backlog = [a for a in A if not a.get('module')]
backlog_open = [a for a in backlog if a['status'] != 'done']
backlog_html = (f'<ul class="ch-list">{"".join(ch_row(a) for a in backlog_open)}</ul>' if backlog_open
                else '<p class="empty">Nothing in the backlog.</p>')

# --- Tasks tab: all tasks, grouped by module, with search and status filter ---
ch_groups = [('Backlog and deadlines · no module', backlog)] + [
    (f'{b["id"]} · {short_name(b["id"])}', [a for a in A if a.get('module') == b['id']]) for b in reversed(MODS)]
ch_html_t = ''.join(f'<h3 class="ch-head">{html.escape(t)} · {len(g)}</h3><ul class="ch-list">{"".join(ch_row(a) for a in g)}</ul>'
                    for t, g in ch_groups if g)
ch_n = {k: sum(1 for a in A if a['status'] == k) for k in ('open', 'running', 'waiting', 'done')}
ch_buttons = ''.join(f'<button class="chip ch-f" data-f="{KL[k]}" aria-pressed="false">{k} · {ch_n[k]}</button>' for k in ('open', 'running', 'waiting', 'done'))
ch_buttons += (f'<button class="chip ch-f" data-f="you" aria-pressed="false">with you · {len(TILE_YOU)}</button>'
               f'<button class="chip ch-f" data-f="mw" aria-pressed="false">waiting in the modules · {len(TILE_WAITING)}</button>')
ch_html = f"""<div class="sheet">
<header class="head"><div><h1>All tasks</h1><p class="lede">Backlog at the top, then the modules, newest first · {len(A)} tasks · source <code>plan/tasks.json</code></p></div></header>
<div class="ch-bar"><input type="search" id="ch-search" placeholder="Search: number, title, who … e.g. A2.03" aria-label="Search tasks" autocomplete="off">
<div class="toggles"><button class="chip ch-f" data-f="" aria-pressed="true">all · {len(A)}</button>{ch_buttons}</div><span class="ch-hits" id="ch-hits"></span></div>
<div id="ch-body">{ch_html_t}</div>
<p class="empty" id="ch-empty" hidden>No task matches.</p>
<footer>The button on the right jumps to the module in the plan. Never delete, only set <code>done_on</code>.</footer>
</div>"""

# --- Start path tab: only what stands between today and the milestone, by "who blocks" ---
def sp_group(a):
    w = WAITING.get(a['nr'])
    if w and w[0] == 'expert': return 'expert'
    if 'you' in a.get('who', []) or (w and w[0] == 'owner'): return 'you'
    if w: return 'waiting'
    return 'agents'
SP = [('agents', 'Can start right away · the agents build', 'running'),
      ('you', 'Only you · decision, review point, manual step', 'you'),
      ('expert', f'Waiting for the {EXPERT} · questions in the questionnaire', 'waiting'),
      ('waiting', 'Waiting for something else · third parties, advice, another slice, first occasion', 'open')]
build_ids = {b['id'] for s in build_stages for b in rows_by_stage[s]}
sp_rows = [a for a in A if a.get('module') in build_ids and a['status'] != 'done']
sp_n = {g: [a for a in sp_rows if sp_group(a) == g] for g, _, _ in SP}
sp_total = max(1, len(sp_rows))
sp_bar = ''.join(f'<i class="{kl}" style="width:{100 * len(sp_n[g]) / sp_total:.1f}%" title="{html.escape(t)}: {len(sp_n[g])}"></i>' for g, t, kl in SP if sp_n[g])
sp_legend = ''.join(f'<span class="pill {kl}">{html.escape(t.split(" · ")[0])} · {len(sp_n[g])}</span>' for g, t, kl in SP)
sp_blocks = ''.join(f'<h3 class="ch-head">{html.escape(t)} · {len(sp_n[g])}</h3><ul class="ch-list">{"".join(ch_row(a) for a in sp_n[g])}</ul>'
                    for g, t, kl in SP if sp_n[g])
not_sliced = [b for b in rest if b['id'] not in sliced]
ns_html = ''.join(f'<span class="pill open plain" title="{html.escape(b.get("name", ""))}">{b["id"]} · {html.escape(short_name(b["id"]))} · {b.get("size", "")}</span>' for b in not_sliced)
sp_html = f"""<div class="sheet">
<header class="head"><div><h1>Start path</h1><p class="lede">Only what stands between today and the milestone "{html.escape(MILESTONE)}": {len(sp_rows)} open slices in the sliced modules, plus {len(not_sliced)} modules not sliced yet. What comes after and the backlog are not shown here.</p></div></header>
<section><div class="sp-bar">{sp_bar}</div><div class="legend" style="margin-top:8px">{sp_legend}</div></section>
<section>{sp_blocks}</section>
<section><h2 class="small-h">Not sliced yet · come before the milestone · {len(not_sliced)}</h2><div class="legend">{ns_html}</div>
<p class="empty">A module is sliced only when its turn comes — then its slices appear here.</p></section>
<footer>Grouped by <code>waiting</code> and <code>who</code> in <code>plan/tasks.json</code>: waiting kind expert → {html.escape(EXPERT)}; who "you" or waiting kind owner → Only you; other waiting kind → Waiting; otherwise agents.</footer>
</div>"""

# --- "Sign-off" tab: an HTML preview per slice with a visible effect ---
# A slice carries "signoff": {"file": "signoff/A2.04.html", "state": "open|change|approved", "on": "YYYY-MM-DD"|null,
# "note": "…", "title": "…"}. Building starts only at "approved". The file lives under plan/signoff/.
# The file stays unchanged (starts with <meta charset>); only the copy made for publishing gets the doctype.
SO_STATE = {'open': ('waiting', 'waiting for you'), 'change': ('running', 'being changed'), 'approved': ('done', 'approved')}
so = [a for a in A if a.get('signoff')]
so.sort(key=lambda a: ({'open': 0, 'change': 1, 'approved': 2}.get(a['signoff'].get('state'), 3), a['nr']))
_so_by_file = {}
for a in so:   # several slices with the same preview show one card
    _so_by_file.setdefault(a['signoff']['file'], []).append(a)
so = []
for group in _so_by_file.values():
    a = dict(group[0])
    if len(group) > 1: a['nr'] = ' · '.join(x['nr'] for x in group)
    so.append(a)
so_open = sum(1 for a in so if a['signoff'].get('state') == 'open')
def so_card(a):
    s = a['signoff']; st = s.get('state', 'open')
    cls, word = SO_STATE.get(st, ('open', st))
    on = f' · {short_date(s["on"])}' if s.get('on') else ''
    note = f'<span class="sub">{md(s["note"])}</span>' if s.get('note') else ''
    return (f'<button class="pick{" you" if st == "open" else ""}" data-so="{html.escape(s["file"])}">'
            f'<span class="top"><span class="nr">{html.escape(a["nr"])}</span><span class="pill {cls} plain">{word}{on}</span></span>'
            f'<b>{html.escape(plain(s.get("title") or a["title"]))}</b>{note}</button>')
FRAME = 'width:100%;height:85vh;border:1px solid var(--line);border-radius:10px;background:var(--surface)'
if so:
    so_html = (f'<div class="sheet"><header class="head"><div><h1>Sign-off</h1><p class="lede">Before building: every slice with a visible effect as a preview. '
               f'The rules come first, one by one (R1, R2 …) — say "fits" or "change" for each. Only what is approved gets built.</p></div></header>'
               f'<section><div class="now">{"".join(so_card(a) for a in so)}</div></section><section><p class="cmt-row"><button type="button" class="cmt cmt-pick" data-pick="[data-so]"><span>Comment on the selected preview</span></button></p>'
               f'<iframe class="so-frame" title="Preview" style="{FRAME}"></iframe></section></div>')
else:
    so_html = '<div class="sheet"><h1>Sign-off</h1><p class="lede">Nothing to sign off right now.</p></div>'

# --- "Reports" tab: the lead's reports, one file each as plan/reports/YYYY-MM-DD-<kind>.html, newest first ---
_rep = sorted(glob.glob('plan/reports/*.html'), reverse=True)
def _rep_title(path):
    t_ = open(path, encoding='utf-8').read()
    m_ = re.search(r'<title>(.*?)</title>', t_, flags=re.S)
    u_ = re.search(r'<p class="lede">(.*?)</p>', t_, flags=re.S)
    return (html.unescape(m_.group(1)).strip() if m_ else os.path.basename(path)), (re.sub('<[^>]+>', '', u_.group(1)).strip() if u_ else '')
if _rep:
    _k = []
    for path in _rep:
        name = os.path.basename(path); tit, sub = _rep_title(path)
        _k.append(f'<button class="pick" data-report="reports/{html.escape(name)}"><span class="top"><span class="nr">{short_date(name[:10])}</span></span>'
                  f'<b>{html.escape(tit)}</b><span class="sub">{html.escape(sub)}</span></button>')
    rep_html = (f'<div class="sheet"><header class="head"><div><h1>Reports</h1><p class="lede">What the lead got done overnight or in a block, '
                f'what waits for you and what went wrong. Newest first.</p></div></header>'
                f'<section><div class="now">{"".join(_k)}</div></section><section><p class="cmt-row"><button type="button" class="cmt cmt-pick" data-pick="[data-report]"><span>Comment on the selected report</span></button></p>'
                f'<iframe class="rep-frame" title="Report" style="{FRAME}"></iframe></section></div>')
else:
    rep_html = '<div class="sheet"><h1>Reports</h1><p class="lede">No report yet.</p></div>'

# --- Working days on code (from plan/pace.sh) ---
try:
    pace = subprocess.run([os.path.join(PLAN, 'pace.sh')], capture_output=True, text=True, timeout=60).stdout
except (OSError, subprocess.SubprocessError):
    pace = ''
days_m = re.search(r'Working days on code per git: (\d+)', pace)
work_days = days_m.group(1) if days_m else '–'

css = open('plan/plan-style.css', encoding='utf-8').read()
header_raw = open('plan/header.html', encoding='utf-8').read()
km = re.search(r'<!-- As of (\d{4}-\d\d-\d\d(?: \d\d:\d\d)?) · version (\d+) -->', header_raw)
if not km: raise SystemExit('plan/header.html: line <!-- As of YYYY-MM-DD HH:MM · version N --> is missing')
as_of, version = km.group(1), km.group(2)
header_html = re.sub(r'<!--.*?-->\n?', '', re.sub(r'^\s*<meta charset="utf-8">\s*', '', header_raw), flags=re.S)

# --- "Since your last visit": the state of this version as a small snapshot.
# The page compares it in the browser with the version this device opened last (per device).
_snapshot = {
    'version': int(version),
    'a': {x['nr']: KL[x['status']][0] for x in A},
    'b': [os.path.basename(pf) for pf in _rep],
    'so': {x['nr']: x['signoff'].get('state', 'open') for x in so},
}
since_html = ('<section class="since" id="since" hidden><div class="since-head"><h2 class="small-h" id="since-title">Since your last visit</h2>'
              '<button type="button" class="chip" id="since-seen">Seen ✓</button></div>'
              '<div class="since-chips" id="since-chips"></div><ul class="since-list" id="since-list"></ul></section>'
              '<script type="application/json" id="snapshot">' + json.dumps(_snapshot, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c') + '</script>')

# --- Trend line: total and done slices per day, without a forecast.
# Same set as the "Slices" figure: tasks of the sliced modules. Start = earliest creation date.
_tl_set = [x for x in A if x.get('module') in sliced]
_tl_dates = sorted(x['created'][:10] for x in _tl_set if x.get('created'))
_tl_start = datetime.date.fromisoformat(_tl_dates[0]) if _tl_dates else TODAY
_tl_end = max(_tl_start, datetime.date.fromisoformat(as_of[:10]))
def _tl_day(t): return max(_tl_start, datetime.date.fromisoformat(t[:10])) if t else _tl_start
_tl_created = [_tl_day(x.get('created')) for x in _tl_set]
_tl_done = [_tl_day(x.get('done_on')) for x in _tl_set if x['status'] == 'done']
_tl = []
_d = _tl_start
while _d <= _tl_end:
    _tl.append((_d.isoformat(), sum(1 for t in _tl_created if t <= _d), sum(1 for t in _tl_done if t <= _d)))
    _d += datetime.timedelta(days=1)
def _trend_svg(series):
    B, H, L, R, O, U = 1000, 240, 44, 96, 14, 28
    n = len(series); ymax = max(g for _, g, _ in series) or 1
    step = 100 if ymax > 300 else (50 if ymax > 60 else (10 if ymax > 12 else 2))
    ymax = (ymax // step + 1) * step
    X = lambda i: L + (B - L - R) * (i / max(1, n - 1))
    Y = lambda v: O + (H - O - U) * (1 - v / ymax)
    grid = ''.join(f'<line x1="{L}" x2="{B - R}" y1="{Y(v):.1f}" y2="{Y(v):.1f}" class="tl-grid"/><text x="{L - 8}" y="{Y(v) + 4:.1f}" class="tl-axis" text-anchor="end">{v}</text>'
                   for v in range(0, ymax + 1, step))
    xt = ''.join(f'<text x="{X(i):.1f}" y="{H - 8}" class="tl-axis" text-anchor="middle">{short_date(d)}</text>'
                 for i, (d, _, _) in enumerate(series) if i % 7 == 0)
    pg = ' '.join(f'{X(i):.1f},{Y(g):.1f}' for i, (_, g, _) in enumerate(series))
    pf = ' '.join(f'{X(i):.1f},{Y(f):.1f}' for i, (_, _, f) in enumerate(series))
    open_area = pg + ' ' + ' '.join(f'{X(i):.1f},{Y(f):.1f}' for i, (_, _, f) in reversed(list(enumerate(series))))
    done_area = pf + f' {X(n - 1):.1f},{Y(0):.1f} {X(0):.1f},{Y(0):.1f}'
    _, gl, fl = series[-1]
    yg, yf = Y(gl), Y(fl)
    if yf - yg < 16: yf = yg + 16
    return (f'<svg viewBox="0 0 {B} {H}" class="tl-svg" role="img" aria-label="Total and done slices per day since {_tl_start.isoformat()}: today {gl} total, {fl} done">'
            f'{grid}{xt}<polygon points="{open_area}" class="tl-open-area"/><polygon points="{done_area}" class="tl-done-area"/>'
            f'<polyline points="{pg}" class="tl-total"/><polyline points="{pf}" class="tl-done"/>'
            f'<text x="{X(n - 1) + 8:.1f}" y="{yg + 4:.1f}" class="tl-value">total {gl}</text>'
            f'<text x="{X(n - 1) + 8:.1f}" y="{yf + 4:.1f}" class="tl-value">done {fl}</text>'
            f'<line class="tl-pointer" x1="0" x2="0" y1="{O}" y2="{H - U}" hidden/>'
            f'<rect class="tl-area" x="{L}" y="{O}" width="{B - L - R}" height="{H - O - U}" fill="transparent"/></svg>')
_tl_tab = ''.join(f'<tr><td>{d}</td><td>{g}</td><td>{f}</td><td>{g - f}</td></tr>' for d, g, f in _tl[::-1])
trend_html = (f'<section class="trend"><h2 class="small-h">Scope and progress · slices in the sliced modules, per day since {short_date(_tl_start.isoformat())}</h2>'
              f'<div class="tl-card"><div class="tl-legend"><span><i class="tl-l-total"></i>total — rises when new slices are added</span><span><i class="tl-l-done"></i>done</span>'
              f'<span class="quiet">The gap is what is open. Since {short_date(_tl_start.isoformat())}, {_tl[-1][1] - _tl[0][1]} slices were added. No forecast.</span></div>'
              f'<div class="tl-frame">{_trend_svg(_tl)}<div class="tl-tip" hidden></div></div>'
              f'<details class="more"><summary>As a table</summary><div class="table-wrap" style="max-height:260px;overflow:auto"><table class="tbl"><thead><tr><th>Day</th><th>total</th><th>done</th><th>open</th></tr></thead><tbody>{_tl_tab}</tbody></table></div></details></div>'
              f'<script type="application/json" id="trend-data">{json.dumps(_tl)}</script></section>')

first_mod = next((b['id'] for b in MODS if b['id'] in sliced and mod_status(b) != 'done'), MODS[0]['id'] if MODS else '')

tabs_head = f'''<nav class="tabs" role="tablist" aria-label="Views"><span class="brand">{html.escape(PROJECT)}</span><div class="tab-row">
  <button role="tab" data-target="plan">Plan</button>
  <button role="tab" data-target="signoff">Sign-off{f" ({so_open})" if so_open else ""}</button>
  <button role="tab" data-target="reports">Reports</button>
  <button role="tab" data-target="start">Start path</button>
  <button role="tab" data-target="list">Tasks</button>
  </div>
  <span class="as-of">As of {as_of} · version {version}</span>
  <button type="button" class="chip" id="install" hidden>Install as app</button>
</nav>
<div class="tab-panel" id="panel-plan" role="tabpanel">'''
# ADJUST: further tabs (e.g. test run, journeys, costs) as a section of their own above, plus one button and one panel each here.
tabs_foot = f'''</div>
<div class="tab-panel" id="panel-signoff" role="tabpanel" hidden>{so_html}</div>
<div class="tab-panel" id="panel-reports" role="tabpanel" hidden>{rep_html}</div>
<div class="tab-panel" id="panel-start" role="tabpanel" hidden>{sp_html}</div>
<div class="tab-panel" id="panel-list" role="tabpanel" hidden>{ch_html}</div>
<script>
(() => {{
  const SP = {json.dumps(STORE)};
  const MONTHS = {json.dumps(MONTHS)};
  const shortDate = d => MONTHS[+d.slice(5, 7) - 1] + ' ' + (+d.slice(8, 10));
  const tabButtons = [...document.querySelectorAll('.tabs button[data-target]')];
  function show(id) {{
    tabButtons.forEach(k => k.setAttribute('aria-selected', String(k.dataset.target === id)));
    document.querySelectorAll('.tab-panel').forEach(t => {{
      t.hidden = t.id !== 'panel-' + id;
      const f = t.querySelector('iframe[data-src]');
      if (!t.hidden && f && !f.getAttribute('src')) f.src = f.dataset.src;
    }});
    try {{ history.replaceState(null, '', '#' + id); }} catch (e) {{}}
  }}
  tabButtons.forEach(k => k.addEventListener('click', () => show(k.dataset.target)));
  const start = location.hash.slice(1);
  show(tabButtons.some(k => k.dataset.target === start) ? start : 'plan');

  // Sign-off: clicking a card loads the preview below it
  const soFrame = document.querySelector('.so-frame');
  const soCards = [...document.querySelectorAll('[data-so]')];
  function soShow(k) {{ soCards.forEach(x => x.setAttribute('aria-selected', String(x === k))); soFrame.src = k.dataset.so; }}
  soCards.forEach(k => k.addEventListener('click', () => soShow(k)));
  if (soFrame && soCards.length) soShow(soCards[0]);

  // Reports: clicking a card loads the report below it, the newest is preselected
  const repFrame = document.querySelector('.rep-frame');
  const repCards = [...document.querySelectorAll('[data-report]')];
  function repShow(k) {{ repCards.forEach(x => x.setAttribute('aria-selected', String(x === k))); repFrame.src = k.dataset.report; }}
  repCards.forEach(k => k.addEventListener('click', () => repShow(k)));
  if (repFrame && repCards.length) repShow(repCards[0]);

  const cards = [...document.querySelectorAll('.mod')];
  const detail = document.getElementById('detail');
  const panels = Object.fromEntries([...document.querySelectorAll('.mod-panel')].map(t => [t.id.slice(4), t]));
  function select(id, highlight) {{
    cards.forEach(k => k.setAttribute('aria-selected', String(k.dataset.mod === id)));
    detail.querySelectorAll('.mod-panel').forEach(t => t.hidden = t.id !== 'mod-' + id);
    document.querySelectorAll('.p.highlight').forEach(p => p.classList.remove('highlight'));
    if (highlight) {{ const p = detail.querySelector(`.p[data-nr="${{CSS.escape(highlight)}}"]`); if (p) {{ p.classList.add('highlight'); p.querySelector('details.more')?.setAttribute('open', ''); }} }}
    try {{ localStorage.setItem(SP + '-mod', id); }} catch (e) {{}}
  }}
  cards.forEach(k => k.addEventListener('click', () => {{ select(k.dataset.mod); if (innerWidth < 900) detail.scrollIntoView({{ behavior: 'smooth', block: 'start' }}); }}));
  const modOf = {json.dumps(mod_of, ensure_ascii=False)};
  document.querySelectorAll('.pick[data-target]').forEach(j => j.addEventListener('click', () => {{
    const nr = j.dataset.target, m = modOf[nr]; if (!m) return;
    select(m, nr); detail.scrollIntoView({{ behavior: 'smooth', block: 'start' }});
  }}));
  let first = {json.dumps(first_mod)};
  try {{ const g = localStorage.getItem(SP + '-mod'); if (g && panels[g]) first = g; }} catch (e) {{}}
  if (first) select(first);

  // Tasks: search, status filter, jump to the module
  const chSearch = document.getElementById('ch-search'), chF = [...document.querySelectorAll('.ch-f')];
  let chStatus = '';
  function chFilter() {{
    const q = (chSearch.value || '').trim().toLowerCase(); let n = 0;
    document.querySelectorAll('#ch-body .ch').forEach(z => {{
      const on = (!chStatus || (chStatus === 'you' || chStatus === 'mw' ? z.dataset.k.split(' ').includes(chStatus) : z.dataset.st === chStatus)) && (!q || z.dataset.q.includes(q));
      z.hidden = !on; if (on) n++;
    }});
    document.querySelectorAll('#ch-body .ch-list').forEach(l => {{
      const empty = ![...l.children].some(z => !z.hidden); l.hidden = empty; l.previousElementSibling.hidden = empty;
    }});
    document.getElementById('ch-hits').textContent = n + (n === 1 ? ' hit' : ' hits');
    document.getElementById('ch-empty').hidden = n > 0;
  }}
  chSearch.addEventListener('input', chFilter);
  chF.forEach(k => k.addEventListener('click', () => {{
    chStatus = k.dataset.f; chF.forEach(x => x.setAttribute('aria-pressed', String(x === k))); chFilter();
  }}));
  chFilter();
  document.querySelectorAll('button[data-kpi]').forEach(b => b.addEventListener('click', () => {{
    const f = b.dataset.kpi;
    if (f === 'board') {{ document.querySelector('.board').scrollIntoView({{ behavior: 'smooth', block: 'start' }}); return; }}
    show('list'); chSearch.value = '';
    const k = chF.find(x => x.dataset.f === f); if (k) k.click(); else chFilter();
    scrollTo(0, 0);
  }}));
  document.querySelectorAll('button.ch-mod').forEach(b => b.addEventListener('click', () => {{
    show('plan'); select(b.dataset.mod, b.dataset.nr); detail.scrollIntoView({{ behavior: 'smooth', block: 'start' }});
  }}));

  // Since your last visit: comparison with the version this device opened last
  (() => {{
    const now = JSON.parse(document.getElementById('snapshot').textContent);
    const box = document.getElementById('since');
    let st = null; try {{ st = JSON.parse(localStorage.getItem(SP + '-visit') || 'null'); }} catch (e) {{ st = null; }}
    const remember = x => {{ try {{ localStorage.setItem(SP + '-visit', JSON.stringify(x)); }} catch (e) {{}} }};
    if (!st || !st.now) {{ remember({{ now }}); return; }}
    if (st.now.version !== now.version) {{ st = {{ prev: st.now, now }}; remember(st); }}
    const old = st.prev; if (!old) return;
    const titleOf = nr => {{ const z = document.querySelector(`#ch-body .ch[data-nr="${{CSS.escape(nr)}}"] .ch-text b`); return z ? z.textContent : ''; }};
    const groups = [
      ['done', 'newly done', Object.keys(now.a).filter(n => now.a[n] === 'd' && old.a[n] && old.a[n] !== 'd')],
      ['running', 'started', Object.keys(now.a).filter(n => now.a[n] === 'r' && old.a[n] && old.a[n] !== 'r')],
      ['waiting', 'newly waiting', Object.keys(now.a).filter(n => now.a[n] === 'w' && old.a[n] && old.a[n] !== 'w')],
      ['open', 'newly created', Object.keys(now.a).filter(n => !old.a[n])],
      ['you', 'new for sign-off', Object.keys(now.so).filter(n => now.so[n] === 'open' && old.so && old.so[n] !== 'open')],
    ];
    const reports = now.b.filter(b => !(old.b || []).includes(b));
    const total = groups.reduce((s, g) => s + g[2].length, 0) + reports.length;
    document.getElementById('since-title').textContent = total
      ? `Since your last visit · version ${{old.version}} → ${{now.version}}`
      : `Since your last visit (version ${{old.version}}) nothing new`;
    const chips = document.getElementById('since-chips'), list = document.getElementById('since-list');
    const pill = (kl, text) => {{ const p = document.createElement('span'); p.className = 'pill ' + kl; p.textContent = text; return p; }};
    groups.forEach(([kl, word, nrs]) => {{
      if (!nrs.length) return;
      chips.append(pill(kl, `${{nrs.length}} ${{word}}`));
      nrs.forEach(nr => {{
        document.querySelectorAll(`.p[data-nr="${{CSS.escape(nr)}}"], .ch[data-nr="${{CSS.escape(nr)}}"]`).forEach(z => z.classList.add('new'));
        const li = document.createElement('li'), b = document.createElement('button');
        b.type = 'button'; b.className = 'since-row';
        const n = document.createElement('span'); n.className = 'nr'; n.textContent = nr;
        const t = document.createElement('span'); t.textContent = titleOf(nr);
        b.append(pill(kl + ' plain', word), n, t);
        b.addEventListener('click', () => {{ show('list'); chSearch.value = nr.toLowerCase(); chStatus = ''; chF.forEach(x => x.setAttribute('aria-pressed', String(x.dataset.f === ''))); chFilter(); scrollTo(0, 0); }});
        li.append(b); list.append(li);
      }});
    }});
    if (reports.length) {{
      chips.append(pill('running', `${{reports.length}} new ${{reports.length === 1 ? 'report' : 'reports'}}`));
      reports.forEach(name => {{
        const li = document.createElement('li'), b = document.createElement('button');
        b.type = 'button'; b.className = 'since-row';
        const t = document.createElement('span'); t.textContent = name.slice(0, -5);
        b.append(pill('running plain', 'Report'), t);
        b.addEventListener('click', () => {{ show('reports'); const k = document.querySelector(`[data-report="reports/${{CSS.escape(name)}}"]`); if (k) k.click(); scrollTo(0, 0); }});
        li.append(b); list.append(li);
      }});
    }}
    box.hidden = false;
    document.getElementById('since-seen').addEventListener('click', () => {{
      remember({{ prev: now, now }}); box.hidden = true;
      document.querySelectorAll('.new').forEach(z => z.classList.remove('new'));
    }});
  }})();

  // Trend line: pointer and value on hover or tap
  (() => {{
    const svg = document.querySelector('.tl-svg'); if (!svg) return;
    const data = JSON.parse(document.getElementById('trend-data').textContent);
    const area = svg.querySelector('.tl-area'), pointer = svg.querySelector('.tl-pointer'), tip = document.querySelector('.tl-tip');
    const x0 = +area.getAttribute('x'), w = +area.getAttribute('width');
    function showValue(ev) {{
      const r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal;
      const x = (ev.clientX - r.left) * vb.width / r.width;
      const i = Math.max(0, Math.min(data.length - 1, Math.round((x - x0) / w * (data.length - 1))));
      const [d, g, f] = data[i], xi = x0 + w * i / Math.max(1, data.length - 1);
      pointer.setAttribute('x1', xi); pointer.setAttribute('x2', xi); pointer.removeAttribute('hidden');
      tip.textContent = `${{shortDate(d)}} · total ${{g}} · done ${{f}} · open ${{g - f}}`;
      tip.hidden = false; tip.style.left = Math.min(r.width - tip.offsetWidth, Math.max(0, xi * r.width / vb.width - tip.offsetWidth / 2)) + 'px';
    }}
    area.addEventListener('pointermove', showValue); area.addEventListener('pointerdown', showValue);
    area.addEventListener('pointerleave', () => {{ pointer.setAttribute('hidden', ''); tip.hidden = true; }});
  }})();

  const filters = {{ 'hide-done': document.getElementById('f-hide-done'), 'only-you': document.getElementById('f-only-you') }};
  for (const [kl, k] of Object.entries(filters)) {{
    let on = false; try {{ on = localStorage.getItem(SP + '-' + kl) === '1'; }} catch (e) {{}}
    const set = v => {{ k.setAttribute('aria-pressed', String(v)); document.body.classList.toggle(kl, v); try {{ localStorage.setItem(SP + '-' + kl, v ? '1' : ''); }} catch (e) {{}} }};
    set(on); k.addEventListener('click', () => set(k.getAttribute('aria-pressed') !== 'true'));
  }}
}})();

// Install as a desktop app: the button only appears where the Claude desktop app offers it.
(async () => {{
  let d = null;
  try {{ d = window.claude && window.claude.use ? await window.claude.use('desktop') : null; }} catch (e) {{ d = null; }}
  const k = document.getElementById('install');
  try {{ if (!d || !d.install || (await d.install.state()) !== 'available') return; }} catch (e) {{ return; }}
  k.hidden = false;
  k.addEventListener('click', async () => {{
    try {{ const r = await d.install.request(); if (r === 'installed' || r === 'unavailable') k.hidden = true; }} catch (e) {{}}
  }});
}})();

// Comments: capability "comments" only as an editor opener (composer_only).
// The editor quotes number and title; the lead transfers via that number, not via the position of the pin.
(async () => {{
  let cmt = null;
  try {{ cmt = window.claude && window.claude.use ? await window.claude.use('comments') : null; }} catch (e) {{ cmt = null; }}
  if (!cmt) return;
  document.body.classList.add('cmt-on');
  if (window.__planCmtClick) return; window.__planCmtClick = true; // a live swap runs this script again: register the click only once
  document.addEventListener('click', async e => {{
    const k = e.target.closest('.cmt'); if (!k) return;
    e.preventDefault(); e.stopPropagation();
    let target = k.dataset.pick ? document.querySelector(k.dataset.pick + '[aria-selected="true"]') : k.closest('[data-comment-target]');
    if (!target) return;
    const nr = target.querySelector('.nr'), title = target.querySelector('b');
    try {{
      if (nr && title) {{ const r = document.createRange(); r.setStartBefore(nr); r.setEndAfter(title); await cmt.openComposer({{ range: r }}); }}
      else await cmt.openComposer({{ element: target }});
    }} catch (err) {{
      if (err && ['unavailable', 'not_granted', 'capability_disabled', 'capability_removed'].includes(err.code)) document.body.classList.remove('cmt-on');
    }}
  }}, true);
}})();
</script>'''

# Live plan: in the installed desktop app (Windows + WSL), plan/plan-live.js reads the file directly and
# swaps the content as soon as this build writes it again. Web and phone notice nothing of it.
# ADJUST: if you do not use a Windows PC with WSL, you can leave plan-live.js empty — the plan works without it.
plan_build = datetime.datetime.now().strftime('%Y-%m-%dT%H:%M:%S')
try: _live = open('plan/plan-live.js', encoding='utf-8').read()
except FileNotFoundError: _live = ''
live_js = ('<script type="module" id="plan-live">\n' + _live
           .replace('__DISTRO__', json.dumps(os.environ.get('WSL_DISTRO_NAME') or 'Ubuntu'))
           .replace('__PATH__', json.dumps(os.path.join(os.getcwd(), 'plan', 'project-plan.html'))) + '</script>') if _live.strip() else ''

kpi_style = 'font:inherit;color:inherit;text-align:left;cursor:pointer;width:100%'
first_row = rows_by_stage[stage_ids[0]] if stage_ids else []
f1, n1 = done_count(first_row), len(first_row)
stages_text = ' → '.join([t.split(' · ')[0] for s, t in STAGES[:-1]] + [MILESTONE, STAGES[-1][1].split(' · ')[0]]) if len(STAGES) > 1 else STAGES[0][1]

page = f'''<meta charset="utf-8">
<title>{html.escape(PROJECT)} project plan</title>
<script type="application/json" id="claude-artifacts-manifest">{{"permissions": ["full-access"]}}</script>
<meta name="plan-build" content="{plan_build}">
{live_js}
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<style data-plan>
{css}
</style>
<div id="plan-body">
{tabs_head}
<div class="sheet">
<header class="head">
  <div><h1>Where {html.escape(PROJECT)} stands</h1><p class="lede">On the left is what is being built, on the right what comes after the milestone. Click a card to see its slices.</p></div>
  <div class="right">
    <div class="legend"><span class="pill running">running</span><span class="pill done">done</span><span class="pill waiting">waiting</span><span class="pill you">with you</span></div>
    <div class="toggles"><button class="chip" id="f-hide-done" aria-pressed="false">Hide done</button><button class="chip" id="f-only-you" aria-pressed="false">Only "with you"</button></div>
  </div>
</header>

{since_html}
<div class="kpis">
  <button type="button" class="kpi running" data-kpi="board" title="Jump to the stages" style="{kpi_style}"><span class="small-h">{html.escape(STAGES[0][1].split(" · ")[0])}</span><span class="num">{f1} <small>/ {n1}</small></span><span class="bar"><i style="width:{round(100*f1/n1) if n1 else 0}%"></i></span><span class="sub">modules done · {len(sliced)} modules sliced</span></button>
  <button type="button" class="kpi done" data-kpi="" title="Show all tasks" style="{kpi_style}"><span class="small-h">Slices</span><span class="num">{h_f} <small>/ {h_g}</small></span><span class="bar"><i style="width:{round(100*h_f/h_g) if h_g else 0}%"></i></span><span class="sub">done in the sliced modules · {work_days} working day{"" if work_days == "1" else "s"} on code</span></button>
  <button type="button" class="kpi you" data-kpi="you" title="Show what is with you" style="{kpi_style}"><span class="small-h">With you</span><span class="num">{with_you_open}</span><span class="bar"><i style="width:{round(100*with_you_open/max(1,h_g-h_f))}%"></i></span><span class="sub">open slices that need your decision or hand</span></button>
  <button type="button" class="kpi waiting" data-kpi="mw" title="Show what is waiting" style="{kpi_style}"><span class="small-h">Waiting</span><span class="num">{waiting_open}</span><span class="bar"><i style="width:{round(100*waiting_open/max(1,h_g-h_f))}%"></i></span><span class="sub">open slices with a reason for waiting · {expert_open} of them on the {html.escape(EXPERT)}</span></button>
  <button type="button" class="kpi dark" data-kpi="board" title="Jump to the stages" style="{kpi_style}"><span class="small-h">To the milestone</span><span class="num">{len(rest)}</span><span class="bar"><i style="width:{round(100*(n_build-len(rest))/max(1,n_build))}%"></i></span><span class="sub">modules open until "{html.escape(MILESTONE)}"</span></button>
</div>

{trend_html}

<section><h2 class="small-h">Deadlines · time limits, replies, errands to authorities</h2><div class="deadlines">{deadlines_html}</div></section>

<section><h2 class="small-h">Stages · {html.escape(stages_text)}</h2>{board}</section>

<section><h2 class="small-h">Backlog · no module, not sliced yet · {len(backlog_open)}</h2>{backlog_html}</section>

<section><h2 class="small-h">What happened last · Running · Waiting · Next</h2>
{header_html}</section>
<footer>{" · ".join(f"{html.escape(t.split(' · ')[0])} {len(rows_by_stage[s])}" for s, t in STAGES)} modules. No hours: sizes are estimates, slices and working days are counted (<code>plan/pace.sh</code>).
Sources: <code>plan/tasks.json</code> (modules, tasks, reasons for waiting, deadlines, backlog) · <code>plan/header.html</code> · decisions in <code>docs/decisions.md</code>.</footer>
</div>
{tabs_foot}
</div>'''
open('plan/project-plan.html', 'w', encoding='utf-8').write(page)
print(' · '.join(f'{b} {z["f"]}/{z["g"]}' for b, z in sliced.items()) +
      f' · to milestone {len(rest)} · with you {with_you_open} · waiting {waiting_open} ({EXPERT} {expert_open}) · deadlines {len(deadlines)}')
