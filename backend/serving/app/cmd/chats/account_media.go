package chats

import (
	"context"

	"lib/stdid"

	"serving/app/pkg/r2storage"
)

// AccountChatRefs lists every chat accountID is in, with the other member,
// so their media can be purged before the account (and its chats) go.
func (s *Service) AccountChatRefs(ctx context.Context, accountID stdid.UUID) ([]r2storage.ChatRef, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, CASE WHEN account_a = $1 THEN account_b ELSE account_a END
		FROM chats
		WHERE account_a = $1 OR account_b = $1
	`, accountID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []r2storage.ChatRef
	for rows.Next() {
		var ref r2storage.ChatRef
		if err := rows.Scan(&ref.ChatID, &ref.PartnerID); err != nil {
			return nil, err
		}
		out = append(out, ref)
	}
	return out, rows.Err()
}
