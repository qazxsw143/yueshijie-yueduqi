"""由 src/web 三件套生成单文件发行版 web/阅视界-电视小说阅读器.html。"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'src' / 'web'
SINGLE = ROOT / 'web' / '阅视界-电视小说阅读器.html'

index = (SRC / 'index.html').read_text(encoding='utf-8').replace('\r\n', '\n')
css = (SRC / 'styles.css').read_text(encoding='utf-8').replace('\r\n', '\n').strip()
app = (SRC / 'app.js').read_text(encoding='utf-8').replace('\r\n', '\n').strip()

# 复用单文件 HTML 的 <head> 前缀（manifest / icon 已内联为 data URI）
old = SINGLE.read_text(encoding='utf-8').replace('\r\n', '\n')
head = old[:old.index('<style>')]
body = index[index.index('<body>'):index.index('</body>')].replace('<script src="app.js"></script>', '').rstrip('\n')

out = (
    head
    + '<style>\n' + css + '\n</style>\n</head>\n'
    + body + '\n\n  <script>\n' + app + '\n</script>\n</body>\n</html>\n'
)
SINGLE.write_bytes(out.encode('utf-8'))
print('SINGLE_OK', 'len=', len(out), 'css=', len(css), 'app=', len(app), 'body=', len(body))
