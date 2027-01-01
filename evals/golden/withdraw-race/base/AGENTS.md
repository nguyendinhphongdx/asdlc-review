# Wallet service
- Money is integer cents.
- `db.transaction(fn)` gives a serializable transaction; pass its `tx` to repositories that must run inside it.
