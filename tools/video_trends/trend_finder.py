#!/usr/bin/env python3
"""
Video Trend Finder — free, no API key.

Finds the best-performing YouTube videos (long-form and Shorts) for a topic
published in the last N days, and ranks them by:
  * views per day since upload
  * outlier score = views / channel subscribers (beats the channel's usual reach)
  * engagement = (likes + comments) / views

Usage:
  python trend_finder.py "تسويق" "marketing tips" --days 14 --top 20
  python trend_finder.py "طب الاسنان" --days 14 --shorts-only
Outputs a Markdown report and a CSV in ./reports/.
"""
import argparse
import urllib.parse
import csv
import datetime as dt
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor

try:
    import yt_dlp
except ImportError:
    sys.exit("yt-dlp غير منصّب. نفّذ:  pip install -U yt-dlp")

# YouTube search filter params: sort by view count + upload date this month.
# (YouTube offers today / this week / this month; we fetch "this month" and
# then filter exactly to the requested number of days.)
SP_BY_VIEWS = {"week": "CAMSAggD", "month": "CAMSAggE"}      # sorted by views
SP_BY_RELEVANCE = {"week": "EgIIAw%3D%3D", "month": "EgIIBA%3D%3D"}

class _Silent:
    def debug(self, m): pass
    def info(self, m): pass
    def warning(self, m): pass
    def error(self, m): pass


BASE_OPTS = {"quiet": True, "no_warnings": True, "skip_download": True,
             "ignoreerrors": True, "logger": _Silent()}


def _search_url(url: str, limit: int) -> list:
    opts = dict(BASE_OPTS, extract_flat=True, playlistend=limit)
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=False) or {}
    return [e["id"] for e in (info.get("entries") or [])
            if e and e.get("id") and len(e["id"]) == 11]


def search(query: str, days: int, per_query: int) -> list:
    """Merge 'most viewed' and 'relevance' searches for the period."""
    period = "week" if days <= 7 else "month"
    q = urllib.parse.quote(query)
    out = []
    for sp in (SP_BY_VIEWS[period], SP_BY_RELEVANCE[period]):
        url = f"https://www.youtube.com/results?search_query={q}&sp={sp}"
        for vid in _search_url(url, per_query):
            if vid not in out:
                out.append(vid)
    return out


def details(video_id: str):
    opts = dict(BASE_OPTS)
    if os.environ.get("YT_COOKIES"):
        opts["cookiefile"] = os.environ["YT_COOKIES"]
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            return ydl.extract_info(
                f"https://www.youtube.com/watch?v={video_id}", download=False)
    except Exception:
        return None


def build_row(v: dict, today: dt.date) -> dict:
    up = v.get("upload_date")
    up_date = dt.datetime.strptime(up, "%Y%m%d").date() if up else None
    age = max((today - up_date).days, 1) if up_date else None
    views = v.get("view_count") or 0
    likes = v.get("like_count") or 0
    comments = v.get("comment_count") or 0
    subs = v.get("channel_follower_count") or 0
    dur = v.get("duration") or 0
    is_short = dur <= 180 and ("/shorts/" in (v.get("original_url") or "")
                               or (v.get("height") or 0) > (v.get("width") or 1)
                               or dur <= 60)
    return {
        "title": v.get("title", ""),
        "channel": v.get("channel") or v.get("uploader", ""),
        "subscribers": subs,
        "upload_date": up_date.isoformat() if up_date else "",
        "age_days": age or "",
        "views": views,
        "views_per_day": round(views / age) if age else 0,
        "likes": likes,
        "comments": comments,
        "engagement_pct": round((likes + comments) / views * 100, 2) if views else 0,
        "outlier_x": round(views / subs, 2) if subs else 0,
        "duration_s": dur,
        "type": "Short" if is_short else "Video",
        "url": (f"https://www.youtube.com/shorts/{v['id']}" if is_short
                else f"https://www.youtube.com/watch?v={v['id']}"),
    }


def fmt(n) -> str:
    n = float(n or 0)
    for unit, div in (("B", 1e9), ("M", 1e6), ("K", 1e3)):
        if n >= div:
            return f"{n/div:.1f}{unit}"
    return f"{int(n)}"


