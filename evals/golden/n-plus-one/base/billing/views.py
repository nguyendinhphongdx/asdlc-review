from django.contrib.auth.decorators import login_required
from django.http import JsonResponse

from .models import Invoice

PAGE_SIZE = 500


@login_required
def invoice_list(request):
    invoices = Invoice.objects.order_by("-issued_at")[:PAGE_SIZE]
    return JsonResponse({"invoices": [{"number": invoice.number} for invoice in invoices]})
