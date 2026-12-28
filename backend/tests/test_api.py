"""The endpoints. LLMs are stand-ins, so nothing here uses the network or costs money."""

import asyncio
import json
import os
from pathlib import Path

import httpx2
import psycopg
import pytest
from fastapi.testclient import TestClient

import bots
import db
import llm as llm_module
import main
from models import Inputs
from test_engine import CASES, EXAMPLE

PLAN = {"session_id": "owner@example.com", "business_type": "cafe", "plan_label": "Plan A - Current", "inputs": EXAMPLE}
BRIEF = {"session_id": "owner@example.com", "business_name": "Secret Beans", "business_type": "cafe", "plan_a_inputs": EXAMPLE}
CHAT = {"session_id": "owner@example.com", "bot_id": "auto", "message": "Should I hire another barista?", "business_name": "Secret Beans",
        "business_type": "cafe", "current_inputs": EXAMPLE}
TAKE = {"take": "The numbers are on the table."}
REPLY = {"reply": "You make $80.10 a day.", "action_numbers": [2, 99, 2]}
MEMO = {"memo_title": "Test a small rise", "executive_summary": "You make $80.10 a day. The gap is $56.10.", "top_hidden_risk_detail": "Staffing capacity is tight.",
        "action_steps": ["Test $5.39.", "Review ads at $60.", "Count sales."]}


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    for key in ("DATABASE_URL", "LLM_PROVIDER", "LLM_MODEL", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "SESSION_SALT"):
        monkeypatch.delenv(key, raising=False)
    llm_module._calls.clear()


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(main.auth, "verify_google_token", lambda token: {"verified": True, "user": {"id": "test-owner"}})
    with TestClient(main.app, cookies={"__Host-drift-session": "test"}) as c:
        yield c


def test_templates_load_straight_into_simulate(client):
    found = client.get("/api/templates").json()
    assert [t["business_type"] for t in found] == ["cafe", "retail_shop", "salon_service", "fitness_studio"]
    for t in found:
        assert client.post("/api/simulate", json={**PLAN, "business_type": t["business_type"], "inputs": t["inputs"]}).status_code == 200


def test_simulate_and_compare(client):
    r = client.post("/api/simulate", json=PLAN).json()
    assert r["net_daily_profit"] == 80.1 and r["plan_label"] == "Plan A - Current" and r["curve_points"]
    b = {**PLAN, "plan_label": "Plan B", "inputs": {**EXAMPLE, "avg_price": 6.05}}
    assert client.post("/api/compare", json={"plan_a": PLAN, "plan_b": b}).json()["delta"]["monthly_profit_delta"] == -714.0


@pytest.mark.parametrize("bad", [{"avg_price": 0}, {"baseline_price": 1e9}, {"capacity_per_worker": 0}, {"monthly_rent": -1}, {"avg_price": "x"}])
def test_bad_inputs_are_refused(client, bad):
    assert client.post("/api/simulate", json={**PLAN, "inputs": {**EXAMPLE, **bad}}).status_code == 422


def test_bot_registry(client):
    found = client.get("/api/bots").json()
    assert [b["bot_id"] for b in found] == ["finance_bot", "analyst_bot", "marketing_bot", "ops_bot", "risk_bot", "supply_chain_bot", "cx_bot", "cfo_bot"]
    assert all(b["name"] and b["role"] and b["color"] and b["icon"] and b["focus"] for b in found) and "prompt" not in found[0]
    assert len({b.prompt for b in bots.BOTS.values()}) == 8


@pytest.mark.parametrize(("message", "bot_id"), [
    ("Should I hire another barista?", "ops_bot"), ("should i raise prices", "analyst_bot"), ("Is Instagram worth it?", "marketing_bot"),
    ("Can I survive a slow month?", "risk_bot"), ("My milk supplier went up", "supply_chain_bot"), ("Will regulars be angry?", "cx_bot"),
    ("Am I making enough profit?", "finance_bot"), ("What should I do first?", "cfo_bot"), ("hello", "cfo_bot"),
])
def test_auto_router(client, message, bot_id):
    r = client.post("/api/bots/chat", json={**CHAT, "message": message}).json()
    assert r["bot_id"] == bot_id and r["role"] == bots.BOTS[bot_id].role and r["reply"]
    assert bool(r["quick_actions"]) == (message != "hello")


