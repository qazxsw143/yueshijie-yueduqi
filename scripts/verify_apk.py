"""校验源码、单文件发行版与 APK 三者一致，并检查老 WebView 兼容性约束。"""
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
apk = ROOT / 'app' / '阅视界-电视小说阅读器.apk'
with zipfile.ZipFile(apk) as z:
    names = z.namelist()
    html = z.read('assets/index.html').decode('utf-8')
    assert 'inflateRawJS' in html and 'TBL_BITS' in html, 'missing optimized inflateRawJS in assets/index.html'
    assert 'saveBookAsset' in html and 'renderEPUBChapter' in html and 'renderTXTChapter' in html, 'missing lazy chapter architecture'
    assert 'Unsupported compression format' not in html, 'old error path still present'
    assert '.reader-stage.bars-hidden .reader-bottombar { opacity: 0; pointer-events: none; transform:' in html, 'toolbar hidden state broken'
    assert 'showToolbarNav' in html and 'exitToolbarNav' in html and 'TOOLBAR_FOCUS_SEL' in html, 'missing toolbar focus navigation'
    assert 'btn-resume-reading' in html and 'btn btn-pill resume-btn' in html, 'missing resume pill'
    assert '.tv-focused {\n  box-shadow: 0 0 0 3px var(--focus-ring)' in html and 'transform: scale(1.12) !important;' in html, 'missing focus ring / zoom'
    assert '.book-card.tv-focused { transform: scale(1.05) !important; }' in html, 'missing per-type focus scale'
    assert 'cover-inner' in html and 'padding-top: 138%;' in html, 'missing poster cover layout'
    assert 'slider-tip' in html and 'slider-adjusting' in html and 'enterSliderAdjust' in html and 'applySliderValue' in html, 'missing slider remote adjust mode'
    assert 'dataset.sliderKey' in html and 'commitSliderValue' in html, 'slider adjust not wired to settings'
    assert 'showBars' not in html, 'toolbar can still be summoned without OK'
    assert 'TOC_PAGE_SIZE = 40' in html and 'TOC_SEARCH_LIMIT = 60' in html, 'missing paged TOC'
    assert 'toc-pager' in html and 'btn-toc-prev' in html and 'toc-page-info' in html, 'missing TOC pager controls'
    assert 'tocQuery' in html and 'toc-target' in html, 'missing chapter-number jump'
    assert 'offsetsCache' in html and "$$('.toc-item', $('toc-list'))" in html, 'missing progress cache / scoped chrome update'
    assert 'free-notice' in html and 'github.com/qazxsw143/yueshijie-yueduqi/issues' in html, 'missing free-software notice / issue link'
    css_block = re.sub(r'/\*.*?\*/', '', html[html.index('<style>'):html.index('</style>')], flags=re.S)
    assert 'inset: 0;' not in css_block and 'color-mix(' not in css_block and ':has(' not in css_block and 'aspect-ratio' not in css_block, 'old CSS incompatibilities present'
    assert 'inset: 0;' not in html, 'old CSS inset still present'
    assert 'DBG' not in html, 'diagnostic code left in release'
    assert 'classes.dex' in names, 'missing classes.dex'
    assert 'AndroidManifest.xml' in names, 'missing manifest'

src = ROOT / 'src' / 'web'
css = (src / 'styles.css').read_text(encoding='utf-8').strip()
app = (src / 'app.js').read_text(encoding='utf-8').strip()
idx = (src / 'index.html').read_text(encoding='utf-8').replace('\r\n', '\n')
single = (ROOT / 'web' / '阅视界-电视小说阅读器.html').read_text(encoding='utf-8').replace('\r\n', '\n')
assert css in single, 'styles.css out of sync with single-file HTML'
assert app in single, 'app.js out of sync with single-file HTML'
b_start = idx.index('<body>') + len('<body>')
b_end = idx.index('</body>')
body_core = idx[b_start:b_end].replace('<script src="app.js"></script>', '').strip()
assert body_core in single, 'index.html body out of sync with single-file HTML'
print('APK_CONTENT_OK', 'size=', apk.stat().st_size, 'entries=', len(names), 'html_len=', len(html), 'SOURCE_SYNC_OK')
