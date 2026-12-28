"""Drift API."""

import os
from contextlib import asynccontextmanager

from dotenv import load_dotenv
from fastapi import BackgroundTasks, FastAPI, HTTPException, Request, Response, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

load_dotenv()

import auth  # noqa: E402
import bots  # noqa: E402
import db  # noqa: E402
import engine  # noqa: E402
import llm  # noqa: E402
import templates  # noqa: E402
from sites.router import build_router as build_site_router  # noqa: E402
from models import (  # noqa: E402
    BriefRequest,
    CalendarEventCreate,
    CalendarEventOut,
    CalendarEventUpdate,
    ChatReply,
    ChatRequest,
    CompareRequest,
    GoogleAuthRequest,
    GoogleAuthResponse,
    Memo,
    SimulateRequest,
)

DEFAULT_CORS_ORIGINS = "https://driftai.pages.dev,http://localhost:5173,http://127.0.0.1:5173"


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Non-blocking startup: pool opens with wait=False if DATABASE_URL is configured.
    db.start()
    yield
    db.stop()


app = FastAPI(title="Drift API", lifespan=lifespan)
# Website builder. Off unless SITE_BUILDER_MODE is set; it has its own store, checks and worker process.
app.include_router(build_site_router())

cors_origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", DEFAULT_CORS_ORIGINS).split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["content-type", "authorization"],
    expose_headers=["X-Reply-Source", "X-Reply-Wording", "X-Memo-Source", "X-Llm-Opinions"],
    max_age=600,
)


@app.exception_handler(db.StorageUnavailable)
def no_storage(_: Request, __: db.StorageUnavailable) -> JSONResponse:
    return JSONResponse({"detail": "Calendar saving is not available"}, status_code=503)


def optional_owner(request: Request) -> str | None:
    """Only signed Google credentials establish a server-side account identity."""
    token = request.cookies.get("__Host-drift-session")
    if not token:
        return None
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        origin = request.headers.get("origin")
        if origin and origin not in cors_origins:
            raise HTTPException(403, "Untrusted request origin")
    try:
        verified = auth.verify_google_token(token)
        return "user:" + verified["user"]["id"]
    except auth.AuthNotConfiguredError:
        raise HTTPException(503, "Account verification unavailable")
    except auth.AuthInvalidTokenError:
        raise HTTPException(401, "Session expired or invalid")


def require_owner(owner: str | None = Depends(optional_owner)) -> str:
    if not owner:
        raise HTTPException(401, "Sign in to sync your calendar")
    return owner


@app.get("/health")
def health() -> dict:
    """Database readiness and configuration health check for Fly.io and Cloudflare Pages proxy."""
    return {"status": "ok", "ok": True, "saving": db.ready(), "llm": llm.provider(),
            "postgres_configured": bool(os.getenv("DATABASE_URL")),
            "llm_key_present": bool(llm.provider() and os.getenv(llm.provider().upper()+"_API_KEY")),
            "google_configured": bool(os.getenv("GOOGLE_CLIENT_ID"))}


@app.get("/api/templates")
def get_templates() -> list[dict]:
    return templates.listing()


@app.post("/api/simulate")
def post_simulate(body: SimulateRequest, request: Request) -> dict:
    owner = optional_owner(request) if body.save else None
    result = engine.simulate(body.inputs)
    if body.save:
        result["snapshot_saved"] = bool(owner and db.enabled() and db.save_plan(
            owner, body.business_type, body.plan_label, body.inputs.model_dump(), result))
    return {"business_type": body.business_type, "plan_label": body.plan_label, **result}


@app.post("/api/compare")
def post_compare(body: CompareRequest) -> dict:
    result = engine.compare(body.plan_a.inputs, body.plan_b.inputs)
    for key in ("plan_a", "plan_b"):
        result[key] = {"plan_label": getattr(body, key).plan_label, **result[key]}
    return result


@app.get("/api/bots")
def get_bots() -> list[dict]:
    return bots.registry()


# ───────── Calendar Events CRUD ─────────

@app.get("/api/calendar", response_model=list[CalendarEventOut])
def list_calendar(owner: str = Depends(require_owner)) -> list[dict]:
    return db.list_calendar_events(owner)


@app.post("/api/calendar", response_model=CalendarEventOut, status_code=201)
def create_calendar(body: CalendarEventCreate, owner: str = Depends(require_owner)) -> dict:
    return db.create_calendar_event({**body.model_dump(), "session_id": owner})


@app.patch("/api/calendar/{event_id}", response_model=CalendarEventOut)
def patch_calendar(event_id: str, body: CalendarEventUpdate, owner: str = Depends(require_owner)) -> dict:
    updated = db.update_calendar_event(event_id, owner, body.model_dump(exclude_unset=True))
    if not updated:
        raise HTTPException(status_code=404, detail="Calendar event not found")
    return updated


@app.put("/api/calendar/{event_id}", response_model=CalendarEventOut)
def put_calendar(event_id: str, body: CalendarEventUpdate, owner: str = Depends(require_owner)) -> dict:
    updated = db.update_calendar_event(event_id, owner, body.model_dump(exclude_unset=True))
    if not updated:
        raise HTTPException(status_code=404, detail="Calendar event not found")
    return updated


@app.delete("/api/calendar/{event_id}", status_code=204)
def delete_calendar(event_id: str, owner: str = Depends(require_owner)) -> Response:
    deleted = db.delete_calendar_event(event_id, owner)
    if not deleted:
        raise HTTPException(status_code=404, detail="Calendar event not found")
    return Response(status_code=204)


# The business name goes no further than these two functions: not to the LLM, and not to the database.

@app.post("/api/bots/chat")
async def post_chat(body: ChatRequest, response: Response, background: BackgroundTasks, owner: str | None = Depends(optional_owner)) -> ChatReply:
    message = bots.redact(body.message, body.business_name)
    trace = {}
    history = [{"speaker": t.speaker, "text": bots.redact(t.text, body.business_name)} for t in body.recent_turns]
    reply, source = await bots.chat(body.bot_id, message, body.current_inputs, allow_llm=bool(owner), trace=trace, evidence_context=body.evidence_context, history=history)
    response.headers["X-Reply-Wording"] = trace.get("wording","direct")
    response.headers["X-Reply-Source"] = source
    if owner and db.enabled():
        background.add_task(db.save_message, owner, reply.bot_id, message, reply.reply, body.current_inputs.model_dump())
    return reply


@app.post("/api/decision-brief")
async def post_decision_brief(body: BriefRequest, response: Response, background: BackgroundTasks, owner: str | None = Depends(optional_owner)) -> Memo:
    memo, source, by_llm = await bots.council(body.plan_a_inputs, body.plan_b_inputs, allow_llm=bool(owner))
    response.headers["X-Memo-Source"] = source
    response.headers["X-Llm-Opinions"] = str(by_llm)
    if owner and db.enabled():
        background.add_task(db.save_brief, owner, memo.model_dump())
    return memo


# ───────── Optional Google Auth Token Verification ─────────

@app.post("/api/auth/google", response_model=GoogleAuthResponse)
def post_google_auth(body: GoogleAuthRequest) -> dict:
    """Verify a Google Identity Services ID token when GOOGLE_CLIENT_ID is configured."""
    try:
        return auth.verify_google_token(body.credential)
    except auth.AuthNotConfiguredError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except auth.AuthInvalidTokenError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
