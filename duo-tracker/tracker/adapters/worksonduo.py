"""worksonduo.com（WorksOnDuo）。

robots.txt 明确 `Allow: /api/v1/`（只禁止 /api/submit），站点公开 `/api/v1/apps.json`，数据以 CC BY 4.0 授权
（署名并链接 worksonduo.com）。一次请求拿到全部条目，每条带 App Store id（appStoreUrl，cn/us 两区）、
status、confidence、lastChecked 和 evidence（类型 + 链接 + 日期）。

status：optimized（Built for Duo，用到折叠/外屏等）/ fullscreen（填满内屏）/ partial（部分适配）/
letterboxed（带黑边原样运行）/ unknown（Not confirmed yet）。
confidence：apple（苹果展示）/ developer（开发者说明）/ build（按构建元数据推断）/ verified（站方实测）/ none。
"""
from __future__ import annotations

from ..model import SourceItem, map_status, region_from_url, store_id_from_url

NAME = "worksonduo"
REGION = None
URL = "https://worksonduo.com/api/v1/apps.json"


def fetch(client, cfg) -> list[SourceItem]:
    data = client.get(NAME, URL, name="apps.json").json()
    out = []
    for a in data.get("apps", []):
        url = a.get("appStoreUrl") or ""
        sid = str(a.get("id") or "") or store_id_from_url(url)
        raw = a.get("status")
        conf = a.get("confidence") or "none"
        evs = a.get("evidence") or []
        ev_types = "、".join(sorted({e.get("type", "") for e in evs if e.get("type")}))
        evidence = f"status={raw}，confidence={conf}" + (f"，依据：{ev_types}" if ev_types else "")
        if a.get("features"):
            evidence += f"，特性：{'、'.join(a['features'])}"
        out.append(SourceItem(
            source=NAME, key=f"{region_from_url(url) or '-'}:{sid or a.get('name')}", name=a.get("name") or "",
            raw_status=raw, status=map_status(NAME, raw), region=region_from_url(url), store_id=sid or None,
            evidence=evidence[:400], url=a.get("url") or "https://worksonduo.com/apps",
            observed_at=a.get("lastChecked") or data.get("updated"),
            # 按构建元数据（SDK 版本）推断的结论没有人看过实际运行，权重减半（15，低于争议阈值）
            weight_factor=0.5 if conf == "build" else 1.0,
            extra={"version": a.get("version"), "confidence": conf, "category": a.get("category"),
                   "evidence": evs[:3]},
        ))
    return out
