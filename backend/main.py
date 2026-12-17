from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.exceptions import HTTPException

from backend.db import Competition, engine, settings

app = FastAPI(title="Hustly Agent")
app.add_middleware(
    CORSMiddleware, allow_origins=[settings.frontend_origin], allow_credentials=True,
    allow_methods=["GET"], allow_headers=["Content-Type"],
)


@app.exception_handler(HTTPException)
async def http_error(request, exc):
    return JSONResponse({"error": {"code": str(exc.status_code), "message": str(exc.detail)}},
                        status_code=exc.status_code)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/api/competitions")
def competitions():
    try:
        with Session(engine) as db:
            return {"items": db.scalars(select(Competition).order_by(Competition.id)).all()}
    except SQLAlchemyError:
        return JSONResponse({"error": {"code": "db_unavailable",
                                       "message": "Chưa tải được danh sách cuộc thi."}}, 503)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=settings.app_port)

