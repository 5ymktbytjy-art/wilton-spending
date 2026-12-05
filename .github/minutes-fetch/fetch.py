import subprocess, time, urllib.request, os, re
os.makedirs('out', exist_ok=True)
for line in open('.github/minutes-fetch/list.tsv'):
    doc, board, date, url = line.rstrip('\n').split('\t')
    name = f"out/{date}_{re.sub(r'[^A-Za-z]','',board)[:12]}_{doc}"
    req = urllib.request.Request(url, headers={'User-Agent': 'wilton-spending minutes reader (one-time)'})
    try:
        data = urllib.request.urlopen(req, timeout=60).read()
        open(name + '.pdf', 'wb').write(data)
        subprocess.run(['pdftotext', '-layout', name + '.pdf', name + '.txt'])
        print('ok', name, len(data))
    except Exception as e:
        print('FAIL', name, e)
    time.sleep(3)
