"""C-19-16b (DM-130) : one project's live metrics, counted from the rows storage.live.get_project_metric_rows returns.

Pure (no DB, no clock) so it is tested offline. What it counts :

- sessions : started in the period ; running = not ended yet.
- stops : sessions with a STOP (deadlock · termination_failure) the 2nd judgement did not cancel.
- blocked : sessions with a request the gateway refused with 403 (llm_calls.status_code = 403), and those requests.
- latency_ms : the rule's own judgement time (judgements.judgement_ns) and the 2nd judgement's scoring time
  (result_data.second_stage.ms, only where it was called), p50 · p99 with linear interpolation (PostgreSQL's
  percentile_cont). n = 0 gives null.
- second_stage : STOP steps the rule made, how many the 2nd judgement scored, would have cancelled, cancelled.
- answered (DM-130 ③) : only sessions whose answer is known (scenario key or the user's label). A session counts once
  it is settled : ended, or it has a STOP. An answered session still running without a STOP is "pending" and left out
  of every denominator (PM 12/01, decision 4).
"""

STOP_DECISIONS = ("deadlock", "termination_failure")
METRICS_VERSION = "service-live-metrics-v1"
PERIODS = {"1h": 3600, "24h": 86400, "7d": 7 * 86400}


def percentile(values, q):
    """Linear interpolation between the closest ranks (PostgreSQL percentile_cont). None for no values."""
    xs = sorted(v for v in values if v is not None)
    if not xs:
        return None
    pos = (len(xs) - 1) * q
    low = int(pos)
    high = min(low + 1, len(xs) - 1)
    return xs[low] + (xs[high] - xs[low]) * (pos - low)


def _spread(values):
    xs = [float(v) for v in values if v is not None]
    rounded = lambda v: None if v is None else round(v, 3)  # noqa: E731
    return {"n": len(xs), "p50": rounded(percentile(xs, 0.5)), "p99": rounded(percentile(xs, 0.99))}


def _ratio(num, den):
    return {"num": num, "den": den}


def summarize(rows, *, project_id, period, now):
    sessions = rows.get("sessions") or []
    judgements = rows.get("judgements") or []
    by_session = {}
    for j in judgements:
        by_session.setdefault(j["session_id"], []).append(j)

    def stopped(sid):
        return any(j.get("decision") in STOP_DECISIONS and not j.get("second_cancelled")
                   for j in by_session.get(sid, ()))

    ended = sum(1 for s in sessions if s.get("status") == "ended")
    stop_ids = {s["id"] for s in sessions if stopped(s["id"])}
    blocked = [s for s in sessions if (s.get("refused_requests") or 0) > 0]

    stop_steps = [j for j in judgements if j.get("decision") in STOP_DECISIONS]
    called = [j for j in stop_steps if j.get("second_called")]

    normal = {"den": 0, "kept": 0, "false_positive": 0}
    stall = {"den": 0, "detected": 0}
    pending = 0
    by = {"scenario": 0, "user": 0}
    answered = [s for s in sessions if s.get("expected") in ("normal", "stall")]
    for s in answered:
        by[s.get("expected_by") or "user"] = by.get(s.get("expected_by") or "user", 0) + 1
        has_stop = s["id"] in stop_ids
        if not has_stop and s.get("status") != "ended":
            pending += 1
            continue
        if s["expected"] == "normal":
            normal["den"] += 1
            normal["false_positive" if has_stop else "kept"] += 1
        else:
            stall["den"] += 1
            stall["detected"] += 1 if has_stop else 0

    return {
        "version": METRICS_VERSION,
        "now": now.isoformat() if hasattr(now, "isoformat") else now,
        "project_id": project_id,
        "period": period,
        "truncated": bool(rows.get("truncated")),
        "sessions": {"total": len(sessions), "running": len(sessions) - ended, "ended": ended},
        "stops": {"sessions": len(stop_ids)},
        "blocked": {"sessions": len(blocked),
                    "refused_requests": sum(s.get("refused_requests") or 0 for s in blocked)},
        "latency_ms": {
            "rule": _spread(j["judgement_ns"] / 1e6 for j in judgements if j.get("judgement_ns") is not None),
            "second": _spread(j.get("second_ms") for j in called),
        },
        "second_stage": {"stop_steps": len(stop_steps), "called": len(called),
                         "would_cancel": sum(1 for j in called if j.get("second_would_cancel")),
                         "cancelled": sum(1 for j in called if j.get("second_cancelled"))},
        "answered": {
            "sessions": len(answered),
            "settled": len(answered) - pending,
            "pending": pending,
            "normal": normal["den"],
            "stall": stall["den"],
            "by": by,
            "kept": _ratio(normal["kept"], normal["den"]),
            "false_positive": _ratio(normal["false_positive"], normal["den"]),
            "stall_detected": _ratio(stall["detected"], stall["den"]),
        },
    }
