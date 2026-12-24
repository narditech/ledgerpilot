from ledgerpilot.engine import dispatch

USER = "u1"


def ledger_with_two_equal_invoices():
    invoice = {
        "user_id": USER,
        "customer_name": "Acme",
        "issued_on": "2026-11-01",
        "due_on": "2026-12-01",
        "amount_cents": 50000,
        "status": "open",
        "paid_on": None,
    }
    return {
        "categories": [],
        "transactions": [
            {
                "id": "pay",
                "user_id": USER,
                "posted_on": "2026-12-10",
                "description": "Payment",
                "amount_cents": 50000,
                "category_id": None,
            }
        ],
        "invoices": [{**invoice, "id": "a", "number": "INV-1"}, {**invoice, "id": "b", "number": "INV-2"}],
        "matches": [],
    }


def apply(ledger, *invoice_ids):
    matches = [{"transaction_id": "pay", "invoice_id": invoice_id} for invoice_id in invoice_ids]
    return dispatch(ledger, USER, "apply_reconciliation", {"matches": matches})


def test_one_payment_settles_one_invoice_in_the_same_call():
    ledger = ledger_with_two_equal_invoices()
    assert apply(ledger, "a", "b") == {"confirmed": 1, "skipped": ["b"]}
    assert [row["status"] for row in ledger["invoices"]] == ["paid", "open"]


def test_stale_proposal_cannot_reuse_a_settled_payment():
    ledger = ledger_with_two_equal_invoices()
    apply(ledger, "a")
    assert apply(ledger, "b") == {"confirmed": 0, "skipped": ["b"]}
    assert ledger["invoices"][1]["status"] == "open"