@pytest.mark.parametrize(("message", "change"), [
    ("What if I raise my price to $6.25?", {"avg_price": 6.25}), ("raise prices by 10%", {"avg_price": 6.05}), ("What if my price goes from $5.50 to $6", {"avg_price": 6}),
    ("cut ads by $20?", {"daily_ad_spend": 40}), ("My landlord wants rent of $4,000", {"monthly_rent": 4000}), ("what if my supplier goes up 10%", {"unit_cost": 1.26}),
    ("I have 3 workers, are my wages ok?", None), ("Is my price right?", None), ("cut my price by 200%", None),
])
def test_what_if_questions(message, change):
    found = bots.what_if(bots.Case.build(Inputs(**EXAMPLE)), message)
    assert (found and found["suggested_inputs"]) == change


def test_memo_without_an_llm(client):
    r = client.post("/api/decision-brief", json={**BRIEF, "plan_a_metrics": {"net_daily_profit": 999999}})
    memo = r.json()
    assert (r.headers["x-memo-source"], r.headers["x-llm-opinions"]) == ("rules", "0")
    assert set(memo) == {"memo_title", "verdict", "executive_summary", "bot_opinions", "top_hidden_risk", "estimated_monthly_upside", "action_steps"}
    assert [o["bot_id"] for o in memo["bot_opinions"]] == [b.bot_id for b in bots.SPECIALISTS] and len(memo["bot_opinions"]) == 7
    assert memo["verdict"] == "revise" and len(memo["action_steps"]) == 3 and "999" not in r.text
    assert memo["estimated_monthly_upside"] == 1683.0  # model optimum, not a promised return


def test_rules_only_use_engine_numbers():
    """Every bot's plain-rules words pass the same number check the LLM has to pass, on all 155 businesses."""
    for x in CASES:
        c = bots.Case.build(Inputs(**x))
        for b in bots.SPECIALISTS:
            facts = b.facts(c)
            bots.verify(b.judge(c, facts)[1], facts, c.result, c.inputs.model_dump(), c.shift, c.margin, 10, 20)
        memo = bots.rules_memo(c, bots.opinions(c))
        assert len(memo.action_steps) == 3 and memo.estimated_monthly_upside >= 0
        for b in bots.BOTS.values():
            for a in b.actions(c):
                Inputs(**{**x, **a["suggested_inputs"]})  # every button is a valid simulate request


def test_marketing_and_operations_clash_is_settled_by_profit():
    """More ads pay here even though they force a hire."""
    x = {**EXAMPLE, "avg_price": 30, "baseline_price": 30, "unit_cost": 2, "capacity_per_worker": 10, "daily_ad_spend": 4, "ad_sensitivity": 6, "price_elasticity": 1.1}
    c = bots.Case.build(Inputs(**x))
    memo = bots.rules_memo(c, bots.opinions(c))
    assert "Marketing" in memo.executive_summary and "Operations" in memo.executive_summary


def test_redaction():
    text = bots.redact("Secret Beans here, mail me at a.b@c.com or (555) 123-4567 about $1200", "secret beans")
    assert text == "[business] here, mail me at [email] or [phone] about $1200"
    assert bots.redact("a cafe", "a") == "a cafe"


