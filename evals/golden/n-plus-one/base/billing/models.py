from django.db import models


class Customer(models.Model):
    name = models.CharField(max_length=200)


class Invoice(models.Model):
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="invoices")
    number = models.CharField(max_length=40, unique=True)
    issued_at = models.DateField(db_index=True)


class InvoiceItem(models.Model):
    invoice = models.ForeignKey(Invoice, on_delete=models.CASCADE, related_name="items")
    description = models.CharField(max_length=200)
    amount_cents = models.PositiveIntegerField()
