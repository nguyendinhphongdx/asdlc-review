package orders

import (
	"context"
	"log/slog"
)

type Order struct {
	ID        string
	PaymentID string
	Paid      bool
}

type Store interface {
	Get(ctx context.Context, id string) (Order, error)
	MarkPaid(ctx context.Context, id string) error
}

type Gateway interface {
	// Capture moves the authorised money. An error means no money was moved.
	Capture(ctx context.Context, paymentID string) error
}

type Service struct {
	store   Store
	gateway Gateway
	log     *slog.Logger
}