@pytest.fixture
def llm(monkeypatch):
    """Stand-in LLM. The memo is known by its prompt, a chat reply by the answer shape it asks for, so rewording a prompt can't mix them up."""
    def install(name, memo=MEMO, take=TAKE, reply=REPLY, status=200, memo_status=200):
        sent = []

        def handler(request):
            body = json.loads(request.content)
            text = json.dumps(body)
            kind = "memo" if "final Action Memo" in text else "reply" if "action_numbers" in json.dumps({k: v for k, v in body.items() if k in ("output_config", "output_format", "response_format")}) else "take"
            sent.append((kind, request, text))
            code = memo_status if kind == "memo" else status
            answer = json.dumps({"memo": memo, "reply": reply, "take": take}[kind])
            good = {"id": "1", "type": "message", "role": "assistant", "model": "m", "stop_reason": "end_turn", "stop_sequence": None,
                    "content": [{"type": "text", "text": answer}], "usage": {"input_tokens": 1, "output_tokens": 1}} if name == "anthropic" else {
                    "id": "1", "object": "chat.completion", "created": 0, "model": "m",
                    "choices": [{"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": answer}}]}
            return httpx2.Response(code, json=good if code == 200 else {"error": {"message": "no"}})

        monkeypatch.setenv(f"{name.upper()}_API_KEY", "test")
        if name == "anthropic":
            import anthropic as sdk
            cls, http = "AsyncAnthropic", sdk.DefaultAsyncHttpxClient
        else:
            import openai as sdk
            monkeypatch.setenv("LLM_MODEL", "some-model")
            cls, http = "AsyncOpenAI", sdk.DefaultAsyncHttpxClient
        real = getattr(sdk, cls)
        monkeypatch.setattr(sdk, cls, lambda **kw: real(**{**kw, "max_retries": 0}, http_client=http(transport=httpx2.MockTransport(handler))))
        return sent
    return install


@pytest.mark.parametrize("name", ["anthropic", "openai", "gemini"])
def test_llm_council(client, llm, name):
    sent = llm(name)
    r = client.post("/api/decision-brief", json=BRIEF)
    assert (r.headers["x-memo-source"], r.headers["x-llm-opinions"]) == (name, "7")
    memo = r.json()
    assert [k for k, *_ in sent] == ["take"] * 7 + ["memo"]
    # Words from the LLM. Verdict, statuses, risk category and total from the engine.
    assert memo["memo_title"] == "Test a small rise" and memo["bot_opinions"][0]["take"] == TAKE["take"]
    assert (memo["verdict"], memo["top_hidden_risk"]["category"], memo["estimated_monthly_upside"]) == ("revise", "labor_cliff", 1683.0)
    assert memo["bot_opinions"][0]["status"] == "watch"
    assert TAKE["take"] in sent[-1][2]  # the CFO reads the specialists
    everything = " ".join(text for *_, text in sent)
    assert "Secret Beans" not in everything and "owner@example.com" not in everything and "json_schema" in everything
    assert all(b.prompt[:60] in everything for b in bots.BOTS.values())
    assert name != "gemini" or "googleapis" in str(sent[0][1].url)


def test_specialists_run_at_the_same_time(monkeypatch):
    running = peak = 0

    async def slow(system, user, shape):
        nonlocal running, peak
        running += 1
        peak = max(peak, running)
        await asyncio.sleep(0.05)
        running -= 1
        return shape(**(TAKE if shape is bots.LlmTake else MEMO))

    monkeypatch.setenv("ANTHROPIC_API_KEY", "test")
    monkeypatch.setattr(llm_module, "ask", slow)
    assert asyncio.run(bots.council(Inputs(**EXAMPLE)))[2] == 7 and peak == 7


@pytest.mark.parametrize(("answers", "source", "by_llm"), [
    ({"memo": {**MEMO, "executive_summary": "You could earn $9,876.00 a month."}}, "rules", "7"),
    ({"memo": {**MEMO, "action_steps": ["One."]}}, "rules", "7"),
    ({"memo_status": 500}, "rules", "7"),
    ({"take": {"take": "Expect 47% growth."}}, "rules", "0"),
    ({"status": 401}, "rules", "0"),
])
def test_council_falls_back_piece_by_piece(client, llm, answers, source, by_llm):
    llm("anthropic", **answers)
    r = client.post("/api/decision-brief", json=BRIEF)
    assert (r.status_code, r.headers["x-memo-source"], r.headers["x-llm-opinions"]) == (200, source, by_llm)
    assert "9,876" not in r.text and "47%" not in r.text and len(r.json()["bot_opinions"]) == 7


