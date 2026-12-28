"""将 GitHub Pages 暂存目录里的普通网页换成跳转页，保留源文件和手机配对。"""
from pathlib import Path
from shutil import copytree
import argparse


def prepare(site: Path, template: bytes, *, minimap: bool) -> int:
    if not (site / "index.html").is_file() or site.is_symlink():
        raise ValueError("未找到站点暂存目录或首页")
    if minimap and not (site / "phone" / "phone.html").is_file():
        raise ValueError("缺少手机配对页")
    count = 0
    for path in site.rglob("*"):
        if path.is_symlink():
            raise ValueError(f"站点中含有符号链接 {path}")
        if not path.is_file() or path.suffix.lower() not in (".html", ".htm"):
            continue
        if minimap and path.relative_to(site).parts[0] == "phone":
            continue
        path.write_bytes(template)
        count += 1
    missing = site / "404.html"
    if not missing.exists():
        missing.write_bytes(template)
    return count


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--minimap", action="store_true", help="先从 docs 复制小地图站点")
    args = parser.parse_args()
    stage = Path("_site")
    if args.minimap:
        copytree("docs", stage, symlinks=True)
    html = Path(__file__).with_name("redirect.html").read_bytes()
    print("已替换普通网页", prepare(stage, html, minimap=args.minimap))
