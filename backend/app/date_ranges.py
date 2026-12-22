"""Rangos de fechas para los filtros de Prisma.

Prisma rechaza una fecha sin hora ("2026-12-01") en una columna DateTime, y
eso es lo que envían los campos de fecha de la app.
"""

from datetime import datetime, time, timedelta, timezone
from typing import Dict, Optional


def _parse(value: str) -> datetime:
    parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def date_filter(start: Optional[str] = None, end: Optional[str] = None) -> Dict[str, datetime]:
    """Filtro ``where["date"]`` con los dos extremos incluidos.

    Si ``end`` no trae hora, el día completo entra en el rango.
    Lanza ``ValueError`` si una fecha no es válida.
    """
    result: Dict[str, datetime] = {}
    if start:
        result["gte"] = _parse(start)
    if end:
        parsed = _parse(end)
        if len(end.strip()) == 10:
            next_day = parsed.date() + timedelta(days=1)
            result["lt"] = datetime.combine(next_day, time.min, tzinfo=timezone.utc)
        else:
            result["lte"] = parsed
    return result