def write_reports(rows, queries, days, outdir):
    os.makedirs(outdir, exist_ok=True)
    stamp = dt.datetime.now().strftime("%Y%m%d-%H%M")
    slug = re.sub(r"[^\w]+", "-", "_".join(queries))[:40].strip("-") or "report"
    base = os.path.join(outdir, f"{stamp}_{slug}")

    with open(base + ".csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)

    def table(rs, title):
        lines = [f"\n## {title}\n",
                 "| # | العنوان | القناة | المشاهدات | مشاهدات/يوم | أضعاف المشتركين | التفاعل % | النوع | التاريخ |",
                 "|---|---|---|---|---|---|---|---|---|"]
        for i, r in enumerate(rs, 1):
            t = r["title"].replace("|", "/")[:70]
            lines.append(
                f"| {i} | [{t}]({r['url']}) | {r['channel'].replace('|', '/')} | {fmt(r['views'])} | "
                f"{fmt(r['views_per_day'])} | {r['outlier_x']}x | {r['engagement_pct']} | "
                f"{r['type']} | {r['upload_date']} |")
        return "\n".join(lines)

    top_n = 20
    md = [f"# أفضل الفيديوهات — آخر {days} يوم",
          f"**الكلمات:** {'، '.join(queries)}  ",
          f"**التاريخ:** {dt.date.today().isoformat()}  ",
          f"**عدد الفيديوهات بعد الفلترة:** {len(rows)}",
          table(sorted(rows, key=lambda r: r["views"], reverse=True)[:top_n],
                "🔥 الأعلى مشاهدة"),
          table(sorted([r for r in rows if r["subscribers"]],
                       key=lambda r: r["outlier_x"], reverse=True)[:top_n],
                "🚀 الأوتلايرز (تفوقت على حجم قناتها — أفضل مصدر أفكار)"),
          table(sorted([r for r in rows if r["views"] >= 1000],
                       key=lambda r: r["engagement_pct"], reverse=True)[:top_n],
                "💬 الأعلى تفاعلاً (1K مشاهدة فأكثر)")]
    shorts = [r for r in rows if r["type"] == "Short"]
    if shorts:
        md.append(table(sorted(shorts, key=lambda r: r["views_per_day"],
                               reverse=True)[:top_n], "📱 أفضل الشورتس/الريلز"))
    with open(base + ".md", "w", encoding="utf-8") as f:
        f.write("\n".join(md) + "\n")
    return base + ".md", base + ".csv"


def main():
    p = argparse.ArgumentParser(description="Find top videos for a topic in the last N days (free).")
    p.add_argument("queries", nargs="+", help="topic keywords (Arabic or English)")
    p.add_argument("--days", type=int, default=14)
    p.add_argument("--per-query", type=int, default=40, help="search results scanned per keyword")
    p.add_argument("--min-views", type=int, default=0)
    p.add_argument("--shorts-only", action="store_true")
    p.add_argument("--long-only", action="store_true")
    p.add_argument("--cookies", help="cookies.txt exported from a logged-in YouTube browser (optional)")
    p.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "reports"))
    a = p.parse_args()
    if a.cookies:
        os.environ["YT_COOKIES"] = a.cookies

    ids = []
    for q in a.queries:
        found = search(q, a.days, a.per_query)
        print(f"[بحث] {q}: {len(found)} نتيجة", file=sys.stderr)
        ids += [i for i in found if i not in ids]
    if not ids:
        sys.exit("ما لگيت نتائج. جرّب كلمات ثانية أو تأكد من الاتصال بيوتيوب.")

    print(f"[تفاصيل] جلب بيانات {len(ids)} فيديو...", file=sys.stderr)
    with ThreadPoolExecutor(max_workers=4) as ex:
        results = dict(zip(ids, ex.map(details, ids)))
    failed = [i for i, v in results.items() if not v]
    if failed:  # YouTube rate-limits bursts; retry slowly once
        print(f"[إعادة] {len(failed)} فيديو انرفض مؤقتاً، أعيد المحاولة...", file=sys.stderr)
        for i in failed:
            time.sleep(1.5)
            results[i] = details(i)
    infos = [v for v in results.values() if v]
    still = sum(1 for v in results.values() if not v)
    if still:
        print(f"[تنبيه] {still} فيديو ما انجلبت بياناته (حماية يوتيوب). "
              "لتقليلها: صدّر cookies يوتيوب وحط المسار بـ --cookies", file=sys.stderr)

    today = dt.date.today()
    cutoff = today - dt.timedelta(days=a.days)
    rows = []
    for v in infos:
        r = build_row(v, today)
        if not r["upload_date"] or dt.date.fromisoformat(r["upload_date"]) < cutoff:
            continue
        if r["views"] < a.min_views:
            continue
        if a.shorts_only and r["type"] != "Short":
            continue
        if a.long_only and r["type"] != "Video":
            continue
        rows.append(r)
    if not rows:
        sys.exit(f"ما اكو فيديوهات منشورة خلال آخر {a.days} يوم تطابق الشروط.")

    md, csv_path = write_reports(rows, a.queries, a.days, a.out)
    print(md)
    print(csv_path)


if __name__ == "__main__":
    main()
