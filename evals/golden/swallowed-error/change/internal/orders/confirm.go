package orders

import "context"

// Confirm accepts an order that is waiting for approval and captures its payment.
func (s *Service) Confirm(ctx context.Context, orderID string) error {
	order, err := s.store.Get(ctx, orderID)
	if err != nil {
		return err
	}
	if err := s.gateway.Capture(ctx, order.PaymentID); err != nil {
		s.log.Error("capture failed", "order", orderID, "err", err)
	}
	return s.store.MarkPaid(ctx, orderID)
}
