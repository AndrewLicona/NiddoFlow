"""Enlaces temporales a los comprobantes guardados en Supabase Storage.

`transactions.receipt_url` conserva la dirección con la que se subió el archivo,
pero solo sirve como referencia: el bucket `receipts` es privado. Para abrir un
comprobante se firma un enlace que caduca.
"""

import logging
from typing import Dict, Iterable, Optional
from urllib.parse import unquote, urlsplit

from app.db.supabase import supabase

logger = logging.getLogger(__name__)

BUCKET = "receipts"
_PUBLIC_PREFIX = f"/storage/v1/object/public/{BUCKET}/"

# Para ver el comprobante en la app.
VIEW_SECONDS = 5 * 60
# Para los enlaces «Ver» del PDF exportado, que se abre más tarde.
EXPORT_SECONDS = 7 * 24 * 60 * 60


def receipt_path(reference: Optional[str]) -> Optional[str]:
    """Ruta del archivo dentro del bucket, o None si no es un comprobante nuestro."""
    path = urlsplit(reference or "").path
    if not path.startswith(_PUBLIC_PREFIX):
        return None
    name = unquote(path[len(_PUBLIC_PREFIX):])
    if not name or ".." in name.split("/"):
        return None
    return name


def sign_receipt(reference: Optional[str], seconds: int = VIEW_SECONDS) -> Optional[str]:
    """Firma un enlace temporal. Devuelve None si no se puede (p. ej. archivo borrado)."""
    path = receipt_path(reference)
    if path is None:
        return None
    try:
        return supabase.storage.from_(BUCKET).create_signed_url(path, seconds)["signedURL"]
    except Exception as exc:
        logger.warning("No se pudo firmar un comprobante: %s", exc)
        return None


def sign_receipts(references: Iterable[Optional[str]], seconds: int) -> Dict[str, str]:
    """Firma varios comprobantes en una sola llamada: `{referencia: enlace}`."""
    paths = {ref: path for ref in references if ref and (path := receipt_path(ref))}
    if not paths:
        return {}
    try:
        signed = supabase.storage.from_(BUCKET).create_signed_urls(
            sorted(set(paths.values())), seconds
        )
        by_path = {row["path"]: row["signedURL"] for row in signed if not row.get("error")}
        return {ref: by_path[path] for ref, path in paths.items() if by_path.get(path)}
    except Exception as exc:
        # Un archivo que falta puede tumbar la respuesta del lote: se firman uno a uno.
        logger.warning("No se pudo firmar el lote de comprobantes: %s", exc)
        links = {ref: sign_receipt(ref, seconds) for ref in paths}
        return {ref: link for ref, link in links.items() if link}
