"""Release check: python3 tools/cross-calibration.py [--apply]
Compare the latest session per guild in memory. Only publish a correction when
two guilds agree and each improves on later attacks. No logs are persisted.
"""
import json
import re
import statistics
import subprocess
import sys
from collections import defaultdict
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
BASE = json.loads((ROOT / 'raid-sim/calibration.json').read_text())['deckK']
ORIGIN = 'https://taptitans2.onrender.com/'

def request(path, token=None, *args):
    # Keep credentials out of command arguments and error messages.
    headers = f'Authorization: Bearer {token}\n' if token else ''
    data = subprocess.run(['curl', '-fsS', '--compressed', '--max-time', '60',
                           '-H', '@-', ORIGIN + path, *args],
                          input=headers, capture_output=True, text=True, check=True)
    return json.loads(data.stdout or '{}')

def collect(guild):
    auth = request('auth/login', None, '--json', json.dumps({'guild': guild}))
    if auth['guild'] != guild:
        raise ValueError('Unexpected guild')
    token = auth['token']
    try:
        sessions = request('raid-sessions-summary', token)['sessions']
        if not sessions or not sessions[0].get('buffType'):
            return []
        session = sessions[0]
        rows = request('full-attack-log?session=' + quote(session['startedAt']), token)['attacks']
        if not rows:
            return []
        since = min(a['ts'] for a in rows) - 1
        sims = request(f'attack-sim?since={since}', token)['sim']
        result = []
        for a in sorted(rows, key=lambda a: a['ts']):
            if a.get('imported') or not a.get('playerCode') or len(a.get('cards') or []) != 3:
                continue
            deck = '+'.join(sorted(c['name'] for c in a['cards']))
            sx = sims.get(str(a.get('attackDatetime') or a['ts']) + '_' + a['player'])
            if not sx or not sx.get('by') or not sx.get('exp') or not a.get('totalDamage'):
                continue
            if sx.get('v',0) < (17 if 'Fuse' in deck else 16 if 'DecayingAttack' in deck else 15):
                continue
            if sx.get('cap') and sx['cap'] <= max(sx['exp'], a['totalDamage']):
                continue
            ratio = a['totalDamage'] / (sx['exp'] * BASE.get(deck,1))
            if 0.5 < ratio < 1.5:
                result.append(((session['buffType'],deck), a['playerCode'], ratio))
        return result
    finally:
        request('auth/logout', token, '-X', 'POST')

def fit(sites):
    groups = defaultdict(lambda: defaultdict(list))
    for guild, rows in sites.items():
        for key, player, ratio in rows:
            groups[key][guild].append((player,ratio))
    out = {}
    for (buff,deck), guilds in groups.items():
        estimates, checks = [], []
        for rows in guilds.values():
            train = defaultdict(list)
            split = len(rows)*2//3
            for player,ratio in rows[:split]:
                train[player].append(ratio)
            if len(train) < 5 or len(rows)-split < 5:
                continue
            estimates.append(statistics.median(statistics.median(v) for v in train.values()))
            checks.append([v for _,v in rows[split:]])
        if len(estimates) < 2 or not (min(estimates) > 1.01 or max(estimates) < 0.99):
            continue
        factor = round(max(.95,min(1.05,statistics.median(estimates))),3)
        def error(values, k):
            return statistics.median(abs(x/k-1) for x in values)
        if all(error(v,factor) < error(v,1) for v in checks):
            out.setdefault(buff,{})[deck] = factor
    return out

if __name__ == '__main__':
    sites = {g:collect(g) for g in 'ABC'}
    print('Eligible samples:', {g:len(v) for g,v in sites.items()})
    factors = fit(sites)
    print('Validated factors:',sum(map(len,factors.values())))
    if '--apply' in sys.argv and factors:
        line = 'const RAID_CROSS_FACTORS = ' + json.dumps(factors, sort_keys=True) + ';'
        updates = {}
        for root in (ROOT, ROOT.parent/'relax', ROOT.parent/'beef'):
            path = root/'index.html'
            text, count = re.subn(r'const RAID_CROSS_FACTORS = .*?;',lambda _:line,path.read_text())
            if count != 1:
                raise ValueError(path)
            updates[path] = text
        for path,text in updates.items():
            path.write_text(text)