def test_llm_chat(client, llm):
    sent = llm("anthropic")
    r = client.post("/api/bots/chat", json={**CHAT, "message": "Secret Beans: should I hire? a@b.com"})
    body = r.json()
    assert r.headers["x-reply-wording"] == "generated"
    assert r.headers["x-reply-source"] == "anthropic" and body["bot_id"] == "ops_bot" and body["reply"] == REPLY["reply"]
    assert len(body["quick_actions"]) == 1 and set(body["quick_actions"][0]) == {"label", "suggested_inputs"}  # 99 and the repeat are dropped
    assert "Secret Beans" not in sent[0][2] and "a@b.com" not in sent[0][2]


@pytest.mark.parametrize("answers", [{"reply": {**REPLY, "reply": "Hire 2 people and make $5,000."}}, {"reply": {"reply": "x"}}, {"status": 429}])
def test_llm_chat_falls_back(client, llm, answers):
    llm("anthropic", **answers)
    r = client.post("/api/bots/chat", json=CHAT)
    assert r.headers["x-reply-wording"] == "fallback"
    assert r.headers["x-reply-source"] == "rules" and "5,000" not in r.text and r.json()["quick_actions"]


def test_llm_calls_are_capped(client, llm, monkeypatch):
    llm("anthropic")
    monkeypatch.setenv("LLM_CALLS_PER_MINUTE", "9")
    assert [client.post("/api/decision-brief", json=BRIEF).headers["x-memo-source"] for _ in range(2)] == ["anthropic", "rules"]
    assert [client.post("/api/bots/chat", json=CHAT).headers["x-reply-source"] for _ in range(2)] == ["anthropic", "rules"]


def test_a_dead_database_does_not_stop_answers(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://nobody@127.0.0.1:1/none")
    with TestClient(main.app) as c:
        assert c.post("/api/simulate", json=PLAN).status_code == 200


@pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="set TEST_DATABASE_URL to an empty database you can throw away")
def test_saving(monkeypatch):
    url = os.environ["TEST_DATABASE_URL"]
    with psycopg.connect(url, autocommit=True) as conn:
        for _ in range(2):  # running the schema twice is safe
            conn.execute(Path(main.__file__).with_name("schema.sql").read_text())
        conn.execute("truncate public.business_profiles, public.saved_scenarios, public.bot_messages, public.decision_briefs")
        monkeypatch.setenv("DATABASE_URL", url)
        with TestClient(main.app, cookies={"__Host-drift-session": "owner-token"}) as c:
            monkeypatch.setattr(main.auth, "verify_google_token", lambda token: {"verified": True, "user": {"id": "test-owner"}})
            assert c.get("/health").json()["saving"] is True
            assert c.post("/api/simulate", json=PLAN).json()["snapshot_saved"] is True
            assert "snapshot_saved" not in c.post("/api/simulate", json={**PLAN, "save": False}).json()
            c.post("/api/simulate", json={**PLAN, "plan_label": "Plan B", "inputs": {**EXAMPLE, "avg_price": 6.05}})
            c.post("/api/decision-brief", json=BRIEF)
            c.post("/api/bots/chat", json={**CHAT, "business_type": "other", "message": "Secret Beans: hire? a@b.com"})
        sid = db.anonymize("user:test-owner")
        assert conn.execute("select session_id, inputs_json->>'avg_price' from public.business_profiles").fetchall() == [(sid, "6.05")]
        assert [(a, float(b)) for a, b in conn.execute("select plan_label, net_daily_profit from public.saved_scenarios order by created_at")] == [
            ("Plan A - Current", 80.1), ("Plan B", 56.3)]
        steps = conn.execute("select step, drift_gap_change from drift_private.drift_bench_trajectories order by step").fetchall()
        assert [(a, b and float(b)) for a, b in steps] == [(1, None), (2, -23.8)]
        (stored,) = conn.execute("select memo_json::text from public.decision_briefs").fetchone()
        assert "Secret Beans" not in stored and "owner@" not in stored
        assert conn.execute("select session_id, bot_id, user_message, inputs_snapshot_json->>'avg_price' from public.bot_messages").fetchall() == [
            (sid, "ops_bot", "[business]: hire? [email]", "5.5")]
        assert conn.execute("select count(*) from drift_private.drift_bench_bot_questions").fetchone() == (1,)
        # What Supabase's public key could read: nothing.
        conn.execute("drop role if exists drift_anon_test")
        conn.execute("create role drift_anon_test")
        conn.execute("grant usage on schema public to drift_anon_test")
        conn.execute("grant select on public.saved_scenarios to drift_anon_test")
        conn.execute("set role drift_anon_test")
        assert conn.execute("select count(*) from public.saved_scenarios").fetchone() == (0,)
        conn.execute("reset role")
        conn.execute("revoke all on public.saved_scenarios from drift_anon_test")
        conn.execute("revoke all on schema public from drift_anon_test")
        conn.execute("drop role drift_anon_test")


