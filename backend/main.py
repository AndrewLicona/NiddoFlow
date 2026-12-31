import time
import logging
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

# Setup logging
logging.basicConfig(level=logging.INFO)
# Suppress noisy library logs
logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)
logger = logging.getLogger(__name__)
from app.routers import family as family_router
from app.routers import account as account_router
from app.routers import transaction as transaction_router
from app.routers import category as category_router
from app.routers import budget as budget_router
from app.routers import debt as debt_router
from app.routers import stats as stats_router
from app.routers import ocr as ocr_router
from app.routers import chat as chat_router
from app.routers import insights as insights_router
from app.routers import bank_import as bank_import_router
from app.routers import recurring_bills as recurring_bills_router
from app.routers import shopping as shopping_router
from app.routers import goals as goals_router
from app.routers import family_loans as family_loans_router
from app.routers import payment_receipts as payment_receipts_router

from contextlib import asynccontextmanager
from app.db.prisma_db import connect_prisma, disconnect_prisma, prisma

@asynccontextmanager
async def lifespan(app: FastAPI):
    await connect_prisma()
    yield
    await disconnect_prisma()

app = FastAPI(title="NiddoFlow API", lifespan=lifespan)

@app.middleware("http")
async def add_process_time_header(request: Request, call_next):
    start_time = time.time()
    response = await call_next(request)
    process_time = time.time() - start_time
    
    # Log the time taken for each request
    logger.info(f"Path: {request.url.path} | Time: {process_time:.4f}s")
    response.headers["X-Process-Time"] = str(process_time)
    return response

# Configure CORS
import os
cors_env = os.getenv("CORS_ORIGINS", "")
env_origins = [o.strip() for o in cors_env.split(",") if o.strip()]

origins = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://niddoflow.miserverlab.xyz",
    "https://niddoflow.andrewlamaquina.my",
    *env_origins
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=r"http://192\.168\.100\.\d{1,3}:3000",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.add_middleware(GZipMiddleware, minimum_size=1000)

app.include_router(family_router.router)
app.include_router(account_router.router)
app.include_router(transaction_router.router)
app.include_router(category_router.router)
app.include_router(budget_router.router)
app.include_router(debt_router.router)
app.include_router(stats_router.router)
app.include_router(ocr_router.router)
app.include_router(chat_router.router)
app.include_router(insights_router.router)
app.include_router(bank_import_router.router)
app.include_router(recurring_bills_router.router)
app.include_router(shopping_router.router)
app.include_router(goals_router.router)
app.include_router(family_loans_router.router)
app.include_router(payment_receipts_router.router)

@app.get("/")
def read_root():
    return {"message": "NiddoFlow Backend is running!"}

@app.get("/health")
def health_check():
    return {"status": "healthy"}

@app.get("/ready")
def readiness_check():
    if not prisma.is_connected():
        return JSONResponse(status_code=503, content={"status": "not ready", "database": "disconnected"})
    return {"status": "ready", "database": "connected"}
