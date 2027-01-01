package orders

import "context"

// Confirm accepts an order that is waiting for approval.
func (s *Service) Confirm(ctx context.Context, orderID string) error {
	_, err := s.store.Get(ctx, orderID)
	return err
}
