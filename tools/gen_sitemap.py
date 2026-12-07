# -*- coding: utf-8 -*-
"""从 git 提交历史重算 sitemap.xml 的 lastmod。

清单来源：仓库里现有的 sitemap.xml（loc / changefreq / priority 保持不动，只刷新 lastmod）。
- 本站条目：lastmod 取该文件最后一次提交的日期（git log -1 --format=%cs）
- 跨站条目（loc 不属于本站前缀，本地没有对应文件）：省略 lastmod，宁缺勿假
由 CI 在部署前运行，需 actions/checkout 配 fetch-depth: 0 才有完整历史。
"""
import io
import os
import re
import subprocess
import sys

# ==== 每个仓库改这三行 ====
SITE = 'https://scumhan.github.io/'          # 本站 URL 前缀
SRC = 'sitemap.xml'                          # 清单来源
OUT = '_site/sitemap.xml'                    # 输出路径
LOCAL = '.'                                  # 站点根对应的本地目录
# =========================

ENTRY = re.compile(r'<url>(.*?)</url>', re.S)


def field(block, tag):
    m = re.search(r'<%s>\s*(.*?)\s*</%s>' % (tag, tag), block, re.S)
    return m.group(1) if m else ''


def resolve(loc):
    if not loc.startswith(SITE):
        return None
    rel = loc[len(SITE):]
    if rel == '' or rel.endswith('/'):
        rel += 'index.html'
    p = os.path.normpath(os.path.join(LOCAL, rel))
    return p if os.path.isfile(p) else None


def lastmod(path):
    try:
        out = subprocess.run(['git', 'log', '-1', '--format=%cs', '--', path],
                             capture_output=True, text=True, timeout=60)
        s = out.stdout.strip()
    except Exception:
        return ''
    return s if re.match(r'^\d{4}-\d{2}-\d{2}$', s) else ''


def main():
    if not os.path.isfile(SRC):
        print('sitemap 源文件不存在: %s' % SRC)
        return 0
    src = io.open(SRC, encoding='utf-8').read()
    out = ['<?xml version="1.0" encoding="UTF-8"?>',
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    n_ok = n_skip = 0
    for block in ENTRY.findall(src):
        loc = field(block, 'loc')
        if not loc:
            continue
        cf = field(block, 'changefreq')
        pr = field(block, 'priority')
        p = resolve(loc)
        lm = lastmod(p) if p else ''
        if lm:
            n_ok += 1
        else:
            n_skip += 1
        out.append('  <url>')
        out.append('    <loc>%s</loc>' % loc)
        if lm:
            out.append('    <lastmod>%s</lastmod>' % lm)
        if cf:
            out.append('    <changefreq>%s</changefreq>' % cf)
        if pr:
            out.append('    <priority>%s</priority>' % pr)
        out.append('  </url>')
    out.append('</urlset>')
    out.append('')
    d = os.path.dirname(OUT)
    if d and not os.path.isdir(d):
        os.makedirs(d)
    io.open(OUT, 'w', encoding='utf-8', newline='\n').write('\n'.join(out))
    print('sitemap 已生成 %s：%d 条有 lastmod，%d 条省略' % (OUT, n_ok, n_skip))
    return 0


if __name__ == '__main__':
    sys.exit(main())
