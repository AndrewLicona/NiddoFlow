"""Genera el historial de movimientos en PDF y en Excel."""

from datetime import date
from html import escape
from io import BytesIO
from typing import Dict, List, Optional, Tuple

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import landscape, letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

TYPE_LABELS = {"income": "Ingreso", "expense": "Gasto", "transfer": "Transferencia"}
SCOPE_LABELS = {"family": "Familiar", "personal": "Personal"}
HEADER = ["Fecha", "Tipo", "Descripción", "Categoría", "Cuenta", "Persona", "Monto"]


def format_cop(amount: Optional[float]) -> str:
    """1234567.5 -> "$ 1.234.567,50"; sin decimales si el valor es entero."""
    value = round(float(amount or 0), 2)
    decimals = 0 if value == int(value) else 2
    text = f"{abs(value):,.{decimals}f}".replace(",", "_").replace(".", ",").replace("_", ".")
    return f"{'-' if value < 0 else ''}$ {text}"


def _day(tx: dict) -> str:
    return str(tx.get("date") or "")[:10]


def _period(start: Optional[str], end: Optional[str]) -> str:
    if start and end:
        return f"Del {start[:10]} al {end[:10]}"
    if start:
        return f"Desde {start[:10]}"
    if end:
        return f"Hasta {end[:10]}"
    return "Todo el historial"


def totals(transactions: List[dict]) -> Tuple[float, float]:
    """(ingresos, gastos). Las transferencias no cuentan: solo mueven dinero."""
    income = sum(float(t.get("amount") or 0) for t in transactions if t.get("type") == "income")
    expense = sum(float(t.get("amount") or 0) for t in transactions if t.get("type") == "expense")
    return income, expense


def build_pdf(
    transactions: List[dict],
    receipt_links: Dict[str, str],
    scope: str,
    start: Optional[str] = None,
    end: Optional[str] = None,
) -> bytes:
    styles = getSampleStyleSheet()
    cell = ParagraphStyle("cell", parent=styles["Normal"], fontSize=8, leading=10)
    amount_cell = ParagraphStyle("amount", parent=cell, alignment=TA_RIGHT)

    def text(value) -> Paragraph:
        # Sin escapar, un "<" en la descripción rompe el documento entero.
        return Paragraph(escape(str(value or "-")), cell)

    data = [HEADER + ["Recibo"]]
    for tx in transactions:
        link = receipt_links.get(tx.get("receipt_url"))
        data.append([
            _day(tx),
            TYPE_LABELS.get(tx.get("type"), tx.get("type") or "-"),
            text(tx.get("description")),
            text(tx.get("category_name")),
            text(tx.get("account_name")),
            text(tx.get("user_name")),
            Paragraph(format_cop(tx.get("amount")), amount_cell),
            Paragraph(f'<a href="{escape(link)}" color="blue">Ver</a>', cell) if link else "-",
        ])

    income, expense = totals(transactions)
    elements = [
        Paragraph("Historial de movimientos", styles["Title"]),
        Paragraph(
            f"{SCOPE_LABELS.get(scope, 'Familiar')} · {escape(_period(start, end))}"
            f" · {len(transactions)} movimientos",
            styles["Normal"],
        ),
        Paragraph(
            f"Ingresos: <b>{format_cop(income)}</b> · Gastos: <b>{format_cop(expense)}</b>"
            f" · Diferencia: <b>{format_cop(income - expense)}</b>",
            styles["Normal"],
        ),
        Spacer(1, 12),
    ]

    if transactions:
        table = Table(data, repeatRows=1, colWidths=[56, 66, 210, 105, 100, 85, 80, 36])
        table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E5E7EB")),
            ("LINEBELOW", (0, 0), (-1, -1), 0.5, colors.HexColor("#D1D5DB")),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("ALIGN", (6, 0), (6, 0), "RIGHT"),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("LEFTPADDING", (0, 0), (-1, -1), 4),
            ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ]))
        elements.append(table)
    else:
        elements.append(Paragraph("No hay movimientos en estas fechas.", styles["Normal"]))

    buffer = BytesIO()
    SimpleDocTemplate(
        buffer, pagesize=landscape(letter), title="Historial de movimientos",
        rightMargin=27, leftMargin=27, topMargin=30, bottomMargin=24,
    ).build(elements)
    return buffer.getvalue()


def _printable(value: str) -> str:
    """Quita los caracteres de control que Excel no admite."""
    return "".join(char for char in value if char >= " " or char in "\t\n")


def build_xlsx(transactions: List[dict]) -> bytes:
    book = Workbook()
    sheet = book.active
    sheet.title = "Movimientos"
    sheet.append(HEADER)
    for header_cell in sheet[1]:
        header_cell.font = Font(bold=True)
        header_cell.fill = PatternFill("solid", fgColor="E5E7EB")

    for index, tx in enumerate(transactions, start=2):
        try:
            day = date.fromisoformat(_day(tx))
        except ValueError:
            day = None
        sheet.cell(index, 1, day).number_format = "yyyy-mm-dd"
        texts = [
            TYPE_LABELS.get(tx.get("type"), tx.get("type")),
            tx.get("description"),
            tx.get("category_name"),
            tx.get("account_name"),
            tx.get("user_name"),
        ]
        for column, value in enumerate(texts, start=2):
            if value:
                text_cell = sheet.cell(index, column, _printable(str(value)))
                # Siempre texto: un "=..." en la descripción no debe ejecutarse.
                text_cell.data_type = "s"
        sheet.cell(index, 7, float(tx.get("amount") or 0)).number_format = '"$" #,##0'

    for name, width in zip("ABCDEFG", (12, 15, 44, 22, 22, 22, 18)):
        sheet.column_dimensions[name].width = width
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = sheet.dimensions

    buffer = BytesIO()
    book.save(buffer)
    return buffer.getvalue()