def test_extreme_forecast_blocks_actionable_advice(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "fake-do-not-use")
    x = {**EXAMPLE, "avg_price": .01, "baseline_price": 500, "baseline_daily_demand": 100_000, "price_elasticity": 10}
    reply = client.post("/api/bots/chat", json={**CHAT, "current_inputs": x})
    assert reply.headers["x-reply-source"] == "rules"
    assert reply.json()["quick_actions"] == []
    assert "projection limit" in reply.json()["reply"]
    memo = client.post("/api/decision-brief", json={**BRIEF, "plan_a_inputs": x})
    assert memo.headers["x-memo-source"] == "rules"
    assert memo.json()["verdict"] == "caution"
    assert memo.json()["estimated_monthly_upside"] == 0


@pytest.mark.parametrize("message, expected", [
    ("Hello", "Ask me about a price change"),
    ("What is the capital of France?", "I don't have enough model context"),
    ("Why?", "Which result"),
    ("What is my break-even?", "requires 108 sales"),
    ("What is my daily profit?", "$80.10"),
    ("What if sales drop by 20%?", "from 126 to 101"),
    ("What if I raise prices by 10% and cut ads by $20?", "multiple changes"),
    ("What about 15% instead?", "could not identify"),
])
def test_direct_questions_are_grounded_and_do_not_offer_unrelated_actions(client, message, expected):
    response = client.post("/api/bots/chat", json={**CHAT, "message": message})
    assert response.status_code == 200
    assert expected.lower() in response.json()["reply"].lower()
    assert response.json()["quick_actions"] == []
    assert response.headers["x-reply-source"] == "rules"


def test_specific_change_only_offers_requested_action(client):
    response = client.post("/api/bots/chat", json={**CHAT, "message": "What if I raise prices by 10%?"})
    assert response.status_code == 200
    assert response.json()["quick_actions"] == [{"label": "Try price at $6.05", "suggested_inputs": {"avg_price": 6.05}}]
    assert "$80.10" in response.json()["reply"] and "$56.30" in response.json()["reply"]

def test_write_failure_does_not_acknowledge(client,monkeypatch):
    monkeypatch.setattr(db,'enabled',lambda:True)
    monkeypatch.setattr(db,'save_plan',lambda *args:False)
    assert client.post('/api/simulate',json={**PLAN,'save':True}).json()['snapshot_saved'] is False

def test_direct_and_unavailable_are_distinct(client):
    assert client.post('/api/bots/chat',json=CHAT).headers['x-reply-wording']=='unavailable'
    assert client.post('/api/bots/chat',json={**CHAT,'message':'What is my daily profit?'}).headers['x-reply-wording']=='direct'
